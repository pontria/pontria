import type { PrismaClient } from "./generated/client";
import { resolveSecret } from "./vault";

export type AlertNotificationProvider = "smtp" | "resend";
export type AlertNotificationSeverity = "info" | "warning" | "critical";
export type AlertNotificationSecure = "tls" | "starttls" | "none";

export type AlertNotificationRow = {
  id: string;
  workspaceId: string;
  enabled: boolean;
  provider: string;
  recipients: unknown;
  minSeverity: string;
  fromAddress: string | null;
  fromName: string | null;
  smtpHost: string | null;
  smtpPort: number;
  smtpSecure: string;
  smtpUsername: string | null;
  smtpPasswordSecretId: string | null;
  smtpTlsVerify: boolean;
  resendApiKeySecretId: string | null;
  updatedAt: Date;
};

export type AlertNotificationConfig = {
  provider: AlertNotificationProvider;
  recipients: string[];
  minSeverity: AlertNotificationSeverity;
  fromAddress: string;
  fromName: string | null;
  smtp: {
    host: string;
    port: number;
    secure: AlertNotificationSecure;
    username: string | null;
    password: string | null;
    tlsVerify: boolean;
  } | null;
  resendApiKey: string | null;
};

export type WorkspaceAlertNotificationSettings = {
  row: AlertNotificationRow | null;
  config: AlertNotificationConfig | null;
  error: string | null;
};

const hostPattern =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|[0-9a-f:]+)$/i;

function parseRecipients(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const recipients = value.filter(
    (entry): entry is string => typeof entry === "string" && entry.length > 0,
  );
  if (recipients.length !== value.length) return null;
  return recipients;
}

export async function resolveAlertNotificationSettings(
  db: PrismaClient,
  workspaceId: string,
): Promise<WorkspaceAlertNotificationSettings> {
  const row = await db.alertNotificationSettings.findUnique({
    where: { workspaceId },
  });
  if (!row) return { row: null, config: null, error: null };
  const provider =
    row.provider === "resend"
      ? "resend"
      : row.provider === "smtp"
        ? "smtp"
        : null;
  const minSeverity =
    row.minSeverity === "info" ||
    row.minSeverity === "warning" ||
    row.minSeverity === "critical"
      ? row.minSeverity
      : null;
  const recipients = parseRecipients(row.recipients);
  const fromAddress = row.fromAddress?.trim();
  if (!provider || !minSeverity)
    return {
      row,
      config: null,
      error: "Invalid email alert configuration.",
    };
  if (!recipients || recipients.length === 0)
    return {
      row,
      config: null,
      error: "No alert recipient configured.",
    };
  if (!fromAddress)
    return {
      row,
      config: null,
      error: "Missing sender address.",
    };
  if (provider === "smtp") {
    const host = row.smtpHost?.trim() ?? "";
    if (!hostPattern.test(host))
      return {
        row,
        config: null,
        error: "Invalid SMTP server.",
      };
    if (
      !Number.isInteger(row.smtpPort) ||
      row.smtpPort < 1 ||
      row.smtpPort > 65535
    )
      return { row, config: null, error: "Invalid SMTP port." };
    const secure =
      row.smtpSecure === "tls" ||
      row.smtpSecure === "starttls" ||
      row.smtpSecure === "none"
        ? row.smtpSecure
        : null;
    if (!secure) return { row, config: null, error: "Invalid SMTP TLS mode." };
    const username = row.smtpUsername?.trim() || null;
    let password: string | null = null;
    if (username && row.smtpPasswordSecretId) {
      let raw: Buffer | null = null;
      try {
        raw = await resolveSecret(workspaceId, row.smtpPasswordSecretId);
        if (!raw)
          return {
            row,
            config: null,
            error: "Saved SMTP password not found.",
          };
        password = raw.toString("utf8");
        if (!password)
          return {
            row,
            config: null,
            error: "Saved SMTP password is empty.",
          };
      } catch (error) {
        return {
          row,
          config: null,
          error:
            error instanceof Error
              ? error.message
              : "Unreadable SMTP password.",
        };
      } finally {
        raw?.fill(0);
      }
    }
    return {
      row,
      config: {
        provider,
        recipients,
        minSeverity,
        fromAddress,
        fromName: row.fromName?.trim() || null,
        smtp: {
          host,
          port: row.smtpPort,
          secure,
          username,
          password,
          tlsVerify: row.smtpTlsVerify,
        },
        resendApiKey: null,
      },
      error: null,
    };
  }
  let apiKey: string | null = null;
  if (row.resendApiKeySecretId) {
    let raw: Buffer | null = null;
    try {
      raw = await resolveSecret(workspaceId, row.resendApiKeySecretId);
      if (!raw)
        return {
          row,
          config: null,
          error: "Saved Resend API key not found.",
        };
      apiKey = raw.toString("utf8");
      if (!apiKey)
        return {
          row,
          config: null,
          error: "Saved Resend API key is empty.",
        };
    } catch (error) {
      return {
        row,
        config: null,
        error:
          error instanceof Error ? error.message : "Unreadable Resend API key.",
      };
    } finally {
      raw?.fill(0);
    }
  }
  if (!apiKey) return { row, config: null, error: "Missing Resend API key." };
  return {
    row,
    config: {
      provider,
      recipients,
      minSeverity,
      fromAddress,
      fromName: row.fromName?.trim() || null,
      smtp: null,
      resendApiKey: apiKey,
    },
    error: null,
  };
}
