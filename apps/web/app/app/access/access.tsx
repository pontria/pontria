"use client";

import type {
  accessView,
  pgbouncerSettings,
  plan,
} from "@ha-manager/contracts";
import { Button } from "@ha-manager/ui/button";
import { Cable, Plus, Server as ServerIcon } from "@ha-manager/ui/icons";
import { Input } from "@ha-manager/ui/input";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { z } from "zod";
import { useTranslations } from "../../../lib/i18n/client";
import { intlLocale } from "../../../lib/i18n/config";
import type { Translate } from "../../../lib/i18n/translate";
import {
  ConnectivityChoice as Choice,
  ConnectivityError,
  ConnectivityFormActions,
  ConnectivityFormGroup,
  ConnectivityLoading,
  ConnectivityWarnings,
  ConnectivityFact as Fact,
  ConnectivityField as Field,
  focusConnectivityForm,
  socketAddress,
} from "../connectivity-ui";
import { CopyableCode } from "../copy-button";
import { OperationTimeline } from "../deployments/deployments";
import { formatDateTime, getFormatLocale, plural } from "../format";
import { PageHeader } from "../page-header";
import { PlanReviewPanel, type ReviewPhase } from "../plan-review-panel";
import { ResourceHeader, ResourceList } from "../resource-list";
import { Section } from "../section";
import { StatusBadge } from "../status-badge";

type Access = z.infer<typeof accessView>;
type Plan = z.infer<typeof plan>;
type Cluster = { id: string; name: string; engine: string; status: string };
type Server = {
  id: string;
  name: string;
  failureDomain: string | null;
  connection: {
    verifiedAt: string | null;
    disabledAt: string | null;
  } | null;
};
type Mode = "write" | "read" | "pool" | "sentinel" | "admin";
type PoolSettings = z.infer<typeof pgbouncerSettings>;

const targetLabels = {
  write: "PostgreSQL · Write",
  read: "PostgreSQL · Read",
  sentinel: "Redis · Native Sentinel",
  admin: "Private administration",
};
const modeLabels: Record<Mode, string> = {
  ...targetLabels,
  pool: "PgBouncer pool",
};
const modeDescriptions: Record<Mode, string> = {
  write:
    "Lets you read and write on the PostgreSQL primary. After a failover, clients must reconnect to the new primary.",
  read: "Sends connections to replicas whose lag stays below the chosen threshold. Data may be slightly behind.",
  pool: "Reuses PostgreSQL connections to read and write. The pool relies on a proxy that can follow the primary.",
  sentinel:
    "Provides TLS addresses and the Sentinel group name so the Redis client can discover the primary.",
  admin:
    "Gives direct member addresses for maintenance. A member's role may change after a failover.",
};

function TargetExplanations() {
  const t = useTranslations();
  return (
    <ul className="grid gap-1.5">
      <li>
        <strong>{t("PostgreSQL · Write")}</strong> :{" "}
        {t(
          "reads and writes on the primary. Choose it for an application with a single address or to read immediately after a write.",
        )}
      </li>
      <li>
        <strong>{t("PostgreSQL · Read")}</strong> :{" "}
        {t(
          "uses replicas. Suitable for reports that tolerate slight lag. The application must explicitly use this address to send its reads.",
        )}
      </li>
      <li>
        <strong>{t("PgBouncer pool")}</strong> :{" "}
        {t("reuses connections to the primary. It allows reading and writing.")}
      </li>
      <li>
        <strong>{t("Private administration")}</strong> :{" "}
        {t("gives direct access to members for maintenance.")}
      </li>
      <li>
        <strong>{t("Redis · Native Sentinel")}</strong> :{" "}
        {t("helps the Redis client find the primary after a failover.")}
      </li>
    </ul>
  );
}

function TargetHint() {
  const t = useTranslations();
  return (
    <div className="grid w-[min(22rem,calc(100vw-2.5rem))] gap-1.5">
      <p className="font-medium">{t("Which target should I choose?")}</p>
      <TargetExplanations />
    </div>
  );
}

function portHints(t: Translate) {
  return {
    client: t(
      "Port used by your applications to connect over TLS. It must be free on each selected HAProxy server.",
    ),
    health: t(
      "Private HTTP port. The /ready route indicates whether the proxy has a PostgreSQL server that can accept connections.",
    ),
    upstream: t(
      "Port reserved for PgBouncer. HAProxy forwards the TLS connection there to the PostgreSQL primary.",
    ),
    lag: t(
      "Above this threshold in bytes, a replica no longer receives new read connections.",
    ),
  };
}
const poolModes = [
  { value: "transaction", label: "Transaction" },
  { value: "session", label: "Session" },
];
const poolModeDescriptions = {
  transaction:
    "The PostgreSQL connection returns to the pool after each transaction. Suitable for Prisma with prepared statements enabled.",
  session:
    "The PostgreSQL connection remains reserved for the client until it disconnects. Useful for temporary tables and session settings.",
};

const healthLabels = {
  healthy: "Available",
  unhealthy: "Unavailable",
  stale: "Stale check",
  unknown: "Needs checking",
};
const lifecycleLabels: Record<string, string> = {
  draft: "Draft",
  ready: "Active",
  updating: "Revision in progress",
  degraded: "Revision to check",
  retired: "Retired",
};
function accessType(point: Access, t: Translate) {
  return point.spec.kind === "pgbouncer"
    ? t("PostgreSQL · PgBouncer pool")
    : t(targetLabels[point.spec.target]);
}

const defaultPoolSettings = {
  port: 6432,
  healthPort: 18083,
  poolMode: "transaction" as const,
  maxClientConn: 100,
  defaultPoolSize: 2,
  reservePoolSize: 0,
  maxPreparedStatements: 200,
  serverConnectTimeout: 5,
  queryTimeout: 0,
  queryWaitTimeout: 120,
  clientIdleTimeout: 0,
  idleTransactionTimeout: 0,
};

async function request<T>(
  path: string,
  t: Translate,
  body?: object,
  headers?: Record<string, string>,
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json", ...headers },
        }
      : {}),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.message ?? t("This action is unavailable."));
  return result as T;
}

function Placement({
  servers,
  placement,
  label,
  onChange,
}: {
  servers: Server[];
  placement: string[];
  label?: string;
  onChange: (placement: string[]) => void;
}) {
  const t = useTranslations();
  const resolvedLabel = label ?? t("Proxy servers");
  const [query, setQuery] = useState("");
  const locale = intlLocale(getFormatLocale());
  const search = query.trim().toLocaleLowerCase(locale);
  const visible = servers.filter((server) =>
    [server.name, server.failureDomain]
      .join(" ")
      .toLocaleLowerCase(locale)
      .includes(search),
  );
  const unavailable = placement.filter(
    (id) => !servers.some((server) => server.id === id),
  );
  const domains = new Set(
    servers
      .filter((server) => placement.includes(server.id))
      .map((server) => server.failureDomain)
      .filter(Boolean),
  );
  const sharesDomain =
    servers.filter(
      (server) => placement.includes(server.id) && server.failureDomain,
    ).length > domains.size;
  return (
    <ConnectivityFormGroup title={resolvedLabel}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-prose text-muted-foreground text-sm">
          {t(
            "Choose the hosts that will receive the connections. Each server must be able to reach the cluster or upstream proxy on the private network.",
          )}
        </p>
        <span
          className="rounded-md border bg-muted/40 px-2 py-1 font-medium text-xs"
          role="status"
        >
          {plural(placement.length, t("selected"), t("selected"))}
        </span>
      </div>
      {servers.length > 5 && (
        <Input
          aria-label={t("Search · {label}", { label: resolvedLabel })}
          placeholder={t("Search by name or failure domain")}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      {servers.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {t("No server with a verified, active SSH connection.")}{" "}
          <Link
            className="text-foreground underline underline-offset-4"
            href="/app/servers"
          >
            {t("Open inventory")}
          </Link>
        </p>
      ) : visible.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {t("No server matches this search.")}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((server) => {
            const selected = placement.includes(server.id);
            return (
              <li key={server.id} className="min-w-0">
                <label className="flex min-h-16 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 hover:bg-muted/40 has-checked:border-primary/60 has-checked:bg-primary/5 has-focus-visible:ring-2 has-focus-visible:ring-ring">
                  <input
                    checked={selected}
                    className="size-4 shrink-0 accent-primary"
                    onChange={(event) =>
                      onChange(
                        event.target.checked
                          ? [...placement, server.id]
                          : placement.filter((id) => id !== server.id),
                      )
                    }
                    type="checkbox"
                  />
                  <ServerIcon
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="wrap-anywhere font-medium text-sm">
                      {server.name}
                    </span>
                    <span className="wrap-anywhere text-foreground/75 text-xs">
                      {server.failureDomain ?? t("No failure domain provided")}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {unavailable.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p className="text-muted-foreground">
            {plural(
              unavailable.length,
              t("server already placed"),
              t("servers already placed"),
            )}{" "}
            {t("without an active, verified SSH connection.")}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              onChange(placement.filter((id) => !unavailable.includes(id)))
            }
          >
            {t("Remove from placement")}
          </Button>
        </div>
      )}
      <ConnectivityWarnings
        messages={
          placement.length === 1
            ? [
                t(
                  "If this server fails, this access point becomes unavailable. Place a second proxy in another failure domain.",
                ),
              ]
            : sharesDomain
              ? [
                  t(
                    "Selected servers share a failure domain. Spread the proxies across multiple domains to limit the impact of a common failure.",
                  ),
                ]
              : []
        }
      />
    </ConnectivityFormGroup>
  );
}

function AccessNumber({
  min = 1024,
  max = 65535,
  ...props
}: {
  label: string;
  name: string;
  hint: string;
  defaultValue?: number;
  min?: number;
  max?: number;
  readOnly?: boolean;
}) {
  return <Field {...props} type="number" min={min} max={max} />;
}

function PoolFields({ settings }: { settings: PoolSettings }) {
  const t = useTranslations();
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <AccessNumber
          label={t("PgBouncer port")}
          name="poolPortValue"
          defaultValue={settings.port}
          hint={t("TLS port used by applications connecting to the pool.")}
        />
        <AccessNumber
          label={t("HTTP health port")}
          name="poolHealthPort"
          defaultValue={settings.healthPort}
          hint={t(
            "Private port for the /ready probe. It checks that the pool can reach PostgreSQL.",
          )}
        />
      </div>
      <details
        className="rounded-lg border p-3"
        onInvalidCapture={(event) => {
          event.currentTarget.open = true;
        }}
      >
        <summary className="cursor-pointer font-medium text-sm">
          {t("Pool limits and timeouts")}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <AccessNumber
            label={t("Max clients")}
            name="maxClientConn"
            defaultValue={settings.maxClientConn}
            min={1}
            max={5000}
            hint={t(
              "Maximum number of application connections accepted by a PgBouncer process.",
            )}
          />
          <AccessNumber
            label={t("Pool per database/role")}
            name="defaultPoolSize"
            defaultValue={settings.defaultPoolSize}
            min={1}
            max={100}
            hint={t(
              "Maximum number of PostgreSQL connections per database and role pair, on each PgBouncer server.",
            )}
          />
          <AccessNumber
            label={t("Reserve per pool")}
            name="reservePoolSize"
            defaultValue={settings.reservePoolSize}
            min={0}
            max={100}
            hint={t(
              "Additional PostgreSQL connections that can be used when clients are waiting for a pool connection.",
            )}
          />
          <AccessNumber
            label={t("Max prepared statements")}
            name="maxPreparedStatements"
            defaultValue={settings.maxPreparedStatements}
            min={0}
            max={1000}
            hint={t(
              "Number of prepared statements tracked by PgBouncer. Keep a value greater than zero for Prisma in transaction mode.",
            )}
          />
          <AccessNumber
            label={t("Connection timeout (s)")}
            name="serverConnectTimeout"
            defaultValue={settings.serverConnectTimeout}
            min={1}
            max={60}
            hint={t(
              "Time allowed for PgBouncer to open a connection to PostgreSQL.",
            )}
          />
          <AccessNumber
            label={t("Query timeout (s)")}
            name="queryTimeout"
            defaultValue={settings.queryTimeout}
            min={0}
            max={3600}
            hint={t("Maximum query execution time. Zero disables this limit.")}
          />
          <AccessNumber
            label={t("Pool wait timeout (s)")}
            name="queryWaitTimeout"
            defaultValue={settings.queryWaitTimeout}
            min={1}
            max={3600}
            hint={t(
              "Maximum time a client waits for a pool connection to become available.",
            )}
          />
          <AccessNumber
            label={t("Idle in transaction timeout (s)")}
            name="idleTransactionTimeout"
            defaultValue={settings.idleTransactionTimeout}
            min={0}
            max={3600}
            hint={t(
              "Maximum idle time in an open transaction. Zero disables this limit.",
            )}
          />
        </div>
      </details>
    </>
  );
}

function AccessForm({
  point,
  points,
  clusters,
  servers,
  pending,
  onSubmit,
  onClose,
}: {
  point?: Access;
  points: Access[];
  clusters: Cluster[];
  servers: Server[];
  pending: boolean;
  onSubmit: (body: object, placement: string[]) => void;
  onClose: () => void;
}) {
  const t = useTranslations();
  const hints = portHints(t);
  const spec = point?.spec;
  const [clusterId, setClusterId] = useState(
    spec?.clusterId ?? clusters[0]?.id ?? "",
  );
  const [mode, setMode] = useState<Mode>(
    spec?.kind === "pgbouncer"
      ? "pool"
      : spec?.kind === "sentinel_native"
        ? "sentinel"
        : spec?.kind === "direct_admin"
          ? "admin"
          : ((spec?.target as "write" | "read") ?? "write"),
  );
  const [placement, setPlacement] = useState(point?.placement ?? []);
  const [poolMode, setPoolMode] = useState<"session" | "transaction">(
    spec?.kind === "pgbouncer" ? spec.settings.poolMode : "transaction",
  );
  const upstreamCandidates = points.filter(
    (candidate) =>
      candidate.id !== point?.id &&
      candidate.spec.kind === "haproxy" &&
      candidate.spec.target === "write" &&
      candidate.spec.clusterId === clusterId &&
      candidate.lifecycle !== "retired" &&
      Boolean(candidate.spec.settings.poolPort),
  );
  const existingUpstream =
    spec?.kind === "pgbouncer" && spec.upstream.kind === "access"
      ? spec.upstream.accessPointId
      : "";
  const [upstreamMode, setUpstreamMode] = useState<"access" | "external">(
    spec?.kind === "pgbouncer" ? spec.upstream.kind : "access",
  );
  const [selectedUpstream, setUpstreamId] = useState(existingUpstream);
  const upstreamId = upstreamCandidates.some(
    (candidate) => candidate.id === selectedUpstream,
  )
    ? selectedUpstream
    : (upstreamCandidates[0]?.id ?? "");
  const [externalHost, setExternalHost] = useState(
    spec?.kind === "pgbouncer" && spec.upstream.kind === "external"
      ? spec.upstream.host
      : "",
  );
  const [externalPort, setExternalPort] = useState<number | string>(
    spec?.kind === "pgbouncer" && spec.upstream.kind === "external"
      ? spec.upstream.port
      : 25432,
  );
  const [roleAware, setRoleAware] = useState(
    spec?.kind === "pgbouncer" && spec.upstream.kind === "external",
  );
  const cluster = clusters.find((item) => item.id === clusterId);
  const proxySettings = spec?.kind === "haproxy" ? spec.settings : null;
  const poolSettings =
    spec?.kind === "pgbouncer" ? spec.settings : defaultPoolSettings;
  const existingUpstreamId =
    spec?.kind === "pgbouncer" && spec.upstream.kind === "access"
      ? spec.upstream.accessPointId
      : "";
  const existingUpstreamLabel =
    spec?.kind === "pgbouncer"
      ? spec.upstream.kind === "access"
        ? `HAProxy ${points.find((entry) => entry.id === existingUpstreamId)?.spec.name ?? existingUpstreamId}`
        : t("{host}:{port} (external role-aware)", {
            host: spec.upstream.host,
            port: spec.upstream.port,
          })
      : "";
  const isHaproxy = mode === "write" || mode === "read";
  const isPool = mode === "pool";
  const modes: Mode[] =
    cluster?.engine === "redis"
      ? ["sentinel", "admin"]
      : ["write", "read", "pool", "admin"];
  const upstreamBlocked =
    isPool &&
    !point &&
    (upstreamMode === "access"
      ? !upstreamId
      : !externalHost.trim() || !roleAware || !externalPort);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const base = {
      clusterId,
      name: data.get("name"),
      target: isPool ? "write" : mode,
    };
    let body: object;
    if (isPool) {
      const upstream =
        point && spec?.kind === "pgbouncer"
          ? spec.upstream
          : upstreamMode === "access"
            ? { kind: "access", accessPointId: upstreamId }
            : {
                kind: "external",
                host: externalHost.trim(),
                port: Number(externalPort),
                roleAware: roleAware,
              };
      body = {
        ...base,
        kind: "pgbouncer",
        upstream,
        settings: {
          port: Number(data.get("poolPortValue")),
          healthPort: Number(data.get("poolHealthPort")),
          poolMode,
          maxClientConn: Number(data.get("maxClientConn")),
          defaultPoolSize: Number(data.get("defaultPoolSize")),
          reservePoolSize: Number(data.get("reservePoolSize")),
          maxPreparedStatements: Number(data.get("maxPreparedStatements")),
          serverConnectTimeout: Number(data.get("serverConnectTimeout")),
          queryTimeout: Number(data.get("queryTimeout")),
          queryWaitTimeout: Number(data.get("queryWaitTimeout")),
          clientIdleTimeout: poolSettings?.clientIdleTimeout ?? 0,
          idleTransactionTimeout: Number(data.get("idleTransactionTimeout")),
        },
      };
    } else if (isHaproxy) {
      const poolPortValue = String(data.get("poolPort") ?? "").trim();
      const settings = {
        port: proxySettings?.port ?? Number(data.get("port")),
        healthPort: proxySettings?.healthPort ?? Number(data.get("healthPort")),
        ...(mode === "write" && (proxySettings?.poolPort || poolPortValue)
          ? { poolPort: proxySettings?.poolPort ?? Number(poolPortValue) }
          : {}),
        maxLagBytes: mode === "read" ? Number(data.get("maxLagBytes")) : 0,
        fallbackPrimary: mode === "read" && data.get("fallback") === "on",
      };
      body = {
        ...base,
        kind: "haproxy",
        settings,
      };
    } else {
      body = {
        ...base,
        kind: mode === "sentinel" ? "sentinel_native" : "direct_admin",
      };
    }
    onSubmit(body, isHaproxy || isPool ? placement : []);
  }
  return (
    <Section
      title={
        point
          ? t("Edit {name}", { name: point.spec.name })
          : t("New access point")
      }
    >
      <form
        className="grid gap-5"
        onSubmit={submit}
        ref={focusConnectivityForm}
        tabIndex={-1}
      >
        {!point && (
          <ConnectivityFormGroup title={t("Destination")}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                name="name"
                label={t("Name")}
                hint={t(
                  "Access point identifier. Use 2 to 63 characters, starting with a lowercase letter. Only lowercase letters, digits and hyphens are accepted.",
                )}
                pattern="[a-z][a-z0-9\-]{1,62}"
                placeholder={isPool ? t("postgres-pool") : t("postgres-write")}
              />
              <Choice
                label={t("Cluster")}
                hint={t(
                  "Active cluster that clients must reach. The proposed targets depend on its engine.",
                )}
                value={clusterId}
                items={clusters.map((item) => ({
                  value: item.id,
                  label: item.name,
                }))}
                onChange={(id) => {
                  setClusterId(id);
                  setMode(
                    clusters.find((item) => item.id === id)?.engine === "redis"
                      ? "sentinel"
                      : "write",
                  );
                }}
              />
            </div>
            <Choice
              label={t("Target")}
              hint={<TargetHint />}
              description={t(modeDescriptions[mode])}
              value={mode}
              items={modes.map((value) => ({
                value,
                label: t(modeLabels[value]),
              }))}
              onChange={(value) => setMode(value as Mode)}
            />
          </ConnectivityFormGroup>
        )}
        {isHaproxy && (
          <>
            <ConnectivityFormGroup title={t("Ports and routing")}>
              <div
                key={mode}
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
              >
                <AccessNumber
                  label={t("PostgreSQL port")}
                  name="port"
                  hint={hints.client}
                  defaultValue={
                    proxySettings?.port ?? (mode === "read" ? 15433 : 15432)
                  }
                  readOnly={Boolean(proxySettings)}
                />
                <AccessNumber
                  label={t("Health port")}
                  name="healthPort"
                  hint={hints.health}
                  defaultValue={
                    proxySettings?.healthPort ??
                    (mode === "read" ? 18081 : 18080)
                  }
                  readOnly={Boolean(proxySettings)}
                />
                {mode === "write" ? (
                  <AccessNumber
                    label={t("PgBouncer upstream port")}
                    name="poolPort"
                    hint={hints.upstream}
                    defaultValue={proxySettings?.poolPort ?? 15435}
                    readOnly={Boolean(proxySettings?.poolPort)}
                  />
                ) : (
                  <AccessNumber
                    label={t("Maximum lag (bytes)")}
                    name="maxLagBytes"
                    hint={hints.lag}
                    defaultValue={proxySettings?.maxLagBytes ?? 1048576}
                    min={0}
                    max={2000000000}
                  />
                )}
              </div>
              {mode === "read" && (
                <label className="flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm">
                  <input
                    name="fallback"
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0 accent-primary"
                    defaultChecked={proxySettings?.fallbackPrimary}
                  />
                  <span className="grid gap-1">
                    <span className="font-medium">
                      {t("Allow fallback to the primary")}
                    </span>
                    <span className="text-muted-foreground text-xs leading-relaxed">
                      {t(
                        "When no replica can serve reads, the primary takes over. Use a read-only SQL role to forbid writes.",
                      )}
                    </span>
                  </span>
                </label>
              )}
            </ConnectivityFormGroup>
            <Placement
              servers={servers}
              placement={placement}
              onChange={setPlacement}
            />
          </>
        )}
        {isPool && (
          <>
            <ConnectivityFormGroup title={t("Pool destination")}>
              {point ? (
                <p className="wrap-anywhere text-sm">{existingUpstreamLabel}</p>
              ) : (
                <>
                  <Choice
                    label={t("HA upstream")}
                    hint={t(
                      "Stable PostgreSQL address that PgBouncer opens its connections to. It must automatically follow the primary during a failover.",
                    )}
                    value={upstreamMode}
                    items={[
                      {
                        value: "access",
                        label: t("Cluster Pontria HAProxy"),
                      },
                      {
                        value: "external",
                        label: t("External HA access point"),
                      },
                    ]}
                    onChange={(value) =>
                      setUpstreamMode(value as "access" | "external")
                    }
                  />
                  {upstreamMode === "access" ? (
                    upstreamCandidates.length > 0 ? (
                      <Choice
                        label={t("Upstream HAProxy")}
                        hint={t(
                          "Select a write access point from the same cluster with the PgBouncer-dedicated port. It must be active before deploying the pool.",
                        )}
                        value={upstreamId}
                        items={upstreamCandidates.map((candidate) => ({
                          value: candidate.id,
                          label: `${candidate.spec.name} · ${t(lifecycleLabels[candidate.lifecycle] ?? candidate.lifecycle)}`,
                        }))}
                        onChange={setUpstreamId}
                      />
                    ) : (
                      <ConnectivityWarnings
                        messages={[
                          t(
                            "No write HAProxy in this cluster has a PgBouncer port. Pair a proxy and a pool from the list, or use an external HA access point.",
                          ),
                        ]}
                      />
                    )
                  ) : (
                    <>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field
                          name="externalHost"
                          label={t("HA upstream host")}
                          hint={t(
                            "DNS name or address of the external write proxy, reachable from the PgBouncer servers.",
                          )}
                          value={externalHost}
                          pattern="[a-zA-Z0-9][a-zA-Z0-9.\-]*[a-zA-Z0-9]"
                          placeholder={t("pg-write-lb.example.invalid")}
                          onChange={(event) =>
                            setExternalHost(event.target.value)
                          }
                        />
                        <Field
                          name="externalPort"
                          label={t("Upstream port")}
                          type="number"
                          min={1024}
                          max={65535}
                          value={externalPort}
                          hint={t(
                            "TCP port on which the external proxy relays encrypted PostgreSQL connections.",
                          )}
                          onChange={(event) =>
                            setExternalPort(event.target.value)
                          }
                        />
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="size-4 shrink-0 accent-primary"
                          checked={roleAware}
                          onChange={(event) =>
                            setRoleAware(event.target.checked)
                          }
                        />
                        {t(
                          "This access point automatically detects the primary after a failover.",
                        )}
                      </label>
                    </>
                  )}
                </>
              )}
            </ConnectivityFormGroup>
            <ConnectivityFormGroup title={t("PgBouncer configuration")}>
              <Choice
                label={t("Pool mode")}
                hint={t(
                  "Determines when a PostgreSQL connection is made available to other clients.",
                )}
                description={t(poolModeDescriptions[poolMode])}
                value={poolMode}
                items={poolModes.map((item) => ({
                  ...item,
                  label: t(item.label),
                }))}
                onChange={(value) =>
                  setPoolMode(value as "session" | "transaction")
                }
              />
              <PoolFields settings={poolSettings} />
            </ConnectivityFormGroup>
            <Placement
              servers={servers}
              placement={placement}
              label={t("PgBouncer servers")}
              onChange={setPlacement}
            />
          </>
        )}
        {!isHaproxy && !isPool && (
          <p className="text-muted-foreground text-sm">
            {t(
              "Addresses are retrieved from the cluster. No proxy server to select.",
            )}
          </p>
        )}
        <ConnectivityFormActions
          pending={pending}
          disabled={
            !clusterId ||
            ((isHaproxy || isPool) && placement.length === 0) ||
            upstreamBlocked
          }
          submitLabel={t("Prepare plan")}
          onClose={onClose}
        />
      </form>
    </Section>
  );
}

function ChainForm({
  clusters,
  servers,
  pending,
  onSubmit,
  onClose,
}: {
  clusters: Cluster[];
  servers: Server[];
  pending: boolean;
  onSubmit: (body: object) => void;
  onClose: () => void;
}) {
  const t = useTranslations();
  const hints = portHints(t);
  const [clusterId, setClusterId] = useState(clusters[0]?.id ?? "");
  const [haproxyPlacement, setHaproxyPlacement] = useState<string[]>([]);
  const [poolPlacement, setPoolPlacement] = useState<string[]>([]);
  const [poolMode, setPoolMode] = useState<"session" | "transaction">(
    "transaction",
  );
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onSubmit({
      clusterId,
      name: data.get("name"),
      haproxyPlacement,
      poolPlacement,
      haproxySettings: {
        port: Number(data.get("port")),
        healthPort: Number(data.get("healthPort")),
        poolPort: Number(data.get("poolPort")),
        maxLagBytes: 0,
        fallbackPrimary: false,
      },
      poolSettings: {
        port: Number(data.get("poolPortValue")),
        healthPort: Number(data.get("poolHealthPort")),
        poolMode,
        maxClientConn: Number(data.get("maxClientConn")),
        defaultPoolSize: Number(data.get("defaultPoolSize")),
        reservePoolSize: Number(data.get("reservePoolSize")),
        maxPreparedStatements: Number(data.get("maxPreparedStatements")),
        serverConnectTimeout: Number(data.get("serverConnectTimeout")),
        queryTimeout: Number(data.get("queryTimeout")),
        queryWaitTimeout: Number(data.get("queryWaitTimeout")),
        clientIdleTimeout: 0,
        idleTransactionTimeout: Number(data.get("idleTransactionTimeout")),
      },
    });
  }
  return (
    <Section title={t("New HAProxy + PgBouncer chain")}>
      <form
        className="grid gap-5"
        onSubmit={submit}
        ref={focusConnectivityForm}
        tabIndex={-1}
      >
        <p className="text-muted-foreground text-sm">
          {t(
            "Applications connect to PgBouncer. HAProxy routes pool connections to the PostgreSQL primary after each failover. Deploy HAProxy before PgBouncer.",
          )}
        </p>
        <ConnectivityFormGroup title={t("Destination")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              name="name"
              label={t("Chain prefix")}
              hint={t(
                "Pontria appends -write to the proxy name and -pool to the pool name.",
              )}
              pattern="[a-z][a-z0-9\-]{1,50}"
              placeholder={t("postgres-app")}
            />
            <Choice
              label={t("PostgreSQL cluster")}
              hint={t("Active cluster that HAProxy forwards connections to.")}
              value={clusterId}
              items={clusters.map((item) => ({
                value: item.id,
                label: item.name,
              }))}
              onChange={setClusterId}
            />
          </div>
        </ConnectivityFormGroup>
        <ConnectivityFormGroup title={t("HAProxy ports")}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <AccessNumber
              label={t("HAProxy client port")}
              name="port"
              defaultValue={15432}
              hint={hints.client}
            />
            <AccessNumber
              label={t("HAProxy health port")}
              name="healthPort"
              defaultValue={18080}
              hint={hints.health}
            />
            <AccessNumber
              label={t("PgBouncer upstream port")}
              name="poolPort"
              defaultValue={15435}
              hint={hints.upstream}
            />
          </div>
        </ConnectivityFormGroup>
        <Placement
          servers={servers}
          placement={haproxyPlacement}
          label={t("HAProxy servers")}
          onChange={setHaproxyPlacement}
        />
        <ConnectivityFormGroup title={t("PgBouncer configuration")}>
          <Choice
            label={t("Pool mode")}
            hint={t(
              "Determines when a PostgreSQL connection is made available to other clients.",
            )}
            description={t(poolModeDescriptions[poolMode])}
            value={poolMode}
            items={poolModes.map((item) => ({
              ...item,
              label: t(item.label),
            }))}
            onChange={(value) =>
              setPoolMode(value as "session" | "transaction")
            }
          />
          <PoolFields settings={defaultPoolSettings} />
        </ConnectivityFormGroup>
        <Placement
          servers={servers}
          placement={poolPlacement}
          label={t("PgBouncer servers")}
          onChange={setPoolPlacement}
        />
        <ConnectivityFormActions
          pending={pending}
          disabled={
            !clusterId ||
            haproxyPlacement.length === 0 ||
            poolPlacement.length === 0
          }
          submitLabel={t("Create both linked drafts")}
          onClose={onClose}
        />
      </form>
    </Section>
  );
}

function AccessDetail({
  point,
  editable,
  pending,
  onEdit,
  onRetire,
  onDeploy,
  onOperation,
}: {
  point: Access;
  editable: boolean;
  pending: boolean;
  onEdit: () => void;
  onRetire: () => void;
  onDeploy: () => void;
  onOperation: (id: string) => void;
}) {
  const t = useTranslations();
  const mode = point.spec.kind === "pgbouncer" ? "pool" : point.spec.target;
  const first = point.endpoints[0];
  const ca = `/api/v1/access-points/${point.id}/ca`;
  const connectionOptions = first && [
    `host=${first.host}`,
    `port=${first.port}`,
    "dbname=BASE",
    "user=ROLE",
    "sslmode=verify-full",
    `sslrootcert=${point.spec.name}-ca.pem`,
    ...(point.spec.kind === "haproxy" ? ["sslnegotiation=direct"] : []),
    ...(point.spec.kind === "haproxy" || point.spec.kind === "pgbouncer"
      ? ["channel_binding=disable"]
      : []),
  ];
  const pg =
    connectionOptions && !point.masterSet
      ? `psql "${connectionOptions.join(" ")}"`
      : null;
  return (
    <section aria-label={point.spec.name} className="grid min-w-0 gap-4">
      <ConnectivityWarnings messages={point.warnings} />
      <Section
        title={t("Configuration")}
        status={
          <StatusBadge
            value={point.lifecycle}
            label={t(lifecycleLabels[point.lifecycle] ?? point.lifecycle)}
          />
        }
        bodyClassName="grid gap-4"
      >
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Fact label={t("Cluster")}>
            <Link
              className="underline underline-offset-4"
              href={`/app/${point.masterSet || point.spec.kind === "sentinel_native" ? "redis" : "clusters"}/${encodeURIComponent(point.spec.clusterId)}`}
            >
              {point.clusterName}
            </Link>
          </Fact>
          <Fact label={t("Type")}>{accessType(point, t)}</Fact>
          {point.masterSet && (
            <Fact label={t("Sentinel group")}>{point.masterSet}</Fact>
          )}
          {point.upstream && (
            <Fact label={t("Upstream")}>
              {point.upstream.kind === "access" ? "HAProxy" : t("External")} ·{" "}
              {point.upstream.name}
              {point.upstream.status && (
                <span className="ms-2">
                  <StatusBadge
                    value={point.upstream.status}
                    label={t(
                      lifecycleLabels[point.upstream.status] ??
                        point.upstream.status,
                    )}
                  />
                </span>
              )}
            </Fact>
          )}
          {point.budget && (
            <Fact label={t("Connection budget")}>
              <span>
                {t("{remaining} available out of {max}", {
                  remaining: point.budget.remaining,
                  max: point.budget.maxConnections,
                })}
              </span>
              <p className="mt-1 text-muted-foreground text-xs">
                {t("{pooled} pooled · {direct} direct · {admin} admin", {
                  pooled: point.budget.pooledMax,
                  direct: point.budget.directReserve,
                  admin: point.budget.adminReserve,
                })}
              </p>
            </Fact>
          )}
        </dl>
      </Section>
      <Section
        title={t("Connection addresses")}
        actions={
          first && (
            <Button render={<a href={ca} />} variant="outline" size="sm">
              {t("Download TLS authority")}
            </Button>
          )
        }
        bodyClassName="grid gap-4 text-sm"
      >
        {point.endpoints.length === 0 ? (
          <p className="text-muted-foreground">
            {t(
              "Addresses will be available after the access point is activated.",
            )}
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {point.endpoints.map((endpoint) => (
              <li
                key={socketAddress(endpoint.host, endpoint.port)}
                className="grid min-w-0 items-center gap-3 px-3 py-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-muted/40">
                    <ServerIcon
                      aria-hidden="true"
                      className="size-4 text-muted-foreground"
                    />
                  </span>
                  <span className="grid min-w-0 gap-1">
                    <span className="wrap-anywhere font-medium">
                      {endpoint.name}
                    </span>
                    <StatusBadge
                      value={endpoint.health}
                      label={t(healthLabels[endpoint.health])}
                    />
                  </span>
                </div>
                <CopyableCode
                  label={t("Copy the address of {name}", {
                    name: endpoint.name,
                  })}
                  value={socketAddress(endpoint.host, endpoint.port)}
                />
                <div className="grid gap-1 text-muted-foreground text-xs lg:text-right">
                  {endpoint.healthPort && (
                    <span>
                      {t("HTTP probe · {port}/ready", {
                        port: endpoint.healthPort,
                      })}
                    </span>
                  )}
                  {endpoint.checkedAt && (
                    <time dateTime={endpoint.checkedAt}>
                      {t("Checked on {date}", {
                        date: formatDateTime(endpoint.checkedAt),
                      })}
                    </time>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {first && (
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer font-medium">
              {t("Connection guide")}
            </summary>
            <div className="grid gap-3 pt-3">
              <p>
                <strong>{t(modeLabels[mode])}</strong>{" "}
                {t(modeDescriptions[mode])}
              </p>
              {pg && <CopyableCode label={t("Copy psql command")} value={pg} />}
              {point.spec.kind === "haproxy" && (
                <p>
                  {t(
                    "Use libpq 17+ with direct TLS negotiation. Configure the other proxy addresses in a compatible client for reconnection.",
                  )}
                </p>
              )}
              {point.spec.kind === "pgbouncer" && (
                <div className="grid gap-2">
                  <p>
                    {t(
                      "PgBouncer 1.26.2 client: TLS required and SCRAM. The HTTP health port checks a dedicated database and the allowed SHOW POOLS/STATS commands.",
                    )}
                  </p>
                  <p>
                    {t(
                      "Prisma 7.10.1: use transaction mode with max_prepared_statements > 0; the",
                    )}{" "}
                    <code>pgbouncer=true</code>{" "}
                    {t(
                      "parameter is no longer required starting with PgBouncer 1.21. Prisma migrations and session-state waits must go through the direct HAProxy endpoint (without pool) and a",
                    )}{" "}
                    <code>prisma.config.ts</code> {t("with")}{" "}
                    <code>DIRECT_URL</code> {t("to this endpoint.")}
                  </p>
                  <p>
                    {t("The")} <code>pg</code>{" "}
                    {t(
                      "driver keeps a compatible named prepared statement in transaction mode thanks to max_prepared_statements; temporary tables and",
                    )}{" "}
                    <code> SET </code>{" "}
                    {t(
                      "persistent SET require session mode. Do not replay an ambiguous transaction after a failover.",
                    )}
                  </p>
                </div>
              )}
              {point.spec.kind === "sentinel_native" && (
                <p>
                  {t("In your Sentinel client, use the name")}{" "}
                  <code>{point.masterSet}</code>
                  {t(
                    ", the endpoints above and the cluster ACL credentials. Enable TLS and load this authority for Sentinel and Redis.",
                  )}
                </p>
              )}
              {point.spec.kind === "direct_admin" && point.masterSet && (
                <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg border p-3 text-xs">
                  {`redis-cli --tls --cacert ${point.spec.name}-ca.pem -h ${first.host} -p ${first.port} --user ROLE --askpass`}
                </pre>
              )}
              <section className="grid gap-2 border-t pt-3">
                <h3 className="font-medium">{t("When to use each target")}</h3>
                <TargetExplanations />
              </section>
            </div>
          </details>
        )}
      </Section>
      {point.exposures.some(
        (exposure) => exposure.kind !== "private" && exposure.kind !== "direct",
      ) && (
        <Section title={t("Related exposures")}>
          <ul className="grid gap-2 text-sm">
            {point.exposures
              .filter(
                (exposure) =>
                  exposure.kind !== "private" && exposure.kind !== "direct",
              )
              .map((exposure) => (
                <li key={exposure.id}>
                  <Link
                    className="wrap-anywhere underline underline-offset-4"
                    href={`/app/exposures/${encodeURIComponent(exposure.id)}`}
                  >
                    {exposure.endpoint || t("Open exposure")}
                  </Link>
                </li>
              ))}
          </ul>
        </Section>
      )}
      {(point.operationId || (editable && point.lifecycle !== "retired")) && (
        <Section
          title={t("Access point management")}
          bodyClassName="flex flex-wrap gap-2"
        >
          {point.operationId && (
            <div>
              <Button
                variant="outline"
                onClick={() =>
                  point.operationId && onOperation(point.operationId)
                }
              >
                {t("View operation")}
              </Button>
            </div>
          )}
          {editable && point.lifecycle !== "retired" && (
            <div className="flex flex-wrap gap-2">
              {point.spec.kind === "haproxy" ||
              point.spec.kind === "pgbouncer" ? (
                <Button variant="outline" disabled={pending} onClick={onEdit}>
                  {point.lifecycle === "draft"
                    ? t("Configure placement")
                    : point.spec.kind === "pgbouncer"
                      ? t("Edit placement and pool")
                      : t("Edit placement")}
                </Button>
              ) : (
                point.lifecycle === "draft" && (
                  <Button
                    variant="outline"
                    disabled={pending}
                    onClick={onDeploy}
                  >
                    {t("Prepare activation")}
                  </Button>
                )
              )}
              <Button variant="outline" disabled={pending} onClick={onRetire}>
                {t("Prepare removal")}
              </Button>
            </div>
          )}
        </Section>
      )}
    </section>
  );
}

const accessPhaseLabels: Record<
  string,
  { title: string; description: string }
> = {
  configureAccessReplica: {
    title: "Configure proxies",
    description:
      "Deploys the access point configuration on the affected servers.",
  },
  verifyAccessReplica: {
    title: "Verify proxies",
    description:
      "Checks the proxies in the new placement before removing the old ones.",
  },
  confirmManualLb: {
    title: "Confirm removal in the load balancer",
    description:
      "The operation waits for you to remove the old addresses from the external load balancer and confirm the removal in Exposures.",
  },
  drainAccessReplica: {
    title: "Remove old proxies",
    description: "Stops proxies that are no longer part of the placement.",
  },
  publishAccessTopology: {
    title: "Refresh access point",
    description: "Updates its state and the addresses displayed in Pontria.",
  },
};

function accessReviewPhases(
  plan: Plan,
  servers: Server[],
  t: Translate,
): ReviewPhase[] {
  const names = new Map(servers.map((server) => [server.id, server.name]));
  const phases = new Map<string, ReviewPhase>();
  for (const step of plan.steps) {
    const phaseLabel = accessPhaseLabels[step.actionKind];
    const phase = phases.get(step.actionKind) ?? {
      key: step.actionKind,
      title: t(phaseLabel?.title ?? "Access point step"),
      description: t(
        phaseLabel?.description ?? "Runs an action planned by the plan.",
      ),
      safety: step.safetyClass,
      targets: [],
    };
    const serverId = step.id.split(":")[1];
    const name = serverId ? names.get(serverId) : undefined;
    if (name && !phase.targets.includes(name)) phase.targets.push(name);
    phases.set(step.actionKind, phase);
  }
  return [...phases.values()];
}

const accessBlockerLabels: Record<string, string> = {
  E_CONFLICT:
    "Access points or exposures use this configuration. Check their dependencies before continuing.",
  E_NOT_FOUND:
    "One of the selected servers cannot be found. Check the placement.",
  E_STALE_PLAN:
    "The access point has changed. Refresh its page and prepare a new plan.",
  E_PREFLIGHT_INVALID:
    "Check that the cluster and selected servers are ready, as well as the proxy configuration.",
  E_PORT_CONFLICT: "A requested port is already in use on a selected server.",
  E_UNSUPPORTED:
    "The requested configuration cannot be applied to this access point.",
};

export function AccessPoints({
  editable,
  resourceId,
}: {
  editable: boolean;
  resourceId?: string;
}) {
  const t = useTranslations();
  const [points, setPoints] = useState<Access[]>();
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [servers, setServers] = useState<Server[]>([]);
  const [form, setForm] = useState<Access | "new" | "chain" | null>(null);
  const [review, setReview] = useState<Plan>();
  const [operation, setOperation] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    try {
      setPoints(
        (await request<{ items: Access[] }>("/access-points", t)).items,
      );
      setLoadError("");
    } catch (failure) {
      setLoadError(
        failure instanceof Error ? failure.message : t("List unavailable."),
      );
    }
  }, [t]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 8000);
    return () => clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    if (!editable) return;
    void Promise.all([
      request<{ items: Cluster[] }>("/clusters", t),
      request<{ items: Server[] }>("/servers", t),
    ])
      .then(([clusterList, serverList]) => {
        setClusters(
          clusterList.items.filter((cluster) => cluster.status === "ready"),
        );
        setServers(serverList.items);
      })
      .catch((failure: Error) => setError(failure.message));
  }, [editable, t]);
  async function prepare(
    point: Access | null,
    placement: string[],
    body?: object,
    retire = false,
  ) {
    setPending(true);
    setError("");
    try {
      const resource =
        point ?? (await request<Access>("/access-points", t, body));
      const settings = body && "settings" in body ? body.settings : undefined;
      setReview(
        await request<Plan>(
          "/plans",
          t,
          {
            kind: retire ? "access.retire" : "access.scale",
            resourceId: resource.id,
            baseGeneration: resource.generation,
            desired: retire
              ? {}
              : { placement, ...(settings ? { settings } : {}) },
          },
          {
            "Idempotency-Key":
              globalThis.crypto.randomUUID?.() ??
              `access-${Date.now()}-${Math.random()}`,
          },
        ),
      );
      if (!point) setForm(null);
      void refresh();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Unable to prepare the plan."),
      );
    } finally {
      setPending(false);
    }
  }
  async function createChain(body: object) {
    setPending(true);
    setError("");
    setMessage("");
    try {
      const chain = await request<{ upstream: Access; pool: Access }>(
        "/access-points/chains",
        t,
        body,
      );
      setForm(null);
      setMessage(
        t(
          "Chain created: {upstream} and {pool}. Deploy HAProxy then PgBouncer.",
          {
            upstream: chain.upstream.spec.name,
            pool: chain.pool.spec.name,
          },
        ),
      );
      await refresh();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Could not create chain."),
      );
    } finally {
      setPending(false);
    }
  }
  const eligibleServers = servers.filter(
    (server) => server.connection?.verifiedAt && !server.connection.disabledAt,
  );
  const blockers =
    review?.blockingChecks.flatMap((code) => {
      const details = review.blockingDetails?.filter(
        (detail) => detail.code === code,
      );
      return details?.length
        ? details.map((detail) => detail.message)
        : [
            t(
              accessBlockerLabels[code] ??
                "A prerequisite prevents applying this plan. Check the access point configuration.",
            ),
          ];
    }) ?? [];
  const pgClusters = clusters.filter((cluster) => cluster.engine === "pg");
  const detail = resourceId
    ? points?.find((item) => item.id === resourceId)
    : undefined;
  return (
    <div className="grid gap-4">
      {!resourceId && (
        <PageHeader
          title={t("Access points")}
          description={t(
            "Find the addresses used by your applications and manage their proxies.",
          )}
          actions={
            editable && !form && !review ? (
              <>
                <Button
                  disabled={!clusters.length || pending}
                  onClick={() => {
                    setForm("new");
                    setMessage("");
                    setError("");
                  }}
                >
                  <Plus aria-hidden="true" />
                  {t("Add access point")}
                </Button>
                <Button
                  variant="outline"
                  disabled={!pgClusters.length || pending}
                  onClick={() => {
                    setForm("chain");
                    setMessage("");
                    setError("");
                  }}
                >
                  {t("Pair a proxy and a pool")}
                </Button>
              </>
            ) : undefined
          }
        />
      )}
      {resourceId && (
        <ResourceHeader
          href="/app/access"
          label={t("Access points")}
          name={detail?.spec.name}
          unavailable={Boolean(points || loadError)}
        />
      )}
      {!resourceId && editable && points && !clusters.length && (
        <p className="text-muted-foreground text-sm">
          {t("An active cluster is required to create an access point.")}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {loadError && (
        <ConnectivityError message={loadError} onRetry={() => void refresh()} />
      )}
      {error && <ConnectivityError message={error} />}
      {!points && !loadError && (
        <ConnectivityLoading label={t("Loading access points")} />
      )}
      {form === "chain" && (
        <ChainForm
          clusters={pgClusters}
          servers={eligibleServers}
          pending={pending}
          onClose={() => {
            setForm(null);
            setError("");
          }}
          onSubmit={(body) => void createChain(body)}
        />
      )}
      {form && form !== "chain" && (
        <div hidden={Boolean(review)}>
          <AccessForm
            key={form === "new" ? "new" : form.id}
            {...(form === "new" ? {} : { point: form })}
            points={points ?? []}
            clusters={clusters}
            servers={eligibleServers}
            pending={pending}
            onClose={() => {
              setForm(null);
              setError("");
            }}
            onSubmit={(body, placement) =>
              void prepare(form === "new" ? null : form, placement, body)
            }
          />
        </div>
      )}
      {review && (
        <PlanReviewPanel
          key={review.planId}
          title={t("Plan review")}
          plan={review}
          phases={accessReviewPhases(review, servers, t)}
          blockers={[...new Set(blockers)]}
          risks={review.risks}
          confirmationLabel={t(
            "I confirm applying this plan to the target access point.",
          )}
          confirmationHint={t(
            "Applying it will run the phases above on the target access point.",
          )}
          blockedHint={
            form
              ? t(
                  "Fix the prerequisites to continue. Back keeps the form values.",
                )
              : t("Fix the prerequisites then prepare a new plan.")
          }
          onCancel={() => setReview(undefined)}
          onApply={async () => {
            const result = await request<{ operationId: string }>(
              `/plans/${review.planId}/apply`,
              t,
              {
                specHash: review.specHash,
                baseGeneration: review.baseGeneration,
                approval: { confirmed: true },
              },
              {
                "Idempotency-Key":
                  globalThis.crypto.randomUUID?.() ??
                  `access-${Date.now()}-${Math.random()}`,
                "If-Match": `"${review.baseGeneration}"`,
              },
            );
            setReview(undefined);
            setForm(null);
            setOperation(result.operationId);
            void refresh();
          }}
        />
      )}
      {operation && (
        <OperationTimeline
          key={operation}
          operationId={operation}
          cancelable={false}
          accessRecovery={editable}
          onChanged={refresh}
        />
      )}
      {!resourceId && points && !form && !review && (
        <ResourceList
          href="/app/access"
          icon={Cable}
          label={t("access points")}
          empty={t("No access point")}
          items={points.map((point) => ({
            id: point.id,
            name: point.spec.name,
            description: `${point.clusterName} · ${accessType(point, t)}`,
            status: (
              <StatusBadge
                value={point.lifecycle}
                label={t(lifecycleLabels[point.lifecycle] ?? point.lifecycle)}
              />
            ),
          }))}
        />
      )}
      {detail && !form && !review && (
        <AccessDetail
          key={detail.id}
          point={detail}
          editable={editable}
          pending={pending}
          onEdit={() => {
            setForm(detail);
            setReview(undefined);
            setError("");
          }}
          onRetire={() => void prepare(detail, [], undefined, true)}
          onDeploy={() => void prepare(detail, [])}
          onOperation={setOperation}
        />
      )}
    </div>
  );
}
