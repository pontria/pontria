import { createHash, randomUUID } from "node:crypto";
import {
  formatPgParameterValue,
  pgDcsTunables,
  pgParameterTunables,
  pgTuningSchema,
  postgresClusterDesired,
} from "@ha-manager/contracts";
import {
  type BackupS3Config,
  type database,
  Prisma,
  resolveBackupStorage,
  resolveSecret,
} from "@ha-manager/db";
import { etcdImage, patroniImage } from "@ha-manager/ssh-executor";
import { z } from "zod";
import { buildDatabaseProvisioningSql } from "../web/lib/pg-databases";
import { type ClusterSshRequest, executeClusterSshRequest } from "./executor";
import {
  type ClusterCredentials,
  type ClusterNode,
  type ClusterObservation,
  type ClusterPki,
  observeCluster,
  patroniGetConfig,
  patroniPatchConfig,
  patroniReload,
  patroniRestart,
  patroniSwitchover,
} from "./patroni";

type Db = Awaited<ReturnType<typeof database>>;
type Operation = Awaited<ReturnType<typeof loadOperation>>;
type Step = Operation["steps"][number];
type Outcome = "continue" | "stop";

function loadOperation(db: Db, id: string) {
  return db.operation.findUniqueOrThrow({
    where: { id },
    include: { steps: { orderBy: { sequence: "asc" } } },
  });
}

function json<T>(value: T) {
  return JSON.parse(JSON.stringify(value));
}

export type ClusterRunnerHooks = {
  renewLease: () => Promise<boolean>;
  failStep: (
    step: Step,
    code: string,
    message: string,
    state?: "failed" | "blocked" | "waiting_connection",
  ) => Promise<Outcome>;
};

function project(clusterId: string) {
  return `ha-pg-${clusterId.replaceAll("-", "").slice(0, 12)}`;
}

function volumeName(clusterId: string, name: string, role: "pgdata" | "etcd") {
  return `${project(clusterId)}-${name}-${role}`;
}

function quote(value: string) {
  return JSON.stringify(value);
}

function eventRow(
  operation: { workspaceId: string; id: string },
  type: string,
  payload: Record<string, unknown>,
) {
  return {
    workspaceId: operation.workspaceId,
    operationId: operation.id,
    type,
    payload: json(payload),
  };
}

export type ClusterContext = {
  id: string;
  workspaceId: string;
  desired: z.infer<typeof postgresClusterDesired>;
  pki: ClusterPki;
  credentials: ClusterCredentials;
  nodes: ClusterNode[];
  servers: Map<string, { address: string }>;
  backupStorage: BackupS3Config | null;
  backupStorageError: string | null;
};

export function clusterHasSharedHosts(
  context: Pick<ClusterContext, "nodes" | "servers">,
) {
  const addresses = context.nodes.map(
    (node) => context.servers.get(node.serverId)?.address ?? node.serverId,
  );
  return new Set(addresses).size < addresses.length;
}

export function clusterNodeLabel(
  context: Pick<ClusterContext, "nodes">,
  serverId: string,
) {
  const node = context.nodes.find((entry) => entry.serverId === serverId);
  return (
    node?.memberName ??
    node?.etcdName ??
    `node-${serverId.replaceAll("-", "").slice(0, 8)}`
  );
}

export async function loadClusterContext(
  db: Db,
  clusterId: string,
  options?: { desired?: z.infer<typeof postgresClusterDesired> },
): Promise<ClusterContext | null> {
  const cluster = await db.cluster.findUnique({
    where: { id: clusterId },
    include: { members: true, consensus: true },
  });
  if (!cluster?.pkiSecretId || !cluster.credentialsSecretId) return null;
  const desired = options?.desired
    ? { success: true as const, data: options.desired }
    : postgresClusterDesired.safeParse(cluster.desiredSpec);
  if (!desired.success) return null;
  const pkiBuffer = await resolveSecret(
    cluster.workspaceId,
    cluster.pkiSecretId,
  );
  const credentialsBuffer = await resolveSecret(
    cluster.workspaceId,
    cluster.credentialsSecretId,
  );
  if (!pkiBuffer || !credentialsBuffer) return null;
  const storage = await resolveBackupStorage(db, cluster.workspaceId);
  try {
    const pki = JSON.parse(pkiBuffer.toString("utf8")) as ClusterPki;
    const credentials = JSON.parse(
      credentialsBuffer.toString("utf8"),
    ) as ClusterCredentials;
    const serverIds = new Set([
      ...desired.data.placement.map((member) => member.serverId),
      ...desired.data.consensus.map((member) => member.serverId),
    ]);
    const servers = await db.server.findMany({
      where: { workspaceId: cluster.workspaceId, id: { in: [...serverIds] } },
      include: { sshConnection: true },
    });
    const identifiers = new Map(
      servers.map((server) => [
        server.id,
        server.sshConnection?.address ?? server.id,
      ]),
    );
    const nodes: ClusterNode[] = [];
    for (const serverId of serverIds) {
      const placement = desired.data.placement.find(
        (member) => member.serverId === serverId,
      );
      const consensus = desired.data.consensus.find(
        (member) => member.serverId === serverId,
      );
      nodes.push({
        serverId,
        address: identifiers.get(serverId) ?? serverId,
        memberName: placement?.memberName ?? null,
        patroniPort: placement?.patroniPort ?? null,
        etcdName: consensus?.name ?? null,
        etcdClientPort: consensus?.clientPort ?? null,
      });
    }
    return {
      id: cluster.id,
      workspaceId: cluster.workspaceId,
      desired: desired.data,
      pki,
      credentials,
      nodes,
      servers: new Map(
        [...identifiers.entries()].map(([id, address]) => [id, { address }]),
      ),
      backupStorage: storage.config,
      backupStorageError: storage.error,
    };
  } finally {
    pkiBuffer.fill(0);
    credentialsBuffer.fill(0);
  }
}

export function buildClusterFiles(
  context: ClusterContext,
  serverId: string,
  options?: { initialClusterState?: "new" | "existing" },
): Record<string, string> {
  const address = context.servers.get(serverId)?.address ?? serverId;
  const placement = context.desired.placement.find(
    (member) => member.serverId === serverId,
  );
  const consensus = context.desired.consensus.find(
    (member) => member.serverId === serverId,
  );
  const nodePki = context.pki.nodes[serverId];
  if (!nodePki) throw new Error("Missing node certificate");
  const projectName = project(context.id);
  const nodeName =
    placement?.memberName ??
    consensus?.name ??
    clusterNodeLabel(context, serverId);
  const composeProject = clusterHasSharedHosts(context)
    ? `${projectName}-${nodeName}`
    : projectName;
  const services: string[] = [];
  const volumeLines: string[] = [];
  if (consensus) {
    const initialCluster = context.desired.consensus
      .map((member) => {
        const alias =
          context.servers.get(member.serverId)?.address ?? member.serverId;
        return `${member.name}=https://${alias}:${member.peerPort}`;
      })
      .join(",");
    const dataVolume = volumeName(context.id, consensus.name, "etcd");
    services.push(`  etcd:
    image: ${quote(etcdImage)}
    container_name: ${quote(`${composeProject}-etcd`)}
    user: "0:0"
    restart: unless-stopped
    network_mode: host
    command:
      - /usr/local/bin/etcd
      - "--name=${consensus.name}"
      - "--data-dir=/etcd-data"
      - "--listen-client-urls=https://0.0.0.0:${consensus.clientPort}"
      - "--advertise-client-urls=https://${address}:${consensus.clientPort}"
      - "--listen-peer-urls=https://0.0.0.0:${consensus.peerPort}"
      - "--initial-advertise-peer-urls=https://${address}:${consensus.peerPort}"
      - "--initial-cluster=${initialCluster}"
      - "--initial-cluster-token=ha-token-${projectName}"
      - "--initial-cluster-state=${options?.initialClusterState ?? "new"}"
      - "--cert-file=/pki/node.crt"
      - "--key-file=/pki/node.key"
      - "--trusted-ca-file=/pki/ca.crt"
      - "--client-cert-auth=true"
      - "--peer-cert-file=/pki/node.crt"
      - "--peer-key-file=/pki/node.key"
      - "--peer-trusted-ca-file=/pki/ca.crt"
      - "--peer-client-cert-auth=true"
      - "--auto-compaction-retention=1"
    volumes:
      - "etcd-data:/etcd-data"
      - "./pki:/pki:ro"
`);
    volumeLines.push(`  etcd-data:
    name: ${quote(dataVolume)}`);
  }
  if (placement) {
    const dataVolume = volumeName(context.id, placement.memberName, "pgdata");
    services.push(`  patroni:
    image: ${quote(patroniImage)}
    container_name: ${quote(`${composeProject}-patroni`)}
    restart: unless-stopped
    network_mode: host
    command: ["/bin/bash", "-lc", "set -e; mkdir -p /var/lib/postgresql/data /var/lib/pgbackrest /run/ha/pki /run/ha/config; cp -a /ha/config/. /run/ha/config/; cp -a /ha/pki/. /run/ha/pki/; chown -R postgres:postgres /run/ha /var/lib/postgresql /var/lib/pgbackrest; chmod 700 /var/lib/postgresql/data; chmod 600 /run/ha/pki/node.key /run/ha/config/patroni.yml /run/ha/config/pgbackrest.conf /run/ha/config/pgbackrest-keys.json; chmod 700 /run/ha/config/local-backup.sh; (gosu postgres bash /run/ha/config/local-backup.sh >/var/lib/pgbackrest/local-backup.log 2>&1 &) ; exec gosu postgres patroni /run/ha/config/patroni.yml"]
    volumes:
      - "./configs:/ha/config:ro"
      - "./pki:/ha/pki:ro"
      - "pgdata:/var/lib/postgresql/data"
      - "pgbackrest:/var/lib/pgbackrest"
`);
    volumeLines.push(`  pgdata:
    name: ${quote(dataVolume)}`);
    volumeLines.push(`  pgbackrest:
    name: ${quote(`${projectName}-${placement.memberName}-pgbackrest`)}`);
  }
  const compose = `services:
${services.join("")}volumes:
${volumeLines.join("\n")}
`;
  return {
    "compose.yml": compose,
    ...(placement
      ? {
          "configs/patroni.yml": buildPatroniConfig(
            context,
            placement,
            address,
          ),
          "configs/pgbackrest.conf": buildPgBackRestConfig(
            context,
            placement.pgPort,
          ),
          "configs/pgbackrest-keys.json": buildBackupKeysFile(context),
          "configs/local-backup.sh": buildLocalBackupScript(
            context,
            placement.pgPort,
          ),
          ...(context.backupStorage?.caCert
            ? { "configs/s3-ca.crt": context.backupStorage.caCert }
            : {}),
        }
      : {}),
    "pki/ca.crt": context.pki.caCert,
    "pki/node.crt": nodePki.cert,
    "pki/node.key": nodePki.key,
  };
}

export function effectiveBackupCipherPass(
  context: Pick<ClusterContext, "id" | "credentials">,
) {
  return (
    context.credentials.backupCipherPass ||
    createHash("sha256")
      .update(
        `ha-manager-pgbackrest:${context.id}:${context.credentials.superuserPassword}`,
      )
      .digest("base64url")
  );
}

export function backupRepoPath(
  clusterId: string,
  keyId: string,
  usesS3: boolean,
) {
  if (!/^(legacy|key-[a-z0-9_-]{1,48})$/.test(keyId))
    throw new Error("Invalid backup key identifier.");
  if (usesS3)
    return keyId === "legacy"
      ? `/clusters/${clusterId}`
      : `/clusters/${clusterId}/keys/${keyId}`;
  return keyId === "legacy"
    ? "/var/lib/pgbackrest"
    : `/var/lib/pgbackrest/keys/${keyId}`;
}

export function backupRepoPathForContext(
  context: Pick<ClusterContext, "id" | "credentials" | "backupStorage">,
  keyId = context.credentials.backupKeyId ?? "legacy",
) {
  return backupRepoPath(context.id, keyId, Boolean(context.backupStorage));
}

export function buildBackupKeysFile(context: ClusterContext) {
  if (context.backupStorageError)
    throw new Error(
      `Invalid backup S3 configuration: ${context.backupStorageError}`,
    );
  const activeKeyId = context.credentials.backupKeyId ?? "legacy";
  const keys: Record<
    string,
    {
      keyId: string;
      cipherPass: string;
      repoPath: string;
      posixPath: string;
      s3Path: string;
      retiredAt?: string;
    }
  > = {};
  for (const entry of context.credentials.backupKeyHistory ?? []) {
    if (!/^(legacy|key-[a-z0-9_-]{1,48})$/.test(entry.keyId))
      throw new Error("Invalid historical backup key identifier.");
    const posixPath = backupRepoPath(context.id, entry.keyId, false);
    const s3Path = backupRepoPath(context.id, entry.keyId, true);
    keys[entry.keyId] = {
      keyId: entry.keyId,
      cipherPass: entry.cipherPass,
      repoPath: context.backupStorage ? s3Path : posixPath,
      posixPath,
      s3Path,
      retiredAt: entry.retiredAt,
    };
  }
  const posixPath = backupRepoPath(context.id, activeKeyId, false);
  const s3Path = backupRepoPath(context.id, activeKeyId, true);
  keys[activeKeyId] = {
    keyId: activeKeyId,
    cipherPass: effectiveBackupCipherPass(context),
    repoPath: context.backupStorage ? s3Path : posixPath,
    posixPath,
    s3Path,
  };
  return JSON.stringify({ schemaVersion: 1, keys });
}

export function buildPgBackRestConfig(context: ClusterContext, pgPort = 5432) {
  if (context.backupStorageError)
    throw new Error(
      `Invalid backup S3 configuration: ${context.backupStorageError}`,
    );
  const projectName = project(context.id);
  const s3 = context.backupStorage ?? null;
  const activeKeyId = context.credentials.backupKeyId ?? "legacy";
  const cipherPass = effectiveBackupCipherPass(context);
  const posixPath = backupRepoPath(context.id, activeKeyId, false);
  const s3Path = backupRepoPath(context.id, activeKeyId, true);
  const lines = [
    "[global]",
    "repo1-type=posix",
    "repo1-cipher-type=aes-256-cbc",
    `repo1-cipher-pass=${cipherPass}`,
    `repo1-path=${posixPath}`,
    "repo1-retention-full=2",
    ...(s3
      ? [
          "repo2-type=s3",
          "repo2-cipher-type=aes-256-cbc",
          `repo2-cipher-pass=${cipherPass}`,
          `repo2-s3-bucket=${s3.bucket}`,
          `repo2-s3-endpoint=${s3.endpoint}`,
          `repo2-storage-port=${s3.port}`,
          `repo2-s3-region=${s3.region}`,
          `repo2-s3-key=${s3.accessKey}`,
          `repo2-s3-key-secret=${s3.secretKey}`,
          "repo2-s3-uri-style=path",
          "repo2-storage-verify-tls=y",
          ...(s3.caCert
            ? ["repo2-storage-ca-file=/run/ha/config/s3-ca.crt"]
            : []),
          `repo2-path=${s3Path}`,
          "repo2-retention-full=2",
        ]
      : []),
    "start-fast=y",
    "log-level-console=info",
    "lock-path=/tmp/pgbackrest",
    "spool-path=/tmp/pgbackrest-spool",
  ];
  lines.push(
    `[${projectName}]`,
    "pg1-path=/var/lib/postgresql/data",
    `pg1-port=${pgPort}`,
    "pg1-socket-path=/var/run/postgresql",
    "",
  );
  return lines.join("\n");
}

export function buildLocalBackupScript(context: ClusterContext, pgPort = 5432) {
  const projectName = project(context.id);
  return `#!/bin/bash
set -u
umask 077
last_daily=""
last_interval_run=0
while true; do
  sleep 1
  interval=""
  if [ -f /var/lib/pgbackrest/local-backup.interval ]; then
    interval=$(tr -cd '0-9' < /var/lib/pgbackrest/local-backup.interval | head -c 6)
  fi
  if [ -n "$interval" ] && [ "$interval" -ge 5 ] 2>/dev/null; then
    now=$(date +%s)
    if [ $((now - last_interval_run)) -lt "$interval" ]; then
      continue
    fi
    last_interval_run="$now"
  else
    today=$(date -u +%F)
    if [ "$(date -u +%H:%M)" != "02:00" ] || [ "$last_daily" = "$today" ]; then
      continue
    fi
    last_daily="$today"
  fi
  role=$(/usr/lib/postgresql/18/bin/psql -h /var/run/postgresql -p ${pgPort} -U postgres -d postgres -X -At -c "select pg_is_in_recovery()" 2>/dev/null || true)
  if [ "$role" != "f" ]; then
    printf '%s skip role=%s\\n' "$(date -u +%FT%TZ)" "$role" >> /var/lib/pgbackrest/local-backup.status
    continue
  fi
  if flock -n /tmp/ha-local-backup.lock /bin/bash -lc "pgbackrest --stanza=${projectName} --config=/run/ha/config/pgbackrest.conf stanza-create >/dev/null 2>&1 || true; pgbackrest --stanza=${projectName} --config=/run/ha/config/pgbackrest.conf --type=full --repo1-retention-full=2 backup >/dev/null 2>&1 && pgbackrest --stanza=${projectName} --config=/run/ha/config/pgbackrest.conf verify >/dev/null 2>&1"; then
    printf '%s ok\\n' "$(date -u +%FT%TZ)" >> /var/lib/pgbackrest/local-backup.status
  else
    printf '%s failed\\n' "$(date -u +%FT%TZ)" >> /var/lib/pgbackrest/local-backup.status
  fi
done
`;
}
function buildPatroniConfig(
  context: ClusterContext,
  placement: z.infer<typeof postgresClusterDesired>["placement"][number],
  address: string,
) {
  const projectName = project(context.id);
  const replication = context.desired.replication;
  const etcdHosts = context.desired.consensus
    .map((member) => {
      const alias =
        context.servers.get(member.serverId)?.address ?? member.serverId;
      return `    - ${alias}:${member.clientPort}`;
    })
    .join("\n");
  const syncLines =
    replication.mode === "synchronous"
      ? `    synchronous_mode: true
    synchronous_mode_strict: ${replication.strict ? "true" : "false"}
    synchronous_node_count: ${replication.synchronousNodeCount}
`
      : "    synchronous_mode: false\n";
  const parsedTuning = pgTuningSchema.safeParse(context.desired.tuning);
  const tuning = parsedTuning.success ? parsedTuning.data : {};
  const dcsTuning = (tuning.dcs ?? {}) as Record<string, unknown>;
  const customParameters = (tuning.postgresql?.parameters ?? {}) as Record<
    string,
    string | number | boolean
  >;
  const customParameterLines = Object.entries(customParameters)
    .map(
      ([name, value]) =>
        `        ${name}: ${quote(formatPgParameterValue(value))}`,
    )
    .join("\n");
  const dcsPostgresql = customParameterLines
    ? `    postgresql:\n      parameters:\n${customParameterLines}\n`
    : "";
  return `scope: ${quote(projectName)}
namespace: ${quote(`/${projectName}/`)}
name: ${quote(placement.memberName)}
log:
  level: INFO
restapi:
  listen: 0.0.0.0:${placement.patroniPort}
  connect_address: ${address}:${placement.patroniPort}
  certfile: /run/ha/pki/node.crt
  keyfile: /run/ha/pki/node.key
  authentication:
    username: patroni
    password: ${quote(context.credentials.restApiPassword)}
etcd3:
  hosts:
${etcdHosts}
  protocol: https
  cert: /run/ha/pki/node.crt
  key: /run/ha/pki/node.key
  cacert: /run/ha/pki/ca.crt
bootstrap:
  dcs:
    ttl: ${dcsTuning.ttl ?? pgDcsTunables.ttl?.default ?? 30}
    loop_wait: ${dcsTuning.loop_wait ?? pgDcsTunables.loop_wait?.default ?? 10}
    retry_timeout: ${dcsTuning.retry_timeout ?? pgDcsTunables.retry_timeout?.default ?? 10}
    maximum_lag_on_failover: ${replication.maximumLagOnFailoverBytes}
    check_timeline: true
${syncLines}${dcsPostgresql}  initdb:
    - encoding: UTF8
    - data-checksums
  pg_hba:
    - local all postgres trust
    - local all all scram-sha-256
    - hostssl all all 0.0.0.0/0 scram-sha-256
    - hostssl all all ::/0 scram-sha-256
    - hostssl replication replicator 0.0.0.0/0 scram-sha-256
    - hostssl replication replicator ::/0 scram-sha-256
    - hostnossl all all 0.0.0.0/0 reject
    - hostnossl all all ::/0 reject
postgresql:
  listen: 0.0.0.0:${placement.pgPort}
  connect_address: ${address}:${placement.pgPort}
  data_dir: /var/lib/postgresql/data
  bin_dir: /usr/lib/postgresql/18/bin
  use_pg_rewind: true
  authentication:
    superuser:
      username: postgres
      password: ${quote(context.credentials.superuserPassword)}
    replication:
      username: replicator
      password: ${quote(context.credentials.replicationPassword)}
  parameters:
    ssl: "on"
    ssl_cert_file: /run/ha/pki/node.crt
    ssl_key_file: /run/ha/pki/node.key
    ssl_ca_file: /run/ha/pki/ca.crt
    password_encryption: scram-sha-256
    wal_level: replica
    hot_standby: "on"
    wal_log_hints: "on"
    max_connections: 100
    unix_socket_directories: "/var/run/postgresql"
${process.env.HA_LAB_FAST_CHECKPOINT === "1" ? '    checkpoint_completion_target: "0.0"\n' : ""}    archive_mode: "on"
    archive_command: ${quote(`pgbackrest --stanza=${projectName} --config=/run/ha/config/pgbackrest.conf archive-push %p || (pgbackrest --stanza=${projectName} --config=/run/ha/config/pgbackrest.conf stanza-create >/dev/null 2>&1 || true; pgbackrest --stanza=${projectName} --config=/run/ha/config/pgbackrest.conf archive-push %p)`)}
    archive_timeout: "60"
`;
}

export async function persistClusterObservation(
  db: Db,
  clusterId: string,
  context: ClusterContext,
  observation: ClusterObservation,
) {
  const now = new Date(observation.checkedAt);
  const clusters = await db.cluster.findUnique({
    where: { id: clusterId },
    include: { members: true, consensus: true },
  });
  if (!clusters) return;
  const leaders = observation.leaders;
  const observedMembers = new Map(
    observation.members.map((member) => [member.name, member]),
  );
  const rolesKnown = context.desired.placement.every((member) => {
    const found = observedMembers.get(member.memberName);
    return found && found.role !== "unknown";
  });
  const replicasStreaming = context.desired.placement.every((member) => {
    const found = observedMembers.get(member.memberName);
    return (
      found &&
      (found.role === "primary" ||
        (found.role === "replica" && found.state === "streaming"))
    );
  });
  const etcdAllHealthy =
    observation.etcdHealthy.length === context.desired.consensus.length;
  const primaryHealthy = leaders.length === 1;
  let health: "healthy" | "degraded" | "unhealthy" | "unknown";
  if (
    observation.patroniReachable === 0 &&
    observation.etcdHealthy.length === 0
  )
    health = "unknown";
  else if (!primaryHealthy || !observation.etcdQuorum) health = "unhealthy";
  else if (rolesKnown && replicasStreaming && etcdAllHealthy)
    health = "healthy";
  else health = "degraded";
  const status =
    primaryHealthy && observation.etcdQuorum
      ? "ready"
      : observation.patroniReachable === 0
        ? clusters.status
        : "degraded";
  const observed = {
    checkedAt: observation.checkedAt,
    leaderName: leaders[0] ?? null,
    leaders,
    patroniReachable: observation.patroniReachable,
    etcdHealthy: observation.etcdHealthy,
    etcdQuorum: observation.etcdQuorum,
    etcdExpected: context.desired.consensus.length,
    replication: context.desired.replication.mode,
    primaryHealthy,
    health,
    members: observation.members,
  };
  await db.$transaction(async (tx) => {
    await tx.cluster.update({
      where: { id: clusterId },
      data: {
        status,
        health,
        observed: json(observed),
        ...(primaryHealthy && observation.etcdQuorum
          ? { observedGeneration: clusters.generation }
          : {}),
        updatedAt: now,
      },
    });
    for (const member of context.desired.placement) {
      const observedMember = observedMembers.get(member.memberName);
      await tx.clusterMember.updateMany({
        where: { clusterId, stableMemberName: member.memberName },
        data: {
          actualRole: observedMember?.role ?? "unknown",
          state: observedMember?.state ?? "unknown",
          timeline: observedMember?.timeline ?? null,
          lagBytes: observedMember?.lagBytes ?? null,
          observed: json(observedMember ?? { role: "unknown" }),
          lastObservedAt: now,
        },
      });
    }
    for (const member of context.desired.consensus) {
      const healthy = observation.etcdHealthy.includes(member.name);
      await tx.consensusMember.updateMany({
        where: { clusterId, configuredName: member.name },
        data: {
          state: healthy ? "healthy" : "unhealthy",
          observed: json({ healthy, etcdQuorum: observation.etcdQuorum }),
          lastObservedAt: now,
        },
      });
    }
  });
}

export async function observeClusterById(db: Db, clusterId: string) {
  const context = await loadClusterContext(db, clusterId);
  if (!context) return null;
  const observation = await observeCluster(
    context.nodes,
    context.pki,
    context.credentials,
  );
  await persistClusterObservation(db, clusterId, context, observation);
  return observation;
}

export async function observeClusters(db: Db) {
  const clusters = await db.cluster.findMany({
    where: {
      engine: "pg",
      status: { in: ["provisioning", "ready", "degraded"] },
    },
    select: { id: true },
    take: 20,
  });
  for (const cluster of clusters) {
    await observeClusterById(db, cluster.id).catch(() => null);
  }
}

function buildDatabaseSql(credentials: ClusterCredentials) {
  return buildDatabaseProvisioningSql({
    databases: credentials.databases,
    health: credentials.health,
  });
}

export function fileMetadata(files: Record<string, string>) {
  const modes: Record<string, "0600" | "0644"> = {
    "compose.yml": "0644",
    "configs/patroni.yml": "0600",
    "configs/pgbackrest.conf": "0600",
    "configs/pgbackrest-keys.json": "0600",
    "configs/local-backup.sh": "0600",
    "configs/s3-ca.crt": "0644",
    "pki/ca.crt": "0644",
    "pki/node.crt": "0644",
    "pki/node.key": "0600",
  };
  return Object.entries(files)
    .filter(([path]) => path in modes)
    .map(([path, content]) => ({
      path,
      mode: modes[path] ?? "0600",
      sha256: createHash("sha256").update(content).digest("hex"),
    }));
}

async function markStepRunning(db: Db, operation: Operation, step: Step) {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.operationStep.update({
      where: { id: step.id },
      data: {
        state: "running",
        attempt: { increment: 1 },
        startedAt: step.startedAt ?? now,
        lastError: Prisma.DbNull,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "step.started", {
        step: step.stableKey,
        action: step.action,
        attempt: step.attempt + 1,
      }),
    });
  });
}

async function finishStep(db: Db, operation: Operation, step: Step) {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.operationStep.update({
      where: { id: step.id },
      data: { state: "succeeded", finishedAt: now, lastError: Prisma.DbNull },
    });
    await tx.event.create({
      data: eventRow(operation, "step.succeeded", {
        step: step.stableKey,
        action: step.action,
      }),
    });
  });
}

function clusterRemoteFailureMessage(
  code: string,
  details?: Record<string, string | number | boolean>,
) {
  switch (code) {
    case "E_UNSUPPORTED": {
      const reason = typeof details?.reason === "string" ? details.reason : "";
      if (reason.startsWith("compose_apply"))
        return "Docker Compose could not start the containers on the server. Check that required images are present, ports are free, and configuration is valid, then retry installation.";
      if (reason.startsWith("container_count"))
        return "The cluster containers did not stay running on the server. Check Docker logs and ports, then retry installation.";
      if (reason === "compose_invalid")
        return "The cluster Docker Compose configuration is invalid on the server.";
      return "Docker could not apply the cluster configuration on the server.";
    }
    case "E_PREFLIGHT_INVALID":
      return "The server is not ready for deployment: check Docker Engine and Compose, then retry installation.";
    case "E_PORT_CONFLICT":
      return "A port required by the cluster is already in use on the server.";
    case "E_SSH_UNREACHABLE":
      return "The server is unreachable over SSH.";
    case "E_SSH_AUTH":
      return "The server's SSH access is no longer valid.";
    case "E_SSH_HOST_KEY_UNKNOWN":
      return "The SSH host key is not verified on the server.";
    case "E_SSH_HOST_KEY_CHANGED":
      return "The SSH host key changed on the server.";
    case "E_SSH_PERMISSION":
      return "The SSH account lacks the required permissions on the server.";
    case "E_STALE_PLAN":
      return "Server prerequisites changed since plan preparation. Retry preview.";
    case "E_NOT_FOUND":
      return "A required item was not found on the server.";
    case "E_CONFLICT":
      return "A conflict prevents deployment on the server.";
    case "E_DRIFT":
      return "The server state no longer matches the expected state.";
    default:
      return "The step could not complete on the server.";
  }
}

async function runRemoteStep(
  db: Db,
  operation: Operation,
  step: Step,
  hooks: ClusterRunnerHooks,
  serverId: string,
  build: (actionId: string) => {
    request: ClusterSshRequest;
    options?: { files?: Record<string, string | Buffer>; sql?: string };
  },
  mutation: boolean,
): Promise<Outcome> {
  const now = new Date();
  const actionId = step.remoteActionId ?? randomUUID();
  const prepared = await db.$transaction(async (tx) => {
    if (step.remoteActionId) {
      const existing = await tx.remoteAction.findUnique({
        where: { id: step.remoteActionId },
      });
      if (existing)
        return tx.remoteAction.update({
          where: { id: existing.id },
          data: {
            state: "running",
            startedAt: now,
            finishedAt: null,
            fencingToken: operation.fencingToken,
            generation: operation.resourceGeneration,
            specHash: step.specHash,
          },
        });
    }
    const created = await tx.remoteAction.create({
      data: {
        id: actionId,
        workspaceId: operation.workspaceId,
        serverId,
        operationId: operation.id,
        stepId: step.id,
        actionKind: step.action,
        generation: operation.resourceGeneration,
        fencingToken: operation.fencingToken,
        specHash: step.specHash,
        requestId: randomUUID(),
        state: "running",
        startedAt: now,
      },
    });
    await tx.operationStep.update({
      where: { id: step.id },
      data: {
        remoteActionId: actionId,
        state: "running",
        attempt: { increment: 1 },
        startedAt: step.startedAt ?? now,
        lastError: Prisma.DbNull,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "step.started", {
        step: step.stableKey,
        action: step.action,
        attempt: step.attempt + 1,
        actionId,
      }),
    });
    return created;
  });
  if (!(await hooks.renewLease())) return "stop";
  const built = build(prepared.id);
  const result = await executeClusterSshRequest(
    db,
    serverId,
    built.request,
    built.options,
  );
  const finishedAt = new Date();
  if (result.state === "confirmed") {
    if (!(await hooks.renewLease())) return "stop";
    await db.$transaction(async (tx) => {
      await tx.remoteAction.update({
        where: { id: prepared.id },
        data: {
          state: "confirmed",
          finishedAt,
          evidenceRef: result.proof.evidenceId,
          result: json(result),
        },
      });
      await tx.operationStep.update({
        where: { id: step.id },
        data: { state: "succeeded", finishedAt, lastError: Prisma.DbNull },
      });
      await tx.event.create({
        data: eventRow(operation, "step.succeeded", {
          step: step.stableKey,
          action: step.action,
          details: result.proof.details ?? {},
        }),
      });
    });
    return "continue";
  }
  if (result.state === "failed") {
    await db.remoteAction.update({
      where: { id: prepared.id },
      data: {
        state: "failed",
        finishedAt,
        exitStatus: result.code,
        result: json(result),
      },
    });
    const definitive =
      !mutation ||
      [
        "E_DRIFT",
        "E_CONFLICT",
        "E_NOT_FOUND",
        "E_STALE_PLAN",
        "E_PORT_CONFLICT",
        "E_PREFLIGHT_INVALID",
        "E_SSH_AUTH",
        "E_SSH_HOST_KEY_CHANGED",
        "E_SSH_HOST_KEY_UNKNOWN",
        "E_UNSUPPORTED",
      ].includes(result.code);
    if (definitive)
      return hooks.failStep(
        step,
        result.code,
        clusterRemoteFailureMessage(result.code, result.details),
      );
    await db.$transaction(async (tx) => {
      await tx.remoteAction.update({
        where: { id: prepared.id },
        data: {
          state: "unknown",
          result: json({
            state: "unknown",
            durationMs: result.durationMs,
            code: "E_REMOTE_UNKNOWN",
            details: { reason: "cluster_mutation_requires_inspection" },
          }),
        },
      });
      await tx.operationStep.update({
        where: { id: step.id },
        data: {
          state: "unknown",
          lastError: json({
            code: result.code,
            message: "Inspection required.",
          }),
        },
      });
      await tx.operation.update({
        where: { id: operation.id },
        data: {
          state: "blocked",
          errorCode: "E_REMOTE_UNKNOWN",
          errorMessage:
            "Uncertain cluster result. Read-only inspection required.",
          ownerLease: null,
          leaseUntil: new Date(Date.now() + 2500),
          updatedAt: finishedAt,
        },
      });
      await tx.event.create({
        data: eventRow(operation, "step.unknown", {
          step: step.stableKey,
          action: step.action,
          code: result.code,
        }),
      });
    });
    return "stop";
  }
  await db.$transaction(async (tx) => {
    await tx.remoteAction.update({
      where: { id: prepared.id },
      data: {
        state: "unknown",
        finishedAt,
        exitStatus: result.code,
        result: json(result),
      },
    });
    await tx.operationStep.update({
      where: { id: step.id },
      data: {
        state: "unknown",
        lastError: json({
          code: result.code,
          message: "Uncertain cluster result.",
        }),
      },
    });
    await tx.operation.update({
      where: { id: operation.id },
      data: {
        state: "blocked",
        errorCode: "E_REMOTE_UNKNOWN",
        errorMessage:
          "Uncertain cluster result. Read-only inspection required.",
        ownerLease: null,
        leaseUntil: new Date(Date.now() + 2500),
        updatedAt: finishedAt,
      },
    });
    await tx.event.create({
      data: eventRow(operation, "step.unknown", {
        step: step.stableKey,
        action: step.action,
        code: result.code,
      }),
    });
  });
  return "stop";
}

async function waitForObservation(
  db: Db,
  clusterId: string,
  context: ClusterContext,
  hooks: ClusterRunnerHooks,
  predicate: (observation: ClusterObservation) => boolean,
  timeoutMs: number,
) {
  const deadline = Date.now() + timeoutMs;
  let last: ClusterObservation | null = null;
  while (Date.now() < deadline) {
    if (!(await hooks.renewLease())) return null;
    last = await observeCluster(
      context.nodes,
      context.pki,
      context.credentials,
    );
    await persistClusterObservation(db, clusterId, context, last);
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  return last;
}

async function planDesiredTarget(
  db: Db,
  operation: Operation,
  key: "targetMember",
): Promise<string | null> {
  if (!operation.planId) return null;
  const plan = await db.plan.findUnique({ where: { id: operation.planId } });
  if (!plan) return null;
  const parsed = z.record(z.string(), z.unknown()).safeParse(plan.desiredSpec);
  if (!parsed.success) return null;
  const target = parsed.data[key];
  return typeof target === "string" ? target : null;
}

async function recheckClusterHosts(
  db: Db,
  clusterId: string,
  context: ClusterContext,
  options: { requireObservation: boolean },
) {
  const servers = await db.server.findMany({
    where: { id: { in: context.nodes.map((node) => node.serverId) } },
    include: {
      sshConnection: true,
      observations: { orderBy: { checkedAt: "desc" }, take: 1 },
    },
  });
  const byId = new Map(servers.map((server) => [server.id, server]));
  const observationSchema = z.object({
    ssh: z.literal("connected"),
    sftp: z.literal("verified"),
    code: z.null(),
    facts: z.object({
      docker: z.literal("available"),
      composeVersion: z.string().min(1),
    }),
  });
  const looseOutcome = z.object({
    ssh: z.string().optional(),
    sftp: z.string().optional(),
    code: z.string().nullable().optional(),
    facts: z
      .object({
        docker: z.string().optional(),
        composeVersion: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
  });
  for (const node of context.nodes) {
    const server = byId.get(node.serverId);
    const serverName =
      server?.name ?? node.memberName ?? node.etcdName ?? "cible";
    if (!server?.sshConnection?.verifiedAt || server.sshConnection.disabledAt)
      return {
        ok: false as const,
        code: "E_SSH_AUTH",
        message: `Server ${serverName} no longer has a verified SSH connection.`,
      };
    if (!options.requireObservation) continue;
    const observation = server.observations[0];
    if (!observation || observation.expiresAt.getTime() <= Date.now())
      return {
        ok: false as const,
        code: "E_STALE_PLAN",
        message: `The server's SSH observation ${serverName} is stale. Run a diagnostic on this server and retry the installation.`,
      };
    if (!observationSchema.safeParse(observation.outcome).success) {
      const outcome = looseOutcome.safeParse(observation.outcome);
      const facts = outcome.success ? outcome.data.facts : undefined;
      let reason = "Docker Engine and Compose are not available";
      if (!outcome.success) {
        reason = "the SSH diagnostic did not return usable information";
      } else if (outcome.data.ssh !== "connected") {
        reason = "the SSH connection failed";
      } else if (outcome.data.sftp !== "verified") {
        reason = "SFTP transfer is not verified";
      } else if (outcome.data.code) {
        reason = "the SSH diagnostic failed";
      } else if (!facts) {
        reason = "system information was not collected";
      } else if (facts.docker === "missing") {
        reason = "Docker Engine is missing";
      } else if (facts.docker === "inaccessible") {
        reason = "Docker Engine is unreachable";
      } else if (facts.docker !== "available") {
        reason = "Docker Engine state is unknown";
      } else if (!facts.composeVersion) {
        reason = "Docker Compose is not available";
      }
      return {
        ok: false as const,
        code: "E_PREFLIGHT_INVALID",
        message: `Server ${serverName} is not ready: ${reason}. Check the server diagnostic and retry the installation.`,
      };
    }
  }
  const reservations = await db.portReservation.findMany({
    where: { instanceId: clusterId, state: "reserved" },
    select: { serverId: true, port: true },
  });
  const required = [
    ...context.desired.placement.flatMap((member) => [
      { serverId: member.serverId, port: member.pgPort },
      { serverId: member.serverId, port: member.patroniPort },
    ]),
    ...context.desired.consensus.flatMap((member) => [
      { serverId: member.serverId, port: member.clientPort },
      { serverId: member.serverId, port: member.peerPort },
    ]),
  ];
  for (const entry of required) {
    if (
      !reservations.some(
        (reservation) =>
          reservation.serverId === entry.serverId &&
          reservation.port === entry.port,
      )
    )
      return {
        ok: false as const,
        code: "E_PORT_CONFLICT",
        message: "Cluster port reservation missing.",
      };
  }
  return { ok: true as const };
}

export async function executeClusterStep(
  db: Db,
  operation: Operation,
  step: Step,
  hooks: ClusterRunnerHooks,
): Promise<Outcome> {
  if (!operation.resourceId)
    return hooks.failStep(step, "E_INVALID_REQUEST", "Cluster missing.");
  const clusterId = operation.resourceId;
  const context = await loadClusterContext(db, clusterId);
  if (!context)
    return hooks.failStep(
      step,
      "E_NOT_FOUND",
      "Cluster specification or secrets not found.",
    );
  if (step.action === "clusterConfig" || step.action === "clusterReload") {
    await markStepRunning(db, operation, step);
    if (!(await hooks.renewLease())) return "stop";
    const observed = await observeCluster(
      context.nodes,
      context.pki,
      context.credentials,
    );
    await persistClusterObservation(db, clusterId, context, observed);
    if (observed.leaders.length !== 1)
      return hooks.failStep(
        step,
        "E_ROLE_AMBIGUOUS",
        "No single primary identified to apply the PostgreSQL configuration.",
      );
    const leaderName = observed.leaders[0];
    const leaderMember = context.desired.placement.find(
      (member) => member.memberName === leaderName,
    );
    const leaderNode = context.nodes.find(
      (node) =>
        node.serverId === leaderMember?.serverId && node.memberName !== null,
    );
    if (!leaderMember || !leaderNode)
      return hooks.failStep(
        step,
        "E_ROLE_AMBIGUOUS",
        "The primary member was not found to apply the PostgreSQL configuration.",
      );
    const nodesByMember = new Map(
      context.desired.placement.map((member) => [
        member.memberName,
        context.nodes.find(
          (node) =>
            node.serverId === member.serverId && node.memberName !== null,
        ),
      ]),
    );
    if (step.action === "clusterReload") {
      const failed: string[] = [];
      for (const member of context.desired.placement) {
        const node = nodesByMember.get(member.memberName);
        if (!node) {
          failed.push(member.memberName);
          continue;
        }
        try {
          const response = await patroniReload(
            node,
            context.pki,
            context.credentials,
          );
          if (response.status !== 200 && response.status !== 202)
            failed.push(member.memberName);
        } catch {
          failed.push(member.memberName);
        }
      }
      if (failed.length > 0)
        return hooks.failStep(
          step,
          "E_UNSUPPORTED",
          `Configuration reload failed on ${failed.join(", ")}. Check Patroni API access and retry the operation.`,
        );
      await finishStep(db, operation, step);
      return "continue";
    }
    try {
      const currentResponse = await patroniGetConfig(
        leaderNode,
        context.pki,
        context.credentials,
      );
      if (currentResponse.status !== 200)
        return hooks.failStep(
          step,
          "E_UNSUPPORTED",
          "Patroni dynamic configuration could not be read on the primary.",
        );
      const current = JSON.parse(currentResponse.body) as {
        postgresql?: { parameters?: Record<string, unknown> };
      };
      const tuning = context.desired.tuning ?? {};
      const patch: Record<string, unknown> = {};
      for (const [name, meta] of Object.entries(pgDcsTunables)) {
        const value = (tuning.dcs as Record<string, unknown> | undefined)?.[
          name
        ];
        patch[name] = value ?? meta.default;
      }
      const desiredParams = (tuning.postgresql?.parameters ?? {}) as Record<
        string,
        string | number | boolean
      >;
      const currentParams = current.postgresql?.parameters ?? {};
      const parameterPatch: Record<string, unknown> = {};
      for (const name of Object.keys(pgParameterTunables)) {
        if (Object.hasOwn(desiredParams, name)) {
          const value = desiredParams[name];
          if (value !== undefined)
            parameterPatch[name] = formatPgParameterValue(value);
        } else if (Object.hasOwn(currentParams, name)) {
          parameterPatch[name] = null;
        }
      }
      patch.postgresql = { parameters: parameterPatch };
      const patched = await patroniPatchConfig(
        leaderNode,
        context.pki,
        context.credentials,
        patch,
      );
      if (patched.status !== 200 && patched.status !== 202)
        return hooks.failStep(
          step,
          "E_UNSUPPORTED",
          "Patroni rejected the proposed configuration. Check the entered values and retry plan preparation.",
        );
      const failedReload: string[] = [];
      for (const member of context.desired.placement) {
        const node = nodesByMember.get(member.memberName);
        if (!node) {
          failedReload.push(member.memberName);
          continue;
        }
        try {
          const reloaded = await patroniReload(
            node,
            context.pki,
            context.credentials,
          );
          if (reloaded.status !== 200 && reloaded.status !== 202)
            failedReload.push(member.memberName);
        } catch {
          failedReload.push(member.memberName);
        }
      }
      if (failedReload.length > 0)
        return hooks.failStep(
          step,
          "E_UNSUPPORTED",
          `Configuration was saved, but reload failed on ${failedReload.join(", ")}. Use "Reload configuration" after checking Patroni access.`,
        );
    } catch {
      return hooks.failStep(
        step,
        "E_UNSUPPORTED",
        "Applying the PostgreSQL configuration failed. Check Patroni API access and try again.",
      );
    }
    await finishStep(db, operation, step);
    return "continue";
  }
  if (
    ["clusterStage", "clusterValidate", "clusterApply"].includes(step.action)
  ) {
    if (["clusterStage", "clusterApply"].includes(step.action)) {
      // The full preflight (fresh observation, Docker, Compose) is required
      // at staging. Apply still checks SSH access and reservations, then lets
      // the remote action validate the host: an observation that becomes
      // stale between staging and apply must not block an already prepared
      // installation.
      const check = await recheckClusterHosts(db, clusterId, context, {
        requireObservation: step.action === "clusterStage",
      });
      if (!check.ok) return hooks.failStep(step, check.code, check.message);
    }
    const serverId = step.stableKey.split(":")[1] ?? "";
    const node = context.nodes.find((entry) => entry.serverId === serverId);
    if (!node)
      return hooks.failStep(
        step,
        "E_INVALID_REQUEST",
        "Invalid cluster target server.",
      );
    const artifact = await db.configArtifact.findFirst({
      where: { operationId: operation.id, serviceId: clusterId },
      orderBy: { createdAt: "desc" },
    });
    if (!artifact)
      return hooks.failStep(
        step,
        "E_NOT_FOUND",
        "Cluster configuration artifact missing.",
      );
    const artifactId = artifact.id;
    let files: Record<string, string> | null = null;
    const label =
      node.memberName ??
      node.etcdName ??
      context.desired.placement.find((member) => member.serverId === serverId)
        ?.memberName ??
      serverId;
    return runRemoteStep(
      db,
      operation,
      step,
      hooks,
      serverId,
      (actionId) => {
        const deadline = new Date(
          Date.now() + (step.action === "clusterApply" ? 300_000 : 25_000),
        ).toISOString();
        if (step.action === "clusterStage") {
          files = buildClusterFiles(context, serverId);
          const metadata = fileMetadata(files ?? {});
          return {
            request: {
              serverId,
              requestId: randomUUID(),
              deadline,
              kind: "stageClusterFiles",
              engine: "pg",
              operationId: operation.id,
              actionId,
              expectedRevision: operation.resourceGeneration,
              configurationHash: step.specHash,
              clusterId,
              memberName: label,
              artifactId,
              files: metadata,
            },
            options: { files: files ?? {} },
          };
        }
        if (step.action === "clusterValidate") {
          return {
            request: {
              serverId,
              requestId: randomUUID(),
              deadline,
              kind: "validateClusterNode",
              engine: "pg",
              operationId: operation.id,
              actionId,
              expectedRevision: operation.resourceGeneration,
              configurationHash: step.specHash,
              clusterId,
              memberName: label,
              artifactId,
            },
          };
        }
        return {
          request: {
            serverId,
            requestId: randomUUID(),
            deadline,
            kind: "applyClusterNode",
            engine: "pg",
            operationId: operation.id,
            actionId,
            expectedRevision: operation.resourceGeneration,
            configurationHash: step.specHash,
            clusterId,
            memberName: label,
            artifactId,
          },
        };
      },
      step.action === "clusterApply",
    );
  }
  if (step.action === "clusterObserve") {
    await markStepRunning(db, operation, step);
    let predicate: (observation: ClusterObservation) => boolean = (obs) =>
      obs.leaders.length === 1 &&
      obs.etcdQuorum &&
      obs.etcdHealthy.length === context.desired.consensus.length &&
      obs.members.length === context.desired.placement.length &&
      obs.members.every((member) => member.role !== "unknown") &&
      obs.members.every(
        (member) =>
          member.role === "primary" ||
          (member.role === "replica" && member.state === "streaming"),
      );
    let timeoutMs = 150_000;
    if (operation.kind === "cluster.switchover") {
      const target = await planDesiredTarget(db, operation, "targetMember");
      timeoutMs = 90_000;
      predicate = (obs) =>
        obs.leaders.length === 1 && obs.etcdQuorum && obs.leaders[0] === target;
    } else if (operation.kind === "cluster.restart") {
      timeoutMs = 120_000;
      predicate = (obs) =>
        obs.leaders.length === 1 &&
        obs.etcdQuorum &&
        obs.members.length === context.desired.placement.length &&
        obs.members.every((member) => member.role !== "unknown") &&
        obs.members.every(
          (member) =>
            member.role === "primary" ||
            (member.role === "replica" && member.state === "streaming"),
        );
    }
    const result = await waitForObservation(
      db,
      clusterId,
      context,
      hooks,
      predicate,
      timeoutMs,
    );
    if (!result)
      return hooks.failStep(
        step,
        "E_REMOTE_UNKNOWN",
        "Cluster observation interrupted.",
      );
    if (!predicate(result))
      return hooks.failStep(
        step,
        "E_REMOTE_UNKNOWN",
        "The cluster did not reach the expected state within the time limit. Check node status and etcd quorum, then retry the operation.",
      );
    await finishStep(db, operation, step);
    return "continue";
  }
  if (step.action === "clusterProvision") {
    const cluster = await db.cluster.findUnique({
      where: { id: clusterId },
      include: { members: true },
    });
    const primary = cluster?.members.find(
      (member) => member.actualRole === "primary",
    );
    if (!primary)
      return hooks.failStep(
        step,
        "E_ROLE_AMBIGUOUS",
        "Primary not found to provision databases.",
      );
    const member = context.desired.placement.find(
      (entry) => entry.memberName === primary.stableMemberName,
    );
    if (!member)
      return hooks.failStep(
        step,
        "E_ROLE_AMBIGUOUS",
        "Primary placement not found.",
      );
    let outcome: Outcome = "continue";
    const hasDatabases = context.credentials.databases.length > 0;
    if (hasDatabases) {
      const sql = buildDatabaseSql(context.credentials);
      outcome = await runRemoteStep(
        db,
        operation,
        step,
        hooks,
        member.serverId,
        (actionId) => ({
          request: {
            serverId: member.serverId,
            requestId: randomUUID(),
            deadline: new Date(Date.now() + 30_000).toISOString(),
            kind: "clusterSql",
            engine: "pg",
            operationId: operation.id,
            actionId,
            expectedRevision: operation.resourceGeneration,
            configurationHash: step.specHash,
            clusterId,
            memberName: member.memberName,
          },
          options: { sql, sqlPort: member.pgPort },
        }),
        false,
      );
      if (outcome !== "continue") return outcome;
      await db.database.updateMany({
        where: { clusterId, status: "provisioning" },
        data: { status: "ready" },
      });
      await db.clusterRole.updateMany({
        where: { clusterId, status: "provisioning" },
        data: { status: "ready" },
      });
    } else {
      await markStepRunning(db, operation, step);
    }
    {
      const initActionId = randomUUID();
      const init = await executeClusterSshRequest(db, member.serverId, {
        serverId: member.serverId,
        requestId: randomUUID(),
        deadline: new Date(Date.now() + 45_000).toISOString(),
        kind: "clusterBackup",
        engine: "pg",
        operationId: operation.id,
        actionId: initActionId,
        expectedRevision: operation.resourceGeneration,
        configurationHash: step.specHash,
        clusterId,
        memberName: member.memberName,
        backupId: randomUUID(),
        effect: "initStanza",
      });
      if (init.state !== "confirmed")
        return hooks.failStep(
          step,
          init.state === "failed" ? init.code : "E_REMOTE_UNKNOWN",
          "Unable to initialize the pgBackRest repository.",
        );
    }
    if (!hasDatabases) {
      await finishStep(db, operation, step);
      return "continue";
    }
    return outcome;
  }
  if (step.action === "clusterSwitchover" || step.action === "clusterRestart") {
    const targetName = await planDesiredTarget(db, operation, "targetMember");
    if (!targetName)
      return hooks.failStep(
        step,
        "E_INVALID_REQUEST",
        "Target missing from plan.",
      );
    await markStepRunning(db, operation, step);
    if (!(await hooks.renewLease())) return "stop";
    const observed = await observeCluster(
      context.nodes,
      context.pki,
      context.credentials,
    );
    await persistClusterObservation(db, clusterId, context, observed);
    const leaderName = observed.leaders[0];
    if (!leaderName)
      return hooks.failStep(
        step,
        "E_ROLE_AMBIGUOUS",
        "No single primary observed.",
      );
    if (step.action === "clusterSwitchover") {
      const target = context.nodes.find(
        (node) => node.memberName === targetName,
      );
      const leader = context.nodes.find(
        (node) => node.memberName === leaderName,
      );
      if (!target || !leader)
        return hooks.failStep(
          step,
          "E_INVALID_REQUEST",
          "Target member or primary not found.",
        );
      try {
        const response = await patroniSwitchover(
          leader,
          context.pki,
          context.credentials,
          leaderName,
          targetName,
        );
        if (![200, 202].includes(response.status))
          return hooks.failStep(
            step,
            "E_PREFLIGHT_INVALID",
            `Switchover refused by Patroni (${response.status}).`,
          );
      } catch {
        return hooks.failStep(
          step,
          "E_SSH_UNREACHABLE",
          "Patroni API unreachable during switchover.",
        );
      }
    } else {
      const target = context.nodes.find(
        (node) => node.memberName === targetName,
      );
      if (!target)
        return hooks.failStep(
          step,
          "E_INVALID_REQUEST",
          "Target member not found.",
        );
      try {
        const response = await patroniRestart(
          target,
          context.pki,
          context.credentials,
        );
        if (response.status !== 200)
          return hooks.failStep(
            step,
            "E_PREFLIGHT_INVALID",
            `Restart refused by Patroni (${response.status}).`,
          );
      } catch {
        return hooks.failStep(
          step,
          "E_SSH_UNREACHABLE",
          "Patroni API unreachable during restart.",
        );
      }
    }
    await finishStep(db, operation, step);
    return "continue";
  }
  return hooks.failStep(step, "E_UNSUPPORTED", "Cluster action not supported.");
}

export async function recoverClusterStep(
  db: Db,
  operation: Operation,
  step: Step,
  hooks: ClusterRunnerHooks,
): Promise<Outcome> {
  if (!operation.resourceId)
    return hooks.failStep(step, "E_INVALID_REQUEST", "Cluster missing.");
  const clusterId = operation.resourceId;
  const context = await loadClusterContext(db, clusterId);
  if (!context)
    return hooks.failStep(
      step,
      "E_NOT_FOUND",
      "Cluster specifications not found.",
    );
  if (step.action === "clusterApply") {
    const serverId = step.stableKey.split(":")[1] ?? "";
    const original = step.remoteActionId
      ? await db.remoteAction.findUnique({ where: { id: step.remoteActionId } })
      : null;
    if (!original)
      return hooks.failStep(
        step,
        "E_REMOTE_UNKNOWN",
        "Cluster action not found for inspection.",
        "blocked",
      );
    if (step.attempt > 3) {
      await db.$transaction(async (tx) => {
        await tx.operation.update({
          where: { id: operation.id },
          data: {
            state: "waiting_operator",
            errorCode: "E_REMOTE_UNKNOWN",
            errorMessage:
              "Remote inspection did not succeed after several attempts. Check the server's SSH access and retry inspection.",
            ownerLease: null,
            leaseUntil: null,
            updatedAt: new Date(),
          },
        });
        await tx.event.create({
          data: eventRow(operation, "operation.inspection_pending", {
            step: step.stableKey,
            parked: true,
          }),
        });
      });
      return "stop";
    }
    await db.operationStep.update({
      where: { id: step.id },
      data: { attempt: { increment: 1 } },
    });
    const inspectionId = randomUUID();
    const now = new Date();
    await db.remoteAction.create({
      data: {
        id: inspectionId,
        workspaceId: operation.workspaceId,
        serverId,
        operationId: operation.id,
        stepId: step.id,
        actionKind: "inspectClusterOutcome",
        generation: operation.resourceGeneration,
        fencingToken: operation.fencingToken,
        specHash: step.specHash,
        requestId: randomUUID(),
        state: "running",
        startedAt: now,
      },
    });
    const request: ClusterSshRequest = {
      serverId,
      requestId: randomUUID(),
      deadline: new Date(Date.now() + 20_000).toISOString(),
      kind: "inspectClusterOutcome",
      engine: "pg",
      operationId: operation.id,
      actionId: original.id,
      expectedRevision: operation.resourceGeneration,
      configurationHash: step.specHash,
      clusterId,
    };
    const result = await executeClusterSshRequest(db, serverId, request);
    const finishedAt = new Date();
    if (result.state === "confirmed") {
      if (!(await hooks.renewLease())) return "stop";
      await db.$transaction(async (tx) => {
        await tx.remoteAction.update({
          where: { id: inspectionId },
          data: {
            state: "confirmed",
            finishedAt,
            evidenceRef: result.proof.evidenceId,
            result: json(result),
          },
        });
        await tx.remoteAction.update({
          where: { id: original.id },
          data: {
            state: "confirmed",
            finishedAt,
            evidenceRef: result.proof.evidenceId,
            result: json(result),
          },
        });
        await tx.operationStep.update({
          where: { id: step.id },
          data: { state: "succeeded", finishedAt, lastError: Prisma.DbNull },
        });
        await tx.operation.update({
          where: { id: operation.id },
          data: {
            state: "running",
            errorCode: null,
            errorMessage: null,
            updatedAt: finishedAt,
          },
        });
        await tx.event.create({
          data: eventRow(operation, "step.recovered", {
            step: step.stableKey,
            action: step.action,
            outcome: "confirmed",
          }),
        });
      });
      return "continue";
    }
    if (result.state === "failed" && result.code === "E_DRIFT") {
      await db.remoteAction.update({
        where: { id: inspectionId },
        data: {
          state: "failed",
          finishedAt,
          exitStatus: result.code,
          result: json(result),
        },
      });
      if (step.attempt >= 3)
        return hooks.failStep(
          step,
          "E_DRIFT",
          "Cluster effect missing but attempts exhausted.",
          "blocked",
        );
      await db.$transaction(async (tx) => {
        await tx.remoteAction.update({
          where: { id: original.id },
          data: {
            state: "pending",
            result: Prisma.DbNull,
            evidenceRef: null,
            exitStatus: null,
          },
        });
        await tx.operationStep.update({
          where: { id: step.id },
          data: { state: "pending", lastError: Prisma.DbNull },
        });
        await tx.operation.update({
          where: { id: operation.id },
          data: {
            state: "running",
            errorCode: null,
            errorMessage: null,
            updatedAt: finishedAt,
          },
        });
        await tx.event.create({
          data: eventRow(operation, "step.retry_after_inspection", {
            step: step.stableKey,
            action: step.action,
            outcome: "absent",
          }),
        });
      });
      return "continue";
    }
    await db.remoteAction.update({
      where: { id: inspectionId },
      data: {
        state: result.state === "unknown" ? "unknown" : "failed",
        finishedAt,
        exitStatus:
          result.state === "failed" ? result.code : "E_REMOTE_UNKNOWN",
        result: json(result),
      },
    });
    await db.$transaction(async (tx) => {
      await tx.operation.update({
        where: { id: operation.id },
        data: {
          state: "blocked",
          errorCode: "E_REMOTE_UNKNOWN",
          errorMessage: "Cluster inspection failed.",
          ownerLease: null,
          leaseUntil: new Date(Date.now() + 3000),
          updatedAt: finishedAt,
        },
      });
      await tx.event.create({
        data: eventRow(operation, "operation.inspection_pending", {
          step: step.stableKey,
        }),
      });
    });
    return "stop";
  }
  // Switchover, restart and observation are re-evaluated from a fresh cluster observation.
  const observed = await observeCluster(
    context.nodes,
    context.pki,
    context.credentials,
  );
  await persistClusterObservation(db, clusterId, context, observed);
  const target = await planDesiredTarget(db, operation, "targetMember");
  const completed =
    step.action === "clusterObserve"
      ? observed.leaders.length === 1 &&
        observed.etcdQuorum &&
        (operation.kind !== "cluster.switchover" ||
          observed.leaders[0] === target)
      : step.action === "clusterSwitchover"
        ? observed.leaders.length === 1 && observed.leaders[0] === target
        : true;
  if (completed) {
    await db.$transaction(async (tx) => {
      await tx.operationStep.update({
        where: { id: step.id },
        data: {
          state: "succeeded",
          finishedAt: new Date(),
          lastError: Prisma.DbNull,
        },
      });
      await tx.operation.update({
        where: { id: operation.id },
        data: {
          state: "running",
          errorCode: null,
          errorMessage: null,
          updatedAt: new Date(),
        },
      });
      await tx.event.create({
        data: eventRow(operation, "step.recovered", {
          step: step.stableKey,
          action: step.action,
          outcome: "observed",
        }),
      });
    });
    return "continue";
  }
  if (step.attempt >= 3)
    return hooks.failStep(
      step,
      "E_REMOTE_UNKNOWN",
      "Uncertain cluster recovery after inspection.",
      "blocked",
    );
  await db.$transaction(async (tx) => {
    await tx.operationStep.update({
      where: { id: step.id },
      data: { state: "pending", lastError: Prisma.DbNull },
    });
    await tx.operation.update({
      where: { id: operation.id },
      data: {
        state: "running",
        errorCode: null,
        errorMessage: null,
        updatedAt: new Date(),
      },
    });
    await tx.event.create({
      data: eventRow(operation, "step.retry_after_inspection", {
        step: step.stableKey,
        action: step.action,
        outcome: "retry",
      }),
    });
  });
  return "continue";
}

export type { Operation as ClusterOperation, Step as ClusterStep };
export { loadOperation };
