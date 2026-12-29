import type { database } from "@ha-manager/db";
import { resolveAlertNotificationSettings } from "@ha-manager/db";
import {
  type EmailDeliveryConfig,
  type EmailMessage,
  escapeHtml,
  sendEmail,
} from "@ha-manager/notifications";

type Db = Awaited<ReturnType<typeof database>>;

const severityOrder: Record<string, number> = {
  info: 0,
  warning: 1,
  critical: 2,
};

const severityLabels: Record<string, string> = {
  info: "Information",
  warning: "Warning",
  critical: "Critical",
};

const ruleLabels: Record<string, string> = {
  ssh_stale: "Stale SSH observation",
  disk_low: "Low disk space",
  no_primary: "No primary identified",
  ambiguous_primary: "Ambiguous primary",
  no_quorum: "Quorum lost",
  replication_lag: "Replication lag",
  proxy_unhealthy: "Proxy replica unavailable",
  backup_stale: "Stale backup",
  backup_failed: "Failed backup",
  health_stale: "Stale health observation",
  restore_failed: "Failed restore",
  worker_stale: "Worker unavailable",
  recette_operationnelle: "Check alert",
};

const resourceKindLabels: Record<string, string> = {
  server: "Server",
  cluster: "Cluster",
  accessPoint: "Access point",
  backupPolicy: "Backup policy",
  backupRun: "Backup",
  restoreRun: "Restore",
  deployment: "Deployment",
  service: "Deployment",
  controlPlane: "Control Plane",
};

function publicBaseUrl() {
  return (
    process.env.HA_PUBLIC_URL?.trim() ||
    process.env.BETTER_AUTH_URL?.trim() ||
    "http://127.0.0.1:3000"
  );
}

function safeError(error: unknown) {
  const message =
    error instanceof Error ? error.message : "Unable to send email.";
  return message.replace(/\s+/g, " ").slice(0, 500);
}

function alertEmailMessage(input: {
  alert: {
    rule: string;
    severity: string;
    resourceKind: string;
    resourceId: string;
    message: string;
    firstSeenAt: Date;
    lastSeenAt: Date;
    id: string;
  };
  workspaceName: string;
  link: string;
}): Omit<EmailMessage, "idempotencyKey"> {
  const ruleLabel = ruleLabels[input.alert.rule] ?? input.alert.rule;
  const severityLabel =
    severityLabels[input.alert.severity] ?? input.alert.severity;
  const kindLabel =
    resourceKindLabels[input.alert.resourceKind] ?? input.alert.resourceKind;
  const subject = `[Pontria] [${severityLabel}] ${ruleLabel}`;
  const lines = [
    `Workspace: ${input.workspaceName}`,
    `Severity: ${severityLabel}`,
    `Rule: ${ruleLabel} (${input.alert.rule})`,
    `Resource: ${kindLabel} · ${input.alert.resourceId}`,
    ``,
    input.alert.message,
    ``,
    `First observed: ${input.alert.firstSeenAt.toISOString()}`,
    `Last observed: ${input.alert.lastSeenAt.toISOString()}`,
    ``,
    `Open monitoring: ${input.link}`,
  ];
  const text = lines.join("\n");
  const html = `<p><strong>Workspace:</strong> ${escapeHtml(input.workspaceName)}<br/><strong>Severity:</strong> ${escapeHtml(severityLabel)}<br/><strong>Rule:</strong> ${escapeHtml(ruleLabel)} (<code>${escapeHtml(input.alert.rule)}</code>)<br/><strong>Resource:</strong> ${escapeHtml(kindLabel)} · <code>${escapeHtml(input.alert.resourceId)}</code></p><p>${escapeHtml(input.alert.message)}</p><p><small>First observed: ${escapeHtml(input.alert.firstSeenAt.toISOString())}<br/>Last observed: ${escapeHtml(input.alert.lastSeenAt.toISOString())}</small></p><p><a href="${escapeHtml(input.link)}">Open monitoring</a></p>`;
  return { subject, text, html };
}

function deliveryConfig(
  config: NonNullable<
    Awaited<ReturnType<typeof resolveAlertNotificationSettings>>["config"]
  >,
): EmailDeliveryConfig {
  if (config.provider === "smtp") {
    if (!config.smtp) throw new Error("Incomplete SMTP configuration.");
    return {
      provider: "smtp",
      fromAddress: config.fromAddress,
      fromName: config.fromName,
      recipients: config.recipients,
      smtp: config.smtp,
    };
  }
  if (!config.resendApiKey) throw new Error("Missing Resend API key.");
  return {
    provider: "resend",
    fromAddress: config.fromAddress,
    fromName: config.fromName,
    recipients: config.recipients,
    resendApiKey: config.resendApiKey,
  };
}

export async function processAlertNotifications(db: Db) {
  const workspaces = await db.workspace.findMany({
    where: { alertNotificationSettings: { is: { enabled: true } } },
    select: { id: true, name: true },
  });
  for (const workspace of workspaces) {
    const resolved = await resolveAlertNotificationSettings(db, workspace.id);
    if (!resolved.config) {
      console.error(
        "Alert email configuration unavailable.",
        resolved.error ?? "unknown",
      );
      continue;
    }
    const config = resolved.config;
    const minRank = severityOrder[config.minSeverity] ?? 1;
    const alerts = await db.alert.findMany({
      where: {
        workspaceId: workspace.id,
        status: "open",
        notifiedAt: null,
      },
      orderBy: { lastSeenAt: "asc" },
      take: 20,
    });
    for (const alert of alerts) {
      if ((severityOrder[alert.severity] ?? 0) < minRank) continue;
      if (alert.snoozedUntil && alert.snoozedUntil > new Date()) continue;
      const recentFailure = await db.alertNotification.findFirst({
        where: {
          workspaceId: workspace.id,
          alertId: alert.id,
          kind: "alert",
          status: "failed",
          createdAt: { gte: new Date(Date.now() - 60_000) },
        },
        select: { id: true },
      });
      if (recentFailure) continue;
      const key =
        alert.notificationKey ??
        `alert-${alert.id}-${alert.firstSeenAt.getTime()}`;
      const message = alertEmailMessage({
        alert,
        workspaceName: workspace.name,
        link: `${publicBaseUrl()}/app/monitoring`,
      });
      try {
        await sendEmail(deliveryConfig(config), {
          ...message,
          idempotencyKey: `pontria-alert/${key}`,
        });
        const sentAt = new Date();
        await db.$transaction([
          db.alertNotification.create({
            data: {
              workspaceId: workspace.id,
              alertId: alert.id,
              kind: "alert",
              provider: config.provider,
              status: "sent",
              createdAt: sentAt,
            },
          }),
          db.alert.updateMany({
            where: { id: alert.id, status: "open" },
            data: { notifiedAt: sentAt },
          }),
        ]);
      } catch (error) {
        await db.alertNotification.create({
          data: {
            workspaceId: workspace.id,
            alertId: alert.id,
            kind: "alert",
            provider: config.provider,
            status: "failed",
            error: safeError(error),
            createdAt: new Date(),
          },
        });
      }
    }
  }
}
