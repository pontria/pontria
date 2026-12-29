"use client";

import type {
  backupPolicyView,
  backupRunView,
  clusterView,
  restorePlanView,
  restoreRunView,
} from "@ha-manager/contracts";
import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Badge } from "@ha-manager/ui/badge";
import { Button } from "@ha-manager/ui/button";
import { Card } from "@ha-manager/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@ha-manager/ui/empty";
import {
  Archive,
  CheckCircle2,
  Plus,
  RefreshCw,
  Search,
  TriangleAlert,
} from "@ha-manager/ui/icons";
import { Input } from "@ha-manager/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@ha-manager/ui/select";
import { Skeleton } from "@ha-manager/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@ha-manager/ui/table";
import Link from "next/link";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { z } from "zod";
import { useTranslations } from "../../../lib/i18n/client";
import { intlLocale } from "../../../lib/i18n/config";
import type { Translate } from "../../../lib/i18n/translate";
import { CopyableCode } from "../copy-button";
import { Field, FormField } from "../field";
import { getFormatLocale, plural } from "../format";
import {
  apiRequest,
  formatBytes,
  formatDate,
  formatDateTime,
  formatDuration,
  normalizeText,
  OperationFact,
  OperationsLoading,
} from "../operations-ui";
import { ResourceHeader } from "../resource-list";
import { scrollableTableRegion } from "../scrollable-table-region";
import { Section } from "../section";
import { StatBand } from "../stat-band";
import { StatusBadge } from "../status-badge";

type Policy = z.infer<typeof backupPolicyView>;
type Run = z.infer<typeof backupRunView>;
type RestorePlan = z.infer<typeof restorePlanView>;
type Restore = z.infer<typeof restoreRunView>;
type Cluster = z.infer<typeof clusterView>;

const kindLabels: Record<string, string> = {
  pg_full: "PostgreSQL full + WAL pgBackRest",
  redis_rdb: "Encrypted Redis RDB",
  cp_sqlite: "SQLite Control Plane",
};

const kindDescriptions: Record<string, string> = {
  pg_full:
    "Full pgBackRest backup with WAL archiving for PITR restore. The repository is encrypted and every backup is verified.",
  redis_rdb:
    "Consistent RDB snapshot on the primary, encrypted outside the cluster with SHA-256 checksum. Redis does not promise PITR: RPO is the latest snapshot.",
  cp_sqlite:
    "Consistent SQLite backup via the backup API, encrypted outside the cluster. The external master key is still required to restore the instance.",
};

const statusLabels: Record<string, string> = {
  queued: "Pending",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  verified: "Verified",
};

function kindLabel(kind: string, t: Translate) {
  const label = kindLabels[kind];
  return label ? t(label) : kind;
}

function kindDescription(kind: string, t: Translate) {
  const description = kindDescriptions[kind];
  return description ? t(description) : t("Backup managed by the worker.");
}

const destinationLabels: Record<string, string> = {
  local: "Local",
  s3: "S3",
  both: "Local + S3",
};

function destinationOptions(t: Translate) {
  return [
    { value: "local", label: t("Local only") },
    { value: "s3", label: t("S3 only") },
    { value: "both", label: t("Local + S3") },
  ];
}

function destinationLabel(destination: string, t: Translate) {
  const label = destinationLabels[destination];
  return label ? t(label) : destination;
}

function scheduleLabel(
  policy: {
    schedule: string;
    timeOfDay: string;
    timezone: string;
  },
  t: Translate,
) {
  if (policy.schedule === "manual") return t("Manual");
  if (policy.schedule === "hourly")
    return t("Hourly · time zone {timezone}", { timezone: policy.timezone });
  return t("Daily · {timeOfDay} {timezone}", {
    timeOfDay: policy.timeOfDay,
    timezone: policy.timezone,
  });
}

function statusText(status: string, t: Translate) {
  const label = statusLabels[status];
  return label ? t(label) : status;
}

function FormChoice({
  label,
  value,
  items,
  onChange,
  hint,
  description,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string) => void;
  hint?: ReactNode;
  description?: ReactNode;
}) {
  const id = useId();
  const t = useTranslations();
  return (
    <FormField
      description={description}
      hint={hint}
      htmlFor={id}
      label={label}
      required
    >
      <Select
        items={items}
        onValueChange={(next) => next && onChange(next)}
        value={value}
      >
        <SelectTrigger id={id}>
          <SelectValue placeholder={t("Select")} />
        </SelectTrigger>
        <SelectPopup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </FormField>
  );
}

function PolicyForm({
  clusters,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  clusters: Cluster[];
  pending: boolean;
  error: string;
  onSubmit: (body: object) => void;
  onClose: () => void;
}) {
  const t = useTranslations();
  const [target, setTarget] = useState<string>(
    clusters.find((cluster) => cluster.engine === "pg")?.id ?? "cp",
  );
  const cluster = clusters.find((entry) => entry.id === target);
  const kind =
    target === "cp"
      ? "cp_sqlite"
      : cluster?.engine === "pg"
        ? "pg_full"
        : "redis_rdb";
  const [schedule, setSchedule] = useState<"manual" | "hourly" | "daily">(
    "manual",
  );
  const [destination, setDestination] = useState<"local" | "s3" | "both">(
    "local",
  );
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onSubmit({
      name: data.get("name"),
      clusterId: target === "cp" ? null : target,
      kind,
      destination,
      schedule,
      timeOfDay: data.get("timeOfDay"),
      timezone: data.get("timezone"),
      retentionCount: Number(data.get("retentionCount")),
      enabled: data.get("enabled") === "on",
    });
  }
  return (
    <Section title={t("New backup plan")}>
      <form className="grid gap-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field
            description={t(
              "Unique identifier: lowercase letters, digits and hyphens.",
            )}
            hint={t(
              "The plan name must start with a letter and contain at least two characters.",
            )}
            label={t("Name")}
            name="name"
            pattern="[a-z][a-z0-9\-]{1,62}"
            placeholder={t("pg-lab-daily")}
          />
          <FormChoice
            description={
              target === "cp"
                ? t("Control Plane database backup only.")
                : t("Detected engine: {engine}.", {
                    engine:
                      cluster?.engine === "redis"
                        ? "Redis Sentinel"
                        : "PostgreSQL Patroni",
                  })
            }
            hint={t("The target determines the backup type and retention.")}
            items={[
              ...clusters.map((entry) => ({
                value: entry.id,
                label: `${entry.name} · ${entry.engine}`,
              })),
              { value: "cp", label: "Control Plane (SQLite)" },
            ]}
            label={t("Target")}
            onChange={setTarget}
            value={target}
          />
          <FormChoice
            description={t("Local, S3 or duplication to both repositories.")}
            hint={t("S3 requires S3 configuration in Settings.")}
            items={destinationOptions(t)}
            label={t("Destination")}
            onChange={(value) =>
              setDestination(value as "local" | "s3" | "both")
            }
            value={destination}
          />
          <FormChoice
            hint={t(
              "A scheduled policy is triggered by the worker; manual scheduling remains available via Back up now.",
            )}
            items={[
              { value: "manual", label: t("Manual") },
              { value: "hourly", label: t("Hourly") },
              { value: "daily", label: t("Daily") },
            ]}
            label={t("Schedule")}
            onChange={(value) =>
              setSchedule(value as "manual" | "hourly" | "daily")
            }
            value={schedule}
          />
          <Field
            description={t("Trigger time in HH:MM format (24-hour).")}
            hint={t("Used for daily scheduling.")}
            label={t("Local time")}
            name="timeOfDay"
            defaultValue="02:00"
          />
          <Field
            description={t("IANA time zone, for example UTC or Europe/Paris.")}
            hint={t("Time and retention are evaluated in this time zone.")}
            label={t("Time zone")}
            name="timezone"
            defaultValue="UTC"
          />
          <Field
            description={t("Number of full backups retained (1 to 30).")}
            hint={t("Retention applies after a successful verified backup.")}
            label={t("Full retention")}
            name="retentionCount"
            max="30"
            min="1"
            type="number"
            defaultValue="2"
          />
        </div>
        <div className="rounded-lg border bg-muted/20 p-3 text-sm">
          <p className="font-medium">{kindLabel(kind, t)}</p>
          <p className="mt-1 text-muted-foreground leading-relaxed">
            {kindDescription(kind, t)}
          </p>
        </div>
        <label className="flex w-fit items-center gap-2 text-sm">
          <input
            className="size-4 accent-primary"
            defaultChecked
            name="enabled"
            type="checkbox"
          />
          {t("Enabled")}
        </label>
        {error && (
          <Alert variant="error">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("Save failed")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <p>{error}</p>
            </AlertDescription>
          </Alert>
        )}
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button loading={pending} type="submit">
            {t("Save policy")}
          </Button>
          <Button onClick={onClose} type="button" variant="outline">
            {t("Close")}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function PolicyEditForm({
  policy,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  policy: Policy;
  pending: boolean;
  error: string;
  onSubmit: (body: object) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const [schedule, setSchedule] = useState(policy.schedule);
  const [destination, setDestination] = useState(policy.destination);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onSubmit({
      name: data.get("name"),
      schedule,
      destination,
      timeOfDay: data.get("timeOfDay"),
      timezone: data.get("timezone"),
      retentionCount: Number(data.get("retentionCount")),
      enabled: data.get("enabled") === "on",
    });
  }
  return (
    <Section title={t("Edit backup plan")}>
      <form className="grid gap-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field
            description={t("Unique plan name in this workspace.")}
            label={t("Name")}
            name="name"
            defaultValue={policy.name}
            pattern="[a-z][a-z0-9\-]{1,62}"
          />
          <FormChoice
            description={t("Local, S3 or duplication to both repositories.")}
            hint={t("S3 requires S3 configuration in Settings.")}
            items={destinationOptions(t)}
            label={t("Destination")}
            onChange={(value) =>
              setDestination(value as "local" | "s3" | "both")
            }
            value={destination}
          />
          <FormChoice
            label={t("Schedule")}
            onChange={(value) => setSchedule(value as typeof policy.schedule)}
            value={schedule}
            items={[
              { value: "manual", label: t("Manual") },
              { value: "hourly", label: t("Hourly") },
              { value: "daily", label: t("Daily") },
            ]}
          />
          <Field
            description={t("Trigger time in HH:MM format.")}
            label={t("Local time")}
            name="timeOfDay"
            defaultValue={policy.timeOfDay}
          />
          <Field
            description={t("IANA time zone used for scheduling and planning.")}
            label={t("Time zone")}
            name="timezone"
            defaultValue={policy.timezone}
          />
          <Field
            description={t("Full backups retained (1 to 30).")}
            label={t("Full retention")}
            name="retentionCount"
            min="1"
            max="30"
            type="number"
            defaultValue={String(policy.retentionCount)}
          />
        </div>
        <label className="flex w-fit items-center gap-2 text-sm">
          <input
            className="size-4 accent-primary"
            defaultChecked={policy.enabled}
            name="enabled"
            type="checkbox"
          />
          {t("Enabled")}
        </label>
        {error && (
          <Alert variant="error">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("Unable to update")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <p>{error}</p>
            </AlertDescription>
          </Alert>
        )}
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button loading={pending} type="submit">
            {t("Save changes")}
          </Button>
          <Button onClick={onCancel} type="button" variant="outline">
            {t("Cancel")}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function BackupSummary({
  policies,
  runs,
  restores,
}: {
  policies: Policy[];
  runs: Run[];
  restores: Restore[];
}) {
  const t = useTranslations();
  const activePolicies = policies.filter((policy) => policy.enabled).length;
  const verifiedRuns = runs.filter((run) => run.status === "verified").length;
  const failedRuns = runs.filter((run) => run.status === "failed").length;
  const successfulRestores = restores.filter(
    (restore) => restore.status === "succeeded",
  ).length;
  return (
    <StatBand
      columns={4}
      items={[
        {
          label: t("Active plans"),
          value: activePolicies,
          hint: t("{plans} total", {
            plans: plural(policies.length, t("plan"), t("plans")),
          }),
        },
        {
          label: t("Verified backups"),
          value: verifiedRuns,
          tone: verifiedRuns > 0 ? "success" : "default",
          hint: plural(runs.length, t("recorded run"), t("recorded runs")),
        },
        {
          label: t("Failed backups"),
          value: failedRuns,
          tone: failedRuns > 0 ? "error" : "default",
          hint:
            failedRuns === 0 ? t("No recent failures") : t("Review in history"),
        },
        {
          label: t("Successful restores"),
          value: successfulRestores,
          hint: plural(
            restores.length,
            t("isolated restore"),
            t("isolated restores"),
          ),
        },
      ]}
    />
  );
}

function PolicyDetail({
  policy,
  runs,
  restores,
  editable,
  pending,
  notice,
  error,
  onBackupNow,
  onToggle,
  onSave,
}: {
  policy: Policy;
  runs: Run[];
  restores: Restore[];
  editable: boolean;
  pending: boolean;
  notice: string;
  error: string;
  onBackupNow: () => void;
  onToggle: () => void;
  onSave: (body: object) => Promise<boolean>;
}) {
  const t = useTranslations();
  const [editing, setEditing] = useState(false);
  const [formError, setFormError] = useState("");
  const policyRuns = runs.filter((run) => run.policyId === policy.id);
  const runIds = new Set(policyRuns.map((run) => run.id));
  const policyRestores = restores.filter((restore) =>
    runIds.has(restore.backupRunId),
  );
  const lastVerified = policyRuns.find((run) => run.status === "verified");
  const lastRestore = policyRestores[0];
  return (
    <div className="grid gap-4">
      {editing && (
        <PolicyEditForm
          error={formError}
          onCancel={() => {
            setEditing(false);
            setFormError("");
          }}
          onSubmit={(body) => {
            void onSave(body).then((saved) => {
              if (saved) {
                setEditing(false);
                setFormError("");
              } else {
                setFormError(t("Check the backup plan fields."));
              }
            });
          }}
          pending={pending}
          policy={policy}
        />
      )}
      <Section
        actions={
          editable ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                disabled={pending}
                loading={pending}
                onClick={onBackupNow}
                size="sm"
              >
                {t("Back up now")}
              </Button>
              <Button
                disabled={pending}
                onClick={onToggle}
                size="sm"
                variant="outline"
              >
                {policy.enabled ? t("Disable") : t("Enable")}
              </Button>
              <Button
                disabled={pending}
                onClick={() => setEditing((value) => !value)}
                size="sm"
                variant="outline"
              >
                {t("Edit plan")}
              </Button>
            </div>
          ) : undefined
        }
        status={
          <StatusBadge
            label={policy.enabled ? t("Active") : t("Disabled")}
            value={policy.enabled ? "active" : "stopped"}
          />
        }
        title={t("Backup policy")}
      >
        <div className="grid gap-5">
          {notice && (
            <Alert role="status" variant="success">
              <CheckCircle2 aria-hidden="true" />
              <AlertDescription className="text-foreground/80">
                {notice}
              </AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Action failed")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{error}</p>
              </AlertDescription>
            </Alert>
          )}
          <p className="rounded-lg border bg-muted/20 p-3 text-foreground/80 text-sm leading-relaxed">
            {kindDescription(policy.kind, t)}
          </p>
          <dl className="grid gap-4 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <OperationFact label={t("Target")}>
              {policy.clusterId ? (
                <Link
                  className="font-medium underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  href={`/app/clusters/${encodeURIComponent(policy.clusterId)}`}
                  prefetch={false}
                >
                  {policy.clusterName ?? "Cluster"}
                </Link>
              ) : (
                <span>{policy.clusterName ?? "Control Plane"}</span>
              )}
            </OperationFact>
            <OperationFact label={t("Type")}>
              <span>{kindLabel(policy.kind, t)}</span>
            </OperationFact>
            <OperationFact label={t("Destination")}>
              <span>{destinationLabel(policy.destination, t)}</span>
            </OperationFact>
            <OperationFact label={t("Schedule")}>
              <span>{scheduleLabel(policy, t)}</span>
            </OperationFact>
            <OperationFact label={t("Full retention")}>
              <span className="tabular-nums">
                {policy.retentionCount}{" "}
                {policy.retentionCount === 1 ? t("backup") : t("backups")}
              </span>
            </OperationFact>
            <OperationFact label={t("Last run")}>
              <span className="text-muted-foreground text-xs">
                {formatDateTime(policy.lastRunAt)}
              </span>
            </OperationFact>
            <OperationFact label={t("Last verified backup")}>
              <span className="text-muted-foreground text-xs">
                {lastVerified
                  ? formatDateTime(
                      lastVerified.finishedAt ?? lastVerified.createdAt,
                    )
                  : t("None")}
              </span>
            </OperationFact>
            <OperationFact label={t("Last restore")}>
              <span className="text-muted-foreground text-xs">
                {lastRestore
                  ? `${statusText(lastRestore.status, t)} · ${formatDateTime(lastRestore.createdAt)}`
                  : t("None")}
              </span>
            </OperationFact>
            <OperationFact label={t("Created")}>
              <span className="text-muted-foreground text-xs">
                {formatDateTime(policy.createdAt)}
              </span>
            </OperationFact>
          </dl>
        </div>
      </Section>
      <Section title={t("Backups for this plan")}>
        {policyRuns.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
            {t("No backup recorded for this plan.")}
          </p>
        ) : (
          <RunsTable runs={policyRuns} title={t("Backups for this plan")} />
        )}
      </Section>
      <Section title={t("Related restores")}>
        {policyRestores.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
            {t("No restores for this plan's backups.")}
          </p>
        ) : (
          <RestoresTable
            restores={policyRestores}
            runs={runs}
            title={t("Related restores")}
          />
        )}
      </Section>
    </div>
  );
}

function manifestEntries(
  manifest: Record<string, unknown> | null,
  t: Translate,
) {
  if (!manifest) return [];
  const labels: Record<string, string> = {
    format: "Format",
    algorithm: "Algorithm",
    encrypted: "Encryption",
    keyId: "Key ID",
    keyVersion: "Key version",
    plaintextSha256: "Content SHA-256",
    repository: "Repository",
    backupLabel: "pgBackRest label",
    stanza: "Stanza",
    verified: "Verified",
    backupKeyId: "Backup key",
    storageFingerprint: "S3 repository fingerprint",
    backupStartTime: "pgBackRest start",
    backupStopTime: "pgBackRest end",
    pitr: "PITR",
    kind: "Type",
    sourceMember: "Source member",
    rdbSha256: "RDB SHA-256",
    rpoNote: "RPO",
    pruned: "Pruned",
    prunedAt: "Pruned on",
  };
  const skip = new Set(["pruned", "prunedAt"]);
  return Object.entries(manifest)
    .filter(
      ([key, value]) =>
        !skip.has(key) &&
        (typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean"),
    )
    .map(([key, value]) => ({
      label: labels[key] ? t(labels[key]) : key.replaceAll("_", " "),
      value:
        typeof value === "boolean"
          ? value
            ? t("Yes")
            : t("No")
          : key === "repository"
            ? value === "s3-tls"
              ? t("S3 compatible with verified TLS")
              : value === "posix"
                ? t("Local storage (posix)")
                : value === "both"
                  ? t("Local + S3")
                  : String(value)
            : key === "backupStartTime" || key === "backupStopTime"
              ? formatDateTime(String(value))
              : String(value),
    }));
}

function RunDetail({
  run,
  restores,
  editable,
  pending,
  targetTime,
  onTargetTimeChange,
  plan,
  notice,
  error,
  onPlan,
  onRestore,
}: {
  run: Run;
  restores: Restore[];
  editable: boolean;
  pending: boolean;
  targetTime: string;
  onTargetTimeChange: (value: string) => void;
  plan: RestorePlan | undefined;
  notice: string;
  error: string;
  onPlan: () => void;
  onRestore: () => void;
}) {
  const t = useTranslations();
  const manifest = run.manifest ?? {};
  const pruned = manifest.pruned === true;
  const entries = manifestEntries(run.manifest, t);
  const runRestores = restores.filter(
    (restore) => restore.backupRunId === run.id,
  );
  return (
    <div className="grid gap-4">
      {notice && (
        <Alert role="status" variant="success">
          <CheckCircle2 aria-hidden="true" />
          <AlertDescription className="text-foreground/80">
            {notice}
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Action failed")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      )}
      <Section
        status={
          <StatusBadge label={statusText(run.status, t)} value={run.status} />
        }
        title={t("Backup")}
      >
        <div className="grid gap-5">
          <div className="flex flex-wrap items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
              <Archive aria-hidden="true" className="size-5" />
            </span>
            <div className="grid min-w-0 gap-0.5">
              <p className="font-semibold text-base text-foreground">
                {run.clusterName ?? t("Pontria backup")}
              </p>
              <p className="wrap-anywhere text-muted-foreground text-sm">
                {kindLabel(run.kind, t)} · {statusText(run.status, t)}
              </p>
            </div>
          </div>
          <dl className="grid gap-4 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <OperationFact label={t("Type")}>
              <span>{kindLabel(run.kind, t)}</span>
            </OperationFact>
            <OperationFact label={t("Target")}>
              <span>{run.clusterName ?? "Control Plane"}</span>
            </OperationFact>
            <OperationFact label={t("Destination")}>
              <span>{destinationLabel(run.destination, t)}</span>
            </OperationFact>
            <OperationFact label={t("Created on")}>
              <span className="text-muted-foreground text-xs">
                {formatDateTime(run.createdAt)}
              </span>
            </OperationFact>
            <OperationFact label={t("Duration")}>
              <span>{formatDuration(run.startedAt, run.finishedAt)}</span>
            </OperationFact>
            <OperationFact label={t("Start")}>
              <span className="text-muted-foreground text-xs">
                {formatDateTime(run.startedAt)}
              </span>
            </OperationFact>
            <OperationFact label={t("End")}>
              <span className="text-muted-foreground text-xs">
                {formatDateTime(run.finishedAt)}
              </span>
            </OperationFact>
            <OperationFact label={t("Size")}>
              <span className="tabular-nums">
                {formatBytes(run.sizeBytes)}
                {run.sizeBytes !== null ? (
                  <span className="ms-1 text-muted-foreground text-xs">
                    (
                    {run.sizeBytes.toLocaleString(
                      intlLocale(getFormatLocale()),
                    )}{" "}
                    {t("B")})
                  </span>
                ) : null}
              </span>
            </OperationFact>
            <OperationFact label={t("Artifact status")}>
              {pruned ? (
                <StatusBadge label={t("Pruned by retention")} value="blocked" />
              ) : (
                <StatusBadge
                  label={statusText(run.status, t)}
                  value={run.status}
                />
              )}
            </OperationFact>
          </dl>
          {run.checksum && (
            <div className="grid gap-1.5">
              <p className="font-medium text-foreground/70 text-xs">
                Checksum SHA-256
              </p>
              <CopyableCode label={t("Copy checksum")} value={run.checksum} />
            </div>
          )}
          {run.artifactRef && (
            <div className="grid gap-1.5">
              <p className="font-medium text-foreground/70 text-xs">
                {t("Artifact")}
              </p>
              <CopyableCode
                label={t("Copy artifact reference")}
                value={run.artifactRef}
              />
            </div>
          )}
          {run.error && (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Backup failed")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{run.error}</p>
              </AlertDescription>
            </Alert>
          )}
          {entries.length > 0 && (
            <div className="grid gap-3 border-t pt-4">
              <h3 className="font-medium text-sm">{t("Manifest")}</h3>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {entries.map((entry) => (
                  <OperationFact key={entry.label} label={entry.label}>
                    <span className="wrap-anywhere">{entry.value}</span>
                  </OperationFact>
                ))}
              </dl>
            </div>
          )}
        </div>
      </Section>
      <Section title={t("Isolated restore")}>
        <div className="grid gap-4 text-sm">
          {pruned ? (
            <Alert variant="warning">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Artifact pruned")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>
                  {t(
                    "This backup was pruned by retention; choose a more recent verified backup.",
                  )}
                </p>
              </AlertDescription>
            </Alert>
          ) : run.status !== "verified" ? (
            <Alert variant="info">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Restore unavailable")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>
                  {t(
                    "The backup must be verified before any isolated restore.",
                  )}
                </p>
              </AlertDescription>
            </Alert>
          ) : !editable ? (
            <p className="text-muted-foreground">
              {t("Isolated restore requires write permission on deployments.")}
            </p>
          ) : (
            <>
              <p className="text-muted-foreground leading-relaxed">
                {t(
                  "The restore creates an isolated destination with fresh volumes and never modifies active primary volumes. No endpoint is attached automatically.",
                )}
              </p>
              {run.kind === "pg_full" ? (
                <FormField
                  hint={t(
                    "Leave empty to restore the latest consistent state; a UTC target must be after the end of the backup and cannot be in the future.",
                  )}
                  htmlFor={`target-${run.id}`}
                  label={t("UTC PITR target (optional)")}
                >
                  <Input
                    aria-label={t("PITR target for {id}", { id: run.id })}
                    id={`target-${run.id}`}
                    onChange={(event) => onTargetTimeChange(event.target.value)}
                    placeholder="2026-12-26T12:00:00Z"
                    value={targetTime}
                  />
                </FormField>
              ) : (
                <Alert role="note" variant="info">
                  <TriangleAlert aria-hidden="true" />
                  <AlertTitle>{t("No PITR for this type")}</AlertTitle>
                  <AlertDescription className="text-foreground/80">
                    <p>
                      {run.kind === "redis_rdb"
                        ? t(
                            "Redis does not promise PITR: the restore uses the latest encrypted RDB snapshot.",
                          )
                        : t(
                            "SQLite restore uses the full encrypted artifact and requires the same external master key.",
                          )}
                    </p>
                  </AlertDescription>
                </Alert>
              )}
              <div className="flex flex-wrap gap-2 border-t pt-4">
                <Button
                  disabled={pending}
                  loading={pending}
                  onClick={onPlan}
                  variant="outline"
                >
                  {t("Restore plan")}
                </Button>
                <Button
                  disabled={pending}
                  loading={pending}
                  onClick={onRestore}
                  variant="outline"
                >
                  {t("Restore isolated")}
                </Button>
              </div>
              {plan && (
                <div className="grid gap-3 rounded-lg border bg-muted/20 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {t("Isolated plan · target {target}", {
                        target: plan.targetTime ?? t("latest state"),
                      })}
                    </p>
                    <Badge size="sm" variant="info">
                      {t("Isolated destination")}
                    </Badge>
                  </div>
                  <ol className="grid list-decimal gap-1.5 ps-5">
                    {plan.steps.map((step) => (
                      <li key={step.id}>{step.description}</li>
                    ))}
                  </ol>
                  {plan.warnings.length > 0 && (
                    <Alert role="note" variant="warning">
                      <TriangleAlert aria-hidden="true" />
                      <AlertTitle>{t("Points of attention")}</AlertTitle>
                      <AlertDescription className="text-foreground/80">
                        <ul className="grid list-disc gap-1 ps-4">
                          {plan.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </Section>
      <Section title={t("Restores of this backup")}>
        {runRestores.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
            {t("No restore started for this backup.")}
          </p>
        ) : (
          <RestoresTable
            restores={runRestores}
            runs={[run]}
            title={t("Restores of this backup")}
          />
        )}
      </Section>
    </div>
  );
}

function RestoreDetail({
  restore,
  backup,
}: {
  restore: Restore;
  backup: Run | undefined;
}) {
  const t = useTranslations();
  const result = restore.result ?? {};
  const known: Record<string, string> = {
    isolated: "Isolated restore",
    container: "Isolated container",
    port: "Isolated port",
    databases: "Databases detected",
    pgVersion: "PostgreSQL version",
    targetTime: "Target reached",
    artifactPath: "Restored artifact",
    checksum: "Checksum",
    kind: "Backup type",
    dbsize: "Redis keys",
    ttlCount: "Keys with TTL",
    keyRecoveryRequired: "Master key required",
  };
  const skip = new Set(["hostServerId", "verification", "document"]);
  const facts = Object.entries(result)
    .filter(
      ([key, value]) =>
        !skip.has(key) &&
        (typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean"),
    )
    .map(([key, value]) => ({
      label: known[key] ? t(known[key]) : key.replaceAll("_", " "),
      value:
        typeof value === "boolean"
          ? value
            ? t("Yes")
            : t("No")
          : key === "artifactPath" || key === "checksum"
            ? String(value)
            : key === "targetTime"
              ? formatDateTime(String(value))
              : key === "kind"
                ? kindLabel(String(value), t)
                : String(value),
      copy:
        key === "artifactPath" || key === "checksum"
          ? String(value)
          : undefined,
    }));
  const verification =
    result.verification &&
    typeof result.verification === "object" &&
    !Array.isArray(result.verification)
      ? Object.entries(result.verification as Record<string, unknown>).filter(
          ([, value]) =>
            typeof value === "string" ||
            typeof value === "number" ||
            typeof value === "boolean",
        )
      : [];
  return (
    <div className="grid gap-4">
      <Section
        status={
          <StatusBadge
            label={statusText(restore.status, t)}
            value={restore.status}
          />
        }
        title={t("Isolated restore")}
      >
        <div className="grid gap-5">
          <div className="flex flex-wrap items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
              <Archive aria-hidden="true" className="size-5" />
            </span>
            <div className="grid min-w-0 gap-0.5">
              <p className="font-semibold text-base text-foreground">
                {t("Isolated restore")}
              </p>
              <p className="text-muted-foreground text-sm">
                {t("Target {target} · {status}", {
                  target: restore.targetTime
                    ? formatDateTime(restore.targetTime)
                    : t("latest state"),
                  status: statusText(restore.status, t),
                })}
              </p>
            </div>
          </div>
          <dl className="grid gap-4 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <OperationFact label={t("Source backup")}>
              <Link
                className="inline-flex items-center gap-1.5 font-medium text-sm underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                href={`/app/backups/${encodeURIComponent(restore.backupRunId)}`}
                prefetch={false}
              >
                {backup
                  ? `${backup.clusterName ?? "Control Plane"} · ${kindLabel(backup.kind, t)}`
                  : t("View backup")}
              </Link>
            </OperationFact>
            <OperationFact label={t("Target")}>
              <span>
                {restore.targetTime
                  ? formatDateTime(restore.targetTime)
                  : t("Latest consistent state")}
              </span>
            </OperationFact>
            <OperationFact label={t("Duration")}>
              <span>
                {formatDuration(restore.startedAt, restore.finishedAt)}
              </span>
            </OperationFact>
            <OperationFact label={t("Created on")}>
              <span className="text-muted-foreground text-xs">
                {formatDateTime(restore.createdAt)}
              </span>
            </OperationFact>
          </dl>
          {restore.error && (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Restore failed")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{restore.error}</p>
              </AlertDescription>
            </Alert>
          )}
          {restore.status === "succeeded" && facts.length > 0 && (
            <div className="grid gap-3 border-t pt-4">
              <h3 className="font-medium text-sm">{t("Verified result")}</h3>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {facts.map((fact) => (
                  <OperationFact key={fact.label} label={fact.label}>
                    {fact.copy ? (
                      <CopyableCode
                        label={t("Copy {label}", { label: fact.label })}
                        value={fact.copy}
                      />
                    ) : (
                      <span className="wrap-anywhere">{fact.value}</span>
                    )}
                  </OperationFact>
                ))}
              </dl>
              {verification.length > 0 && (
                <dl className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-3">
                  {verification.map(([key, value]) => (
                    <OperationFact
                      key={key}
                      label={key === "integrity" ? t("SQLite integrity") : key}
                    >
                      <span className="wrap-anywhere">
                        {typeof value === "boolean"
                          ? value
                            ? t("Yes")
                            : t("No")
                          : String(value)}
                      </span>
                    </OperationFact>
                  ))}
                </dl>
              )}
            </div>
          )}
          {restore.status === "succeeded" &&
            result.keyRecoveryRequired === true && (
              <Alert role="note" variant="warning">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Master key required")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {t(
                      "To bring up the restored instance, use the same external master key as the original instance and check SSH access before any mutation.",
                    )}
                  </p>
                </AlertDescription>
              </Alert>
            )}
          {!restore.result && !restore.error && (
            <p className="text-muted-foreground text-sm">
              {t("No result recorded for this restore.")}
            </p>
          )}
        </div>
      </Section>
    </div>
  );
}

function RunsTable({ runs, title }: { runs: Run[]; title?: string }) {
  const t = useTranslations();
  return (
    <div className="-m-4 overflow-hidden">
      <Table render={scrollableTableRegion(title ?? t("Backups"))}>
        <TableHeader>
          <TableRow>
            <TableHead className="ps-4">{t("Backup")}</TableHead>
            <TableHead>{t("State")}</TableHead>
            <TableHead>{t("Size")}</TableHead>
            <TableHead>{t("Duration")}</TableHead>
            <TableHead className="pe-4">{t("Date")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.map((run) => (
            <TableRow key={run.id}>
              <TableCell className="ps-4">
                <Link
                  className="flex min-w-0 items-center gap-3 py-1.5 outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
                  href={`/app/backups/${encodeURIComponent(run.id)}`}
                  prefetch={false}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
                    <Archive aria-hidden="true" className="size-4" />
                  </span>
                  <span className="grid min-w-0 gap-1">
                    <span className="wrap-anywhere font-medium text-sm">
                      {run.clusterName ?? t("Pontria backup")}
                    </span>
                    <span className="wrap-anywhere text-muted-foreground text-xs">
                      {kindLabel(run.kind, t)} · {formatDate(run.createdAt)}
                    </span>
                  </span>
                </Link>
              </TableCell>
              <TableCell>
                <StatusBadge
                  label={statusText(run.status, t)}
                  value={run.status}
                />
              </TableCell>
              <TableCell className="text-sm tabular-nums">
                {formatBytes(run.sizeBytes)}
              </TableCell>
              <TableCell className="text-muted-foreground text-xs">
                {formatDuration(run.startedAt, run.finishedAt)}
              </TableCell>
              <TableCell className="pe-4 text-muted-foreground text-xs">
                {formatDateTime(run.createdAt)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function RestoresTable({
  restores,
  runs,
  title,
}: {
  restores: Restore[];
  runs: Run[];
  title?: string;
}) {
  const t = useTranslations();
  return (
    <div className="-m-4 overflow-hidden">
      <Table render={scrollableTableRegion(title ?? t("Restores"))}>
        <TableHeader>
          <TableRow>
            <TableHead className="ps-4">{t("Restore")}</TableHead>
            <TableHead>{t("Source backup")}</TableHead>
            <TableHead>{t("Target")}</TableHead>
            <TableHead>{t("State")}</TableHead>
            <TableHead className="pe-4">{t("Date")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {restores.map((restore) => {
            const backup = runs.find((run) => run.id === restore.backupRunId);
            return (
              <TableRow key={restore.id}>
                <TableCell className="ps-4">
                  <Link
                    className="flex min-w-0 items-center gap-3 py-1.5 outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
                    href={`/app/backups/${encodeURIComponent(restore.id)}`}
                    prefetch={false}
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
                      <Archive aria-hidden="true" className="size-4" />
                    </span>
                    <span className="wrap-anywhere font-medium text-sm">
                      {t("Isolated restore")}
                    </span>
                  </Link>
                </TableCell>
                <TableCell className="text-muted-foreground text-xs">
                  {backup
                    ? `${backup.clusterName ?? "Control Plane"} · ${kindLabel(backup.kind, t)}`
                    : t("Backup")}
                </TableCell>
                <TableCell className="text-xs">
                  {restore.targetTime
                    ? formatDateTime(restore.targetTime)
                    : t("Latest state")}
                </TableCell>
                <TableCell>
                  <StatusBadge
                    label={statusText(restore.status, t)}
                    value={restore.status}
                  />
                </TableCell>
                <TableCell className="pe-4 text-muted-foreground text-xs">
                  {formatDateTime(restore.createdAt)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function DetailSkeleton() {
  const t = useTranslations();
  return (
    <Card className="min-w-0 overflow-hidden" role="status">
      <div className="grid gap-4 p-4 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-2">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-64" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-8 w-28 rounded-lg" />
            <Skeleton className="h-8 w-24 rounded-lg" />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div className="grid gap-2" key={item}>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-8 w-full rounded-lg" />
            </div>
          ))}
        </div>
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
      <span className="sr-only">{t("Loading backup…")}</span>
    </Card>
  );
}

export function Backups({
  editable,
  resourceId,
}: {
  editable: boolean;
  resourceId?: string;
}) {
  const t = useTranslations();
  const [policies, setPolicies] = useState<Policy[]>();
  const [runs, setRuns] = useState<Run[]>();
  const [restores, setRestores] = useState<Restore[]>();
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [plans, setPlans] = useState<Record<string, RestorePlan>>({});
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [form, setForm] = useState(false);
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const [policyList, runList, restoreList, clusterList] = await Promise.all(
        [
          apiRequest<{ items: Policy[] }>("/backup-policies"),
          apiRequest<{ items: Run[] }>("/backups"),
          apiRequest<{ items: Restore[] }>("/restores"),
          apiRequest<{ items: Cluster[] }>("/clusters").catch(() => ({
            items: [] as Cluster[],
          })),
        ],
      );
      setPolicies(policyList.items);
      setRuns(runList.items);
      setRestores(restoreList.items);
      setClusters(
        clusterList.items.filter((cluster) =>
          ["ready", "degraded"].includes(cluster.status),
        ),
      );
      setError("");
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : t("Backups unavailable."),
      );
    } finally {
      setLoaded(true);
    }
  }, [t]);
  const reload = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [refresh]);
  const previousResourceId = useRef(resourceId);
  useEffect(() => {
    if (previousResourceId.current === resourceId) return;
    previousResourceId.current = resourceId;
    setNotice("");
    setError("");
    setPlans({});
    setTargets({});
  }, [resourceId]);

  async function act(action: () => Promise<unknown>, success?: string) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      await action();
      if (success) setNotice(success);
      await refresh();
      return true;
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : t("Action failed."),
      );
      return false;
    } finally {
      setPending(false);
    }
  }
  async function plan(run: Run) {
    setError("");
    setNotice("");
    setPending(true);
    try {
      const targetTime = targets[run.id]?.trim();
      const result = await apiRequest<RestorePlan>(
        `/backups/${run.id}/restore-plan`,
        {
          body: targetTime
            ? { targetTime: new Date(targetTime).toISOString() }
            : {},
        },
      );
      setPlans((current) => ({ ...current, [run.id]: result }));
      await refresh();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Unable to plan restore."),
      );
    } finally {
      setPending(false);
    }
  }
  async function restore(run: Run) {
    await act(async () => {
      const targetTime = targets[run.id]?.trim();
      await apiRequest(`/backups/${run.id}/restore`, {
        body: targetTime
          ? { targetTime: new Date(targetTime).toISOString() }
          : {},
      });
      setPlans((current) => {
        const next = { ...current };
        delete next[run.id];
        return next;
      });
    }, t("Isolated restore queued."));
  }
  const policyDetail = resourceId
    ? policies?.find((policy) => policy.id === resourceId)
    : undefined;
  const runDetail = resourceId
    ? runs?.find((run) => run.id === resourceId)
    : undefined;
  const restoreDetail = resourceId
    ? restores?.find((restore) => restore.id === resourceId)
    : undefined;
  const detailName =
    policyDetail?.name ??
    (runDetail ? (runDetail.clusterName ?? t("Pontria backup")) : undefined) ??
    (restoreDetail ? t("Isolated restore") : undefined);
  const search = normalizeText(query.trim());
  const visiblePolicies = (policies ?? []).filter((policy) =>
    normalizeText(
      [
        policy.name,
        policy.clusterName ?? "Control Plane",
        kindLabel(policy.kind, t),
        destinationLabel(policy.destination, t),
        scheduleLabel(policy, t),
        policy.enabled ? t("active") : t("disabled"),
      ].join(" "),
    ).includes(search),
  );
  const visibleRuns = (runs ?? []).filter((run) =>
    normalizeText(
      [
        run.clusterName ?? t("Pontria backup"),
        "Control Plane",
        kindLabel(run.kind, t),
        destinationLabel(run.destination, t),
        statusText(run.status, t),
        run.checksum ?? "",
        run.artifactRef ?? "",
      ].join(" "),
    ).includes(search),
  );
  const visibleRestores = (restores ?? []).filter((restore) => {
    const backup = runs?.find((run) => run.id === restore.backupRunId);
    return normalizeText(
      [
        t("Isolated restore"),
        backup?.clusterName ?? "Control Plane",
        backup ? kindLabel(backup.kind, t) : "",
        statusText(restore.status, t),
        restore.targetTime ?? "",
        restore.createdAt,
      ].join(" "),
    ).includes(search);
  });
  const nothingMatches =
    Boolean(search) &&
    visiblePolicies.length === 0 &&
    visibleRuns.length === 0 &&
    visibleRestores.length === 0;

  return (
    <div className="grid min-w-0 gap-4">
      {resourceId && (
        <ResourceHeader
          {...(policyDetail
            ? {
                description: `${kindLabel(policyDetail.kind, t)} · ${policyDetail.clusterName ?? "Control Plane"}`,
              }
            : runDetail
              ? {
                  description: `${kindLabel(runDetail.kind, t)} · ${statusText(runDetail.status, t)}`,
                }
              : {})}
          href="/app/backups"
          label={t("Backups")}
          name={detailName}
          unavailable={Boolean(
            loaded && (error || (policies && runs && restores)),
          )}
        />
      )}
      {error && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Backups unavailable")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{error}</p>
            <div>
              <Button onClick={() => void reload()} size="sm" variant="outline">
                {t("Refresh")}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
      {!resourceId && notice && (
        <Alert role="status" variant="success">
          <CheckCircle2 aria-hidden="true" />
          <AlertDescription className="text-foreground/80">
            {notice}
          </AlertDescription>
        </Alert>
      )}
      {!resourceId && loaded && policies && runs && restores && (
        <BackupSummary policies={policies} runs={runs} restores={restores} />
      )}
      {resourceId &&
        loaded &&
        !policyDetail &&
        !runDetail &&
        !restoreDetail &&
        !error && (
          <Card>
            <Empty>
              <EmptyMedia variant="icon">
                <Archive aria-hidden="true" />
              </EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>{t("Resource not found")}</EmptyTitle>
                <EmptyDescription>
                  {t(
                    "This backup, plan or restore no longer exists in this workspace.",
                  )}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Card>
        )}
      {!resourceId && form && (
        <PolicyForm
          clusters={clusters}
          error={formError}
          onClose={() => {
            setForm(false);
            setFormError("");
          }}
          onSubmit={(body) => {
            void act(async () => {
              await apiRequest("/backup-policies", { body });
              setForm(false);
              setFormError("");
              setNotice(t("Backup plan saved."));
            }, t("Backup plan saved.")).then((ok) => {
              if (!ok) {
                setFormError(t("Unable to save the plan."));
              }
            });
          }}
          pending={pending}
        />
      )}
      {!resourceId &&
        (loaded && policies && runs && restores ? (
          <div className="grid min-w-0 gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full sm:max-w-sm">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  aria-label={t("Search · backups")}
                  className="w-full [&_input]:ps-9"
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("Search for a plan, backup or cluster")}
                  type="search"
                  value={query}
                />
              </div>
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
                <Button
                  disabled={refreshing}
                  onClick={() => void reload()}
                  size="sm"
                  variant="outline"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={refreshing ? "animate-spin" : undefined}
                  />
                  {t("Refresh")}
                </Button>
                {editable && (
                  <Button
                    aria-expanded={form}
                    onClick={() => {
                      setFormError("");
                      setForm((value) => !value);
                    }}
                  >
                    {!form && <Plus aria-hidden="true" />}
                    {form ? t("Close form") : t("Add backup plan")}
                  </Button>
                )}
              </div>
            </div>
            {nothingMatches ? (
              <Card>
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>{t("No results")}</EmptyTitle>
                    <EmptyDescription>
                      {t("Try another name, cluster, type or status.")}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </Card>
            ) : (
              <>
                {visiblePolicies.length > 0 || !search ? (
                  <Section
                    status={
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {plural(visiblePolicies.length, t("plan"), t("plans"))}
                      </span>
                    }
                    title={t("Backup plans")}
                  >
                    {visiblePolicies.length === 0 ? (
                      <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
                        {t("No backup plans.")}
                      </p>
                    ) : (
                      <div className="-m-4 overflow-hidden">
                        <Table
                          render={scrollableTableRegion(t("Backup plans"))}
                        >
                          <TableHeader>
                            <TableRow>
                              <TableHead className="ps-4">
                                {t("Plan")}
                              </TableHead>
                              <TableHead>{t("Schedule")}</TableHead>
                              <TableHead>{t("Retention")}</TableHead>
                              <TableHead>{t("Status")}</TableHead>
                              <TableHead className="pe-4">
                                {t("Last run")}
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {visiblePolicies.map((policy) => (
                              <TableRow key={policy.id}>
                                <TableCell className="ps-4">
                                  <Link
                                    className="flex min-w-0 items-center gap-3 py-1.5 outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
                                    href={`/app/backups/${encodeURIComponent(policy.id)}`}
                                    prefetch={false}
                                  >
                                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
                                      <Archive
                                        aria-hidden="true"
                                        className="size-4"
                                      />
                                    </span>
                                    <span className="grid min-w-0 gap-1">
                                      <span className="wrap-anywhere font-medium text-sm">
                                        {policy.name}
                                      </span>
                                      <span className="wrap-anywhere text-muted-foreground text-xs">
                                        {kindLabel(policy.kind, t)} ·{" "}
                                        {policy.clusterName ?? "Control Plane"}{" "}
                                        ·{" "}
                                        {destinationLabel(
                                          policy.destination,
                                          t,
                                        )}
                                      </span>
                                    </span>
                                  </Link>
                                </TableCell>
                                <TableCell className="text-sm">
                                  {scheduleLabel(policy, t)}
                                </TableCell>
                                <TableCell className="text-sm tabular-nums">
                                  {policy.retentionCount}
                                </TableCell>
                                <TableCell>
                                  <StatusBadge
                                    label={
                                      policy.enabled
                                        ? t("Active")
                                        : t("Disabled")
                                    }
                                    value={
                                      policy.enabled ? "active" : "stopped"
                                    }
                                  />
                                </TableCell>
                                <TableCell className="pe-4 text-muted-foreground text-xs">
                                  {formatDateTime(policy.lastRunAt)}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </Section>
                ) : null}
                {visibleRuns.length > 0 || !search ? (
                  <Section
                    status={
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {plural(visibleRuns.length, t("backup"), t("backups"))}
                      </span>
                    }
                    title={t("Backup history")}
                  >
                    {visibleRuns.length === 0 ? (
                      <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
                        {t("No backups.")}
                      </p>
                    ) : (
                      <RunsTable
                        runs={visibleRuns}
                        title={t("Backup history")}
                      />
                    )}
                  </Section>
                ) : null}
                {visibleRestores.length > 0 || !search ? (
                  <Section
                    status={
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {plural(
                          visibleRestores.length,
                          t("restore"),
                          t("restores"),
                        )}
                      </span>
                    }
                    title={t("Restores")}
                  >
                    {visibleRestores.length === 0 ? (
                      <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
                        {t("No restores.")}
                      </p>
                    ) : (
                      <RestoresTable
                        restores={visibleRestores}
                        runs={runs}
                        title={t("Restores")}
                      />
                    )}
                  </Section>
                ) : null}
              </>
            )}
          </div>
        ) : !loaded && !error ? (
          <OperationsLoading label={t("Loading backups…")} />
        ) : null)}
      {resourceId && !loaded && !error && <DetailSkeleton />}
      {policyDetail && (
        <PolicyDetail
          editable={editable}
          error={error}
          notice={notice}
          onBackupNow={() =>
            void act(
              () =>
                apiRequest("/backups/backup-now", {
                  body: { policyId: policyDetail.id },
                }),
              t("Backup queued."),
            )
          }
          onSave={async (body) => {
            const ok = await act(
              () =>
                apiRequest(`/backup-policies/${policyDetail.id}`, {
                  method: "PATCH",
                  body,
                }),
              t("Backup plan updated."),
            );
            return ok;
          }}
          onToggle={() =>
            void act(
              () =>
                apiRequest(`/backup-policies/${policyDetail.id}`, {
                  method: "PATCH",
                  body: { enabled: !policyDetail.enabled },
                }),
              policyDetail.enabled
                ? t("Backup plan disabled.")
                : t("Backup plan enabled."),
            )
          }
          pending={pending}
          policy={policyDetail}
          restores={restores ?? []}
          runs={runs ?? []}
        />
      )}
      {runDetail && (
        <RunDetail
          editable={editable}
          error={error}
          notice={notice}
          onPlan={() => void plan(runDetail)}
          onRestore={() => void restore(runDetail)}
          onTargetTimeChange={(value) =>
            setTargets((current) => ({ ...current, [runDetail.id]: value }))
          }
          pending={pending}
          plan={plans[runDetail.id]}
          restores={restores ?? []}
          run={runDetail}
          targetTime={targets[runDetail.id] ?? ""}
        />
      )}
      {restoreDetail && (
        <RestoreDetail
          backup={runs?.find((run) => run.id === restoreDetail.backupRunId)}
          restore={restoreDetail}
        />
      )}
    </div>
  );
}
