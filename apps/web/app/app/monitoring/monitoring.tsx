"use client";

import type {
  alertView,
  clusterView,
  dataTaskView,
  metricView,
  volumePurgeRequestView,
} from "@ha-manager/contracts";
import {
  Alert as AlertBox,
  AlertDescription,
  AlertTitle,
} from "@ha-manager/ui/alert";
import { Button } from "@ha-manager/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@ha-manager/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@ha-manager/ui/empty";
import {
  Activity,
  CheckCircle2,
  RefreshCw,
  Search,
  TriangleAlert,
} from "@ha-manager/ui/icons";
import { Input } from "@ha-manager/ui/input";
import { ScrollArea } from "@ha-manager/ui/scroll-area";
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
import { ClusterDataManager } from "../cluster-data-manager";
import { FormField } from "../field";
import {
  formatClock,
  formatDateTime,
  getFormatLocale,
  plural,
} from "../format";
import { formatBytes, normalizeText } from "../operations-ui";
import { RedisAccessManager } from "../redis/redis-access-manager";
import { scrollableTableRegion } from "../scrollable-table-region";
import { StatBand } from "../stat-band";
import { StatusBadge, statusLabel } from "../status-badge";

type Metric = z.infer<typeof metricView>;
type Alert = z.infer<typeof alertView>;
type Cluster = z.infer<typeof clusterView>;
type DataTask = z.infer<typeof dataTaskView>;
type PurgeRequest = z.infer<typeof volumePurgeRequestView>;
type ServerRef = { id: string; name: string };

type ResourceReference = {
  label: string;
  kindLabel: string;
  href?: string;
};

type ReferenceItem = {
  id: string;
  name?: string;
  clusterName?: string | null;
  kind?: string;
  engine?: string;
  status?: string;
  spec?: { name?: string };
};

const resourceKindLabels: Record<string, string> = {
  server: "Server",
  cluster: "Cluster",
  accessPoint: "Access point",
  backupPolicy: "Backup policy",
  backup: "Backup",
  backupRun: "Backup",
  restoreRun: "Restore",
  deployment: "Deployment",
  service: "Deployment",
  controlPlane: "Control Plane",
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

const ruleHints: Record<string, string> = {
  ssh_stale:
    "Threshold: SSH observation missing or expired. The worker collects every 15 s.",
  disk_low: "Threshold: less than 1,024 MiB available on the server.",
  no_primary: "Threshold: exactly one member in the primary role is expected.",
  ambiguous_primary: "Threshold: more than one member is in the primary role.",
  no_quorum:
    "etcd (PostgreSQL) or Sentinel (Redis) quorum lost: failover is no longer guaranteed.",
  replication_lag:
    "Threshold: maximum lag exceeds maximumLagOnFailoverBytes defined in the plan.",
  proxy_unhealthy:
    "Threshold: replica unhealthy, or health observed more than 30 s ago.",
  backup_stale:
    "Threshold: no verified backup for more than 2 schedule intervals.",
  backup_failed: "Threshold: the policy's latest backup run failed.",
  health_stale:
    "Threshold: health observation older than 60 s; state is not reported healthy.",
  restore_failed: "An isolated restore failed; check the linked backup run.",
  worker_stale: "Threshold: no worker heartbeat for more than 20 s.",
  recette_operationnelle: "Operational control alert.",
};

const evidenceLabels: Record<string, string> = {
  runId: "Backup run",
  backupRunId: "Backup",
  policyId: "Backup policy",
  clusterId: "Cluster",
  availableDiskMiB: "Available disk (MiB)",
  thresholdMiB: "Threshold (MiB)",
  thresholdSeconds: "Threshold (seconds)",
  thresholdHours: "Threshold (hours)",
  maxLagBytes: "Maximum lag (bytes)",
  thresholdBytes: "Threshold (bytes)",
  ageSeconds: "Heartbeat age (seconds)",
  observedAt: "Observed at",
  expiresAt: "Expires at",
  checkedAt: "Checked at",
  status: "Status",
  schedule: "Schedule",
  baselineAt: "Baseline",
  lastSuccessAt: "Last verified backup",
  finishedAt: "Finished at",
  primaryCount: "Detected primaries",
  expectedPrimaryCount: "Expected primaries",
  primaries: "Primary members",
  etcdHealthy: "Healthy etcd members",
  sentinelHealthy: "Healthy sentinels",
  expected: "Expected replicas",
  healthy: "Healthy replicas",
  unhealthy: "Affected replicas",
  address: "Address",
  health: "Health",
  stale: "Stale observation",
};

function resourceKindLabel(value: string, t: Translate) {
  const label = resourceKindLabels[value];
  return label ? t(label) : value;
}

function ruleLabel(value: string, t: Translate) {
  const label = ruleLabels[value];
  return label ? t(label) : value;
}

function ruleHint(value: string, t: Translate) {
  const hint = ruleHints[value];
  return hint ? t(hint) : undefined;
}

function evidenceLabel(value: string, t: Translate) {
  const label = evidenceLabels[value];
  return label ? t(label) : value;
}

function metricLabel(value: string, t: Translate) {
  const label = metricLabels[value];
  return label ? t(label) : value;
}

function taskStatusLabel(value: string, t: Translate) {
  const label = taskStatus[value];
  return label ? t(label) : value;
}

function purgeStatusLabel(value: string, t: Translate) {
  const label = purgeStatus[value];
  return label ? t(label) : value;
}

const severityRank: Record<string, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const statusRank: Record<string, number> = {
  open: 0,
  acknowledged: 1,
  resolved: 2,
};

const alertPeriods: Record<string, number | null> = {
  all: null,
  "1d": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};

function renderEvidenceValue(
  name: string,
  value: unknown,
  t: Translate,
): ReactNode {
  if (value === null || value === undefined || value === "")
    return <span className="text-muted-foreground">—</span>;
  if (
    typeof value === "string" &&
    (name === "runId" || name === "backupRunId" || name === "policyId")
  )
    return (
      <Link
        className="wrap-anywhere font-mono text-foreground text-xs underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        href={`/app/backups/${encodeURIComponent(value)}`}
        prefetch={false}
      >
        {value}
      </Link>
    );
  if (Array.isArray(value))
    return value.length === 0 ? (
      <span className="text-muted-foreground">{t("None")}</span>
    ) : (
      value
        .map((entry) =>
          typeof entry === "object" && entry !== null
            ? JSON.stringify(entry)
            : String(entry),
        )
        .join(", ")
    );
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? t("Yes") : t("No");
  if (typeof value === "number")
    return value.toLocaleString(intlLocale(getFormatLocale()), {
      maximumFractionDigits: 2,
    });
  return String(value);
}

const metricLabels: Record<string, string> = {
  ssh_stale: "SSH freshness",
  disk_available: "Available disk",
  health: "Cluster health",
  replication_lag_bytes: "Replication lag",
  replication_lag: "Replication lag",
  sentinel_quorum: "Sentinel quorum",
  replica_healthy_count: "Healthy replicas",
  replica_expected_count: "Expected replicas",
  last_success_age_seconds: "Time since last backup",
  last_success: "Last successful backup",
  last_success_state: "Last backup status",
  worker_heartbeat_age_seconds: "Worker heartbeat age",
  operations_queued: "Queued operations",
  backups_queued: "Queued backups",
  data_tasks_queued: "Queued data tasks",
  cpu_usage: "CPU usage",
  memory_usage: "Memory used",
  connected_clients: "Connected clients",
};

function buildReferences(
  input: {
    servers: ReferenceItem[];
    clusters: ReferenceItem[];
    accessPoints: ReferenceItem[];
    policies: ReferenceItem[];
    restores: ReferenceItem[];
    deployments: ReferenceItem[];
    backups: ReferenceItem[];
  },
  t: Translate,
) {
  const map = new Map<string, ResourceReference>();
  for (const server of input.servers)
    if (server.name)
      map.set(`server:${server.id}`, {
        label: server.name,
        kindLabel: t("Server"),
        href: `/app/servers/${encodeURIComponent(server.id)}`,
      });
  for (const cluster of input.clusters)
    if (cluster.name) {
      const deleted = cluster.name.includes("#deleted-");
      const removed =
        deleted || cluster.status === "deleted" || cluster.status === "retired";
      const baseName = cluster.name.split("#deleted-")[0] ?? cluster.name;
      map.set(`cluster:${cluster.id}`, {
        label: removed
          ? cluster.status === "retired"
            ? t("{name} (retired)", { name: baseName })
            : t("{name} (deleted)", { name: baseName })
          : cluster.name,
        kindLabel:
          cluster.engine === "redis"
            ? t("Redis cluster")
            : t("PostgreSQL cluster"),
        ...(removed
          ? {}
          : {
              href:
                cluster.engine === "redis"
                  ? `/app/redis/${encodeURIComponent(cluster.id)}`
                  : `/app/clusters/${encodeURIComponent(cluster.id)}`,
            }),
      });
    }
  for (const point of input.accessPoints) {
    const label = point.name ?? point.spec?.name;
    if (label)
      map.set(`accessPoint:${point.id}`, {
        label,
        kindLabel: t("Access point"),
        href: `/app/access/${encodeURIComponent(point.id)}`,
      });
  }
  for (const policy of input.policies)
    if (policy.name)
      map.set(`backupPolicy:${policy.id}`, {
        label: policy.name,
        kindLabel: t("Backup policy"),
        href: `/app/backups/${encodeURIComponent(policy.id)}`,
      });
  for (const restore of input.restores)
    map.set(`restoreRun:${restore.id}`, {
      label: t("Isolated restore"),
      kindLabel: t("Isolated restore"),
      href: `/app/backups/${encodeURIComponent(restore.id)}`,
    });
  for (const deployment of input.deployments)
    if (deployment.name)
      map.set(`deployment:${deployment.id}`, {
        label: deployment.name,
        kindLabel: t("Deployment"),
        href: `/app/deployments/${encodeURIComponent(deployment.id)}`,
      });
  for (const backup of input.backups)
    map.set(`backup:${backup.id}`, {
      label: backup.clusterName ?? "Control Plane",
      kindLabel: t("Backup"),
      href: `/app/backups/${encodeURIComponent(backup.id)}`,
    });
  return map;
}

function formatMetricValue(
  metric: Pick<Metric, "value" | "unit">,
  t: Translate,
): string {
  const locale = intlLocale(getFormatLocale());
  if (metric.unit === "bool") return metric.value >= 0.5 ? t("Yes") : t("No");
  if (metric.unit === "state") {
    const state = ["Never", "Stale", "Up to date"][Math.round(metric.value)];
    return state
      ? t(state)
      : metric.value.toLocaleString(locale, { maximumFractionDigits: 2 });
  }
  if (metric.unit === "count")
    return metric.value.toLocaleString(locale, { maximumFractionDigits: 2 });
  if (metric.unit === "percent")
    return `${metric.value.toLocaleString(locale, { maximumFractionDigits: 1 })} %`;
  if (metric.unit === "bytes") return formatBytes(metric.value, t);
  if (metric.unit === "seconds") {
    if (metric.value < 0) return t("Unknown");
    const seconds = Math.round(metric.value);
    if (seconds < 60) return t("{value} s", { value: seconds });
    if (seconds < 3600)
      return t("{value} min", { value: Math.round(seconds / 60) });
    if (seconds < 86_400)
      return t("{value} h", {
        value: (seconds / 3600).toLocaleString(locale, {
          maximumFractionDigits: 1,
        }),
      });
    return t("{value} d", {
      value: (seconds / 86_400).toLocaleString(locale, {
        maximumFractionDigits: 1,
      }),
    });
  }
  return `${metric.value.toLocaleString(locale, { maximumFractionDigits: 2 })} ${metric.unit}`;
}

async function request<T>(
  path: string,
  init?: { method?: string; body?: object },
  t?: Translate,
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    cache: "no-store",
    ...(init?.body
      ? {
          method: init.method ?? "POST",
          body: JSON.stringify(init.body),
          headers: { "Content-Type": "application/json" },
        }
      : init?.method
        ? { method: init.method }
        : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      result?.message ??
        (t ? t("This action is unavailable.") : "This action is unavailable."),
    );
  return result as T;
}

function Choice({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const t = useTranslations();
  const id = useId();
  return (
    <div className="grid gap-1.5 text-sm font-medium text-muted-foreground">
      <label htmlFor={id}>{label}</label>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => next && onChange(next)}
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
    </div>
  );
}

const taskStatus: Record<string, string> = {
  queued: "Pending",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
};

const purgeStatus: Record<string, string> = {
  pending_approval: "Awaiting admin approval",
  queued: "Approved, task queued",
  running: "Purge in progress",
  succeeded: "Volumes purged",
  failed: "Purge failed",
};

function MetricSparkline({ items, unit }: { items: Metric[]; unit: string }) {
  const t = useTranslations();
  const width = 640;
  const height = 128;
  const pad = 10;
  const values = items.map((item) => item.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values
    .map((value, index) => {
      const x =
        pad + (index / Math.max(1, values.length - 1)) * (width - pad * 2);
      const y = height - pad - ((value - min) / span) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const first = values[0] ?? 0;
  const last = values[values.length - 1] ?? 0;
  return (
    <div className="grid gap-2">
      <div className="flex justify-between gap-3 text-muted-foreground text-xs tabular-nums">
        <span>
          {t("Maximum {value}", {
            value: formatMetricValue({ value: max, unit }, t),
          })}
        </span>
        <span>
          {t("Minimum {value}", {
            value: formatMetricValue({ value: min, unit }, t),
          })}
        </span>
      </div>
      <svg
        aria-label={t(
          "Change over 24 hours: {count} points, from {first} to {last}",
          {
            count: items.length,
            first: formatMetricValue({ value: first, unit }, t),
            last: formatMetricValue({ value: last, unit }, t),
          },
        )}
        className="h-32 w-full text-brand"
        preserveAspectRatio="none"
        role="img"
        viewBox={`0 0 ${width} ${height}`}
      >
        <polyline
          fill="none"
          points={points}
          stroke="currentColor"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <p className="text-muted-foreground text-xs tabular-nums">
        {t("Minimum {min} · maximum {max} · first {first} · last {last}", {
          min: formatMetricValue({ value: min, unit }, t),
          max: formatMetricValue({ value: max, unit }, t),
          first: formatMetricValue({ value: first, unit }, t),
          last: formatMetricValue({ value: last, unit }, t),
        })}
      </p>
    </div>
  );
}

export function Monitoring({
  write,
  admin = false,
  alertsEditable,
  section = "alerts",
  initialClusterId = "",
  fixedClusterId,
  embedded = false,
}: {
  section?: "alerts" | "metrics" | "management" | "maintenance";
  initialClusterId?: string;
  fixedClusterId?: string;
  embedded?: boolean;
  write: boolean;
  admin?: boolean;
  alertsEditable: boolean;
}) {
  const t = useTranslations();
  const selectId = useId();
  const lockedClusterId = fixedClusterId || undefined;
  const startingClusterId = lockedClusterId ?? initialClusterId;
  const [metrics, setMetrics] = useState<Metric[]>();
  const [alerts, setAlerts] = useState<Alert[]>();
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [clusterId, setClusterId] = useState(startingClusterId);
  const activeCluster = useRef(startingClusterId);
  const [tasks, setTasks] = useState<DataTask[]>([]);
  const [servers, setServers] = useState<ServerRef[]>([]);
  const [purgeRequests, setPurgeRequests] = useState<PurgeRequest[]>([]);
  const [retireConfirmation, setRetireConfirmation] = useState("");
  const [replaceMember, setReplaceMember] = useState("");
  const [replaceServerId, setReplaceServerId] = useState("");
  const [replaceConfirmation, setReplaceConfirmation] = useState("");
  const [purgeConfirmation, setPurgeConfirmation] = useState("");
  const [purgePassword, setPurgePassword] = useState("");
  const [approvalConfirmations, setApprovalConfirmations] = useState<
    Record<string, string>
  >({});
  const [approvalPasswords, setApprovalPasswords] = useState<
    Record<string, string>
  >({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [references, setReferences] = useState<Map<string, ResourceReference>>(
    new Map(),
  );
  const [alertQuery, setAlertQuery] = useState("");
  const [alertStatus, setAlertStatus] = useState("open");
  const [alertSeverity, setAlertSeverity] = useState("all");
  const [alertPeriod, setAlertPeriod] = useState("all");
  const [alertFiltersLoaded, setAlertFiltersLoaded] = useState(false);
  const syncAlertUrl = section === "alerts" && !embedded && !lockedClusterId;
  const [metricQuery, setMetricQuery] = useState("");
  const [metricKind, setMetricKind] = useState("all");
  const [lastUpdatedAt, setLastUpdatedAt] = useState("");
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [confirmBulkAck, setConfirmBulkAck] = useState(false);
  const [historyMetric, setHistoryMetric] = useState<Metric | null>(null);
  const [history, setHistory] = useState<{
    loading: boolean;
    items: Metric[];
    error: string;
  } | null>(null);
  const alertStatusId = useId();
  const alertSeverityId = useId();
  const alertPeriodId = useId();
  const metricKindId = useId();

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (!syncAlertUrl) {
      setAlertFiltersLoaded(true);
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const status = params.get("statut");
    if (status && ["all", "open", "acknowledged", "resolved"].includes(status))
      setAlertStatus(status);
    const severity = params.get("gravite");
    if (severity && ["all", "critical", "warning", "info"].includes(severity))
      setAlertSeverity(severity);
    const period = params.get("periode");
    if (period && ["all", "1d", "7d", "30d"].includes(period))
      setAlertPeriod(period);
    const query = params.get("q");
    if (query) setAlertQuery(query);
    setAlertFiltersLoaded(true);
  }, [syncAlertUrl]);

  useEffect(() => {
    if (!syncAlertUrl || !alertFiltersLoaded) return;
    const params = new URLSearchParams(window.location.search);
    const update = (key: string, value: string, fallback: string) => {
      if (value === fallback) params.delete(key);
      else params.set(key, value);
    };
    update("statut", alertStatus, "open");
    update("gravite", alertSeverity, "all");
    update("periode", alertPeriod, "all");
    update("q", alertQuery.trim(), "");
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
    );
  }, [
    alertFiltersLoaded,
    alertPeriod,
    alertQuery,
    alertSeverity,
    alertStatus,
    syncAlertUrl,
  ]);

  useEffect(() => {
    if (!lockedClusterId || lockedClusterId === activeCluster.current) return;
    activeCluster.current = lockedClusterId;
    setClusterId(lockedClusterId);
    setTasks([]);
    setPurgeRequests([]);
    setRetireConfirmation("");
    setError("");
    setNotice("");
  }, [lockedClusterId]);

  const refresh = useCallback(async () => {
    try {
      if (section === "alerts" || section === "metrics") {
        const [
          alertsResult,
          metricsResult,
          serverList,
          clusterList,
          pointList,
          policyList,
          restoreList,
          deploymentList,
          backupList,
        ] = await Promise.all([
          request<{ items: Alert[] }>("/alerts?limit=200", undefined, t),
          request<{ items: Metric[] }>(
            "/metrics/latest?limit=500",
            undefined,
            t,
          ).catch(() =>
            request<{ items: Metric[] }>("/metrics?limit=500", undefined, t),
          ),
          request<{ items: ReferenceItem[] }>("/servers", undefined, t).catch(
            () => ({
              items: [] as ReferenceItem[],
            }),
          ),
          request<{ items: ReferenceItem[] }>("/clusters", undefined, t).catch(
            () => ({
              items: [] as ReferenceItem[],
            }),
          ),
          request<{ items: ReferenceItem[] }>(
            "/access-points",
            undefined,
            t,
          ).catch(() => ({
            items: [] as ReferenceItem[],
          })),
          request<{ items: ReferenceItem[] }>(
            "/backup-policies",
            undefined,
            t,
          ).catch(() => ({
            items: [] as ReferenceItem[],
          })),
          request<{ items: ReferenceItem[] }>("/restores", undefined, t).catch(
            () => ({
              items: [] as ReferenceItem[],
            }),
          ),
          request<{ items: ReferenceItem[] }>(
            "/deployments",
            undefined,
            t,
          ).catch(() => ({
            items: [] as ReferenceItem[],
          })),
          request<{ items: ReferenceItem[] }>("/backups", undefined, t).catch(
            () => ({
              items: [] as ReferenceItem[],
            }),
          ),
        ]);
        setAlerts(alertsResult.items);
        setMetrics(metricsResult.items);
        setLastUpdatedAt(new Date().toISOString());
        setReferences(
          buildReferences(
            {
              servers: serverList.items,
              clusters: clusterList.items,
              accessPoints: pointList.items,
              policies: policyList.items,
              restores: restoreList.items,
              deployments: deploymentList.items,
              backups: backupList.items,
            },
            t,
          ),
        );
      } else {
        const [clusterList, serverList] = await Promise.all([
          lockedClusterId
            ? request<Cluster>(
                `/clusters/${encodeURIComponent(lockedClusterId)}`,
                undefined,
                t,
              ).then((cluster) => ({ items: [cluster] }))
            : request<{ items: Cluster[] }>("/clusters", undefined, t),
          request<{ items: ServerRef[] }>("/servers", undefined, t),
        ]);
        setClusters(clusterList.items);
        setServers(serverList.items);
      }
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : embedded
            ? t("Cluster management unavailable.")
            : t("Monitoring unavailable."),
      );
    }
  }, [embedded, lockedClusterId, section, t]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!pausedRef.current) void refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!historyMetric) {
      setHistory(null);
      return;
    }
    let cancelled = false;
    setHistory({ loading: true, items: [], error: "" });
    const params = new URLSearchParams({
      resourceKind: historyMetric.resourceKind,
      resourceId: historyMetric.resourceId,
      metric: historyMetric.metric,
      since: new Date(Date.now() - 24 * 3_600_000).toISOString(),
      limit: "200",
    });
    request<{ items: Metric[] }>(`/metrics?${params.toString()}`, undefined, t)
      .then((result) => {
        if (!cancelled)
          setHistory({
            loading: false,
            items: [...result.items].reverse(),
            error: "",
          });
      })
      .catch((failure: unknown) => {
        if (!cancelled)
          setHistory({
            loading: false,
            items: [],
            error:
              failure instanceof Error
                ? failure.message
                : t("History unavailable."),
          });
      });
    return () => {
      cancelled = true;
    };
  }, [historyMetric, t]);

  const refreshClusterData = useCallback(async () => {
    if (!clusterId) return;
    const cluster = clusters.find((entry) => entry.id === clusterId);
    if (!cluster) return;
    try {
      const [taskList, purgeList] = await Promise.all([
        request<{ items: DataTask[] }>(
          `/clusters/${clusterId}/tasks`,
          undefined,
          t,
        ),
        section === "maintenance" && write
          ? request<{ items: PurgeRequest[] }>(
              `/clusters/${clusterId}/purge-requests`,
              undefined,
              t,
            ).catch(() => ({ items: [] as PurgeRequest[] }))
          : Promise.resolve({ items: [] as PurgeRequest[] }),
      ]);
      if (activeCluster.current !== clusterId) return;
      setTasks(taskList.items);
      setPurgeRequests(purgeList.items);
    } catch (failure) {
      if (activeCluster.current !== clusterId) return;
      setError(
        failure instanceof Error ? failure.message : t("Loading failed."),
      );
    }
  }, [clusterId, clusters, section, t, write]);

  useEffect(() => {
    void refreshClusterData();
    if (!clusterId) return;
    const timer = setInterval(() => void refreshClusterData(), 4000);
    return () => clearInterval(timer);
  }, [clusterId, refreshClusterData]);

  useEffect(() => {
    if (!clusterId) return;
    setReplaceMember("");
    setReplaceServerId("");
    setReplaceConfirmation("");
    setPurgeConfirmation("");
    setPurgePassword("");
    setApprovalConfirmations({});
    setApprovalPasswords({});
  }, [clusterId]);

  async function act(action: () => Promise<unknown>, success?: string) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      await action();
      if (success) setNotice(success);
      await Promise.all([refresh(), refreshClusterData()]);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : t("Action failed."),
      );
    } finally {
      setPending(false);
    }
  }

  async function ackAlert(id: string, action: "ack" | "resolve") {
    await act(() => request(`/alerts/${id}/${action}`, { body: {} }, t));
  }

  const cluster = clusters.find((entry) => entry.id === clusterId);
  const latestMetrics = new Map<string, Metric>();
  for (const metric of metrics ?? []) {
    if (metric.metric === "last_success") continue;
    const reference = references.get(
      `${metric.resourceKind}:${metric.resourceId}`,
    );
    if (reference && !reference.href) continue;
    const key = `${metric.resourceKind}:${metric.resourceId}:${metric.metric}`;
    if (!latestMetrics.has(key)) latestMetrics.set(key, metric);
  }
  const activeMetricSeries = [...latestMetrics.values()];
  const isSnoozed = (alert: Alert) =>
    Boolean(alert.snoozedUntil && Date.parse(alert.snoozedUntil) > Date.now());
  const alertSearch = normalizeText(alertQuery.trim());
  const alertCounts = {
    open: (alerts ?? []).filter((alert) => alert.status === "open").length,
    acknowledged: (alerts ?? []).filter(
      (alert) => alert.status === "acknowledged",
    ).length,
    snoozed: (alerts ?? []).filter(
      (alert) => alert.status !== "resolved" && isSnoozed(alert),
    ).length,
    resolved: (alerts ?? []).filter((alert) => alert.status === "resolved")
      .length,
    criticalOpen: (alerts ?? []).filter(
      (alert) => alert.severity === "critical" && alert.status === "open",
    ).length,
  };
  const alertSummary =
    alerts && alerts.length > 0
      ? [
          alerts.length === 1
            ? t("1 alert")
            : t("{count} alerts", { count: alerts.length }),
          alertCounts.open === 1
            ? t("1 open")
            : t("{count} open", { count: alertCounts.open }),
          alertCounts.criticalOpen === 1
            ? t("1 critical open")
            : t("{count} critical open", {
                count: alertCounts.criticalOpen,
              }),
          alertCounts.acknowledged === 1
            ? t("1 acknowledged")
            : t("{count} acknowledged", { count: alertCounts.acknowledged }),
          alertCounts.snoozed > 0
            ? alertCounts.snoozed === 1
              ? t("1 snoozed")
              : t("{count} snoozed", { count: alertCounts.snoozed })
            : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : "";
  const now = Date.now();
  const periodMs = alertPeriods[alertPeriod] ?? null;
  const visibleAlerts = (alerts ?? [])
    .filter((alert) => {
      if (alertStatus !== "all" && alert.status !== alertStatus) return false;
      if (alertSeverity !== "all" && alert.severity !== alertSeverity)
        return false;
      if (periodMs !== null && now - Date.parse(alert.lastSeenAt) > periodMs)
        return false;
      const reference = references.get(
        `${alert.resourceKind}:${alert.resourceId}`,
      );
      return normalizeText(
        [
          alert.rule,
          ruleLabel(alert.rule, t),
          alert.message,
          alert.severity,
          statusLabel(alert.status, t),
          alert.snoozedUntil && Date.parse(alert.snoozedUntil) > now
            ? t("snoozed")
            : "",
          resourceKindLabel(alert.resourceKind, t),
          reference?.label ?? "",
        ].join(" "),
      ).includes(alertSearch);
    })
    .sort(
      (left, right) =>
        (statusRank[left.status] ?? 9) - (statusRank[right.status] ?? 9) ||
        (severityRank[left.severity] ?? 9) -
          (severityRank[right.severity] ?? 9) ||
        Date.parse(right.lastSeenAt) - Date.parse(left.lastSeenAt),
    );
  const openVisibleAlerts = visibleAlerts.filter(
    (alert) => alert.status === "open",
  );
  const visibleAlertsSummary = [
    visibleAlerts.length === 1
      ? t("1 alert shown")
      : t("{count} alerts shown", { count: visibleAlerts.length }),
    openVisibleAlerts.length === 1
      ? t("1 open")
      : t("{count} open", { count: openVisibleAlerts.length }),
  ].join(" · ");
  const clusterHealthMetrics = activeMetricSeries.filter(
    (metric) => metric.resourceKind === "cluster" && metric.metric === "health",
  );
  const healthyClusters = clusterHealthMetrics.filter(
    (metric) => metric.value >= 0.5,
  ).length;
  const heartbeatMetric = activeMetricSeries.find(
    (metric) =>
      metric.resourceKind === "controlPlane" &&
      metric.metric === "worker_heartbeat_age_seconds",
  );
  const backupProblems = new Set(
    (alerts ?? [])
      .filter(
        (alert) =>
          alert.status !== "resolved" &&
          !isSnoozed(alert) &&
          (alert.rule === "backup_failed" || alert.rule === "backup_stale"),
      )
      .map((alert) => alert.resourceId),
  ).size;
  const metricKinds = [...new Set((metrics ?? []).map((m) => m.resourceKind))]
    .sort()
    .map((kind) => ({
      value: kind,
      label: resourceKindLabel(kind, t),
    }));
  const metricSearch = normalizeText(metricQuery.trim());
  const metricSeries = activeMetricSeries
    .filter((metric) => {
      if (metricKind !== "all" && metric.resourceKind !== metricKind)
        return false;
      const reference = references.get(
        `${metric.resourceKind}:${metric.resourceId}`,
      );
      return normalizeText(
        [
          reference?.label ?? "",
          metric.resourceKind,
          resourceKindLabel(metric.resourceKind, t),
          metric.metric,
          metricLabel(metric.metric, t),
          metric.unit,
        ].join(" "),
      ).includes(metricSearch);
    })
    .sort((left, right) => {
      const resource = `${resourceKindLabel(left.resourceKind, t)}:${references.get(`${left.resourceKind}:${left.resourceId}`)?.label ?? left.resourceId}`;
      const otherResource = `${resourceKindLabel(right.resourceKind, t)}:${references.get(`${right.resourceKind}:${right.resourceId}`)?.label ?? right.resourceId}`;
      return (
        resource.localeCompare(otherResource) ||
        left.metric.localeCompare(right.metric)
      );
    });
  const metricSummary =
    latestMetrics.size > 0
      ? [
          latestMetrics.size === 1
            ? t("1 series")
            : t("{count} series", { count: latestMetrics.size }),
          metricSeries.length === 1
            ? t("1 shown")
            : t("{count} shown", { count: metricSeries.length }),
        ].join(" · ")
      : "";

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      {error && (
        <AlertBox variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>
            {embedded
              ? t("Cluster management unavailable")
              : t("Monitoring unavailable")}
          </AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{error}</p>
            <div>
              <Button
                onClick={() => void refresh()}
                size="sm"
                variant="outline"
              >
                {t("Refresh")}
              </Button>
            </div>
          </AlertDescription>
        </AlertBox>
      )}
      {notice && (
        <AlertBox role="status" variant="success">
          <CheckCircle2 aria-hidden="true" />
          <AlertDescription className="text-foreground/80">
            {notice}
          </AlertDescription>
        </AlertBox>
      )}
      {(section === "alerts" || section === "metrics") && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-xs">
              {lastUpdatedAt
                ? t("Updated at {time}", {
                    time: formatClock(lastUpdatedAt),
                  })
                : t("Loading…")}
              {paused ? t(" · refresh paused") : t(" · refresh every 5 s")}
            </p>
            <div className="flex gap-2">
              <Button
                onClick={() => setPaused((current) => !current)}
                size="sm"
                variant="outline"
              >
                {paused ? t("Resume") : t("Pause")}
              </Button>
              <Button
                disabled={paused}
                onClick={() => void refresh()}
                size="sm"
                variant="outline"
              >
                <RefreshCw aria-hidden="true" />
                {t("Refresh")}
              </Button>
            </div>
          </div>
          <StatBand
            columns={4}
            items={[
              {
                label: t("Healthy clusters"),
                value: `${healthyClusters}/${clusterHealthMetrics.length}`,
                hint: t("Supervised PostgreSQL HA and Redis HA"),
                tone:
                  clusterHealthMetrics.length > 0 &&
                  healthyClusters === clusterHealthMetrics.length
                    ? "success"
                    : "default",
              },
              {
                label: t("Open critical alerts"),
                value: alertCounts.criticalOpen,
                hint: t("{count} total", {
                  count: plural(
                    alertCounts.open,
                    t("open alert"),
                    t("open alerts"),
                  ),
                }),
                tone: alertCounts.criticalOpen > 0 ? "error" : "default",
              },
              {
                label: t("Backups needing attention"),
                value: backupProblems,
                tone: backupProblems > 0 ? "warning" : "default",
                hint: (
                  <Link
                    className="underline-offset-4 hover:text-foreground hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    href="/app/backups"
                    prefetch={false}
                  >
                    {t("Open backups")}
                  </Link>
                ),
              },
              {
                label: t("Worker heartbeat"),
                value: heartbeatMetric
                  ? heartbeatMetric.value < 0
                    ? t("Unknown")
                    : formatMetricValue(heartbeatMetric, t)
                  : "—",
                hint: t("Alert threshold: 20 s"),
                tone:
                  heartbeatMetric && heartbeatMetric.value >= 0
                    ? "default"
                    : "warning",
              },
            ]}
          />
        </>
      )}
      {section === "alerts" && (
        <section className="grid min-w-0 gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-lg tracking-tight">
              {t("Alerts")}
            </h2>
            {alerts && alerts.length > 0 && (
              <span className="text-muted-foreground text-sm tabular-nums">
                {alertSummary}
              </span>
            )}
          </div>
          {!alerts ? (
            <Card>
              <CardContent
                aria-label={t("Loading alerts")}
                className="grid gap-3 p-4 md:p-6"
                role="status"
              >
                {["a1", "a2"].map((slot) => (
                  <div className="grid gap-2" key={slot}>
                    <Skeleton className="h-5 w-56" />
                    <Skeleton className="h-4 w-full max-w-xl" />
                  </div>
                ))}
                <span className="sr-only">{t("Loading alerts…")}</span>
              </CardContent>
            </Card>
          ) : alerts.length === 0 ? (
            <Card>
              <Empty className="py-8">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <CheckCircle2 aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>{t("No alert")}</EmptyTitle>
                  <EmptyDescription>
                    {t("No open or historical alerts for this workspace.")}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </Card>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    aria-label={t("Search · alerts")}
                    className="w-full [&_input]:ps-9"
                    onChange={(event) => {
                      setConfirmBulkAck(false);
                      setAlertQuery(event.target.value);
                    }}
                    placeholder={t("Search for a rule, message, or resource")}
                    type="search"
                    value={alertQuery}
                  />
                </div>
                <label className="sr-only" htmlFor={alertStatusId}>
                  {t("Filter by status")}
                </label>
                <Select
                  items={[
                    { value: "all", label: t("All statuses") },
                    { value: "open", label: t("Open") },
                    {
                      value: "acknowledged",
                      label: t("Acknowledged"),
                    },
                    { value: "resolved", label: t("Resolved") },
                  ]}
                  onValueChange={(next) => {
                    if (!next) return;
                    setConfirmBulkAck(false);
                    setAlertStatus(next);
                  }}
                  value={alertStatus}
                >
                  <SelectTrigger className="lg:w-auto" id={alertStatusId}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="all">{t("All statuses")}</SelectItem>
                    <SelectItem value="open">{t("Open")}</SelectItem>
                    <SelectItem value="acknowledged">
                      {t("Acknowledged")}
                    </SelectItem>
                    <SelectItem value="resolved">{t("Resolved")}</SelectItem>
                  </SelectPopup>
                </Select>
                <label className="sr-only" htmlFor={alertSeverityId}>
                  {t("Filter by severity")}
                </label>
                <Select
                  items={[
                    { value: "all", label: t("All severities") },
                    { value: "critical", label: t("Critical") },
                    { value: "warning", label: t("Warnings") },
                    { value: "info", label: t("Info") },
                  ]}
                  onValueChange={(next) => {
                    if (!next) return;
                    setConfirmBulkAck(false);
                    setAlertSeverity(next);
                  }}
                  value={alertSeverity}
                >
                  <SelectTrigger className="lg:w-auto" id={alertSeverityId}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="all">{t("All severities")}</SelectItem>
                    <SelectItem value="critical">{t("Critical")}</SelectItem>
                    <SelectItem value="warning">{t("Warnings")}</SelectItem>
                    <SelectItem value="info">{t("Info")}</SelectItem>
                  </SelectPopup>
                </Select>
                <label className="sr-only" htmlFor={alertPeriodId}>
                  {t("Filter by period")}
                </label>
                <Select
                  items={[
                    { value: "all", label: t("All periods") },
                    { value: "1d", label: t("Last 24 h") },
                    { value: "7d", label: t("Last 7 days") },
                    { value: "30d", label: t("Last 30 days") },
                  ]}
                  onValueChange={(next) => {
                    if (!next) return;
                    setConfirmBulkAck(false);
                    setAlertPeriod(next);
                  }}
                  value={alertPeriod}
                >
                  <SelectTrigger className="lg:w-auto" id={alertPeriodId}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="all">{t("All periods")}</SelectItem>
                    <SelectItem value="1d">{t("Last 24 h")}</SelectItem>
                    <SelectItem value="7d">{t("Last 7 days")}</SelectItem>
                    <SelectItem value="30d">{t("Last 30 days")}</SelectItem>
                  </SelectPopup>
                </Select>
              </div>
              {alertsEditable && openVisibleAlerts.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-muted-foreground text-xs tabular-nums">
                    {visibleAlertsSummary}
                  </p>
                  <Button
                    disabled={pending}
                    onClick={() => {
                      if (!confirmBulkAck) {
                        setConfirmBulkAck(true);
                        return;
                      }
                      void act(
                        async () => {
                          for (const alert of openVisibleAlerts)
                            await request(
                              `/alerts/${alert.id}/ack`,
                              {
                                body: {},
                              },
                              t,
                            );
                          setConfirmBulkAck(false);
                        },
                        openVisibleAlerts.length === 1
                          ? t("1 alert acknowledged.")
                          : t("{count} alerts acknowledged.", {
                              count: openVisibleAlerts.length,
                            }),
                      );
                    }}
                    size="sm"
                    variant="outline"
                  >
                    {confirmBulkAck
                      ? t("Confirm acknowledgment ({count})", {
                          count: openVisibleAlerts.length,
                        })
                      : t("Acknowledge all ({count})", {
                          count: openVisibleAlerts.length,
                        })}
                  </Button>
                </div>
              )}
              {visibleAlerts.length === 0 ? (
                <Card>
                  <Empty className="py-8">
                    <EmptyHeader>
                      <EmptyTitle>{t("No results")}</EmptyTitle>
                      <EmptyDescription>
                        {t("Try another rule, status, or severity.")}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                </Card>
              ) : (
                visibleAlerts.map((alert) => {
                  const reference =
                    alert.resourceKind === "controlPlane"
                      ? {
                          label: "Control Plane",
                          kindLabel: "Control Plane",
                        }
                      : references.get(
                          `${alert.resourceKind}:${alert.resourceId}`,
                        );
                  const kindLabel = resourceKindLabel(alert.resourceKind, t);
                  const observationSummary = [
                    t("First observed {date}", {
                      date: formatDateTime(alert.firstSeenAt),
                    }),
                    t("last {date}", {
                      date: formatDateTime(alert.lastSeenAt),
                    }),
                    alert.acknowledgedAt
                      ? t("acknowledged {date}", {
                          date: formatDateTime(alert.acknowledgedAt),
                        })
                      : "",
                    alert.resolvedAt
                      ? t("resolved {date}", {
                          date: formatDateTime(alert.resolvedAt),
                        })
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <Card className="min-w-0" key={alert.id}>
                      <CardHeader className="px-4 py-3 md:px-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="grid min-w-0 gap-1.5">
                            <h3 className="flex flex-wrap items-center gap-2 font-semibold text-base">
                              <StatusBadge value={alert.severity} />
                              <span>{ruleLabel(alert.rule, t)}</span>
                            </h3>
                            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted-foreground text-xs">
                              <span>{kindLabel}</span>
                              <span aria-hidden="true">·</span>
                              {reference?.href ? (
                                <Link
                                  className="wrap-anywhere font-medium text-foreground underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                  href={reference.href}
                                  prefetch={false}
                                >
                                  {reference.label}
                                </Link>
                              ) : reference ? (
                                <span className="wrap-anywhere text-foreground">
                                  {reference.label}
                                </span>
                              ) : (
                                <code className="wrap-anywhere font-mono text-xs">
                                  {alert.resourceId.slice(0, 8)}
                                </code>
                              )}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {isSnoozed(alert) && alert.snoozedUntil && (
                              <span className="rounded-md border px-2 py-0.5 text-muted-foreground text-xs">
                                {t("Snoozed until {date}", {
                                  date: formatDateTime(alert.snoozedUntil),
                                })}
                              </span>
                            )}
                            <StatusBadge value={alert.status} />
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="grid gap-2.5 px-4 pb-4 text-sm md:px-5">
                        <p className="wrap-anywhere">{alert.message}</p>
                        {ruleHint(alert.rule, t) && (
                          <p className="text-muted-foreground text-xs">
                            {ruleHint(alert.rule, t)}
                          </p>
                        )}
                        <p className="text-muted-foreground break-words text-xs">
                          {observationSummary}
                        </p>
                        {alert.evidence &&
                          Object.keys(alert.evidence).length > 0 && (
                            <details className="rounded-lg border bg-muted/30 px-3 py-2 text-xs">
                              <summary className="cursor-pointer font-medium text-foreground">
                                {t("Details ({count})", {
                                  count: Object.keys(alert.evidence).length,
                                })}
                              </summary>
                              <dl className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">
                                {Object.entries(alert.evidence).map(
                                  ([key, value]) => (
                                    <div
                                      className="grid min-w-0 gap-0.5"
                                      key={key}
                                    >
                                      <dt className="text-muted-foreground">
                                        {evidenceLabel(key, t)}
                                      </dt>
                                      <dd className="wrap-anywhere font-medium">
                                        {renderEvidenceValue(key, value, t)}
                                      </dd>
                                    </div>
                                  ),
                                )}
                              </dl>
                            </details>
                          )}
                        {alertsEditable && alert.status !== "resolved" && (
                          <div className="flex flex-wrap gap-2 border-t pt-2.5">
                            {alert.status === "open" && (
                              <Button
                                disabled={pending}
                                onClick={() => void ackAlert(alert.id, "ack")}
                                size="sm"
                                variant="outline"
                              >
                                {t("Acknowledge")}
                              </Button>
                            )}
                            {!isSnoozed(alert) && (
                              <>
                                <Button
                                  disabled={pending}
                                  onClick={() =>
                                    void act(
                                      () =>
                                        request(
                                          `/alerts/${alert.id}/snooze`,
                                          {
                                            body: { minutes: 60 },
                                          },
                                          t,
                                        ),
                                      t("Alert snoozed for 1 hour."),
                                    )
                                  }
                                  size="sm"
                                  variant="outline"
                                >
                                  {t("Snooze 1 h")}
                                </Button>
                                <Button
                                  disabled={pending}
                                  onClick={() =>
                                    void act(
                                      () =>
                                        request(
                                          `/alerts/${alert.id}/snooze`,
                                          {
                                            body: { minutes: 1440 },
                                          },
                                          t,
                                        ),
                                      t("Alert snoozed for 24 hours."),
                                    )
                                  }
                                  size="sm"
                                  variant="outline"
                                >
                                  {t("Snooze 24 h")}
                                </Button>
                              </>
                            )}
                            <Button
                              disabled={pending}
                              onClick={() => void ackAlert(alert.id, "resolve")}
                              size="sm"
                              variant="outline"
                            >
                              {t("Resolve")}
                            </Button>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </>
          )}
        </section>
      )}
      {section === "metrics" && (
        <section className="grid min-w-0 gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-lg tracking-tight">
              {t("Metrics")}
            </h2>
            {latestMetrics.size > 0 && (
              <span className="text-muted-foreground text-sm tabular-nums">
                {metricSummary}
              </span>
            )}
          </div>
          {!metrics ? (
            <Card>
              <CardContent
                aria-label={t("Loading metrics")}
                className="grid gap-3 p-4 md:p-6"
                role="status"
              >
                {["m1", "m2", "m3"].map((slot) => (
                  <div
                    className="grid grid-cols-[1fr_1fr_5rem] gap-3"
                    key={slot}
                  >
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-16" />
                  </div>
                ))}
                <span className="sr-only">{t("Loading metrics…")}</span>
              </CardContent>
            </Card>
          ) : latestMetrics.size === 0 ? (
            <Card>
              <Empty className="py-8">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Activity aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>{t("No metrics")}</EmptyTitle>
                  <EmptyDescription>
                    {t("No metrics collected yet.")}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </Card>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_13rem]">
                <Input
                  aria-label={t("Search · metrics")}
                  onChange={(event) => setMetricQuery(event.target.value)}
                  placeholder={t("Search for a resource, metric, or unit")}
                  type="search"
                  value={metricQuery}
                />
                <label className="sr-only" htmlFor={metricKindId}>
                  {t("Filter by resource type")}
                </label>
                <Select
                  items={[
                    { value: "all", label: t("All types") },
                    ...metricKinds,
                  ]}
                  onValueChange={(next) => next && setMetricKind(next)}
                  value={metricKind}
                >
                  <SelectTrigger id={metricKindId}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="all">{t("All types")}</SelectItem>
                    {metricKinds.map((kind) => (
                      <SelectItem key={kind.value} value={kind.value}>
                        {kind.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
              {historyMetric &&
                (() => {
                  const reference =
                    historyMetric.resourceKind === "controlPlane"
                      ? {
                          label: "Control Plane",
                          kindLabel: "Control Plane",
                        }
                      : references.get(
                          `${historyMetric.resourceKind}:${historyMetric.resourceId}`,
                        );
                  const label = metricLabel(historyMetric.metric, t);
                  return (
                    <Card className="min-w-0">
                      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
                        <div className="grid gap-1">
                          <CardTitle className="text-base">
                            {t("History · {label}", { label })}
                          </CardTitle>
                          <p className="text-muted-foreground text-xs">
                            {t("{resource} · {metric} · last 24 hours", {
                              resource:
                                reference?.label ??
                                historyMetric.resourceId.slice(0, 8),
                              metric: historyMetric.metric,
                            })}
                            {history
                              ? history.items.length === 1
                                ? t(" · {count} point", {
                                    count: history.items.length,
                                  })
                                : t(" · {count} points", {
                                    count: history.items.length,
                                  })
                              : ""}
                          </p>
                        </div>
                        <Button
                          onClick={() => setHistoryMetric(null)}
                          size="sm"
                          variant="outline"
                        >
                          {t("Close")}
                        </Button>
                      </CardHeader>
                      <CardContent className="grid gap-2">
                        {!history || history.loading ? (
                          <p className="text-muted-foreground text-sm">
                            {t("Loading history…")}
                          </p>
                        ) : history.error ? (
                          <p className="text-destructive text-sm">
                            {history.error}
                          </p>
                        ) : history.items.length === 0 ? (
                          <p className="text-muted-foreground text-sm">
                            {t("No samples over the last 24 hours.")}
                          </p>
                        ) : (
                          <MetricSparkline
                            items={history.items}
                            unit={history.items[0]?.unit ?? historyMetric.unit}
                          />
                        )}
                      </CardContent>
                    </Card>
                  );
                })()}
              {metricSeries.length === 0 ? (
                <Card>
                  <Empty className="py-8">
                    <EmptyHeader>
                      <EmptyTitle>{t("No results")}</EmptyTitle>
                      <EmptyDescription>
                        {t("Try another resource, metric, or type.")}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                </Card>
              ) : (
                <Card className="min-w-0 overflow-hidden">
                  <CardContent className="p-0">
                    <ScrollArea className="h-96 w-full min-w-0">
                      <Table
                        className="min-w-[36rem]"
                        render={scrollableTableRegion(t("Metrics"))}
                      >
                        <TableHeader>
                          <TableRow>
                            <TableHead className="ps-4">
                              {t("Resource")}
                            </TableHead>
                            <TableHead>{t("Metric")}</TableHead>
                            <TableHead>{t("Value")}</TableHead>
                            <TableHead>{t("Date")}</TableHead>
                            <TableHead className="pe-4">
                              <span className="sr-only">{t("History")}</span>
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {metricSeries.map((metric) => {
                            const reference =
                              metric.resourceKind === "controlPlane"
                                ? {
                                    label: "Control Plane",
                                    kindLabel: "Control Plane",
                                  }
                                : references.get(
                                    `${metric.resourceKind}:${metric.resourceId}`,
                                  );
                            const kindLabel = resourceKindLabel(
                              metric.resourceKind,
                              t,
                            );
                            const metricTitle = metricLabel(metric.metric, t);
                            return (
                              <TableRow
                                key={`${metric.resourceKind}:${metric.resourceId}:${metric.metric}`}
                              >
                                <TableCell className="ps-4">
                                  <span className="grid min-w-0 gap-1">
                                    {reference?.href ? (
                                      <Link
                                        className="wrap-anywhere font-medium text-sm underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                        href={reference.href}
                                        prefetch={false}
                                      >
                                        {reference.label}
                                      </Link>
                                    ) : reference ? (
                                      <span className="wrap-anywhere font-medium text-sm">
                                        {reference.label}
                                      </span>
                                    ) : (
                                      <code className="text-xs">
                                        {metric.resourceId.slice(0, 8)}
                                      </code>
                                    )}
                                    <span className="text-muted-foreground text-xs">
                                      {kindLabel}
                                    </span>
                                  </span>
                                </TableCell>
                                <TableCell>
                                  <span className="grid gap-1">
                                    <span className="text-sm">
                                      {metricTitle}
                                    </span>
                                    {metricLabels[metric.metric] && (
                                      <code className="font-mono text-muted-foreground text-xs">
                                        {metric.metric}
                                      </code>
                                    )}
                                  </span>
                                </TableCell>
                                <TableCell className="font-medium tabular-nums">
                                  {formatMetricValue(metric, t)}
                                </TableCell>
                                <TableCell className="text-muted-foreground text-xs">
                                  <time dateTime={metric.capturedAt}>
                                    {formatDateTime(metric.capturedAt)}
                                  </time>
                                </TableCell>
                                <TableCell className="pe-4 text-right">
                                  <Button
                                    onClick={() => setHistoryMetric(metric)}
                                    size="sm"
                                    variant="outline"
                                  >
                                    {t("History")}
                                  </Button>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </ScrollArea>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </section>
      )}
      {(section === "management" || section === "maintenance") && (
        <section className="grid min-w-0 gap-3">
          {!lockedClusterId && (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold text-lg tracking-tight">
                  {t("Choose a cluster")}
                </h2>
              </div>
              <FormField
                className="max-w-md"
                hint={t("Select the PostgreSQL or Redis cluster to manage.")}
                htmlFor={selectId}
                label={t("Cluster")}
                required
              >
                <Select
                  items={clusters.map((entry) => ({
                    value: entry.id,
                    label: `${entry.name} · ${entry.engine}`,
                  }))}
                  value={clusterId}
                  onValueChange={(next) => {
                    if (!next || next === clusterId || pending) return;
                    activeCluster.current = next;
                    setClusterId(next);
                    setTasks([]);
                    setPurgeRequests([]);
                    setRetireConfirmation("");
                    setError("");
                    setNotice("");
                  }}
                >
                  <SelectTrigger id={selectId}>
                    <SelectValue placeholder={t("Select a cluster")} />
                  </SelectTrigger>
                  <SelectPopup>
                    {clusters.map((entry) => (
                      <SelectItem key={entry.id} value={entry.id}>
                        {entry.name} · {entry.engine}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </FormField>
            </>
          )}

          {section === "management" && cluster?.engine === "pg" && (
            <ClusterDataManager
              admin={admin}
              clusterId={cluster.id}
              clusterName={cluster.name}
              write={write}
            />
          )}

          {section === "management" && cluster?.engine === "redis" && (
            <RedisAccessManager
              admin={admin}
              clusterId={cluster.id}
              clusterName={cluster.name}
              write={write}
            />
          )}

          {section === "maintenance" &&
            write &&
            cluster &&
            cluster.status !== "retired" && (
              <Card className="min-w-0">
                <CardHeader>
                  <CardTitle>{t("Replace a quorum member")}</CardTitle>
                  <p className="text-muted-foreground text-sm">
                    {t(
                      "Replaces an etcd or Sentinel voter with a verified learner/config on another server. Requires a recent verified backup, the other two voters healthy, and the exact cluster name. Volumes are retained; no quorum change through a plan.",
                    )}
                  </p>
                </CardHeader>
                <CardContent className="grid gap-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Choice
                      label={t("Voting member to replace")}
                      value={replaceMember}
                      items={cluster.consensus.map((entry) => ({
                        value: entry.name,
                        label: `${entry.name} · ${entry.serverName}`,
                      }))}
                      onChange={setReplaceMember}
                    />
                    <Choice
                      label={t("Replacement server")}
                      value={replaceServerId}
                      items={servers.map((server) => ({
                        value: server.id,
                        label: server.name,
                      }))}
                      onChange={setReplaceServerId}
                    />
                  </div>
                  <Input
                    aria-label={t("Quorum member replacement confirmation")}
                    placeholder={t("Enter {name}", { name: cluster.name })}
                    value={replaceConfirmation}
                    onChange={(event) =>
                      setReplaceConfirmation(event.target.value)
                    }
                  />
                  <div>
                    <Button
                      variant="outline"
                      disabled={
                        pending ||
                        !replaceMember ||
                        !replaceServerId ||
                        replaceConfirmation !== cluster.name
                      }
                      onClick={() =>
                        void act(
                          () =>
                            request(
                              `/clusters/${cluster.id}/replace-consensus`,
                              {
                                body: {
                                  memberName: replaceMember,
                                  replacementServerId: replaceServerId,
                                  confirmation: replaceConfirmation,
                                  reason: t("replacement from monitoring"),
                                },
                              },
                              t,
                            ),
                          t("Member replacement queued."),
                        )
                      }
                    >
                      {t("Replace member")}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

          {section === "maintenance" && write && cluster && (
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle>{t("Purge retained volumes")}</CardTitle>
                <p className="text-muted-foreground text-sm">
                  {t(
                    "Irreversible action: permanently deletes the volumes of the retired cluster. Requires a recent verified backup and administrator re-authentication. No volume from another cluster is touched.",
                  )}
                </p>
              </CardHeader>
              <CardContent className="grid gap-3">
                {cluster.status !== "retired" ? (
                  <p className="text-muted-foreground break-words text-sm">
                    {t(
                      "The cluster must first be retired; its volumes are retained until purge.",
                    )}
                  </p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      type="password"
                      autoComplete="current-password"
                      aria-label={t("Password for purge request")}
                      placeholder={t("Administrator password")}
                      value={purgePassword}
                      onChange={(event) => setPurgePassword(event.target.value)}
                    />
                    <Input
                      aria-label={t("Volume purge confirmation")}
                      placeholder={t("Enter {name}", { name: cluster.name })}
                      value={purgeConfirmation}
                      onChange={(event) =>
                        setPurgeConfirmation(event.target.value)
                      }
                    />
                    <div className="sm:col-span-2">
                      <Button
                        variant="outline"
                        disabled={
                          pending ||
                          purgePassword.length < 8 ||
                          purgeConfirmation !== cluster.name
                        }
                        onClick={() =>
                          void act(async () => {
                            await request(
                              `/clusters/${cluster.id}/purge-requests`,
                              {
                                body: {
                                  confirmation: purgeConfirmation,
                                  password: purgePassword,
                                  reason: t("purge requested from monitoring"),
                                },
                              },
                              t,
                            );
                            setPurgePassword("");
                            setPurgeConfirmation("");
                          }, t(
                            "Volume purge started; the task runs in the background.",
                          ))
                        }
                      >
                        {t("Purge volumes")}
                      </Button>
                    </div>
                  </div>
                )}
                {purgeRequests.length > 0 && (
                  <div className="grid gap-2">
                    <h3 className="font-medium text-sm">
                      {t("Purge requests")}
                    </h3>
                    {purgeRequests.map((entry) => (
                      <Card className="min-w-0" key={entry.id}>
                        <CardHeader>
                          <CardTitle>
                            {t("Request {id}", {
                              id: entry.id.slice(0, 8),
                            })}
                          </CardTitle>
                          <p className="text-muted-foreground break-words text-sm">
                            {purgeStatusLabel(entry.status, t)} ·{" "}
                            {entry.approvalCount === 1
                              ? t("1 approval")
                              : t("{count} approvals", {
                                  count: entry.approvalCount,
                                })}{" "}
                            ·{" "}
                            {entry.volumes.length === 1
                              ? t("1 volume")
                              : t("{count} volumes", {
                                  count: entry.volumes.length,
                                })}{" "}
                            ·{" "}
                            {t("expires {date}", {
                              date: formatDateTime(entry.expiresAt),
                            })}
                          </p>
                        </CardHeader>
                        {entry.status === "pending_approval" &&
                          entry.approvalCount < 1 && (
                            <CardContent className="grid gap-2 sm:grid-cols-2">
                              <Input
                                type="password"
                                autoComplete="current-password"
                                aria-label={t("Approval password {id}", {
                                  id: entry.id,
                                })}
                                placeholder={t("Your administrator password")}
                                value={approvalPasswords[entry.id] ?? ""}
                                onChange={(event) =>
                                  setApprovalPasswords((current) => ({
                                    ...current,
                                    [entry.id]: event.target.value,
                                  }))
                                }
                              />
                              <Input
                                aria-label={t("Approval confirmation {id}", {
                                  id: entry.id,
                                })}
                                placeholder={t("Enter {name}", {
                                  name: cluster.name,
                                })}
                                value={approvalConfirmations[entry.id] ?? ""}
                                onChange={(event) =>
                                  setApprovalConfirmations((current) => ({
                                    ...current,
                                    [entry.id]: event.target.value,
                                  }))
                                }
                              />
                              <div className="sm:col-span-2">
                                <Button
                                  variant="outline"
                                  disabled={
                                    pending ||
                                    (approvalPasswords[entry.id]?.length ?? 0) <
                                      8 ||
                                    approvalConfirmations[entry.id] !==
                                      cluster.name
                                  }
                                  onClick={() =>
                                    void act(async () => {
                                      await request(
                                        `/clusters/${cluster.id}/purge-requests/${entry.id}/approve`,
                                        {
                                          body: {
                                            confirmation:
                                              approvalConfirmations[entry.id],
                                            password:
                                              approvalPasswords[entry.id],
                                          },
                                        },
                                        t,
                                      );
                                      setApprovalPasswords((current) => ({
                                        ...current,
                                        [entry.id]: "",
                                      }));
                                    }, t(
                                      "Approval recorded; the purge will start.",
                                    ))
                                  }
                                >
                                  {t("Approve purge")}
                                </Button>
                              </div>
                            </CardContent>
                          )}
                      </Card>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {section === "maintenance" &&
            write &&
            cluster &&
            cluster.status !== "retired" && (
              <Card className="min-w-0">
                <CardHeader>
                  <CardTitle>{t("Retire cluster")}</CardTitle>
                  <p className="text-muted-foreground text-sm">
                    {t(
                      "Stops the controlled containers and retains all volumes. Requires a recent verified backup, no active access point, and the exact cluster name. No volume purge is included.",
                    )}
                  </p>
                </CardHeader>
                <CardContent className="grid gap-2 sm:grid-cols-[1fr_auto]">
                  <Input
                    aria-label={t("Cluster retirement confirmation")}
                    placeholder={t("Enter {name}", { name: cluster.name })}
                    value={retireConfirmation}
                    onChange={(event) =>
                      setRetireConfirmation(event.target.value)
                    }
                  />
                  <Button
                    variant="outline"
                    disabled={pending || retireConfirmation !== cluster.name}
                    onClick={() =>
                      void act(
                        () =>
                          request(
                            `/clusters/${cluster.id}/retire`,
                            {
                              body: { confirmation: retireConfirmation },
                            },
                            t,
                          ),
                        t(
                          "Cluster retirement pending. Volumes will be retained.",
                        ),
                      )
                    }
                  >
                    {t("Retire cluster")}
                  </Button>
                </CardContent>
              </Card>
            )}

          {clusterId &&
            !(section === "management" && cluster?.engine === "pg") && (
              <section className="grid gap-3">
                <h3 className="font-semibold text-base">
                  {t("Recent cluster activity")}
                </h3>
                {tasks.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
                    {t("No tasks.")}
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-lg border">
                    <Table
                      render={scrollableTableRegion(
                        t("Recent cluster activity"),
                      )}
                    >
                      <TableHeader>
                        <TableRow>
                          <TableHead className="ps-3">{t("Task")}</TableHead>
                          <TableHead>{t("Status")}</TableHead>
                          <TableHead>{t("Date")}</TableHead>
                          <TableHead className="pe-3">{t("Error")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {tasks.slice(0, 10).map((task) => (
                          <TableRow key={task.id}>
                            <TableCell className="ps-3">
                              <code className="text-xs">{task.kind}</code>
                            </TableCell>
                            <TableCell>
                              <StatusBadge
                                label={taskStatusLabel(task.status, t)}
                                value={task.status}
                              />
                            </TableCell>
                            <TableCell className="text-muted-foreground text-xs">
                              <time dateTime={task.createdAt}>
                                {formatDateTime(task.createdAt)}
                              </time>
                            </TableCell>
                            <TableCell className="pe-3 text-destructive text-xs">
                              {task.error ?? "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </section>
            )}
        </section>
      )}
    </div>
  );
}
