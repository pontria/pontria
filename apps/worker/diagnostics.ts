import { type database, resolveSecret } from "@ha-manager/db";
import {
  bootstrapHost,
  type ConnectTarget,
  connectHost,
  type Diagnostic,
  failedDiagnostic,
  inspectHost,
  type Target,
} from "@ha-manager/ssh-executor";

const intervalMs = 5 * 60_000;
const includeTarget = { network: true, sshConnection: true } as const;

type Db = Awaited<ReturnType<typeof database>>;
type Server = NonNullable<Awaited<ReturnType<typeof loadServer>>>;

async function loadServer(db: Db, id: string) {
  return db.server.findUnique({ where: { id }, include: includeTarget });
}

async function loadBaseTarget(
  server: Server,
  secretId?: string,
): Promise<ConnectTarget | null> {
  const connection = server.sshConnection;
  if (!server.network) return null;
  if (!connection) return null;
  const privateKey = await resolveSecret(
    server.workspaceId,
    secretId ?? connection.secretId,
  );
  if (!privateKey) return null;
  return {
    address: connection.address,
    cidr: server.network.cidr,
    port: connection.port,
    username: connection.username,
    privateKey,
  };
}

async function loadTarget(
  server: Server,
  secretId?: string,
): Promise<Target | null> {
  const connection = server.sshConnection;
  if (!connection?.hostKey) return null;
  const base = await loadBaseTarget(server, secretId);
  return base ? { ...base, hostKey: connection.hostKey } : null;
}

async function inspectAndBootstrap(
  server: Server,
  jump: Target | undefined,
  knownHostKey?: string,
): Promise<{ outcome: Diagnostic; targets: ConnectTarget[] }> {
  const base = await loadBaseTarget(server);
  if (!base) {
    return {
      outcome: failedDiagnostic("E_SSH_AUTH"),
      targets: [],
    };
  }
  if (knownHostKey) {
    const trusted: Target = { ...base, hostKey: knownHostKey };
    const observed = await inspectHost(trusted, jump);
    if (observed.ssh !== "connected" || observed.code !== null)
      return { outcome: observed, targets: [base] };
    const facts = observed.facts;
    const needsBootstrap =
      facts?.docker !== "available" || !facts.composeVersion;
    if (!needsBootstrap) return { outcome: observed, targets: [base] };
    const bootstrap = await bootstrapHost(trusted, jump);
    if (bootstrap.bootstrap !== "installed" && bootstrap.bootstrap !== "ready")
      return { outcome: { ...observed, ...bootstrap }, targets: [base] };
    const after = await inspectHost(trusted, jump);
    return {
      outcome: { ...after, bootstrap: bootstrap.bootstrap },
      targets: [base],
    };
  }
  const observed = await connectHost(base, jump);
  const hostKey = observed.discoveredHostKey;
  if (observed.ssh !== "connected" || !hostKey)
    return { outcome: observed, targets: [base] };
  const facts = observed.facts;
  const needsBootstrap = facts?.docker !== "available" || !facts.composeVersion;
  if (!needsBootstrap) return { outcome: observed, targets: [base] };
  const trusted: Target = { ...base, hostKey };
  const bootstrap = await bootstrapHost(trusted, jump);
  if (bootstrap.bootstrap !== "installed" && bootstrap.bootstrap !== "ready")
    return { outcome: { ...observed, ...bootstrap }, targets: [base] };
  const after = await inspectHost(trusted, jump);
  return {
    outcome: {
      ...after,
      discoveredHostKey: hostKey,
      ...(observed.discoveredHostFingerprint
        ? { discoveredHostFingerprint: observed.discoveredHostFingerprint }
        : {}),
      bootstrap: bootstrap.bootstrap,
    },
    targets: [base],
  };
}

async function run(db: Db, server: Server, kind: string): Promise<Diagnostic> {
  const connection = server.sshConnection;
  if (!connection) return failedDiagnostic("E_SSH_HOST_KEY_UNKNOWN");
  if (kind !== "connect" && !connection.hostKey)
    return failedDiagnostic("E_SSH_HOST_KEY_UNKNOWN");
  if (connection.disabledAt && kind !== "revoke")
    return failedDiagnostic("E_SSH_DISABLED");
  let jump: Target | undefined;
  let primary: Target | null = null;
  let candidate: Target | null = null;
  const connectTargets: ConnectTarget[] = [];
  try {
    if (connection.bastionId) {
      const bastion = await loadServer(db, connection.bastionId);
      if (
        !bastion ||
        bastion.workspaceId !== server.workspaceId ||
        bastion.sshConnection?.bastionId ||
        bastion.sshConnection?.disabledAt
      ) {
        return failedDiagnostic("E_SSH_ROUTE");
      }
      jump = (await loadTarget(bastion)) ?? undefined;
      if (!jump) return failedDiagnostic("E_SSH_HOST_KEY_UNKNOWN");
    }

    if (kind === "connect") {
      const result = await inspectAndBootstrap(
        server,
        jump,
        connection.hostKey ?? undefined,
      );
      connectTargets.push(...result.targets);
      return result.outcome;
    }

    if (kind === "candidate" || kind === "rotate") {
      if (!connection.candidateSecretId)
        return failedDiagnostic("E_SSH_KEY_REVOKED");
      candidate = await loadTarget(server, connection.candidateSecretId);
      if (!candidate) return failedDiagnostic("E_SSH_KEY_REVOKED");
      const pending = await inspectHost(candidate, jump);
      if (pending.code !== null || kind === "candidate") return pending;
    }

    primary = await loadTarget(server);
    if (!primary) return failedDiagnostic("E_SSH_KEY_REVOKED");
    const observed = await inspectHost(primary, jump);
    if (
      (kind === "rotate" || kind === "revoke") &&
      observed.code === "E_SSH_AUTH"
    ) {
      return {
        ...observed,
        code: "E_SSH_KEY_REVOKED",
        revocationConfirmed: true,
      };
    }
    if (
      (kind === "rotate" || kind === "revoke") &&
      observed.ssh === "connected"
    )
      return { ...observed, code: "E_SSH_AUTH_STILL_VALID" };
    return observed;
  } finally {
    for (const target of [jump, primary, candidate, ...connectTargets])
      target?.privateKey.fill(0);
  }
}

export async function resetInterruptedDiagnostics(db: Db) {
  // Diagnostic jobs only read. An interrupted job cannot establish health after a restart.
  await db.sSHDiagnostic.updateMany({
    where: { state: "running" },
    data: {
      state: "interrupted",
      finishedAt: new Date(),
      outcome: failedDiagnostic("E_REMOTE_UNKNOWN"),
    },
  });
}

export async function scheduleDiagnostics(db: Db) {
  const cutoff = new Date(Date.now() - intervalMs);
  const servers = await db.server.findMany({
    where: {
      sshConnection: { verifiedAt: { not: null }, disabledAt: null },
      diagnostics: {
        none: {
          OR: [
            { queuedAt: { gt: cutoff } },
            { state: { in: ["queued", "running"] } },
          ],
        },
      },
    },
    select: { id: true },
    take: 20,
  });
  for (const { id } of servers) {
    await db.$executeRaw`INSERT INTO "SSHDiagnostic" (id, serverId, kind, state, requestId, queuedAt)
      VALUES (${crypto.randomUUID()}, ${id}, 'inspect', 'queued', ${crypto.randomUUID()}, ${new Date()}) ON CONFLICT DO NOTHING`;
  }
}

export async function runNextDiagnostic(db: Db): Promise<boolean> {
  const job = await db.sSHDiagnostic.findFirst({
    where: { state: "queued" },
    orderBy: { queuedAt: "asc" },
  });
  if (!job) return false;
  const started = await db.sSHDiagnostic.updateMany({
    where: { id: job.id, state: "queued" },
    data: { state: "running" },
  });
  if (!started.count) return false;
  const server = await loadServer(db, job.serverId);
  const connection = server?.sshConnection;
  let outcome: Diagnostic;
  try {
    outcome = server
      ? await run(db, server, job.kind)
      : failedDiagnostic("E_SSH_ROUTE");
  } catch {
    outcome = failedDiagnostic("E_REMOTE_UNKNOWN");
  }
  const finishedAt = new Date();
  await db.$transaction(async (tx) => {
    const current = await tx.sSHConnection.findUnique({
      where: { serverId: job.serverId },
    });
    if (connection?.updatedAt.getTime() !== current?.updatedAt.getTime()) {
      outcome = failedDiagnostic("E_REMOTE_UNKNOWN");
    }
    const storedOutcome: Diagnostic = {
      ssh: outcome.ssh,
      sftp: outcome.sftp,
      code: outcome.code,
      facts: outcome.facts,
      checkedAt: outcome.checkedAt,
      ...(outcome.revocationConfirmed
        ? { revocationConfirmed: true as const }
        : {}),
      ...(outcome.bootstrap ? { bootstrap: outcome.bootstrap } : {}),
      ...(outcome.bootstrapDetail
        ? { bootstrapDetail: outcome.bootstrapDetail }
        : {}),
    };
    await tx.sSHDiagnostic.update({
      where: { id: job.id },
      data: { state: "finished", outcome: storedOutcome, finishedAt },
    });
    if (job.kind === "inspect" || job.kind === "connect") {
      await tx.hostObservation.create({
        data: {
          serverId: job.serverId,
          checkedAt: finishedAt,
          expiresAt: new Date(finishedAt.getTime() + 2 * intervalMs),
          outcome: storedOutcome,
        },
      });
    }
    if (
      !current ||
      !server ||
      connection?.updatedAt.getTime() !== current.updatedAt.getTime()
    )
      return;
    if (
      job.kind === "connect" &&
      outcome.ssh === "connected" &&
      !current.verifiedAt
    ) {
      const hostKey = current.hostKey ?? outcome.discoveredHostKey;
      if (hostKey) {
        await tx.sSHConnection.update({
          where: { serverId: job.serverId },
          data: {
            hostKey,
            hostFingerprint:
              current.hostFingerprint ??
              outcome.discoveredHostFingerprint ??
              null,
            verifiedAt: finishedAt,
          },
        });
      }
    }
    if (job.kind === "candidate" && outcome.code === null) {
      await tx.sSHConnection.update({
        where: { serverId: job.serverId },
        data: { candidateVerifiedAt: finishedAt },
      });
    }
    if (
      job.kind === "rotate" &&
      outcome.revocationConfirmed === true &&
      current.candidatePublicKey &&
      current.candidateSecretId
    ) {
      await tx.sSHConnection.update({
        where: { serverId: job.serverId },
        data: {
          secretId: current.candidateSecretId,
          publicKey: current.candidatePublicKey,
          candidateSecretId: null,
          candidatePublicKey: null,
          candidateVerifiedAt: null,
        },
      });
      await tx.secret.deleteMany({
        where: { id: current.secretId, workspaceId: server.workspaceId },
      });
    }
    if (job.kind === "revoke" && outcome.revocationConfirmed === true) {
      await tx.sSHConnection.update({
        where: { serverId: job.serverId },
        data: { revokedAt: finishedAt },
      });
      await tx.secret.deleteMany({
        where: { id: current.secretId, workspaceId: server.workspaceId },
      });
    }
  });
  return true;
}
