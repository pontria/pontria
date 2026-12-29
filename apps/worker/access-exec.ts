import { createHash, randomUUID } from "node:crypto";
import { accessDraft, postgresClusterDesired } from "@ha-manager/contracts";
import { type database, resolveSecret } from "@ha-manager/db";
import {
  type SSHRequest,
  type SSHResult,
  sshRequest,
} from "@ha-manager/ssh-executor";
import { z } from "zod";
import {
  accessAddress,
  accessRevisionHash,
  loadAccess,
  type PoolUpstreamSnapshot,
  poolRevisionHash,
  selectExternalEndpoint,
  selectPoolEndpoint,
} from "../web/lib/access-shared";
import { generateClusterPki } from "../web/lib/cluster-crypto";
import { poolFiles, proxyFiles } from "./access-config";
import type {
  ClusterOperation,
  ClusterRunnerHooks,
  ClusterStep,
} from "./cluster-exec";
import { executeClusterSshRequest } from "./executor";

type Db = Awaited<ReturnType<typeof database>>;
type ProxyRequest = Extract<SSHRequest, { kind: "accessProxy" | "accessPool" }>;
type Point = NonNullable<Awaited<ReturnType<typeof loadAccess>>>;
type Replica = Point["replicas"][number];
type ProxyEngine = "haproxy" | "pgbouncer";

function engineFor(spec: z.infer<typeof accessDraft>): ProxyEngine {
  return spec.kind === "pgbouncer" ? "pgbouncer" : "haproxy";
}

function requestFor(
  replica: Pick<
    Replica,
    "accessPointId" | "serverId" | "address" | "healthPort"
  >,
  engine: ProxyEngine,
  effect: ProxyRequest["effect"],
  operationId: string,
  actionId: string,
  revision: number,
  hash: string,
): ProxyRequest {
  const base = {
    effect,
    operationId,
    actionId,
    deadline: new Date(Date.now() + 87_000).toISOString(),
    requestId: randomUUID(),
    serverId: replica.serverId,
    accessId: replica.accessPointId,
    expectedRevision: revision,
    configurationHash: hash,
    address: replica.address,
    healthPort: replica.healthPort,
  };
  return engine === "pgbouncer"
    ? { ...base, kind: "accessPool" }
    : { ...base, kind: "accessProxy" };
}

async function probeProxy(
  db: Db,
  replica: Replica,
  engine: ProxyEngine,
  operationId: string = randomUUID(),
) {
  const actionId = randomUUID();
  const observed = await executeClusterSshRequest(
    db,
    replica.serverId,
    requestFor(
      replica,
      engine,
      "probe",
      operationId,
      actionId,
      replica.generation,
      accessRevisionHash(null, replica.generation),
    ),
  );
  const healthy = observed.state === "confirmed";
  await db.accessReplica.updateMany({
    where: { id: replica.id, generation: replica.generation, status: "ready" },
    data: { checkedAt: new Date(), health: healthy ? "healthy" : "unhealthy" },
  });
  return healthy;
}

function poolSnapshotFor(
  point: Point,
  spec: Extract<z.infer<typeof accessDraft>, { kind: "pgbouncer" }>,
): PoolUpstreamSnapshot | null {
  if (spec.upstream.kind === "external")
    return {
      kind: "external",
      host: spec.upstream.host,
      port: spec.upstream.port,
    };
  if (point.upstream?.kind !== "haproxy") return null;
  const replicas = point.upstream.replicas
    .filter(
      (replica) =>
        replica.status === "ready" &&
        typeof replica.poolPort === "number" &&
        replica.poolPort > 0,
    )
    .map((replica) => ({
      serverId: replica.serverId,
      address: replica.address,
      poolPort: replica.poolPort as number,
    }))
    .sort((left, right) => left.serverId.localeCompare(right.serverId));
  if (!replicas.length) return null;
  return {
    kind: "access",
    accessPointId: point.upstream.id,
    generation: point.upstream.generation,
    replicas,
  };
}

function selectedEndpoint(snapshot: PoolUpstreamSnapshot, serverId: string) {
  return snapshot.kind === "access"
    ? selectPoolEndpoint(serverId, snapshot)
    : selectExternalEndpoint(snapshot);
}

function poolConfigHash(
  point: Point,
  replica: Pick<Replica, "serverId">,
  spec: Extract<z.infer<typeof accessDraft>, { kind: "pgbouncer" }>,
) {
  const snapshot = poolSnapshotFor(point, spec);
  const selected = snapshot && selectedEndpoint(snapshot, replica.serverId);
  if (!snapshot || !selected) throw new Error("Pool upstream unavailable");
  const desired = postgresClusterDesired.parse(point.cluster.desiredSpec);
  return poolRevisionHash({
    settings: spec.settings,
    clusterGeneration: point.cluster.generation,
    upstream: snapshot,
    selected,
    databases: desired.databases,
  });
}

async function filesFor(
  db: Db,
  point: Point,
  replica: Replica,
  actionId: string,
) {
  const spec = accessDraft.parse(point.spec);
  const desired = postgresClusterDesired.parse(point.cluster.desiredSpec);
  if (spec.kind !== "haproxy" || !point.cluster.pkiSecretId)
    throw new Error("Proxy source unavailable");
  const hosts = await db.server.findMany({
    where: {
      workspaceId: point.workspaceId,
      id: { in: desired.placement.map((node) => node.serverId) },
    },
    include: { sshConnection: { select: { address: true } } },
  });
  const backends = desired.placement.map((node) => {
    const address = hosts.find((host) => host.id === node.serverId)
      ?.sshConnection?.address;
    if (!address || !accessAddress(address)) throw new Error("Invalid backend");
    return {
      address,
      identity: node.memberName,
      pgPort: node.pgPort,
      patroniPort: node.patroniPort,
    };
  });
  let secretId = replica.tlsSecretId;
  if (!secretId) {
    const bundle = generateClusterPki(point.workspaceId, point.name, [
      {
        serverId: replica.serverId,
        hostnames: [replica.address],
        addresses: [],
      },
    ]);
    await db.$transaction(async (tx) => {
      await tx.secret.create({ data: bundle.secret });
      await tx.accessReplica.update({
        where: { id: replica.id, tlsSecretId: null },
        data: { tlsSecretId: bundle.secret.id },
      });
    });
    secretId = bundle.secret.id;
  }
  const upstream = await resolveSecret(
    point.workspaceId,
    point.cluster.pkiSecretId,
  );
  const frontend = await resolveSecret(point.workspaceId, secretId);
  try {
    if (!upstream || !frontend) throw new Error("TLS material unavailable");
    const pki = z
      .object({
        caCert: z.string(),
        nodes: z.record(
          z.string(),
          z.object({ key: z.string(), cert: z.string() }),
        ),
      })
      .parse(JSON.parse(frontend.toString("utf8")));
    const certificate = pki.nodes[replica.serverId];
    if (!certificate) throw new Error("Proxy TLS identity unavailable");
    const { caCert } = z
      .object({ caCert: z.string() })
      .parse(JSON.parse(upstream.toString("utf8")));
    return proxyFiles({
      address: replica.address,
      actionId,
      target: spec.target,
      settings: spec.settings,
      backends,
      clusterCa: caCert,
      frontendPem: `${certificate.cert}\n${certificate.key}`,
    });
  } finally {
    upstream?.fill(0);
    frontend?.fill(0);
  }
}

async function poolFilesFor(
  db: Db,
  point: Point,
  replica: Replica,
  actionId: string,
) {
  const spec = accessDraft.parse(point.spec);
  if (
    spec.kind !== "pgbouncer" ||
    !point.cluster.pkiSecretId ||
    !point.cluster.credentialsSecretId
  )
    throw new Error("Pool source unavailable");
  const snapshot = poolSnapshotFor(point, spec);
  const selected = snapshot && selectedEndpoint(snapshot, replica.serverId);
  if (!snapshot || !selected) throw new Error("Pool upstream unavailable");
  let secretId = replica.tlsSecretId;
  if (!secretId) {
    const bundle = generateClusterPki(point.workspaceId, point.name, [
      {
        serverId: replica.serverId,
        hostnames: [replica.address],
        addresses: [],
      },
    ]);
    await db.$transaction(async (tx) => {
      await tx.secret.create({ data: bundle.secret });
      await tx.accessReplica.update({
        where: { id: replica.id, tlsSecretId: null },
        data: { tlsSecretId: bundle.secret.id },
      });
    });
    secretId = bundle.secret.id;
  }
  const clusterPki = await resolveSecret(
    point.workspaceId,
    point.cluster.pkiSecretId,
  );
  const clusterCredentials = await resolveSecret(
    point.workspaceId,
    point.cluster.credentialsSecretId,
  );
  const frontend = await resolveSecret(point.workspaceId, secretId);
  try {
    if (!clusterPki || !clusterCredentials || !frontend)
      throw new Error("Pool TLS material unavailable");
    const pki = z
      .object({ caCert: z.string() })
      .parse(JSON.parse(clusterPki.toString("utf8")));
    const credentials = z
      .object({
        databases: z.array(
          z.object({
            name: z.string(),
            ownerRole: z.string(),
            password: z.string(),
            scram: z.string().optional(),
          }),
        ),
        health: z.object({
          database: z.string(),
          role: z.string(),
          password: z.string(),
          scram: z.string().optional(),
        }),
      })
      .parse(JSON.parse(clusterCredentials.toString("utf8")));
    const identity = z
      .object({
        caCert: z.string(),
        nodes: z.record(
          z.string(),
          z.object({ key: z.string(), cert: z.string() }),
        ),
      })
      .parse(JSON.parse(frontend.toString("utf8")));
    const certificate = identity.nodes[replica.serverId];
    if (!certificate) throw new Error("Pool TLS identity unavailable");
    return poolFiles({
      address: replica.address,
      actionId,
      settings: spec.settings,
      databases: credentials.databases,
      health: credentials.health,
      upstream: { host: selected.host, port: selected.port },
      clusterCa: pki.caCert,
      frontendCa: identity.caCert,
      frontendCert: certificate.cert,
      frontendKey: certificate.key,
    });
  } finally {
    clusterPki?.fill(0);
    clusterCredentials?.fill(0);
    frontend?.fill(0);
  }
}

async function finishAccessStep(
  db: Db,
  point: Point,
  operation: ClusterOperation,
  step: ClusterStep,
  replica: Replica | undefined,
  actionId: string | null,
) {
  return db.$transaction(async (tx) => {
    const now = new Date();
    const owner = await tx.operation.findUnique({
      where: { id: operation.id },
      select: { fencingToken: true, leaseUntil: true },
    });
    if (
      owner?.fencingToken !== operation.fencingToken ||
      !owner.leaseUntil ||
      owner.leaseUntil < now
    )
      return "stop" as const;
    if (replica && step.action === "configureAccessReplica") {
      const spec = accessDraft.parse(point.spec);
      if (spec.kind !== "haproxy" && spec.kind !== "pgbouncer")
        throw new Error("Unexpected proxy type");
      const configHash =
        spec.kind === "haproxy"
          ? accessRevisionHash(spec.settings, point.cluster.generation)
          : poolConfigHash(point, replica, spec);
      await tx.accessReplica.update({
        where: { id: replica.id },
        data: {
          status: "ready",
          health: "healthy",
          checkedAt: now,
          generation: { increment: 1 },
          configRevision: point.generation,
          configHash,
        },
      });
    }
    if (replica && step.action === "drainAccessReplica") {
      await tx.accessReplica.delete({ where: { id: replica.id } });
      await tx.portReservation.deleteMany({
        where: { instanceId: point.id, serverId: replica.serverId },
      });
      if (replica.tlsSecretId)
        await tx.secret.delete({ where: { id: replica.tlsSecretId } });
    }
    if (step.action === "publishAccessTopology") {
      const retired = operation.kind === "access.retire";
      await tx.accessPoint.update({
        where: { id: point.id, generation: point.generation },
        data: {
          lifecycle: retired ? "retired" : "ready",
          spec: accessDraft.parse(point.spec),
        },
      });
      await tx.exposure.updateMany({
        where: {
          accessPointId: point.id,
          ...(retired ? {} : { kind: "private" }),
        },
        data: {
          status: retired ? "retired" : "ready",
          generation: { increment: 1 },
          verifiedAt:
            retired || (point.kind !== "haproxy" && point.kind !== "pgbouncer")
              ? null
              : now,
        },
      });
    }
    if (actionId)
      await tx.remoteAction.update({
        where: { id: actionId },
        data: { state: "confirmed", finishedAt: now, evidenceRef: actionId },
      });
    await tx.operationStep.update({
      where: { id: step.id },
      data: { state: "succeeded", finishedAt: now },
    });
    await tx.event.create({
      data: {
        workspaceId: point.workspaceId,
        operationId: operation.id,
        type: "step.succeeded",
        payload: { step: step.stableKey, action: step.action },
      },
    });
    return "continue" as const;
  });
}

export async function executeAccessStep(
  db: Db,
  operation: ClusterOperation,
  step: ClusterStep,
  hooks: ClusterRunnerHooks,
  recovering = false,
) {
  const stored =
    operation.resourceId &&
    (await loadAccess(db, operation.workspaceId, operation.resourceId));
  if (!stored || stored.generation !== operation.resourceGeneration)
    return hooks.failStep(
      step,
      "E_STALE_PLAN",
      "Access point missing or changed.",
    );
  const artifact = await db.configArtifact.findFirst({
    where: {
      operationId: operation.id,
      serviceId: stored.id,
      workspaceId: operation.workspaceId,
    },
  });
  const context = z
    .object({ clusterGeneration: z.int(), spec: accessDraft })
    .safeParse(JSON.parse(artifact?.content ?? "null"));
  if (
    !context.success ||
    context.data.clusterGeneration !== stored.cluster.generation
  )
    return hooks.failStep(
      step,
      "E_STALE_PLAN",
      "The upstream cluster changed.",
    );
  const point = { ...stored, spec: context.data.spec };
  const engine = engineFor(point.spec);
  if (step.action === "publishAccessTopology")
    return finishAccessStep(db, point, operation, step, undefined, null);
  if (step.action === "confirmManualLb") {
    const exposures = await db.exposure.findMany({
      where: {
        accessPointId: point.id,
        kind: { in: ["tcp_lb", "dns_lb", "vip"] },
        status: { not: "retired" },
      },
      include: { loadBalancer: true },
    });
    const unconfirmed = exposures.filter(
      (exposure) =>
        exposure.loadBalancer &&
        exposure.loadBalancer.manualConfirmedOperationId !== operation.id,
    );
    if (unconfirmed.length > 0) {
      const now = new Date();
      await db.$transaction(async (tx) => {
        await tx.operation.update({
          where: {
            id: operation.id,
            fencingToken: operation.fencingToken,
          },
          data: {
            state: "waiting_operator",
            errorCode: "E_CONFLICT",
            errorMessage:
              "Existing TCP load balancer: remove the old backends, confirm removal in the exposure, then resume the operation.",
            ownerLease: null,
            leaseUntil: null,
            updatedAt: now,
          },
        });
        await tx.event.create({
          data: {
            workspaceId: operation.workspaceId,
            operationId: operation.id,
            type: "operation.waiting_operator",
            payload: JSON.parse(
              JSON.stringify({
                step: step.stableKey,
                exposures: unconfirmed.map((exposure) => exposure.id),
              }),
            ),
          },
        });
      });
      return "stop" as const;
    }
    return finishAccessStep(db, point, operation, step, undefined, null);
  }
  const serverId = step.stableKey.split(":")[1];
  const replica = point.replicas.find((entry) => entry.serverId === serverId);
  if (!serverId || !replica)
    return hooks.failStep(step, "E_NOT_FOUND", "Access replica not found.");
  if (step.action === "verifyAccessReplica") {
    if (
      replica.status !== "ready" ||
      !(await probeProxy(db, replica, engine, operation.id))
    )
      return hooks.failStep(
        step,
        "E_UNAVAILABLE",
        "The proxy has no eligible upstream.",
      );
    return finishAccessStep(db, point, operation, step, replica, null);
  }
  const action =
    step.action === "configureAccessReplica"
      ? "apply"
      : step.action === "drainAccessReplica"
        ? "drain"
        : null;
  if (!action)
    return hooks.failStep(step, "E_INVALID_REQUEST", "Invalid access step.");

  const actionId = step.remoteActionId ?? randomUUID();
  const request = requestFor(
    replica,
    engine,
    action,
    operation.id,
    actionId,
    point.generation,
    step.specHash,
  );
  if (!(await hooks.renewLease())) return "stop" as const;
  let verifiedPending = false;
  if (recovering && step.remoteActionId) {
    const observed = await executeClusterSshRequest(db, replica.serverId, {
      ...request,
      effect: action === "apply" ? "inspectApply" : "inspectDrain",
    });
    if (observed.state === "confirmed")
      return finishAccessStep(db, point, operation, step, replica, actionId);
    verifiedPending =
      observed.state === "failed" &&
      observed.details?.reason === "verified_pending";
    if (
      !verifiedPending &&
      (observed.state !== "failed" || observed.details?.reason !== "absent")
    ) {
      const retry = operation.attempt < 4;
      await db.operation.update({
        where: { id: operation.id, fencingToken: operation.fencingToken },
        data: {
          state: retry ? "blocked" : "waiting_operator",
          ownerLease: null,
          leaseUntil: retry ? new Date(Date.now() + 15_000) : null,
          errorCode: "E_REMOTE_UNKNOWN",
          errorMessage:
            "The proxy effect remains uncertain. Check the host before requesting another inspection.",
        },
      });
      return "stop" as const;
    }
  }
  if (action === "drain") {
    const activeExposures = await db.exposure.findMany({
      where: {
        accessPointId: point.id,
        kind: { not: "private" },
        status: { not: "retired" },
      },
      include: { loadBalancer: true },
    });
    const manualLbKinds = new Set(["tcp_lb", "dns_lb", "vip"]);
    const unresolved = activeExposures.some(
      (exposure) =>
        !manualLbKinds.has(exposure.kind) ||
        !exposure.loadBalancer ||
        exposure.loadBalancer.manualConfirmedOperationId !== operation.id,
    );
    if (point.dependents.length || unresolved)
      return hooks.failStep(
        step,
        "E_CONFLICT",
        "Active dependencies use the access point.",
      );
    const remaining = new Set(
      operation.steps
        .filter((item) => item.action === "verifyAccessReplica")
        .map((item) => item.stableKey.split(":")[1]),
    );
    for (const candidate of point.replicas.filter((item) =>
      remaining.has(item.serverId),
    )) {
      if (!(await probeProxy(db, candidate, engine, operation.id)))
        return hooks.failStep(
          step,
          "E_UNAVAILABLE",
          "Removal requires destination proxies to be usable.",
        );
    }
  }
  await db.$transaction(async (tx) => {
    if (!step.remoteActionId)
      await tx.remoteAction.create({
        data: {
          id: actionId,
          workspaceId: point.workspaceId,
          operationId: operation.id,
          serverId,
          stepId: step.id,
          actionKind: step.action,
          generation: point.generation,
          fencingToken: operation.fencingToken,
          specHash: step.specHash,
          state: "running",
        },
      });
    await tx.operationStep.update({
      where: { id: step.id },
      data: {
        state: "running",
        remoteActionId: actionId,
        attempt: { increment: 1 },
        startedAt: new Date(),
      },
    });
  });
  let result: SSHResult;
  if (action === "apply" && !verifiedPending) {
    const reservedPorts =
      point.spec.kind === "haproxy" && point.spec.settings.poolPort
        ? [replica.port, replica.healthPort, point.spec.settings.poolPort]
        : [replica.port, replica.healthPort];
    const reservations = await db.portReservation.count({
      where: {
        instanceId: point.id,
        serverId,
        protocol: "tcp",
        port: { in: reservedPorts },
        state: "reserved",
      },
    });
    if (reservations !== reservedPorts.length)
      return hooks.failStep(
        step,
        "E_PORT_CONFLICT",
        "Incomplete proxy reservations.",
      );
    try {
      const files =
        point.spec.kind === "pgbouncer"
          ? await poolFilesFor(db, point, replica, actionId)
          : await filesFor(db, point, replica, actionId);
      const staged = sshRequest.parse({
        kind: "stageAccessFiles",
        artifactId: actionId,
        accessId: point.id,
        operationId: request.operationId,
        actionId,
        expectedRevision: request.expectedRevision,
        configurationHash: request.configurationHash,
        deadline: request.deadline,
        requestId: request.requestId,
        serverId: request.serverId,
        files: Object.entries(files).map(([path, content]) => ({
          path,
          mode: "0600",
          sha256: createHash("sha256").update(content).digest("hex"),
        })),
      });
      if (staged.kind !== "stageAccessFiles")
        throw new Error("Invalid access staging request");
      result = await executeClusterSshRequest(db, replica.serverId, staged, {
        files,
      });
      if (result.state !== "confirmed")
        return hooks.failStep(
          step,
          result.code,
          "Failed to transfer the access service configuration.",
        );
    } catch {
      return hooks.failStep(
        step,
        "E_TLS",
        "Unable to prepare the access service TLS configuration.",
      );
    }
  }
  if (!(await hooks.renewLease())) return "stop" as const;
  result = await executeClusterSshRequest(db, replica.serverId, {
    ...request,
    deadline: new Date(Date.now() + 87_000).toISOString(),
  });
  if (result.state === "confirmed")
    return finishAccessStep(db, point, operation, step, replica, actionId);
  if (result.state === "unknown") {
    await db.$transaction(async (tx) => {
      await tx.operationStep.update({
        where: { id: step.id },
        data: { state: "unknown" },
      });
      await tx.remoteAction.update({
        where: { id: actionId },
        data: { state: "unknown" },
      });
      await tx.operation.update({
        where: { id: operation.id, fencingToken: operation.fencingToken },
        data: {
          state: "blocked",
          errorCode: "E_REMOTE_UNKNOWN",
          errorMessage: "The proxy effect must be confirmed on the host.",
          ownerLease: null,
          leaseUntil: new Date(Date.now() + 3_000),
        },
      });
    });
    return "stop" as const;
  }
  await db.remoteAction.update({
    where: { id: actionId },
    data: { state: "failed", finishedAt: new Date() },
  });
  const message =
    result.details?.reason === "previous_revision_restored"
      ? "The new configuration failed. The previous revision was restored."
      : result.details?.reason === "native_validation"
        ? engine === "pgbouncer"
          ? "Native PgBouncer validation rejected the configuration or the image is unavailable."
          : "Native HAProxy validation rejected the configuration or the image is unavailable."
        : "Remote verification of the access service failed.";
  return hooks.failStep(step, result.code, message);
}

export async function observeAccess(db: Db) {
  const replicas = await db.accessReplica.findMany({
    where: {
      status: "ready",
      accessPoint: { lifecycle: { in: ["ready", "updating", "degraded"] } },
    },
    include: {
      server: { select: { name: true, failureDomain: true } },
      accessPoint: { select: { kind: true } },
    },
    orderBy: { checkedAt: "asc" },
    take: 4,
  });
  await Promise.all(
    replicas.map((replica) =>
      probeProxy(
        db,
        replica,
        replica.accessPoint.kind === "pgbouncer" ? "pgbouncer" : "haproxy",
      ),
    ),
  );
}
