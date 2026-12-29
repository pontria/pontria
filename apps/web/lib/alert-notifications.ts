import {
  alertNotificationSettingsView,
  alertNotificationTestResult,
  alertNotificationUpdate,
} from "@ha-manager/contracts";
import {
  database,
  resolveAlertNotificationSettings,
  resolveSecret,
  secretRecord,
} from "@ha-manager/db";
import {
  type EmailDeliveryConfig,
  escapeHtml,
  sendEmail,
} from "@ha-manager/notifications";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { type Environment, fail, requirePermission } from "./api";

type Db = Awaited<ReturnType<typeof database>>;

function parseRecipients(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function deliveryDto(row: {
  id: string;
  alertId: string | null;
  kind: string;
  provider: string;
  status: string;
  error: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    alertId: row.alertId,
    kind: row.kind === "test" ? ("test" as const) : ("alert" as const),
    provider: row.provider,
    status: row.status === "sent" ? ("sent" as const) : ("failed" as const),
    error: row.error,
    createdAt: row.createdAt.toISOString(),
  };
}

async function settingsView(db: Db, workspaceId: string) {
  const resolved = await resolveAlertNotificationSettings(db, workspaceId);
  const row = resolved.row;
  const deliveries = await db.alertNotification.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const provider =
    row?.provider === "resend" || row?.provider === "smtp"
      ? row.provider
      : "smtp";
  const minSeverity =
    row?.minSeverity === "info" ||
    row?.minSeverity === "warning" ||
    row?.minSeverity === "critical"
      ? row.minSeverity
      : "warning";
  const smtpSecure =
    row?.smtpSecure === "tls" ||
    row?.smtpSecure === "starttls" ||
    row?.smtpSecure === "none"
      ? row.smtpSecure
      : "starttls";
  return alertNotificationSettingsView.parse({
    configured: Boolean(resolved.config),
    enabled: row?.enabled ?? false,
    provider,
    recipients: row ? parseRecipients(row.recipients) : [],
    minSeverity,
    fromAddress: row?.fromAddress ?? null,
    fromName: row?.fromName ?? null,
    smtpHost: row?.smtpHost ?? null,
    smtpPort: row?.smtpPort ?? 587,
    smtpSecure,
    smtpUsername: row?.smtpUsername ?? null,
    hasSmtpPassword: Boolean(row?.smtpPasswordSecretId),
    smtpTlsVerify: row?.smtpTlsVerify ?? true,
    hasResendApiKey: Boolean(row?.resendApiKeySecretId),
    configurationError: resolved.error,
    updatedAt: row?.updatedAt.toISOString() ?? null,
    recentDeliveries: deliveries.map(deliveryDto),
  });
}

function publicBaseUrl() {
  return (
    process.env.HA_PUBLIC_URL?.trim() ||
    process.env.BETTER_AUTH_URL?.trim() ||
    "http://127.0.0.1:3000"
  );
}

function emailDeliveryConfig(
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

function safeError(error: unknown) {
  const message =
    error instanceof Error ? error.message : "Unable to send email.";
  return message.replace(/\s+/g, " ").slice(0, 500);
}

export function registerAlertNotifications(api: OpenAPIHono<Environment>) {
  for (const [method, path, status] of [
    ["get", "/alert-notifications", 200],
    ["put", "/alert-notifications", 200],
    ["post", "/alert-notifications/test", 200],
  ] as const) {
    api.openAPIRegistry.registerPath({
      method,
      path,
      responses: {
        [status]: { description: "Alert email notification settings" },
        401: { description: "Authentication required" },
        403: { description: "Permission denied" },
        422: { description: "Invalid configuration" },
      },
    });
  }

  api.get(
    "/alert-notifications",
    requirePermission("workspace:read"),
    async (c) => {
      const db = await database();
      return c.json(await settingsView(db, c.get("actor").workspaceId), 200);
    },
  );

  api.put(
    "/alert-notifications",
    requirePermission("workspace:edit"),
    async (c) => {
      const input = alertNotificationUpdate.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!input.success)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          input.error.issues[0]?.message ??
            "Invalid email alert configuration.",
        );
      const db = await database();
      const actor = c.get("actor");
      const data = input.data;
      const existing = await db.alertNotificationSettings.findUnique({
        where: { workspaceId: actor.workspaceId },
      });
      const newPassword = data.smtpPassword ?? null;
      const newResendKey = data.resendApiKey ?? null;
      if (
        data.provider === "smtp" &&
        data.smtpUsername &&
        !newPassword &&
        !existing?.smtpPasswordSecretId
      )
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "An SMTP password is required to save this server.",
        );
      if (
        data.provider === "resend" &&
        !newResendKey &&
        !existing?.resendApiKeySecretId
      )
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          "A Resend API key is required to save this configuration.",
        );
      const reusedSecret =
        data.provider === "smtp" && data.smtpUsername && !newPassword
          ? {
              id: existing?.smtpPasswordSecretId ?? "",
              label: "SMTP password",
            }
          : data.provider === "resend" && !newResendKey
            ? {
                id: existing?.resendApiKeySecretId ?? "",
                label: "Resend API key",
              }
            : null;
      if (reusedSecret?.id) {
        const raw = await resolveSecret(actor.workspaceId, reusedSecret.id);
        if (!raw)
          return fail(
            c,
            422,
            "E_PREFLIGHT_INVALID",
            `The saved secret (${reusedSecret.label}) was not found. Enter it again.`,
          );
        raw.fill(0);
      }
      let smtpSecret: ReturnType<typeof secretRecord> | null = null;
      if (newPassword) {
        const raw = Buffer.from(newPassword, "utf8");
        try {
          smtpSecret = secretRecord(actor.workspaceId, "alert_smtp", raw);
        } finally {
          raw.fill(0);
        }
      }
      let resendSecret: ReturnType<typeof secretRecord> | null = null;
      if (newResendKey) {
        const raw = Buffer.from(newResendKey, "utf8");
        try {
          resendSecret = secretRecord(actor.workspaceId, "alert_resend", raw);
        } finally {
          raw.fill(0);
        }
      }
      const now = new Date();
      const recipients = data.recipients.map((entry) =>
        entry.trim().toLowerCase(),
      );
      await db.$transaction(async (tx) => {
        if (smtpSecret) await tx.secret.create({ data: smtpSecret });
        if (resendSecret) await tx.secret.create({ data: resendSecret });
        if (smtpSecret && existing?.smtpPasswordSecretId)
          await tx.secret.deleteMany({
            where: {
              id: existing.smtpPasswordSecretId,
              workspaceId: actor.workspaceId,
            },
          });
        if (resendSecret && existing?.resendApiKeySecretId)
          await tx.secret.deleteMany({
            where: {
              id: existing.resendApiKeySecretId,
              workspaceId: actor.workspaceId,
            },
          });
        const smtpPasswordSecretId =
          smtpSecret?.id ?? existing?.smtpPasswordSecretId ?? null;
        const resendApiKeySecretId =
          resendSecret?.id ?? existing?.resendApiKeySecretId ?? null;
        await tx.alertNotificationSettings.upsert({
          where: { workspaceId: actor.workspaceId },
          create: {
            workspaceId: actor.workspaceId,
            enabled: data.enabled,
            provider: data.provider,
            recipients,
            minSeverity: data.minSeverity,
            fromAddress: data.fromAddress.trim().toLowerCase(),
            fromName: data.fromName?.trim() || null,
            smtpHost: data.smtpHost?.trim() || null,
            smtpPort: data.smtpPort,
            smtpSecure: data.smtpSecure,
            smtpUsername: data.smtpUsername?.trim() || null,
            smtpPasswordSecretId,
            smtpTlsVerify: data.smtpTlsVerify,
            resendApiKeySecretId,
          },
          update: {
            enabled: data.enabled,
            provider: data.provider,
            recipients,
            minSeverity: data.minSeverity,
            fromAddress: data.fromAddress.trim().toLowerCase(),
            fromName: data.fromName?.trim() || null,
            smtpHost: data.smtpHost?.trim() || null,
            smtpPort: data.smtpPort,
            smtpSecure: data.smtpSecure,
            smtpUsername: data.smtpUsername?.trim() || null,
            smtpPasswordSecretId,
            smtpTlsVerify: data.smtpTlsVerify,
            resendApiKeySecretId,
            updatedAt: now,
          },
        });
        if (data.enabled)
          await tx.alert.updateMany({
            where: {
              workspaceId: actor.workspaceId,
              status: "open",
              notifiedAt: null,
            },
            data: { notifiedAt: now },
          });
        await tx.audit.create({
          data: {
            workspaceId: actor.workspaceId,
            actorId: actor.userId,
            action: "alert_notifications.updated",
            outcome: "success",
            requestId: c.get("requestId"),
            targetId: actor.workspaceId,
          },
        });
      });
      return c.json(await settingsView(db, actor.workspaceId), 200);
    },
  );

  api.post(
    "/alert-notifications/test",
    requirePermission("workspace:edit"),
    async (c) => {
      const db = await database();
      const actor = c.get("actor");
      const resolved = await resolveAlertNotificationSettings(
        db,
        actor.workspaceId,
      );
      if (!resolved.config)
        return fail(
          c,
          422,
          "E_PREFLIGHT_INVALID",
          resolved.error ?? "The email alert configuration is incomplete.",
        );
      const workspace = await db.workspace.findUnique({
        where: { id: actor.workspaceId },
        select: { name: true },
      });
      const link = `${publicBaseUrl()}/app/monitoring`;
      const subject = "[Pontria] Test email";
      const text = [
        `Hello,`,
        ``,
        `This is a test email sent by Pontria for workspace ${workspace?.name ?? "Pontria"}.`,
        `If you receive this message, email alert configuration is working.`,
        ``,
        `Monitoring: ${link}`,
      ].join("\n");
      const html = `<p>Hello,</p><p>This is a test email sent by Pontria for workspace <strong>${escapeHtml(workspace?.name ?? "Pontria")}</strong>.</p><p>If you receive this message, email alert configuration is working.</p><p><a href="${escapeHtml(link)}">Open monitoring</a></p>`;
      const provider = resolved.config.provider;
      try {
        const result = await sendEmail(emailDeliveryConfig(resolved.config), {
          subject,
          text,
          html,
          idempotencyKey: `pontria-test/${actor.workspaceId}/${Date.now()}`,
        });
        await db.$transaction([
          db.alertNotification.create({
            data: {
              workspaceId: actor.workspaceId,
              kind: "test",
              provider,
              status: "sent",
            },
          }),
          db.audit.create({
            data: {
              workspaceId: actor.workspaceId,
              actorId: actor.userId,
              action: "alert_notifications.tested",
              outcome: "success",
              requestId: c.get("requestId"),
              targetId: actor.workspaceId,
            },
          }),
        ]);
        return c.json(
          alertNotificationTestResult.parse({
            sent: true,
            provider,
            messageId: result.messageId,
          }),
          200,
        );
      } catch (error) {
        const message = safeError(error);
        await db.$transaction([
          db.alertNotification.create({
            data: {
              workspaceId: actor.workspaceId,
              kind: "test",
              provider,
              status: "failed",
              error: message,
            },
          }),
          db.audit.create({
            data: {
              workspaceId: actor.workspaceId,
              actorId: actor.userId,
              action: "alert_notifications.tested",
              outcome: "failed",
              requestId: c.get("requestId"),
              targetId: actor.workspaceId,
            },
          }),
        ]);
        return fail(c, 422, "E_DELIVERY_FAILED", `Unable to send: ${message}`);
      }
    },
  );
}
