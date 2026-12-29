"use client";

import type {
  alertNotificationSettingsView,
  alertNotificationTestResult,
} from "@ha-manager/contracts";
import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Badge } from "@ha-manager/ui/badge";
import { Button } from "@ha-manager/ui/button";
import {
  CheckCircle2,
  ChevronRight,
  TriangleAlert,
} from "@ha-manager/ui/icons";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@ha-manager/ui/select";
import { Skeleton } from "@ha-manager/ui/skeleton";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import type { z } from "zod";
import { useTranslations } from "../../../lib/i18n/client";
import { Field, FormField } from "../field";
import { formatDateTime } from "../format";
import { apiRequest } from "../operations-ui";

type Settings = z.infer<typeof alertNotificationSettingsView>;
type TestResult = z.infer<typeof alertNotificationTestResult>;

function splitRecipients(value: string) {
  return value
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function AlertEmailForm({ editable }: { editable: boolean }) {
  const t = useTranslations();
  const providerId = useId();
  const severityId = useId();
  const secureId = useId();
  const [settings, setSettings] = useState<Settings>();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [provider, setProvider] = useState<"smtp" | "resend">("smtp");
  const [recipients, setRecipients] = useState("");
  const [minSeverity, setMinSeverity] = useState<
    "info" | "warning" | "critical"
  >("warning");
  const [fromAddress, setFromAddress] = useState("");
  const [fromName, setFromName] = useState("");
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("587");
  const [smtpSecure, setSmtpSecure] = useState<"tls" | "starttls" | "none">(
    "starttls",
  );
  const [smtpUsername, setSmtpUsername] = useState("");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [smtpTlsVerify, setSmtpTlsVerify] = useState(true);
  const [resendApiKey, setResendApiKey] = useState("");
  const [pending, setPending] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  const applySettings = useCallback((next: Settings) => {
    setSettings(next);
    setEnabled(next.enabled);
    setProvider(next.provider);
    setRecipients(next.recipients.join(", "));
    setMinSeverity(next.minSeverity);
    setFromAddress(next.fromAddress ?? "");
    setFromName(next.fromName ?? "");
    setSmtpHost(next.smtpHost ?? "");
    setSmtpPort(String(next.smtpPort || 587));
    setSmtpSecure(next.smtpSecure);
    setSmtpUsername(next.smtpUsername ?? "");
    setSmtpPassword("");
    setSmtpTlsVerify(next.smtpTlsVerify);
    setResendApiKey("");
  }, []);

  const load = useCallback(async () => {
    try {
      applySettings(await apiRequest<Settings>("/alert-notifications"));
      setError("");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Email alert configuration unavailable."),
      );
    } finally {
      setLoading(false);
    }
  }, [applySettings, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFeedback("");
    setError("");
    try {
      const parsedPort = Number(smtpPort);
      const saved = await apiRequest<Settings>("/alert-notifications", {
        method: "PUT",
        body: {
          enabled,
          provider,
          recipients: splitRecipients(recipients),
          minSeverity,
          fromAddress: fromAddress.trim(),
          fromName: fromName.trim() || null,
          smtpHost: provider === "smtp" ? smtpHost.trim() || null : null,
          smtpPort: Number.isInteger(parsedPort) ? parsedPort : 0,
          smtpSecure,
          smtpUsername:
            provider === "smtp" ? smtpUsername.trim() || null : null,
          smtpPassword: smtpPassword ? smtpPassword : null,
          smtpTlsVerify,
          resendApiKey: resendApiKey ? resendApiKey : null,
        },
      });
      applySettings(saved);
      setFeedback(
        saved.enabled
          ? t("Saved. New alerts will be sent by email.")
          : t("Saved. Email notifications are disabled."),
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Saving failed. Please try again."),
      );
    } finally {
      setPending(false);
    }
  }

  async function test() {
    setTesting(true);
    setFeedback("");
    setError("");
    try {
      const result = await apiRequest<TestResult>("/alert-notifications/test", {
        method: "POST",
        body: {},
      });
      setFeedback(
        t("Test email sent via {provider}.", {
          provider: result.provider === "smtp" ? "SMTP" : "Resend",
        }),
      );
      await load();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("The test email could not be sent."),
      );
      await load();
    } finally {
      setTesting(false);
    }
  }

  if (loading)
    return (
      <div className="grid max-w-2xl gap-3">
        <Skeleton className="h-8 w-full rounded-lg" />
        <Skeleton className="h-8 w-full rounded-lg" />
        <Skeleton className="h-8 w-full rounded-lg" />
      </div>
    );

  const hasSmtpPassword = Boolean(settings?.hasSmtpPassword);
  const hasResendApiKey = Boolean(settings?.hasResendApiKey);

  return (
    <div className="grid max-w-2xl gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          size="sm"
          variant={
            settings?.enabled && settings.configured
              ? "success"
              : settings?.configured
                ? "secondary"
                : "secondary"
          }
        >
          {settings?.enabled && settings.configured
            ? t("Alert emails enabled")
            : settings?.configured
              ? t("Configured, disabled")
              : t("Not configured")}
        </Badge>
        {settings?.configurationError && (
          <span className="text-destructive text-xs">
            {settings.configurationError}
          </span>
        )}
      </div>
      <p className="text-muted-foreground text-sm leading-relaxed">
        {t(
          "An email is sent for each new alert, severity escalation, reopening after resolution, or end of silence, based on the minimum severity. Acknowledged, resolved, or silenced alerts are not resent. Saving with the option enabled marks already open alerts as known.",
        )}
      </p>
      {error && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Action failed")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      )}
      <form className="grid gap-4" onSubmit={submit}>
        <label className="flex w-fit cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11">
          <input
            checked={enabled}
            className="size-4 accent-primary"
            disabled={!editable}
            name="enabled"
            onChange={(event) => setEnabled(event.target.checked)}
            type="checkbox"
          />
          {t("Enable email notifications")}
        </label>
        <div className="grid gap-4 sm:grid-cols-6">
          <FormField
            className="sm:col-span-3"
            htmlFor={providerId}
            label={t("Provider")}
            required
          >
            <Select
              disabled={!editable}
              items={[
                { value: "smtp", label: t("SMTP (self-hosted)") },
                { value: "resend", label: t("Resend (API)") },
              ]}
              onValueChange={(next) => {
                if (next === "smtp" || next === "resend") setProvider(next);
              }}
              value={provider}
            >
              <SelectTrigger id={providerId}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="smtp">{t("SMTP (self-hosted)")}</SelectItem>
                <SelectItem value="resend">{t("Resend (API)")}</SelectItem>
              </SelectPopup>
            </Select>
          </FormField>
          <FormField
            className="sm:col-span-3"
            htmlFor={severityId}
            label={t("Minimum severity")}
            required
          >
            <Select
              disabled={!editable}
              items={[
                { value: "info", label: t("Information") },
                { value: "warning", label: t("Warning") },
                { value: "critical", label: t("Critical") },
              ]}
              onValueChange={(next) => {
                if (
                  next === "info" ||
                  next === "warning" ||
                  next === "critical"
                )
                  setMinSeverity(next);
              }}
              value={minSeverity}
            >
              <SelectTrigger id={severityId}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="info">{t("Information")}</SelectItem>
                <SelectItem value="warning">{t("Warning")}</SelectItem>
                <SelectItem value="critical">{t("Critical")}</SelectItem>
              </SelectPopup>
            </Select>
          </FormField>
          <Field
            className="sm:col-span-6"
            label={t("Recipients")}
            name="recipients"
            onChange={(event) => setRecipients(event.target.value)}
            placeholder={t("ops@example.com, on-call@example.com")}
            readOnly={!editable}
            required
            value={recipients}
          />
          <Field
            className="sm:col-span-3"
            label={t("Sender (address)")}
            name="fromAddress"
            onChange={(event) => setFromAddress(event.target.value)}
            placeholder="pontria@example.com"
            readOnly={!editable}
            required
            type="email"
            value={fromAddress}
          />
          <Field
            className="sm:col-span-3"
            label={t("Sender (name)")}
            name="fromName"
            onChange={(event) => setFromName(event.target.value)}
            placeholder="Pontria"
            readOnly={!editable}
            required={false}
            value={fromName}
          />
          {provider === "smtp" ? (
            <>
              <Field
                className="sm:col-span-4"
                label={t("SMTP server")}
                name="smtpHost"
                onChange={(event) => setSmtpHost(event.target.value)}
                placeholder="smtp.example.com"
                readOnly={!editable}
                required
                value={smtpHost}
              />
              <Field
                className="sm:col-span-2"
                label={t("Port")}
                max={65535}
                min={1}
                name="smtpPort"
                onChange={(event) => setSmtpPort(event.target.value)}
                readOnly={!editable}
                required
                type="number"
                value={smtpPort}
              />
              <FormField
                className="sm:col-span-3"
                htmlFor={secureId}
                label={t("TLS security")}
                required
              >
                <Select
                  disabled={!editable}
                  items={[
                    { value: "starttls", label: t("STARTTLS (587)") },
                    { value: "tls", label: t("Implicit TLS (465)") },
                    { value: "none", label: t("None (internal network)") },
                  ]}
                  onValueChange={(next) => {
                    if (
                      next === "tls" ||
                      next === "starttls" ||
                      next === "none"
                    )
                      setSmtpSecure(next);
                  }}
                  value={smtpSecure}
                >
                  <SelectTrigger id={secureId}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="starttls">
                      {t("STARTTLS (587)")}
                    </SelectItem>
                    <SelectItem value="tls">
                      {t("Implicit TLS (465)")}
                    </SelectItem>
                    <SelectItem value="none">
                      {t("None (internal network)")}
                    </SelectItem>
                  </SelectPopup>
                </Select>
              </FormField>
              <Field
                className="sm:col-span-3"
                label={t("SMTP username")}
                name="smtpUsername"
                onChange={(event) => setSmtpUsername(event.target.value)}
                placeholder={t("Optional")}
                readOnly={!editable}
                required={false}
                value={smtpUsername}
              />
              <Field
                autoComplete="new-password"
                className="sm:col-span-3"
                label={t("SMTP password")}
                name="smtpPassword"
                onChange={(event) => setSmtpPassword(event.target.value)}
                placeholder={hasSmtpPassword ? "••••••••" : t("Password")}
                readOnly={!editable}
                required={false}
                revealable
                type="password"
                value={smtpPassword}
              />
              <label className="flex w-fit cursor-pointer items-center gap-2 text-sm sm:col-span-6 pointer-coarse:min-h-11">
                <input
                  checked={smtpTlsVerify}
                  className="size-4 accent-primary"
                  disabled={!editable}
                  name="smtpTlsVerify"
                  onChange={(event) => setSmtpTlsVerify(event.target.checked)}
                  type="checkbox"
                />
                {t("Verify the SMTP server TLS certificate")}
              </label>
              {hasSmtpPassword && (
                <p className="text-muted-foreground text-xs sm:col-span-6">
                  {t("Leave the password empty to keep the stored one.")}
                </p>
              )}
            </>
          ) : (
            <Field
              autoComplete="new-password"
              className="sm:col-span-6"
              label={t("Resend API key")}
              name="resendApiKey"
              onChange={(event) => setResendApiKey(event.target.value)}
              placeholder={hasResendApiKey ? "••••••••" : "re_…"}
              readOnly={!editable}
              required={false}
              revealable
              type="password"
              value={resendApiKey}
            />
          )}
          {provider === "resend" && hasResendApiKey && (
            <p className="text-muted-foreground text-xs sm:col-span-6">
              {t(
                "Leave the key empty to keep the stored one. The sender address domain must be verified in Resend.",
              )}
            </p>
          )}
        </div>
        {editable && (
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={pending} loading={pending} type="submit">
              {t("Save")}
            </Button>
            <Button
              disabled={pending || testing || !settings?.configured}
              loading={testing}
              onClick={() => void test()}
              type="button"
              variant="outline"
            >
              {t("Send test email")}
            </Button>
            <p
              aria-live="polite"
              className="flex items-center gap-1.5 text-muted-foreground text-sm"
            >
              {feedback && (
                <CheckCircle2
                  aria-hidden="true"
                  className="size-4 text-success"
                />
              )}
              {feedback}
            </p>
          </div>
        )}
      </form>
      {settings?.recentDeliveries && settings.recentDeliveries.length > 0 && (
        <details className="group">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-md text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <ChevronRight
              aria-hidden="true"
              className="size-4 transition-transform group-open:rotate-90"
            />
            {t("Recent deliveries ({count})", {
              count: settings.recentDeliveries.length,
            })}
          </summary>
          <ul className="mt-3 grid gap-2 text-xs">
            {settings.recentDeliveries.slice(0, 5).map((delivery) => (
              <li
                className="grid gap-0.5 rounded-lg border px-3 py-2"
                key={delivery.id}
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span
                    className={
                      delivery.status === "sent"
                        ? "font-medium text-success"
                        : "font-medium text-destructive"
                    }
                  >
                    {delivery.status === "sent" ? t("Sent") : t("Failed")}
                  </span>
                  <span className="text-muted-foreground">
                    {delivery.kind === "test" ? t("Test") : t("Alert")} ·{" "}
                    {delivery.provider.toUpperCase()} ·{" "}
                    {formatDateTime(delivery.createdAt)}
                  </span>
                </span>
                {delivery.error && (
                  <span className="wrap-anywhere text-destructive">
                    {delivery.error}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
