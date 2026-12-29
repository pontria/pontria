import { type database, resolveSecret } from "@ha-manager/db";
import type { Target } from "@ha-manager/ssh-executor";

type Db = Awaited<ReturnType<typeof database>>;

export async function sshTargetFor(
  db: Db,
  serverId: string,
): Promise<
  | { ok: true; target: Target; bastion?: Target }
  | { ok: false; code: string; message: string }
> {
  const server = await db.server.findUnique({
    where: { id: serverId },
    include: { network: true, sshConnection: true },
  });
  const connection = server?.sshConnection;
  if (!server || !connection)
    return { ok: false, code: "E_NOT_FOUND", message: "Server not found." };
  if (!connection.verifiedAt)
    return {
      ok: false,
      code: "E_SSH_HOST_KEY_UNKNOWN",
      message: "SSH fingerprint not verified.",
    };
  if (connection.disabledAt)
    return {
      ok: false,
      code: "E_SSH_PERMISSION",
      message: "SSH access disabled.",
    };
  if (!connection.hostKey || !server.network)
    return {
      ok: false,
      code: "E_SSH_UNREACHABLE",
      message: "Missing network or host key.",
    };
  const privateKey = await resolveSecret(
    server.workspaceId,
    connection.secretId ?? "",
  );
  if (!privateKey)
    return {
      ok: false,
      code: "E_SSH_AUTH",
      message: "SSH key unavailable.",
    };
  const target: Target = {
    address: connection.address,
    cidr: server.network.cidr,
    port: connection.port,
    username: connection.username,
    hostKey: connection.hostKey,
    privateKey,
  };
  let bastion: Target | undefined;
  if (connection.bastionId) {
    const jump = await db.server.findUnique({
      where: { id: connection.bastionId },
      include: { network: true, sshConnection: true },
    });
    const jumpConnection = jump?.sshConnection;
    if (
      !jump ||
      jump.workspaceId !== server.workspaceId ||
      !jump.network ||
      !jumpConnection?.verifiedAt ||
      jumpConnection.disabledAt ||
      jumpConnection.bastionId ||
      !jumpConnection.hostKey
    ) {
      privateKey.fill(0);
      return {
        ok: false,
        code: "E_SSH_UNREACHABLE",
        message: "Bastion unavailable.",
      };
    }
    const jumpKey = await resolveSecret(
      jump.workspaceId,
      jumpConnection.secretId ?? "",
    );
    if (!jumpKey) {
      privateKey.fill(0);
      return {
        ok: false,
        code: "E_SSH_UNREACHABLE",
        message: "Bastion key unavailable.",
      };
    }
    bastion = {
      address: jumpConnection.address,
      cidr: jump.network.cidr,
      port: jumpConnection.port,
      username: jumpConnection.username,
      hostKey: jumpConnection.hostKey,
      privateKey: jumpKey,
    };
  }
  return { ok: true, target, ...(bastion ? { bastion } : {}) };
}
