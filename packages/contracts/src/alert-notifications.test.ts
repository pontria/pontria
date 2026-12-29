import { describe, expect, it } from "vitest";
import {
  alertNotificationSettingsView,
  alertNotificationUpdate,
} from "./alert-notifications";

const base = {
  enabled: true,
  provider: "smtp" as const,
  recipients: ["ops@example.com"],
  minSeverity: "warning" as const,
  fromAddress: "pontria@example.com",
  fromName: "Pontria",
  smtpHost: "smtp.example.com",
  smtpPort: 587,
  smtpSecure: "starttls" as const,
  smtpUsername: "mailer",
  smtpPassword: "secret",
  smtpTlsVerify: true,
  resendApiKey: null,
};

describe("alert notification contracts", () => {
  it("validates SMTP configuration and rejects duplicates and bad hosts", () => {
    expect(alertNotificationUpdate.safeParse(base).success).toBe(true);
    expect(
      alertNotificationUpdate.safeParse({
        ...base,
        provider: "resend",
        smtpHost: null,
        resendApiKey: "re_test",
      }).success,
    ).toBe(true);
    expect(
      alertNotificationUpdate.safeParse({
        ...base,
        recipients: ["ops@example.com", "OPS@example.com"],
      }).success,
    ).toBe(false);
    expect(
      alertNotificationUpdate.safeParse({
        ...base,
        smtpHost: "https://smtp.example.com",
      }).success,
    ).toBe(false);
    expect(
      alertNotificationUpdate.safeParse({
        ...base,
        smtpPort: 0,
      }).success,
    ).toBe(false);
  });

  it("validates the settings view including delivery history", () => {
    const now = new Date().toISOString();
    expect(
      alertNotificationSettingsView.safeParse({
        configured: true,
        enabled: true,
        provider: "resend",
        recipients: ["ops@example.com"],
        minSeverity: "critical",
        fromAddress: "pontria@example.com",
        fromName: null,
        smtpHost: null,
        smtpPort: 587,
        smtpSecure: "starttls",
        smtpUsername: null,
        hasSmtpPassword: false,
        smtpTlsVerify: true,
        hasResendApiKey: true,
        configurationError: null,
        updatedAt: now,
        recentDeliveries: [
          {
            id: "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
            alertId: null,
            kind: "test",
            provider: "resend",
            status: "sent",
            error: null,
            createdAt: now,
          },
        ],
      }).success,
    ).toBe(true);
  });
});
