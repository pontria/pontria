import { clusterDesired } from "@ha-manager/contracts";
import { type database, resolveSecret } from "@ha-manager/db";
import {
  runClusterRequest,
  runServiceRequest,
  type SSHRequest,
  type SSHResult,
  type Target,
} from "@ha-manager/ssh-executor";

type Db = Awaited<ReturnType<typeof database>>;
type ServiceRequest = Extract<
  SSHRequest,
  {
    kind:
      | "stageConfig"
      | "validateConfig"
      | "applyService"
      | "reloadService"
      | "drainService"
      | "servicePurgeVolumes"
      | "inspectService"
      | "inspectOutcome";
  }
>;
export type ClusterSshRequest = Extract<
  SSHRequest,
  {
    kind:
      | "stageAccessFiles"
      | "accessProxy"
      | "accessPool"
      | "stageClusterFiles"
      | "validateClusterNode"
      | "applyClusterNode"
      | "inspectClusterNode"
      | "inspectClusterOutcome"
      | "clusterSql"
      | "clusterBackup"
      | "clusterPurgeVolumes";
  }
>;

function failed(
  code: Extract<SSHResult, { state: "failed" }>["code"],
): SSHResult {
  return { state: "failed", durationMs: 0, code };
}

async function resolveTarget(
  workspaceId: string,
  cidr: string,
  connection: {
    address: string;
    port: number;
    username: string;
    hostKey: string | null;
  },
  secretId?: string,
): Promise<Target | null> {
  if (!connection.hostKey) return null;
  const privateKey = await resolveSecret(workspaceId, secretId ?? "");
  if (!privateKey) return null;
  return {
    address: connection.address,
    cidr,
    port: connection.port,
    username: connection.username,
    hostKey: connection.hostKey,
    privateKey,
  };
}

export async function executeServiceRequest(
  db: Db,
  serverId: string,
  request: ServiceRequest,
  artifact?: string,
): Promise<SSHResult> {
  const server = await db.server.findUnique({
    where: { id: serverId },
    include: { network: true, sshConnection: true },
  });
  const connection = server?.sshConnection;
  if (!server || !connection) return failed("E_NOT_FOUND");
  if (!connection.verifiedAt) return failed("E_SSH_HOST_KEY_UNKNOWN");
  if (connection.disabledAt) return failed("E_SSH_PERMISSION");
  const jump = connection.bastionId
    ? await db.server.findUnique({
        where: { id: connection.bastionId },
        include: { network: true, sshConnection: true },
      })
    : null;
  if (
    connection.bastionId &&
    (!jump ||
      jump.workspaceId !== server.workspaceId ||
      !jump.sshConnection?.verifiedAt ||
      jump.sshConnection.disabledAt ||
      jump.sshConnection.bastionId)
  )
    return failed("E_SSH_UNREACHABLE");
  let primary: Target | null = null;
  let bastion: Target | null = null;
  try {
    primary = await resolveTarget(
      server.workspaceId,
      server.network?.cidr ?? "",
      connection,
      connection.secretId,
    );
    if (!primary) return failed("E_SSH_AUTH");
    if (jump?.sshConnection && jump.network) {
      bastion = await resolveTarget(
        jump.workspaceId,
        jump.network.cidr,
        jump.sshConnection,
        jump.sshConnection.secretId,
      );
      if (!bastion) return failed("E_SSH_UNREACHABLE");
    }
    return await runServiceRequest(
      primary,
      bastion ?? undefined,
      request,
      artifact,
    );
  } catch {
    return { state: "unknown", durationMs: 0, code: "E_REMOTE_UNKNOWN" };
  } finally {
    primary?.privateKey.fill(0);
    bastion?.privateKey.fill(0);
  }
}

const nodeScopedKinds = new Set([
  "stageClusterFiles",
  "validateClusterNode",
  "applyClusterNode",
  "inspectClusterNode",
  "inspectClusterOutcome",
  "clusterSql",
  "clusterBackup",
  "clusterPurgeVolumes",
]);

async function enrichClusterRequest(
  db: Db,
  server: { workspaceId: string },
  serverId: string,
  request: ClusterSshRequest,
): Promise<ClusterSshRequest> {
  if (!("clusterId" in request) || !nodeScopedKinds.has(request.kind))
    return request;
  const cluster = await db.cluster.findFirst({
    where: { id: request.clusterId, workspaceId: server.workspaceId },
    select: { desiredSpec: true },
  });
  if (!cluster) return request;
  const desired = clusterDesired.safeParse(cluster.desiredSpec);
  if (!desired.success) return request;
  const serverIds = [
    ...new Set([
      ...desired.data.placement.map((member) => member.serverId),
      ...desired.data.consensus.map((member) => member.serverId),
    ]),
  ];
  const rows = await db.server.findMany({
    where: { workspaceId: server.workspaceId, id: { in: serverIds } },
    select: {
      id: true,
      sshConnection: { select: { address: true } },
    },
  });
  const addresses = rows.map((row) => row.sshConnection?.address ?? row.id);
  if (new Set(addresses).size >= addresses.length) return request;
  const memberName =
    desired.data.placement.find((member) => member.serverId === serverId)
      ?.memberName ??
    desired.data.consensus.find((member) => member.serverId === serverId)
      ?.name ??
    (request.kind === "clusterPurgeVolumes" ? "purge" : undefined);
  if (!memberName) return request;
  return { ...request, nodeScoped: true, memberName } as ClusterSshRequest;
}

export async function executeClusterSshRequest(
  db: Db,
  serverId: string,
  request: ClusterSshRequest,
  options?: {
    files?: Record<string, string | Buffer>;
    sql?: string;
    sqlPort?: number;
    restoreFile?: string;
  },
): Promise<SSHResult> {
  const server = await db.server.findUnique({
    where: { id: serverId },
    include: { network: true, sshConnection: true },
  });
  const connection = server?.sshConnection;
  if (!server || !connection) return failed("E_NOT_FOUND");
  if (!connection.verifiedAt) return failed("E_SSH_HOST_KEY_UNKNOWN");
  if (connection.disabledAt) return failed("E_SSH_PERMISSION");
  const jump = connection.bastionId
    ? await db.server.findUnique({
        where: { id: connection.bastionId },
        include: { network: true, sshConnection: true },
      })
    : null;
  if (
    connection.bastionId &&
    (!jump ||
      jump.workspaceId !== server.workspaceId ||
      !jump.sshConnection?.verifiedAt ||
      jump.sshConnection.disabledAt ||
      jump.sshConnection.bastionId)
  )
    return failed("E_SSH_UNREACHABLE");
  let primary: Target | null = null;
  let bastion: Target | null = null;
  try {
    const enriched = await enrichClusterRequest(db, server, serverId, request);
    primary = await resolveTarget(
      server.workspaceId,
      server.network?.cidr ?? "",
      connection,
      connection.secretId,
    );
    if (!primary) return failed("E_SSH_AUTH");
    if (jump?.sshConnection && jump.network) {
      bastion = await resolveTarget(
        jump.workspaceId,
        jump.network.cidr,
        jump.sshConnection,
        jump.sshConnection.secretId,
      );
      if (!bastion) return failed("E_SSH_UNREACHABLE");
    }
    return await runClusterRequest(
      primary,
      bastion ?? undefined,
      enriched,
      options,
    );
  } catch {
    return { state: "unknown", durationMs: 0, code: "E_REMOTE_UNKNOWN" };
  } finally {
    primary?.privateKey.fill(0);
    bastion?.privateKey.fill(0);
  }
}
