"use client";

import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Badge } from "@ha-manager/ui/badge";
import { Button } from "@ha-manager/ui/button";
import { CheckCircle2, TriangleAlert } from "@ha-manager/ui/icons";
import { type ReactNode, useState } from "react";
import { useTranslations } from "../../lib/i18n/client";
import type { Translate } from "../../lib/i18n/translate";
import { CopyButton } from "./copy-button";
import { formatDateTime } from "./format";
import { Section } from "./section";
import { StatusBadge } from "./status-badge";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-foreground/70 text-xs">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

const safetyLabels: Record<string, string> = {
  read: "Read only",
  reversible: "Reversible",
  compensable: "Compensable",
  "forward-only": "No rollback",
  destructive: "Destructive",
};

function safetyLabel(value: string, t: Translate) {
  return t(safetyLabels[value] ?? "Controlled action");
}

function safetyVariant(value: string) {
  if (value === "destructive") return "error" as const;
  if (value === "forward-only" || value === "compensable")
    return "warning" as const;
  return "outline" as const;
}

export type ReviewPhase = {
  key: string;
  title: string;
  description: string;
  safety?: string | undefined;
  targets: string[];
};

function focusReview(element: HTMLDivElement | null) {
  element?.focus();
}

export function PlanReviewPanel({
  title,
  plan,
  phases,
  blockers,
  risks,
  confirmationLabel,
  confirmationHint,
  blockedHint,
  cancelLabel = "Back",
  onCancel,
  onApply,
}: {
  title: string;
  plan: {
    specHash: string;
    expiresAt: string;
    topologyDiff: { added: string[]; removedAfterDrain: string[] };
    steps: readonly unknown[];
  };
  phases: ReviewPhase[];
  blockers: string[];
  risks: string[];
  confirmationLabel: string;
  confirmationHint: string;
  blockedHint: string;
  cancelLabel?: string;
  onCancel: () => void;
  onApply: () => Promise<void>;
}) {
  const t = useTranslations();
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const blocked = blockers.length > 0;
  async function confirm() {
    setPending(true);
    setMessage("");
    try {
      await onApply();
    } catch (failure) {
      setMessage(
        failure instanceof Error ? failure.message : t("Unable to apply."),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div ref={focusReview} tabIndex={-1}>
      <Section
        status={
          <StatusBadge
            label={blocked ? t("Blocked") : t("Ready to apply")}
            value={blocked ? "blocked" : "ready"}
          />
        }
        title={t(title)}
      >
        <div className="grid gap-4 text-sm">
          <dl className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <Fact label={t("Fingerprint")}>
              <span className="flex min-w-0 items-center gap-2">
                <code
                  className="min-w-0 truncate font-mono text-xs"
                  title={plan.specHash}
                >
                  {plan.specHash.slice(0, 23)}…
                </code>
                <CopyButton
                  label={t("Copy plan fingerprint")}
                  value={plan.specHash}
                />
              </span>
            </Fact>
            <Fact label={t("Expiration")}>
              {formatDateTime(plan.expiresAt)}
            </Fact>
            <Fact label={t("Additions")}>
              <span className="wrap-anywhere">
                {plan.topologyDiff.added.join(", ") || t("None")}
              </span>
            </Fact>
            <Fact label={t("Removals after drain")}>
              <span className="wrap-anywhere">
                {plan.topologyDiff.removedAfterDrain.join(", ") || t("None")}
              </span>
            </Fact>
          </dl>
          {blocked ? (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Apply blocked")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>
                  {blockers.length === 1
                    ? t(
                        "{count} prerequisite must be fixed before applying the plan.",
                        { count: blockers.length },
                      )
                    : t(
                        "{count} prerequisites must be fixed before applying the plan.",
                        { count: blockers.length },
                      )}
                </p>
                <ul className="grid list-inside list-disc gap-1">
                  {blockers.map((item) => (
                    <li key={item} className="text-foreground/90">
                      {item}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : (
            <Alert variant="success">
              <CheckCircle2 aria-hidden="true" />
              <AlertTitle>{t("Prerequisites verified")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>
                  {t(
                    "No blockers detected: you can confirm and then apply the plan.",
                  )}
                </p>
              </AlertDescription>
            </Alert>
          )}
          {risks.length > 0 && (
            <section className="grid gap-2 rounded-lg border border-warning/30 bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TriangleAlert
                    aria-hidden="true"
                    className="size-4 text-warning-foreground"
                  />
                  <h3 className="font-medium text-sm">
                    {t("Points of attention")}
                  </h3>
                  <Badge size="sm" variant="warning">
                    {risks.length}
                  </Badge>
                </div>
                <span className="text-foreground/70 text-xs">
                  {t("Non-blocking")}
                </span>
              </div>
              <ul className="grid gap-1.5 text-xs sm:grid-cols-2">
                {risks.map((risk) => (
                  <li className="flex gap-2 text-foreground/80" key={risk}>
                    <span
                      aria-hidden="true"
                      className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning"
                    />
                    <span className="leading-relaxed">{risk}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="grid gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-medium text-sm">{t("Planned sequence")}</h3>
              <span className="text-muted-foreground text-xs tabular-nums">
                {phases.length === 1
                  ? t("{steps} steps · {phases} phase", {
                      steps: plan.steps.length,
                      phases: phases.length,
                    })
                  : t("{steps} steps · {phases} phases", {
                      steps: plan.steps.length,
                      phases: phases.length,
                    })}
              </span>
            </div>
            {plan.steps.length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
                {t("No steps to execute.")}
              </p>
            ) : (
              <ol className="overflow-hidden rounded-lg border">
                {phases.map(
                  ({ key, title, description, safety, targets }, index) => {
                    return (
                      <li
                        className={`grid grid-cols-[auto_minmax(0,1fr)] gap-3 p-3 ${
                          index > 0 ? "border-t" : ""
                        }`}
                        key={key}
                      >
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border bg-muted/60 font-mono text-[11px] text-muted-foreground tabular-nums"
                        >
                          {index + 1}
                        </span>
                        <div className="grid min-w-0 gap-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="font-medium text-sm">{title}</h4>
                            {safety && (
                              <Badge size="sm" variant={safetyVariant(safety)}>
                                {safetyLabel(safety, t)}
                              </Badge>
                            )}
                          </div>
                          <p className="text-muted-foreground text-xs leading-relaxed">
                            {description}
                          </p>
                          {targets.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <span className="text-muted-foreground text-xs">
                                {t("Targets")}
                              </span>
                              {targets.map((target) => (
                                <Badge key={target} size="sm" variant="outline">
                                  {target}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  },
                )}
              </ol>
            )}
          </section>
          <div className="grid gap-2 rounded-lg border bg-muted/20 p-4">
            <label className="flex items-start gap-3 font-medium text-sm">
              <input
                checked={confirmed}
                className="mt-0.5 size-4 shrink-0 accent-primary"
                disabled={blocked || pending}
                onChange={(event) => setConfirmed(event.target.checked)}
                type="checkbox"
              />
              {t(confirmationLabel)}
            </label>
            <p className="text-foreground/70 text-xs">
              {t(blocked ? blockedHint : confirmationHint)}
            </p>
          </div>
          {message && (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Unable to apply")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{message}</p>
              </AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Button
              disabled={blocked || !confirmed}
              loading={pending}
              onClick={confirm}
            >
              {t("Apply plan")}
            </Button>
            <Button disabled={pending} onClick={onCancel} variant="outline">
              {t(cancelLabel)}
            </Button>
          </div>
        </div>
      </Section>
    </div>
  );
}
