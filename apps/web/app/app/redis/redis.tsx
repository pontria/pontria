"use client";

import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Button } from "@ha-manager/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@ha-manager/ui/card";
import { KeyRound, Plus, TriangleAlert } from "@ha-manager/ui/icons";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@ha-manager/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@ha-manager/ui/table";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useState,
} from "react";
import { useTranslations } from "../../../lib/i18n/client";
import type { Translate } from "../../../lib/i18n/translate";
import {
  ClusterConfigManager,
  type ConfigPlan,
} from "../cluster-config-manager";
import { ClusterTabs } from "../cluster-tabs";
import { Field } from "../field";
import { formatDateTime } from "../format";
import { Monitoring } from "../monitoring/monitoring";
import { ResourceHeader, ResourceList } from "../resource-list";
import { scrollableTableRegion } from "../scrollable-table-region";
import { StatusBadge } from "../status-badge";

type Member = {
  memberName: string;
  serverId: string;
  serverName: string;
  failureDomain: string | null;
  actualRole: string;
  state: string;
  lagBytes: number | null;
  lastObservedAt: string | null;
};

type Consensus = {
  name: string;
  serverId: string;
  serverName: string;
  state: string;
  lastObservedAt: string | null;
};

type Cluster = {
  id: string;
  name: string;
  engine: string;
  generation: number;
  observedGeneration: number | null;
  status: string;
  health: string;
  version: string | null;
  desiredSpec: {
    masterSet: string;
    initialPrimaryHint: string;
    failover: { quorum: number };
    persistence:
      | { aof: true; appendfsync: string; rdb: boolean }
      | { aof: false; rdb: true };
    evictionPolicy: string;
    resources: { maxmemoryMiB: number; containerMemoryMiB: number };
    writeSafety: {
      minReplicasToWrite: number;
      minReplicasMaxLagSeconds: number;
    };
    clientUser: string;
  } | null;
  observed: {
    checkedAt?: string;
    masterSet?: string;
    leaderName?: string | null;
    masterAddress?: string | null;
    sentinelHealthy?: string[];
    sentinelExpected?: number;
    sentinelAgreement?: number;
    sentinelQuorum?: boolean;
    replication?: string;
    members?: { name: string; role: string; state: string }[];
  } | null;
  members: Member[];
  consensus: Consensus[];
};

type Server = {
  id: string;
  name: string;
  failureDomain: string | null;
  connection: unknown | null;
};

type Plan = {
  planId: string;
  resourceId: string;
  baseGeneration: number;
  expiresAt: string;
  specHash: string;
  topologyDiff: { added: string[]; removedAfterDrain: string[] };
  steps: {
    id: string;
    dependsOn: string[];
    actionKind: string;
    safetyClass: string;
  }[];
  risks: string[];
  blockingChecks: string[];
};

type Operation = {
  id: string;
  state: string;
  errorCode?: string;
  errorMessage?: string;
  steps: {
    id: string;
    state: string;
    actionKind: string;
    error?: { code: string; message: string };
  }[];
};

async function request<T>(
  path: string,
  init:
    | { method?: string; headers?: Record<string, string>; body?: object }
    | undefined,
  t: Translate,
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    cache: "no-store",
    ...(init?.method ? { method: init.method } : {}),
    ...(init?.headers || init?.body
      ? {
          headers: {
            ...(init.body ? { "Content-Type": "application/json" } : {}),
            ...(init.headers ?? {}),
          },
          ...(init.body ? { body: JSON.stringify(init.body) } : {}),
        }
      : {}),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      (body as { message?: string }).message ??
        t("The panel could not process the request."),
    );
  return body as T;
}

function newKey() {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

const labels: Record<string, string> = {
  draft: "Draft",
  provisioning: "Provisioning",
  ready: "Ready",
  degraded: "Degraded",
  failed: "Failed",
  unhealthy: "Unhealthy",
  healthy: "Healthy",
  unknown: "Unknown",
  primary: "Primary",
  replica: "Replica",
  streaming: "Streaming",
  running: "Running",
  disconnected: "Disconnected",
  queued: "Queued",
  succeeded: "Succeeded",
  canceled: "Canceled",
  blocked: "Blocked",
  pending: "Pending",
  skipped: "Skipped",
};

function label(value: string, t: Translate) {
  const translated = labels[value];
  return translated ? t(translated) : value;
}

const redisActionLabels: Record<string, string> = {
  clusterStage: "Prepare files",
  clusterValidate: "Validate configuration",
  clusterApply: "Start or update nodes",
  clusterObserve: "Observe cluster",
  clusterProvision: "Provision nodes",
  clusterSwitchover: "Switch over primary",
  clusterRestart: "Restart member",
  clusterConfig: "Apply configuration",
  clusterReload: "Reload configuration",
};

function redisActionLabel(actionKind: string, t: Translate) {
  return t(redisActionLabels[actionKind] ?? "Controlled cluster step");
}

function PlanReview({
  plan,
  onApplied,
  onCancel,
}: {
  plan: Plan;
  onApplied: (operationId: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const blocked = plan.blockingChecks.length > 0;
  async function apply() {
    setPending(true);
    setMessage("");
    try {
      const result = await request<{ operationId: string }>(
        `/plans/${plan.planId}/apply`,
        {
          method: "POST",
          headers: {
            "Idempotency-Key": newKey(),
            "If-Match": `"${plan.baseGeneration}"`,
          },
          body: {
            specHash: plan.specHash,
            baseGeneration: plan.baseGeneration,
            approval: { confirmed: true as const },
          },
        },
        t,
      );
      onApplied(result.operationId);
    } catch (failure) {
      setMessage(
        failure instanceof Error ? failure.message : t("Unable to apply."),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Redis plan review")}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t("Fingerprint")}</dt>
            <dd className="break-all font-mono text-xs">
              {plan.specHash.slice(0, 23)}…
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("Expiration")}</dt>
            <dd>{formatDateTime(plan.expiresAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("Additions")}</dt>
            <dd>{plan.topologyDiff.added.join(", ") || t("None")}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("Removals")}</dt>
            <dd>
              {plan.topologyDiff.removedAfterDrain.join(", ") || t("None")}
            </dd>
          </div>
        </dl>
        {plan.risks.length > 0 && (
          <ul className="grid list-disc gap-1 ps-5">
            {plan.risks.map((risk) => (
              <li key={risk}>{risk}</li>
            ))}
          </ul>
        )}
        {blocked && (
          <div role="alert" className="text-destructive">
            <p className="font-medium">{t("Blocking prerequisites")}</p>
            <ul className="list-disc ps-5">
              {plan.blockingChecks.map((check) => (
                <li key={check}>{check}</li>
              ))}
            </ul>
          </div>
        )}
        <ol className="grid gap-2">
          {plan.steps.map((step) => (
            <li
              key={step.id}
              className="rounded-lg border p-3 font-mono text-xs"
            >
              <span className="font-semibold">
                {redisActionLabel(step.actionKind, t)}
              </span>{" "}
              · {step.safetyClass}
            </li>
          ))}
        </ol>
        <label className="flex items-start gap-2 font-medium">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            disabled={blocked}
          />
          {t("I confirm applying this Redis plan.")}
        </label>
        {message && (
          <p role="alert" className="text-destructive">
            {message}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={blocked || !confirmed}
            loading={pending}
            onClick={apply}
          >
            {t("Apply plan")}
          </Button>
          <Button variant="outline" onClick={onCancel}>
            {t("Close")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function OperationPanel({ operationId }: { operationId: string }) {
  const t = useTranslations();
  const [operation, setOperation] = useState<Operation>();
  const refresh = useCallback(async () => {
    try {
      setOperation(
        await request<Operation>(`/operations/${operationId}`, undefined, t),
      );
    } catch {
      /* keep the previous snapshot */
    }
  }, [operationId, t]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 1200);
    return () => clearInterval(timer);
  }, [refresh]);
  return (
    <Card aria-label={t("Redis operation")}>
      <CardHeader>
        <CardTitle>{t("Operation")}</CardTitle>
        <p className="break-all font-mono text-muted-foreground text-xs">
          {operationId}
        </p>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {operation ? (
          <>
            <p>
              {t("State:")} <strong>{label(operation.state, t)}</strong>
            </p>
            {operation.errorMessage && (
              <p role="alert" className="text-destructive">
                {operation.errorMessage} ({operation.errorCode})
              </p>
            )}
            <ol className="grid gap-2">
              {operation.steps.map((step) => (
                <li key={step.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-mono text-xs">
                      {step.id.length > 48
                        ? `${step.id.slice(0, 44)}…`
                        : step.id}{" "}
                      · {step.actionKind}
                    </span>
                    <span>{label(step.state, t)}</span>
                  </div>
                  {step.error && (
                    <p className="mt-1 text-destructive text-xs">
                      {step.error.code} · {step.error.message}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p className="text-muted-foreground">{t("Loading operation…")}</p>
        )}
      </CardContent>
    </Card>
  );
}

function RedisWizard({
  servers,
  onPlan,
}: {
  servers: Server[];
  onPlan: (plan: Plan) => void;
}) {
  const t = useTranslations();
  const persistenceId = useId();
  const persistenceLabelId = useId();
  const evictionId = useId();
  const evictionLabelId = useId();
  const quorumId = useId();
  const quorumLabelId = useId();
  const [persistence, setPersistence] = useState("aof-everysec");
  const [eviction, setEviction] = useState("noeviction");
  const [quorum, setQuorum] = useState("2");
  const [dataServers, setDataServers] = useState<(string | null)[]>([
    servers[0]?.id ?? null,
    servers[1]?.id ?? null,
    servers[2]?.id ?? null,
  ]);
  const [sentinelServers, setSentinelServers] = useState<(string | null)[]>([
    servers[0]?.id ?? null,
    servers[1]?.id ?? null,
    servers[2]?.id ?? null,
  ]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const options = servers.map((server) => ({
    value: server.id,
    label: `${server.name}${server.failureDomain ? ` · ${server.failureDomain}` : ""}`,
  }));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setPending(true);
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "").trim();
    try {
      const persistenceValue =
        persistence === "rdb-only"
          ? { aof: false as const, rdb: true as const }
          : {
              aof: true as const,
              appendfsync: persistence.replace("aof-", "") as
                | "always"
                | "everysec"
                | "no",
              rdb: true,
            };
      const plan = await request<Plan>(
        "/plans",
        {
          method: "POST",
          headers: { "Idempotency-Key": newKey() },
          body: {
            kind: "cluster.apply",
            resourceId: newKey(),
            baseGeneration: 1,
            desired: {
              engine: "redis",
              name: value("name"),
              versionRef: "catalog:redis-8.4.10",
              masterSet: value("masterSet"),
              placement: [0, 1, 2].map((index) => ({
                serverId: dataServers[index],
                memberName: value(`memberName${index}`),
                dataPort: Number(value(`dataPort${index}`)),
              })),
              consensus: [0, 1, 2].map((index) => ({
                serverId: sentinelServers[index],
                name: value(`sentinelName${index}`),
                sentinelPort: Number(value(`sentinelPort${index}`)),
              })),
              initialPrimaryHint: value("initialPrimaryHint"),
              failover: { engine: "sentinel", quorum: Number(quorum) },
              persistence: persistenceValue,
              writeSafety: {
                minReplicasToWrite: Number(value("minReplicasToWrite")),
                minReplicasMaxLagSeconds: Number(
                  value("minReplicasMaxLagSeconds"),
                ),
              },
              resources: {
                maxmemoryMiB: Number(value("maxmemoryMiB")),
                containerMemoryMiB: Number(value("containerMemoryMiB")),
              },
              evictionPolicy: eviction,
              tls: { enabled: true as const },
              clientUser: value("clientUser"),
            },
          },
        },
        t,
      );
      onPlan(plan);
    } catch (failure) {
      setMessage(
        failure instanceof Error
          ? failure.message
          : t("Unable to create plan."),
      );
    } finally {
      setPending(false);
    }
  }
  if (servers.length < 3) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("New Redis Sentinel cluster")}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm">
            {t(
              "Three verified servers are required. The failure domains provided are used as a warning for HA distribution.",
            )}
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("New Redis Sentinel cluster")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="grid gap-5" onSubmit={submit}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              hint={t(
                "Unique identifier of the Redis cluster in this workspace.",
              )}
              name="name"
              label={t("Cluster name")}
              placeholder="redis-jobs"
            />
            <Field
              hint={t("Sentinel name of the replication group.")}
              name="masterSet"
              label={t("Primary set name")}
              defaultValue="redis-master"
            />
            <Field
              hint={t("Name of the node that starts as primary.")}
              name="initialPrimaryHint"
              label={t("Initial primary member")}
              defaultValue="redis-one"
            />
            <Field
              hint={t("ACL account used by client applications.")}
              name="clientUser"
              label={t("Client ACL user")}
              defaultValue="app"
            />
            <Field
              hint={t("Maximum memory allocated by Redis to data.")}
              name="maxmemoryMiB"
              label="maxmemory (MiB)"
              type="number"
              defaultValue="256"
            />
            <Field
              name="containerMemoryMiB"
              label={t("Container memory (MiB)")}
              type="number"
              defaultValue="512"
            />
            <Field
              name="minReplicasToWrite"
              label="min-replicas-to-write"
              type="number"
              defaultValue="1"
            />
            <Field
              name="minReplicasMaxLagSeconds"
              label="min-replicas-max-lag (s)"
              type="number"
              defaultValue="10"
            />
            <div className="grid gap-1.5 font-medium text-sm text-muted-foreground">
              <label id={quorumLabelId} htmlFor={quorumId}>
                {t("Sentinel quorum")}
              </label>
              <Select
                value={quorum}
                items={[
                  { value: "2", label: "2 / 3" },
                  { value: "3", label: "3 / 3" },
                ]}
                onValueChange={(next) => {
                  if (next) setQuorum(next);
                }}
              >
                <SelectTrigger id={quorumId} aria-labelledby={quorumLabelId}>
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="2">2 / 3</SelectItem>
                  <SelectItem value="3">3 / 3</SelectItem>
                </SelectPopup>
              </Select>
            </div>
            <div className="grid gap-1.5 font-medium text-sm text-muted-foreground">
              <label id={persistenceLabelId} htmlFor={persistenceId}>
                {t("Persistence")}
              </label>
              <Select
                value={persistence}
                items={[
                  {
                    value: "aof-everysec",
                    label: t("AOF everysec + RDB"),
                  },
                  { value: "aof-always", label: t("AOF always + RDB") },
                  { value: "aof-no", label: t("AOF no + RDB") },
                  { value: "rdb-only", label: t("RDB only") },
                ]}
                onValueChange={(next) => {
                  if (next) setPersistence(next);
                }}
              >
                <SelectTrigger
                  id={persistenceId}
                  aria-labelledby={persistenceLabelId}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="aof-everysec">
                    {t("AOF everysec + RDB")}
                  </SelectItem>
                  <SelectItem value="aof-always">
                    {t("AOF always + RDB")}
                  </SelectItem>
                  <SelectItem value="aof-no">{t("AOF no + RDB")}</SelectItem>
                  <SelectItem value="rdb-only">{t("RDB only")}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
            <div className="grid gap-1.5 font-medium text-sm text-muted-foreground">
              <label id={evictionLabelId} htmlFor={evictionId}>
                {t("Eviction policy")}
              </label>
              <Select
                value={eviction}
                items={[
                  {
                    value: "noeviction",
                    label: t("noeviction (reject writes)"),
                  },
                  {
                    value: "allkeys-lru",
                    label: t("allkeys-lru (cache, LRU eviction)"),
                  },
                  {
                    value: "allkeys-lfu",
                    label: t("allkeys-lfu (cache, LFU eviction)"),
                  },
                  {
                    value: "volatile-lru",
                    label: t("volatile-lru (keys with expiration)"),
                  },
                ]}
                onValueChange={(next) => {
                  if (next) setEviction(next);
                }}
              >
                <SelectTrigger
                  id={evictionId}
                  aria-labelledby={evictionLabelId}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="noeviction">
                    {t("noeviction (reject writes)")}
                  </SelectItem>
                  <SelectItem value="allkeys-lru">
                    {t("allkeys-lru (cache, LRU eviction)")}
                  </SelectItem>
                  <SelectItem value="allkeys-lfu">
                    {t("allkeys-lfu (cache, LFU eviction)")}
                  </SelectItem>
                  <SelectItem value="volatile-lru">
                    {t("volatile-lru (keys with expiration)")}
                  </SelectItem>
                </SelectPopup>
              </Select>
            </div>
          </div>
          <fieldset className="grid gap-3 rounded-lg border p-3">
            <legend className="px-1 font-medium text-sm">
              {t("Redis node placement")}
            </legend>
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
              >
                <div className="grid gap-1.5 text-muted-foreground text-sm">
                  <label
                    htmlFor={`redis-server-${index}`}
                    className="font-medium"
                  >
                    {t("Redis server {index}", { index: index + 1 })}
                  </label>
                  <Select
                    value={dataServers[index] ?? null}
                    items={options}
                    onValueChange={(next) =>
                      setDataServers((previous) =>
                        previous.map((item, at) =>
                          at === index ? next : item,
                        ),
                      )
                    }
                  >
                    <SelectTrigger id={`redis-server-${index}`}>
                      <SelectValue placeholder={t("Select")} />
                    </SelectTrigger>
                    <SelectPopup>
                      {options.map((entry) => (
                        <SelectItem key={entry.value} value={entry.value}>
                          {entry.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
                <Field
                  name={`memberName${index}`}
                  label={t("Member name")}
                  defaultValue={
                    ["redis-one", "redis-two", "redis-three"][index]
                  }
                />
                <Field
                  name={`dataPort${index}`}
                  label={t("Redis TLS port")}
                  type="number"
                  defaultValue="6379"
                />
              </div>
            ))}
          </fieldset>
          <fieldset className="grid gap-3 rounded-lg border p-3">
            <legend className="px-1 font-medium text-sm">
              {t("Sentinel placement")}
            </legend>
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
              >
                <div className="grid gap-1.5 text-muted-foreground text-sm">
                  <label
                    htmlFor={`sentinel-server-${index}`}
                    className="font-medium"
                  >
                    {t("Sentinel server {index}", { index: index + 1 })}
                  </label>
                  <Select
                    value={sentinelServers[index] ?? null}
                    items={options}
                    onValueChange={(next) =>
                      setSentinelServers((previous) =>
                        previous.map((item, at) =>
                          at === index ? next : item,
                        ),
                      )
                    }
                  >
                    <SelectTrigger id={`sentinel-server-${index}`}>
                      <SelectValue placeholder={t("Select")} />
                    </SelectTrigger>
                    <SelectPopup>
                      {options.map((entry) => (
                        <SelectItem key={entry.value} value={entry.value}>
                          {entry.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
                <Field
                  name={`sentinelName${index}`}
                  label={t("Sentinel name")}
                  defaultValue={
                    ["sentinel-one", "sentinel-two", "sentinel-three"][index]
                  }
                />
                <Field
                  name={`sentinelPort${index}`}
                  label={t("Sentinel TLS port")}
                  type="number"
                  defaultValue="26379"
                />
              </div>
            ))}
          </fieldset>
          <p className="text-muted-foreground text-xs">
            {t(
              "TLS with per-node certificate, separate client/replica/Sentinel/admin ACLs, persistent volumes and asynchronous replication (possible loss on failover, no guaranteed RPO 0).",
            )}
          </p>
          {message && (
            <p role="alert" className="text-destructive text-sm">
              {message}
            </p>
          )}
          <div>
            <Button type="submit" loading={pending} disabled={pending}>
              {t("Preview plan")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function Metric({
  label: title,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid content-start gap-1 rounded-lg border p-3">
      <dt className="text-muted-foreground text-xs">{title}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

type RedisClusterSection =
  "overview" | "databases" | "maintenance" | "configuration";

export function RedisClusters({
  editable,
  admin = false,
  resourceId,
  section = "overview",
}: {
  editable: boolean;
  admin?: boolean;
  resourceId?: string;
  section?: RedisClusterSection;
}) {
  const t = useTranslations();
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [servers, setServers] = useState<Server[]>();
  const [wizardError, setWizardError] = useState("");
  const [plan, setPlan] = useState<Plan>();
  const [selected, setSelected] = useState<string>();
  const [showWizard, setShowWizard] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    try {
      const clusterList = resourceId
        ? {
            items: [
              await request<Cluster>(
                `/clusters/${encodeURIComponent(resourceId)}`,
                undefined,
                t,
              ),
            ],
          }
        : await request<{ items: Cluster[] }>("/clusters", undefined, t);
      setClusters(
        clusterList.items.filter((cluster) => cluster.engine === "redis"),
      );
      setMessage("");
    } catch (failure) {
      setMessage(
        failure instanceof Error ? failure.message : t("Clusters unavailable."),
      );
    } finally {
      setLoaded(true);
    }
  }, [resourceId, t]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!showWizard) return;
    let active = true;
    void request<{ items: Server[] }>("/servers", undefined, t)
      .then(({ items }) => {
        if (active) setServers(items);
      })
      .catch(() => {
        if (active) setWizardError(t("Unable to load servers."));
      });
    return () => {
      active = false;
    };
  }, [showWizard, t]);

  async function prepareFailover(cluster: Cluster) {
    const replica = cluster.members.find(
      (member) => member.actualRole === "replica",
    );
    if (!replica) {
      setMessage(t("No Redis replica available for failover."));
      return;
    }
    setMessage("");
    try {
      const prepared = await request<Plan>(
        "/plans",
        {
          method: "POST",
          headers: { "Idempotency-Key": newKey() },
          body: {
            kind: "cluster.switchover",
            resourceId: cluster.id,
            baseGeneration: cluster.generation,
            desired: { targetMember: replica.memberName },
          },
        },
        t,
      );
      setPlan(prepared);
    } catch (failure) {
      setMessage(
        failure instanceof Error
          ? failure.message
          : t("Unable to create failover plan."),
      );
    }
  }

  const detail = resourceId ? clusters[0] : undefined;
  return (
    <div className="grid gap-4">
      {resourceId && (
        <ResourceHeader
          href="/app/redis"
          label={t("Redis clusters")}
          name={detail?.name}
          description={t("Redis cluster")}
          unavailable={loaded}
        />
      )}
      {detail && (
        <ClusterTabs
          label={t("Redis cluster sections")}
          items={[
            {
              href: `/app/redis/${encodeURIComponent(detail.id)}`,
              label: t("Overview"),
            },
            {
              href: `/app/redis/${encodeURIComponent(detail.id)}/databases`,
              label: t("Redis access"),
            },
            ...(editable
              ? [
                  {
                    href: `/app/redis/${encodeURIComponent(detail.id)}/maintenance`,
                    label: t("Maintenance"),
                  },
                ]
              : []),
            {
              href: `/app/redis/${encodeURIComponent(detail.id)}/configuration`,
              label: t("Configuration"),
            },
          ]}
        />
      )}
      {detail && (section === "databases" || section === "maintenance") && (
        <Monitoring
          admin={admin}
          alertsEditable={false}
          embedded
          fixedClusterId={detail.id}
          section={section === "databases" ? "management" : "maintenance"}
          write={editable}
        />
      )}
      {detail && section === "configuration" && (
        <ClusterConfigManager
          cluster={{
            ...detail,
            desiredSpec: detail.desiredSpec,
          }}
          editable={editable}
          onPlan={(prepared: ConfigPlan) => {
            setPlan(prepared as Plan);
            setSelected(undefined);
          }}
        />
      )}
      {showWizard &&
        !servers &&
        (wizardError ? (
          <p role="alert" className="text-destructive text-sm">
            {wizardError}
          </p>
        ) : (
          <p role="status" className="text-muted-foreground text-sm">
            {t("Loading servers…")}
          </p>
        ))}
      {showWizard && servers && (
        <RedisWizard
          servers={servers}
          onPlan={(prepared) => {
            setPlan(prepared);
            setShowWizard(false);
          }}
        />
      )}
      {plan && (
        <PlanReview
          plan={plan}
          onApplied={(operationId) => {
            setPlan(undefined);
            setSelected(operationId);
            void refresh();
          }}
          onCancel={() => setPlan(undefined)}
        />
      )}
      {message && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Action or loading failed")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{message}</p>
            <div>
              <Button
                onClick={() => void refresh()}
                size="sm"
                variant="outline"
              >
                {t("Try again")}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
      {!resourceId && !loaded && !message && (
        <p role="status">{t("Loading clusters…")}</p>
      )}
      {!resourceId && loaded && (!message || clusters.length > 0) && (
        <ResourceList
          href="/app/redis"
          icon={KeyRound}
          label={t("Redis clusters")}
          empty={t("No Redis cluster")}
          toolbar={
            editable ? (
              <Button
                aria-expanded={showWizard}
                onClick={() => {
                  setWizardError("");
                  setServers(undefined);
                  setShowWizard(!showWizard);
                }}
              >
                {!showWizard && <Plus aria-hidden="true" />}
                {showWizard ? t("Close wizard") : t("New Redis cluster")}
              </Button>
            ) : undefined
          }
          items={clusters.map((cluster) => ({
            id: cluster.id,
            name: cluster.name,
            description:
              cluster.members.length === 1
                ? t("Redis{version} · {count} member", {
                    version: cluster.version ? ` ${cluster.version}` : "",
                    count: cluster.members.length,
                  })
                : t("Redis{version} · {count} members", {
                    version: cluster.version ? ` ${cluster.version}` : "",
                    count: cluster.members.length,
                  }),
            status: (
              <StatusBadge
                value={
                  cluster.status === "ready"
                    ? (cluster.health ?? "unknown")
                    : cluster.status
                }
              />
            ),
          }))}
        />
      )}
      {resourceId &&
        section === "overview" &&
        clusters.map((cluster) => {
          const observed = cluster.observed ?? {};
          const sentinelHealthy = observed.sentinelHealthy?.length ?? 0;
          const sentinelExpected = observed.sentinelExpected ?? 3;
          const quorum = observed.sentinelQuorum;
          const desired = cluster.desiredSpec;
          return (
            <Card
              aria-label={cluster.name}
              className="min-w-0 overflow-hidden"
              key={cluster.id}
            >
              <CardHeader className="border-b">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="grid min-w-0 gap-1">
                    <CardTitle>{t("Cluster state")}</CardTitle>
                    <p className="text-muted-foreground text-sm">
                      {t(
                        "Redis {version} · primary set {masterSet} · generation {generation}{observed}",
                        {
                          version: cluster.version ?? "",
                          masterSet: desired?.masterSet ?? "?",
                          generation: cluster.generation,
                          observed:
                            cluster.observedGeneration !== null
                              ? t(" · observed {generation}", {
                                  generation: cluster.observedGeneration,
                                })
                              : "",
                        },
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {cluster.status !== cluster.health && (
                      <StatusBadge value={cluster.status} />
                    )}
                    <StatusBadge value={cluster.health} />
                    {cluster.observedGeneration !== null &&
                      cluster.observedGeneration !== cluster.generation && (
                        <StatusBadge
                          label={t("Observed generation {generation}", {
                            generation: cluster.observedGeneration,
                          })}
                          value="stale"
                        />
                      )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="grid gap-5 p-4 md:p-6">
                <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Metric label={t("Primary server")}>
                    {observed.leaderName ?? t("Unknown")}
                  </Metric>
                  <Metric label={t("Sentinels")}>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="tabular-nums">
                        {sentinelHealthy}/{sentinelExpected}
                      </span>
                      <StatusBadge
                        label={
                          quorum === undefined
                            ? t("Quorum not checked")
                            : quorum
                              ? t("Quorum OK")
                              : t("Quorum lost")
                        }
                        value={
                          quorum === undefined
                            ? "unknown"
                            : quorum
                              ? "healthy"
                              : "failed"
                        }
                      />
                      <span className="text-muted-foreground text-xs">
                        {t("agreement {count}", {
                          count: observed.sentinelAgreement ?? 0,
                        })}
                      </span>
                    </span>
                  </Metric>
                  <Metric label={t("Memory / eviction")}>
                    maxmemory {desired?.resources.maxmemoryMiB ?? "?"} MiB ·{" "}
                    {desired?.evictionPolicy ?? "?"}
                  </Metric>
                  <Metric label={t("Last observation")}>
                    <span className="text-muted-foreground text-xs">
                      {observed.checkedAt
                        ? formatDateTime(observed.checkedAt)
                        : t("None")}
                    </span>
                  </Metric>
                </dl>

                <Alert role="note" variant="warning">
                  <TriangleAlert aria-hidden="true" />
                  <AlertTitle>{t("Asynchronous replication")}</AlertTitle>
                  <AlertDescription className="text-foreground/80">
                    <p>
                      {t(
                        "Already acknowledged writes may be lost during a Redis switchover.",
                      )}
                      {desired && (
                        <>
                          {" "}
                          {t(
                            "Replicas required to write: {minReplicas}. Maximum lag: {maxLag} s.",
                            {
                              minReplicas:
                                desired.writeSafety.minReplicasToWrite,
                              maxLag:
                                desired.writeSafety.minReplicasMaxLagSeconds,
                            },
                          )}
                        </>
                      )}
                    </p>
                  </AlertDescription>
                </Alert>

                <section className="grid gap-2">
                  <h3 className="font-medium text-sm">{t("Redis nodes")}</h3>
                  {cluster.members.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
                      {t("No Redis node observed.")}
                    </p>
                  ) : (
                    <div className="overflow-hidden rounded-lg border">
                      <Table
                        render={scrollableTableRegion(
                          t("Redis nodes · {name}", { name: cluster.name }),
                        )}
                      >
                        <TableHeader>
                          <TableRow>
                            <TableHead className="ps-3">{t("Node")}</TableHead>
                            <TableHead>{t("Role")}</TableHead>
                            <TableHead>{t("State")}</TableHead>
                            <TableHead>{t("Server")}</TableHead>
                            <TableHead className="pe-3">{t("Lag")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {cluster.members.map((member) => (
                            <TableRow key={member.memberName}>
                              <TableCell className="ps-3 font-medium">
                                {member.memberName}
                              </TableCell>
                              <TableCell>
                                <StatusBadge value={member.actualRole} />
                              </TableCell>
                              <TableCell>
                                <StatusBadge value={member.state} />
                              </TableCell>
                              <TableCell>
                                <div className="grid gap-0.5 leading-tight">
                                  <span className="text-sm">
                                    {member.serverName}
                                  </span>
                                  {member.failureDomain && (
                                    <span className="text-muted-foreground text-xs">
                                      {member.failureDomain}
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="pe-3 text-muted-foreground text-xs">
                                {member.lagBytes === null
                                  ? t("unknown")
                                  : t("{bytes} B", { bytes: member.lagBytes })}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </section>

                <section className="grid gap-2">
                  <h3 className="font-medium text-sm">{t("Sentinels")}</h3>
                  {cluster.consensus.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
                      {t("No Sentinel observed.")}
                    </p>
                  ) : (
                    <div className="overflow-hidden rounded-lg border">
                      <Table
                        render={scrollableTableRegion(
                          t("Sentinels · {name}", { name: cluster.name }),
                        )}
                      >
                        <TableHeader>
                          <TableRow>
                            <TableHead className="ps-3">
                              {t("Sentinel")}
                            </TableHead>
                            <TableHead>{t("Server")}</TableHead>
                            <TableHead className="pe-3">{t("State")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {cluster.consensus.map((member) => (
                            <TableRow key={member.name}>
                              <TableCell className="ps-3 font-medium">
                                {member.name}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {member.serverName}
                              </TableCell>
                              <TableCell className="pe-3">
                                <StatusBadge value={member.state} />
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </section>

                {editable && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() => void prepareFailover(cluster)}
                      variant="outline"
                    >
                      {t("Controlled Sentinel failover")}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      {selected && <OperationPanel operationId={selected} />}
    </div>
  );
}
