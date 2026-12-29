import { z } from "zod";
import { resourceId, timestamp } from "./resources";

const email = z.email().max(254);
const hostPattern =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|[0-9a-f:]+)$/i;

export const alertNotificationUpdate = z
  .strictObject({
    enabled: z.boolean(),
    provider: z.enum(["smtp", "resend"]),
    recipients: z.array(email).min(1).max(20),
    minSeverity: z.enum(["info", "warning", "critical"]),
    fromAddress: email,
    fromName: z.string().trim().max(100).nullable(),
    smtpHost: z.string().trim().min(1).max(253).nullable(),
    smtpPort: z.int().min(1).max(65535),
    smtpSecure: z.enum(["tls", "starttls", "none"]),
    smtpUsername: z.string().trim().max(254).nullable(),
    smtpPassword: z.string().min(1).max(512).nullable().optional(),
    smtpTlsVerify: z.boolean(),
    resendApiKey: z.string().min(1).max(512).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    const normalized = value.recipients.map((entry) => entry.toLowerCase());
    if (new Set(normalized).size !== normalized.length)
      ctx.addIssue({
        code: "custom",
        path: ["recipients"],
        message: "Recipients must be unique.",
      });
    if (value.provider === "smtp") {
      if (!value.smtpHost || !hostPattern.test(value.smtpHost))
        ctx.addIssue({
          code: "custom",
          path: ["smtpHost"],
          message:
            "The SMTP server must be a hostname or IP address without scheme or path.",
        });
    }
  });

export const alertNotificationDeliveryView = z.strictObject({
  id: resourceId,
  alertId: resourceId.nullable(),
  kind: z.enum(["alert", "test"]),
  provider: z.string(),
  status: z.enum(["sent", "failed"]),
  error: z.string().nullable(),
  createdAt: timestamp,
});

export const alertNotificationSettingsView = z.strictObject({
  configured: z.boolean(),
  enabled: z.boolean(),
  provider: z.enum(["smtp", "resend"]),
  recipients: z.array(email),
  minSeverity: z.enum(["info", "warning", "critical"]),
  fromAddress: z.string().nullable(),
  fromName: z.string().nullable(),
  smtpHost: z.string().nullable(),
  smtpPort: z.int(),
  smtpSecure: z.enum(["tls", "starttls", "none"]),
  smtpUsername: z.string().nullable(),
  hasSmtpPassword: z.boolean(),
  smtpTlsVerify: z.boolean(),
  hasResendApiKey: z.boolean(),
  configurationError: z.string().nullable(),
  updatedAt: timestamp.nullable(),
  recentDeliveries: z.array(alertNotificationDeliveryView),
});

export const alertNotificationTestResult = z.strictObject({
  sent: z.literal(true),
  provider: z.enum(["smtp", "resend"]),
  messageId: z.string().nullable(),
});
