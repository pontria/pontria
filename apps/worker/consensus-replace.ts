import { createHash, randomUUID } from "node:crypto";
import {
  type clusterDesired,
  postgresClusterDesired,
  redisClusterDesired,
} from "@ha-manager/contracts";
import type { database, Prisma } from "@ha-manager/db";
import { z } from "zod";
import {
  clusterVolumeName,
  configurationHash,
} from "../../packages/orchestration/src/plan";
import { extendClusterPki } from "../web/lib/cluster-crypto";
import {
  clusterNodeIdentities,
  clusterPreflight,
} from "../web/lib/cluster-shared";
import {
  buildClusterFiles,
  fileMetadata,
  loadClusterContext,
} from "./cluster-exec";
import {
  addEtcdLearner,
  type EtcdMember,
  listEtcdMembers,
  promoteEtcdMember,
  removeEtcdMember,
} from "./etcd";
import { type ClusterSshRequest, executeClusterSshRequest } from "./executor";
import {
  type ClusterNode,
  type ClusterObservation,
  type ClusterPki,
  observeCluster,
} from "./patroni";
import {
  observeRedisCluster,
  type RedisClusterCredentials,
  type RedisObservation,
  sentinelPeers,
} from "./redis";
import {
  buildRedisClusterFiles,
  loadRedisContext,
  type RedisContext,
  redisFileMetadata,
} from "./redis-exec";

type Db = Awaited<ReturnType<typeof database>>;

function json(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function fakeHash(value: string) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function resultMessage(
  state: "failed" | "unknown",
  code: string,
  details?: { reason?: string },
) {
  return `${state}:${code}${details?.reason ? `:${details.reason}` : ""}`;
}

export async function stageAndApply(
  db: Db,
  task: { id: string },
  engine: "pg" | "redis",
  clusterId: string,
  generation: number,
  serverId: string,
  label: string,
  files: Record<string, string>,
  metadata: ReturnType<typeof fileMetadata>,
  recreate: boolean,
  options?: { service?: "redis" | "sentinel" },
) {
  const artifactId = randomUUID();
  const configurationHashValue = fakeHash(
    `${task.id}:${serverId}:${artifactId}`,
  );
  const expectedRevision = Math.max(1, generation);
  const stageRequest: ClusterSshRequest = {
    serverId,
    requestId: randomUUID(),
    deadline: new Date(Date.now() + 25_000).toISOString(),
    kind: "stageClusterFiles",
    engine,
    operationId: task.id,
    actionId: randomUUID(),
    expectedRevision,
    configurationHash: configurationHashValue,
    clusterId,
    memberName: label,
    artifactId,
    files: metadata,
  };
  const staged = await executeClusterSshRequest(db, serverId, stageRequest, {
    files,
  });
  if (staged.state !== "confirmed")
    throw new Error(
      `File step failed: ${resultMessage(
        staged.state === "failed" ? "failed" : "unknown",
        staged.state === "failed" ? staged.code : staged.code,
        staged.details,
      )}`,
    );
  const applyRequest: ClusterSshRequest = {
    serverId,
    requestId: randomUUID(),
    deadline: new Date(Date.now() + 75_000).toISOString(),
    kind: "applyClusterNode",
    engine,
    operationId: task.id,
    actionId: randomUUID(),
    expectedRevision,
    configurationHash: configurationHashValue,
    clusterId,
    memberName: label,
    artifactId,
    recreate,
    ...(options?.service ? { service: options.service } : {}),
  };
  const applied = await executeClusterSshRequest(db, serverId, applyRequest);
  if (applied.state !== "confirmed")
    throw new Error(
      `Application step failed: ${resultMessage(
        applied.state === "failed" ? "failed" : "unknown",
        applied.code,
        applied.details,
      )}`,
    );
}

async function ensureReplacementPki(
  db: Db,
  cluster: { id: string; workspaceId: string },
  desired: z.infer<typeof clusterDesired>,
  replacementServerId: string,
  pki: ClusterPki,
) {
  if (pki.nodes[replacementServerId]) return;
  if (!pki.caKey)
    throw new Error("CA key missing from PKI secret; run PKI rotation first.");
  const identities = (
    await clusterNodeIdentities(db, cluster.workspaceId, desired)
  ).filter((entry) => entry.serverId === replacementServerId);
  if (identities.length === 0)
    throw new Error("Replacement server PKI identity not found.");
  const extended = extendClusterPki(cluster.workspaceId, pki, identities);
  await db.$transaction(async (tx) => {
    await tx.secret.create({ data: extended.secret });
    await tx.cluster.update({
      where: { id: cluster.id },
      data: { pkiSecretId: extended.secret.id, updatedAt: new Date() },
    });
  });
}

async function assertFinalPreflight(
  db: Db,
  cluster: {
    id: string;
    workspaceId: string;
    observedGeneration: number | null;
  },
  desired: z.infer<typeof clusterDesired>,
) {
  const preflight = await clusterPreflight(db, cluster.workspaceId, {
    resourceId: cluster.id,
    desired,
    existing: {
      id: cluster.id,
      observedGeneration: cluster.observedGeneration,
    },
  });
  if (!preflight.ready)
    throw new Error(
      `Replacement preflight refused (${preflight.issues[0]?.code ?? "E_PREFLIGHT_INVALID"}): ${preflight.issues[0]?.message ?? "prerequisites not met"}`,
    );
}

async function waitCluster(
  context: NonNullable<Awaited<ReturnType<typeof loadClusterContext>>>,
  predicate: (observation: ClusterObservation) => boolean,
  timeoutMs: number,
  label: string,
) {
  const deadline = Date.now() + timeoutMs;
  let last: ClusterObservation | null = null;
  while (Date.now() < deadline) {
    last = await observeCluster(
      context.nodes,
      context.pki,
      context.credentials,
    );
    if (predicate(last)) return last;
    await delay(1200);
  }
  throw new Error(
    `${label}: expected state not observed (${JSON.stringify({
      leaders: last?.leaders,
      etcdHealthy: last?.etcdHealthy,
      etcdQuorum: last?.etcdQuorum,
      members: last?.members.map((entry) => ({
        name: entry.name,
        role: entry.role,
        state: entry.state,
      })),
    }).slice(0, 220)}).`,
  );
}

function clusterHealthyPredicate(
  desired: z.infer<typeof postgresClusterDesired>,
  consensusCount: number,
) {
  return (observed: ClusterObservation) =>
    observed.leaders.length === 1 &&
    observed.etcdQuorum &&
    observed.etcdHealthy.length === consensusCount &&
    observed.members.length === desired.placement.length &&
    observed.members.every(
      (member) =>
        member.role === "primary" ||
        (member.role === "replica" && member.state === "streaming"),
    );
}

function highWaterMember(members: EtcdMember[], peerUrl: string) {
  return members.find((member) => member.peerUrls.includes(peerUrl));
}

async function replaceEtcdVoter(
  db: Db,
  cluster: {
    id: string;
    workspaceId: string;
    name: string;
    generation: number;
    observedGeneration: number | null;
    pkiSecretId: string | null;
    credentialsSecretId: string | null;
    desiredSpec: unknown;
  },
  task: { id: string; createdBy: string | null },
  input: { memberName: string; replacementServerId: string },
) {
  const parsedDesired = postgresClusterDesired.safeParse(cluster.desiredSpec);
  if (!parsedDesired.success)
    throw new Error("PostgreSQL specification unreadable.");
  const oldDesired = parsedDesired.data;
  const targetEntry = oldDesired.consensus.find(
    (entry) => entry.name === input.memberName,
  );
  if (!targetEntry)
    throw new Error("Target etcd voter not found in the specification.");
  if (targetEntry.serverId === input.replacementServerId)
    throw new Error("The replacement server must differ from the old one.");
  if (
    oldDesired.consensus.some(
      (entry) => entry.serverId === input.replacementServerId,
    )
  )
    throw new Error("This server is already an etcd voter of the cluster.");
  if (oldDesired.placement.length !== 3 && oldDesired.placement.length !== 4)
    throw new Error("Invalid PostgreSQL placement.");
  const finalDesired = postgresClusterDesired.parse({
    ...oldDesired,
    consensus: oldDesired.consensus.map((entry) =>
      entry.name === input.memberName
        ? { ...entry, serverId: input.replacementServerId }
        : entry,
    ),
  });
  await assertFinalPreflight(db, cluster, finalDesired);
  const initialContext = await loadClusterContext(db, cluster.id);
  if (!initialContext)
    throw new Error("Cluster PostgreSQL/PKI context unavailable.");
  const observedBefore = await observeCluster(
    initialContext.nodes,
    initialContext.pki,
    initialContext.credentials,
  );
  const otherEntries = oldDesired.consensus.filter(
    (entry) => entry.name !== input.memberName,
  );
  const healthyOthers = otherEntries.every((entry) =>
    observedBefore.etcdHealthy.includes(entry.name),
  );
  if (!observedBefore.etcdQuorum || !healthyOthers)
    throw new Error(
      "Insufficient healthy etcd quorum: the other two voters must be healthy before replacement.",
    );
  if (observedBefore.leaders.length !== 1)
    throw new Error(
      "Ambiguous or unavailable PostgreSQL primary: etcd replacement refused.",
    );
  const apiServerId = otherEntries
    .map((entry) => entry.serverId)
    .find((serverId) => {
      const node = initialContext.nodes.find(
        (entry) => entry.serverId === serverId,
      );
      return node?.etcdName
        ? observedBefore.etcdHealthy.includes(node.etcdName)
        : false;
    });
  if (!apiServerId)
    throw new Error("No healthy etcd voter reachable for the membership API.");
  await ensureReplacementPki(
    db,
    cluster,
    finalDesired,
    input.replacementServerId,
    initialContext.pki,
  );
  const context = await loadClusterContext(db, cluster.id, {
    desired: finalDesired,
  });
  if (!context)
    throw new Error("Final PostgreSQL context unavailable after PKI.");
  const apiNode = context.nodes.find((node) => node.serverId === apiServerId);
  if (!apiNode)
    throw new Error("Healthy etcd node not found in the final context.");
  const oldAddress =
    context.servers.get(targetEntry.serverId)?.address ?? targetEntry.serverId;
  const newAddress =
    context.servers.get(input.replacementServerId)?.address ??
    input.replacementServerId;
  const oldPeerUrl = `https://${oldAddress}:${targetEntry.peerPort}`;
  const newPeerUrl = `https://${newAddress}:${targetEntry.peerPort}`;
  let members = await listEtcdMembers(apiNode, context.pki);
  const oldMember = members.find(
    (member) =>
      member.name === input.memberName || member.peerUrls.includes(oldPeerUrl),
  );
  if (oldMember) {
    members = await removeEtcdMember(apiNode, context.pki, oldMember.id);
    if (members.some((member) => member.id === oldMember.id))
      throw new Error("Old etcd voter still present after removal.");
  }
  if (members.length !== 2)
    throw new Error(
      `Inconsistent etcd removal: ${members.length} ${members.length > 1 ? "remaining voters" : "remaining voter"}.`,
    );
  let learner = highWaterMember(members, newPeerUrl);
  if (!learner) {
    const added = await addEtcdLearner(apiNode, context.pki, [newPeerUrl]);
    learner = added.member;
    members = added.members;
  }
  if (!learner.isLearner)
    throw new Error("The new etcd member was not added as a learner.");
  const files = buildClusterFiles(context, input.replacementServerId, {
    initialClusterState: "existing",
  });
  await stageAndApply(
    db,
    task,
    "pg",
    cluster.id,
    cluster.generation + 1,
    input.replacementServerId,
    input.memberName,
    files,
    fileMetadata(files),
    true,
  );
  const promoteDeadline = Date.now() + 120_000;
  let promoted = false;
  let lastPromoteError = "";
  while (Date.now() < promoteDeadline) {
    try {
      members = await promoteEtcdMember(apiNode, context.pki, learner.id);
      promoted = true;
      break;
    } catch (error) {
      lastPromoteError =
        error instanceof Error ? error.message : "promotion refused";
      await delay(1500);
    }
  }
  if (!promoted)
    throw new Error(
      `Unable to promote the etcd learner after synchronization (${lastPromoteError.slice(0, 160)}).`,
    );
  if (
    members.length !== 3 ||
    members.some((member) => member.isLearner) ||
    !members.some((member) => member.id === learner?.id)
  )
    throw new Error("Invalid final etcd membership after promotion.");
  await waitCluster(
    context,
    clusterHealthyPredicate(finalDesired, 3),
    120_000,
    "promoted etcd replacement",
  );
  const fresh = await observeCluster(
    context.nodes,
    context.pki,
    context.credentials,
  );
  const primaryName = fresh.leaders[0];
  const orderedPlacement = [...finalDesired.placement].sort((left, right) => {
    const leftPrimary = left.memberName === primaryName ? 1 : 0;
    const rightPrimary = right.memberName === primaryName ? 1 : 0;
    return leftPrimary - rightPrimary;
  });
  for (const placement of orderedPlacement) {
    const nodeFiles = buildClusterFiles(context, placement.serverId);
    await stageAndApply(
      db,
      task,
      "pg",
      cluster.id,
      cluster.generation + 1,
      placement.serverId,
      placement.memberName,
      nodeFiles,
      fileMetadata(nodeFiles),
      true,
    );
    await waitCluster(
      context,
      clusterHealthyPredicate(finalDesired, 3),
      120_000,
      `rolling etcd/PG configuration ${placement.memberName}`,
    );
  }
  await waitCluster(
    context,
    clusterHealthyPredicate(finalDesired, 3),
    90_000,
    "PostgreSQL cluster after etcd replacement",
  );
  const newVolumeName = clusterVolumeName(
    cluster.id,
    input.memberName,
    "etcd",
    "pg",
  );
  const finalHash = configurationHash(finalDesired);
  await db.$transaction(async (tx) => {
    await tx.cluster.update({
      where: { id: cluster.id },
      data: {
        desiredSpec: json(finalDesired),
        desiredSpecHash: finalHash,
        generation: cluster.generation + 1,
        updatedAt: new Date(),
      },
    });
    await tx.consensusMember.updateMany({
      where: { clusterId: cluster.id, configuredName: input.memberName },
      data: { serverId: input.replacementServerId },
    });
    await tx.portReservation.deleteMany({
      where: {
        instanceId: cluster.id,
        serverId: targetEntry.serverId,
        port: { in: [targetEntry.clientPort, targetEntry.peerPort] },
      },
    });
    for (const port of [targetEntry.clientPort, targetEntry.peerPort]) {
      const existing = await tx.portReservation.findFirst({
        where: {
          serverId: input.replacementServerId,
          protocol: "tcp",
          port,
        },
      });
      if (existing && existing.instanceId !== cluster.id)
        throw new Error(
          `Port ${port} is already reserved on the replacement server.`,
        );
      if (!existing)
        await tx.portReservation.create({
          data: {
            serverId: input.replacementServerId,
            protocol: "tcp",
            address: "0.0.0.0",
            port,
            instanceId: cluster.id,
            state: "reserved",
          },
        });
    }
    await tx.volume.upsert({
      where: {
        serverId_name: {
          serverId: input.replacementServerId,
          name: newVolumeName,
        },
      },
      create: {
        workspaceId: cluster.workspaceId,
        serverId: input.replacementServerId,
        name: newVolumeName,
        mountPath: "/etcd-data",
        dataPath: `/var/lib/docker/volumes/${newVolumeName}/_data`,
        lifecycle: "retain",
      },
      update: {
        mountPath: "/etcd-data",
        dataPath: `/var/lib/docker/volumes/${newVolumeName}/_data`,
        lifecycle: "retain",
      },
    });
    await tx.audit.create({
      data: {
        workspaceId: cluster.workspaceId,
        actorId: task.createdBy ?? "worker",
        action: "cluster.consensus_replaced",
        outcome: "success",
        requestId: task.id,
        targetId: cluster.id,
      },
    });
  });
  return {
    replaced: true,
    kind: "etcd",
    memberName: input.memberName,
    fromServerId: targetEntry.serverId,
    toServerId: input.replacementServerId,
    learnerPromoted: true,
    oldVolumeRetained: true,
    etcdMembers: 3,
    generation: cluster.generation + 1,
  };
}

async function waitRedisCluster(
  context: RedisContext,
  predicate: (observation: RedisObservation) => boolean,
  timeoutMs: number,
  label: string,
) {
  const deadline = Date.now() + timeoutMs;
  let last: RedisObservation | null = null;
  while (Date.now() < deadline) {
    last = await observeRedisCluster(
      context.nodes,
      context.pki,
      context.credentials,
      context.desired.masterSet,
      context.desired.failover.quorum,
    );
    if (predicate(last)) return last;
    await delay(1200);
  }
  throw new Error(
    `${label}: expected Redis state not observed (${JSON.stringify({
      leaders: last?.leaders,
      sentinelHealthy: last?.sentinelHealthy,
      sentinelAgreement: last?.sentinelAgreement,
      sentinelQuorum: last?.sentinelQuorum,
    }).slice(0, 220)}).`,
  );
}

function redisHealthyPredicate(desired: z.infer<typeof redisClusterDesired>) {
  return (observation: RedisObservation) =>
    observation.leaders.length === 1 &&
    observation.sentinelQuorum &&
    observation.sentinelHealthy.length === desired.consensus.length &&
    observation.sentinelAgreement >= desired.failover.quorum &&
    observation.members.length === desired.placement.length &&
    observation.members.every(
      (member) =>
        member.role === "primary" ||
        (member.role === "replica" && member.state === "streaming"),
    );
}

async function sentinelPeersConverged(
  context: RedisContext,
  credentials: RedisClusterCredentials,
) {
  const sentinels = context.nodes.filter(
    (node) => node.sentinelName && node.sentinelPort,
  );
  if (sentinels.length !== 3) return false;
  for (const sentinel of sentinels) {
    const expected = sentinels
      .filter((entry) => entry.serverId !== sentinel.serverId)
      .map((entry) => `${entry.ip}:${entry.sentinelPort}`)
      .sort();
    try {
      const peers = await sentinelPeers(
        sentinel,
        context.pki,
        credentials,
        context.desired.masterSet,
      );
      const actual = peers.map((peer) => `${peer.ip}:${peer.port}`).sort();
      if (!expected.every((address) => actual.includes(address))) return false;
    } catch {
      return false;
    }
  }
  return true;
}

async function replaceSentinel(
  db: Db,
  cluster: {
    id: string;
    workspaceId: string;
    name: string;
    generation: number;
    observedGeneration: number | null;
    pkiSecretId: string | null;
    credentialsSecretId: string | null;
    desiredSpec: unknown;
  },
  task: { id: string; createdBy: string | null },
  input: { memberName: string; replacementServerId: string },
) {
  const parsedDesired = redisClusterDesired.safeParse(cluster.desiredSpec);
  if (!parsedDesired.success)
    throw new Error("Redis specification unreadable.");
  const oldDesired = parsedDesired.data;
  const targetEntry = oldDesired.consensus.find(
    (entry) => entry.name === input.memberName,
  );
  if (!targetEntry)
    throw new Error("Target Sentinel not found in the specification.");
  if (targetEntry.serverId === input.replacementServerId)
    throw new Error("The replacement server must differ from the old one.");
  if (
    oldDesired.consensus.some(
      (entry) => entry.serverId === input.replacementServerId,
    )
  )
    throw new Error("This server is already a Sentinel voter of the cluster.");
  const finalDesired = redisClusterDesired.parse({
    ...oldDesired,
    consensus: oldDesired.consensus.map((entry) =>
      entry.name === input.memberName
        ? { ...entry, serverId: input.replacementServerId }
        : entry,
    ),
  });
  await assertFinalPreflight(db, cluster, finalDesired);
  const initialContext = await loadRedisContext(db, cluster.id);
  if (!initialContext)
    throw new Error("Cluster Redis/PKI context unavailable.");
  const observedBefore = await observeRedisCluster(
    initialContext.nodes,
    initialContext.pki,
    initialContext.credentials,
    oldDesired.masterSet,
    oldDesired.failover.quorum,
  );
  const otherEntries = oldDesired.consensus.filter(
    (entry) => entry.name !== input.memberName,
  );
  const healthyOthers = otherEntries.every((entry) =>
    observedBefore.sentinelHealthy.includes(entry.name),
  );
  if (
    !observedBefore.sentinelQuorum ||
    !healthyOthers ||
    observedBefore.sentinelAgreement < oldDesired.failover.quorum
  )
    throw new Error(
      "Insufficient healthy Sentinel quorum: the other two voters must be healthy.",
    );
  const dataHealthy =
    observedBefore.leaders.length === 1 &&
    observedBefore.members.length === oldDesired.placement.length &&
    observedBefore.members.every(
      (member) =>
        member.role === "primary" ||
        (member.role === "replica" && member.state === "streaming"),
    );
  if (!dataHealthy || !observedBefore.leaderName)
    throw new Error("Unhealthy Redis data: Sentinel replacement refused.");
  await ensureReplacementPki(
    db,
    cluster,
    finalDesired,
    input.replacementServerId,
    initialContext.pki,
  );
  const buildContext = await loadRedisContext(db, cluster.id, {
    desired: { ...finalDesired, initialPrimaryHint: observedBefore.leaderName },
  });
  if (!buildContext)
    throw new Error("Final Redis context unavailable after PKI.");
  const files = buildRedisClusterFiles(buildContext, input.replacementServerId);
  await stageAndApply(
    db,
    task,
    "redis",
    cluster.id,
    cluster.generation + 1,
    input.replacementServerId,
    input.memberName,
    files,
    redisFileMetadata(files),
    true,
  );
  const context = await loadRedisContext(db, cluster.id, {
    desired: finalDesired,
  });
  if (!context)
    throw new Error("Final Redis context unavailable after startup.");
  const deadline = Date.now() + 120_000;
  let converged = false;
  while (Date.now() < deadline) {
    const observed = await observeRedisCluster(
      context.nodes,
      context.pki,
      context.credentials,
      finalDesired.masterSet,
      finalDesired.failover.quorum,
    );
    if (
      redisHealthyPredicate(finalDesired)(observed) &&
      (await sentinelPeersConverged(context, context.credentials))
    ) {
      converged = true;
      break;
    }
    await delay(1500);
  }
  if (!converged)
    throw new Error(
      "The new Sentinel did not converge with the other two (peers/quorum).",
    );
  const oldServerStillData = finalDesired.placement.some(
    (entry) => entry.serverId === targetEntry.serverId,
  );
  if (oldServerStillData) {
    const oldFiles = buildRedisClusterFiles(context, targetEntry.serverId);
    await stageAndApply(
      db,
      task,
      "redis",
      cluster.id,
      cluster.generation + 1,
      targetEntry.serverId,
      input.memberName,
      oldFiles,
      redisFileMetadata(oldFiles),
      false,
    );
  }
  await waitRedisCluster(
    context,
    redisHealthyPredicate(finalDesired),
    90_000,
    "Redis cluster after Sentinel replacement",
  );
  const newVolumeName = clusterVolumeName(
    cluster.id,
    input.memberName,
    "sentinel",
    "redis",
  );
  const finalHash = configurationHash(finalDesired);
  await db.$transaction(async (tx) => {
    await tx.cluster.update({
      where: { id: cluster.id },
      data: {
        desiredSpec: json(finalDesired),
        desiredSpecHash: finalHash,
        generation: cluster.generation + 1,
        updatedAt: new Date(),
      },
    });
    await tx.consensusMember.updateMany({
      where: { clusterId: cluster.id, configuredName: input.memberName },
      data: { serverId: input.replacementServerId },
    });
    await tx.portReservation.deleteMany({
      where: {
        instanceId: cluster.id,
        serverId: targetEntry.serverId,
        port: targetEntry.sentinelPort,
      },
    });
    const existing = await tx.portReservation.findFirst({
      where: {
        serverId: input.replacementServerId,
        protocol: "tcp",
        port: targetEntry.sentinelPort,
      },
    });
    if (existing && existing.instanceId !== cluster.id)
      throw new Error(
        `Port ${targetEntry.sentinelPort} is already reserved on the replacement server.`,
      );
    if (!existing)
      await tx.portReservation.create({
        data: {
          serverId: input.replacementServerId,
          protocol: "tcp",
          address: "0.0.0.0",
          port: targetEntry.sentinelPort,
          instanceId: cluster.id,
          state: "reserved",
        },
      });
    await tx.volume.upsert({
      where: {
        serverId_name: {
          serverId: input.replacementServerId,
          name: newVolumeName,
        },
      },
      create: {
        workspaceId: cluster.workspaceId,
        serverId: input.replacementServerId,
        name: newVolumeName,
        mountPath: "/data",
        dataPath: `/var/lib/docker/volumes/${newVolumeName}/_data`,
        lifecycle: "retain",
      },
      update: {
        mountPath: "/data",
        dataPath: `/var/lib/docker/volumes/${newVolumeName}/_data`,
        lifecycle: "retain",
      },
    });
    await tx.audit.create({
      data: {
        workspaceId: cluster.workspaceId,
        actorId: task.createdBy ?? "worker",
        action: "cluster.sentinel_replaced",
        outcome: "success",
        requestId: task.id,
        targetId: cluster.id,
      },
    });
  });
  return {
    replaced: true,
    kind: "sentinel",
    memberName: input.memberName,
    fromServerId: targetEntry.serverId,
    toServerId: input.replacementServerId,
    peersVerified: true,
    oldSentinelRemoved: oldServerStillData,
    oldVolumeRetained: true,
    sentinelMembers: 3,
    generation: cluster.generation + 1,
  };
}

export async function processClusterReplaceConsensus(
  db: Db,
  task: {
    id: string;
    workspaceId: string;
    clusterId: string;
    createdBy: string | null;
    payload: unknown;
  },
) {
  const payload = z
    .strictObject({
      memberName: z.string().min(1).max(63),
      replacementServerId: z.uuid(),
      confirmation: z.string().min(1).max(100),
      reason: z.string().max(200).nullable().optional(),
    })
    .parse(task.payload ?? {});
  const cluster = await db.cluster.findUnique({
    where: { id: task.clusterId },
  });
  if (!cluster || cluster.workspaceId !== task.workspaceId)
    throw new Error("Cluster not found.");
  if (cluster.status === "retired")
    throw new Error("Cannot replace a voter in a removed cluster.");
  const maxAgeHours = Number(
    process.env.HA_DESTRUCTIVE_BACKUP_MAX_AGE_HOURS ?? "24",
  );
  const backupKind = cluster.engine === "redis" ? "redis_rdb" : "pg_full";
  const recent = await db.backupRun.findFirst({
    where: {
      workspaceId: task.workspaceId,
      clusterId: cluster.id,
      kind: backupKind,
      status: "verified",
      finishedAt: {
        gte: new Date(Date.now() - maxAgeHours * 3_600_000),
      },
    },
    select: { id: true },
  });
  if (!recent)
    throw new Error(
      "A recent verified backup is required before replacing a voter.",
    );
  const taskInput = { id: task.id, createdBy: task.createdBy };
  const targetInput = {
    memberName: payload.memberName,
    replacementServerId: payload.replacementServerId,
  };
  if (cluster.engine === "redis")
    return replaceSentinel(db, cluster, taskInput, targetInput);
  return replaceEtcdVoter(db, cluster, taskInput, targetInput);
}

export type { ClusterNode };
