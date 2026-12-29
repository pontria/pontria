"use client";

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
  CheckCircle2,
  FileInput,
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
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useTranslations } from "../../../lib/i18n/client";
import type { Translate } from "../../../lib/i18n/translate";
import { FormField } from "../field";
import { apiRequest, formatDateTime, OperationFact } from "../operations-ui";
import { scrollableTableRegion } from "../scrollable-table-region";
import { Section } from "../section";
import { StatusBadge } from "../status-badge";

type Server = {
  id: string;
  name: string;
  failureDomain: string | null;
  network: string | null;
  connection: {
    address: string;
    verifiedAt: string | null;
    disabledAt: string | null;
  } | null;
  observation: {
    checkedAt: string;
    expiresAt: string;
  } | null;
  diagnostic: {
    kind: string;
    state: string;
    queuedAt: string;
    error: string | null;
  } | null;
};

type Report = {
  serverId: string;
  observedAt: string;
  readOnly: boolean;
  lifecycle: string;
  network: { address: string; cidr: string; accessHealth: string };
  observationHealth: {
    fresh: boolean;
    code: string | null;
    checkedAt: string | null;
  };
  resources: {
    externalId: string;
    kind: string;
    name: string;
    image: string;
    state: string;
    ownership: string;
    lifecycle: string;
  }[];
  volumes: {
    externalId: string;
    name: string;
    ownership: string;
    lifecycle: string;
  }[];
  conflicts: string[];
  warnings?: string[];
  applySupported: boolean;
};

const kindLabels: Record<string, string> = {
  postgresql: "PostgreSQL",
  redis: "Redis",
  etcd: "etcd",
  sentinel: "Sentinel",
  proxy: "Proxy",
  container: "Container",
};

function kindLabel(kind: string, t: Translate) {
  const label = kindLabels[kind] ?? kind;
  return t(label);
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

function containerState(state: string) {
  const value = state.toLowerCase();
  if (value === "running") return "running";
  if (value === "exited" || value === "created" || value === "dead")
    return "stopped";
  if (value === "paused" || value === "restarting") return "stopped";
  return state;
}

function serverSshStatus(
  server: Server,
  t: Translate,
): {
  label: string;
  value: string;
  ready: boolean;
  detail: string;
} {
  if (!server.connection)
    return {
      label: t("Not configured"),
      value: "outline",
      ready: false,
      detail: t(
        "No SSH connection is configured for this server. The scan will be refused.",
      ),
    };
  if (server.connection.disabledAt)
    return {
      label: t("Access disabled"),
      value: "warning",
      ready: false,
      detail: t(
        "SSH access is disabled on this server. Re-enable it from its details page to scan the host.",
      ),
    };
  if (!server.connection.verifiedAt)
    return {
      label: t("Fingerprint to verify"),
      value: "warning",
      ready: false,
      detail: t(
        "The SSH fingerprint has not been confirmed yet. Verify it from the server details page before starting the scan.",
      ),
    };
  if (!server.network)
    return {
      label: t("Missing network"),
      value: "warning",
      ready: false,
      detail: t(
        "This server is not attached to any network. Assign it a network before scanning.",
      ),
    };
  return {
    label: t("Eligible"),
    value: "connected",
    ready: true,
    detail: t("{address} · port 22 verified", {
      address: server.connection.address,
    }),
  };
}

function serverObservationStatus(
  server: Server,
  t: Translate,
): {
  label: string;
  value: string;
  detail: string;
} {
  if (!server.observation)
    return {
      label: t("Never checked"),
      value: "unknown",
      detail: t(
        "No known SSH observation. The scan can continue but the report will flag a stale observation.",
      ),
    };
  const fresh = new Date(server.observation.expiresAt).getTime() > Date.now();
  const date = formatDateTime(server.observation.checkedAt);
  return {
    label: fresh ? t("Fresh") : t("Stale"),
    value: fresh ? "healthy" : "stale",
    detail: fresh
      ? t("Last observation on {date}", { date })
      : t(
          "Last observation on {date}. Run a server diagnostic again to refresh it.",
          { date },
        ),
  };
}

export function ImportObservation({ editable }: { editable: boolean }) {
  const t = useTranslations();
  const selectId = useId();
  const [servers, setServers] = useState<Server[]>();
  const [serverId, setServerId] = useState("");
  const [report, setReport] = useState<Report>();
  const [reportServerName, setReportServerName] = useState("");
  const [pending, setPending] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [serversError, setServersError] = useState("");
  const [containerQuery, setContainerQuery] = useState("");
  const [containerKind, setContainerKind] = useState("all");
  const [containerStateFilter, setContainerStateFilter] = useState("all");
  const [volumeQuery, setVolumeQuery] = useState("");

  const loadServers = useCallback(async () => {
    setScanning(true);
    setServersError("");
    try {
      const items: Server[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 20; page += 1) {
        const query: string = cursor
          ? `?cursor=${encodeURIComponent(cursor)}`
          : "";
        const result: { items: Server[]; nextCursor: string | null } =
          await apiRequest(`/servers${query}`);
        items.push(...result.items);
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      setServers(items);
      setServerId((current) => {
        if (current && items.some((server) => server.id === current))
          return current;
        return items[0]?.id ?? "";
      });
    } catch (failure) {
      setServersError(
        failure instanceof Error ? failure.message : t("Servers unavailable."),
      );
    } finally {
      setScanning(false);
    }
  }, [t]);

  useEffect(() => {
    void loadServers();
  }, [loadServers]);

  const resetReportFilters = useCallback(() => {
    setContainerQuery("");
    setContainerKind("all");
    setContainerStateFilter("all");
    setVolumeQuery("");
  }, []);

  const observe = useCallback(async () => {
    if (!serverId) return;
    setPending(true);
    setError("");
    const selected = servers?.find((server) => server.id === serverId);
    try {
      const result = await apiRequest<Report>(
        `/servers/${encodeURIComponent(serverId)}/imports/observe`,
        { body: {} },
      );
      setReport(result);
      setReportServerName(selected?.name ?? t("Selected server"));
      resetReportFilters();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : t("Observation failed."),
      );
    } finally {
      setPending(false);
    }
  }, [serverId, servers, resetReportFilters, t]);

  const selectedServer = servers?.find((server) => server.id === serverId);
  const selectedSsh = selectedServer
    ? serverSshStatus(selectedServer, t)
    : null;
  const selectedObservation = selectedServer
    ? serverObservationStatus(selectedServer, t)
    : null;
  const resources = useMemo(() => report?.resources ?? [], [report]);
  const containerKinds = useMemo(
    () => [...new Set(resources.map((resource) => resource.kind))].sort(),
    [resources],
  );
  const normalizedContainerQuery = normalize(containerQuery.trim());
  const visibleResources = resources.filter((resource) => {
    if (containerKind !== "all" && resource.kind !== containerKind)
      return false;
    if (containerStateFilter !== "all") {
      const running = resource.state.toLowerCase() === "running";
      if (containerStateFilter === "running" && !running) return false;
      if (containerStateFilter === "stopped" && running) return false;
    }
    return normalize(
      [
        resource.name,
        resource.image,
        kindLabel(resource.kind, t),
        resource.state,
      ].join(" "),
    ).includes(normalizedContainerQuery);
  });
  const normalizedVolumeQuery = normalize(volumeQuery.trim());
  const visibleVolumes = (report?.volumes ?? []).filter((volume) =>
    normalize(volume.name).includes(normalizedVolumeQuery),
  );
  const runningCount = resources.filter(
    (resource) => resource.state.toLowerCase() === "running",
  ).length;
  const inactiveCount = resources.length - runningCount;
  const kindFilterOptions = [
    { value: "all", label: t("All types") },
    ...containerKinds.map((kind) => ({
      value: kind,
      label: kindLabel(kind, t),
    })),
  ];
  const stateFilterOptions = [
    { value: "all", label: t("All states") },
    { value: "running", label: t("Running") },
    { value: "stopped", label: t("Inactive") },
  ];

  return (
    <div className="grid min-w-0 gap-4">
      {error && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Observation failed")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{error}</p>
            <div>
              {editable && serverId && (
                <Button
                  disabled={pending}
                  onClick={() => void observe()}
                  size="sm"
                  variant="outline"
                >
                  {t("Try again")}
                </Button>
              )}
            </div>
          </AlertDescription>
        </Alert>
      )}
      <Section
        actions={
          <Button
            disabled={scanning}
            onClick={() => void loadServers()}
            size="sm"
            variant="outline"
          >
            <RefreshCw
              aria-hidden="true"
              className={scanning ? "animate-spin" : undefined}
            />
            {t("Refresh")}
          </Button>
        }
        title={t("Scan a server")}
      >
        <div className="grid gap-4">
          <p className="text-muted-foreground text-sm leading-relaxed">
            {t(
              "The read inventories containers and volumes over SSH, without writing to the host. Any observed resource remains",
            )}{" "}
            <code className="font-mono text-xs">unmanaged</code>
            {t("; no adoption, write or deletion is performed.")}
          </p>
          {serversError ? (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Servers unavailable")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{serversError}</p>
              </AlertDescription>
            </Alert>
          ) : !servers ? (
            <div
              aria-label={t("Loading servers")}
              className="grid gap-2"
              role="status"
            >
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-9 w-full max-w-md rounded-lg" />
              <span className="sr-only">{t("Loading servers…")}</span>
            </div>
          ) : servers.length === 0 ? (
            <Card>
              <Empty>
                <EmptyMedia variant="icon">
                  <FileInput aria-hidden="true" />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>{t("No servers")}</EmptyTitle>
                  <EmptyDescription>
                    {t(
                      "Add a verified server before starting a read-only observation.",
                    )}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </Card>
          ) : (
            <FormField
              className="w-full sm:max-w-xl"
              description={t(
                "The SSH diagnostic must be verified and recent to read containers.",
              )}
              hint={t("Verified server to read containers and volumes from.")}
              htmlFor={selectId}
              label={t("Server")}
              required
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Select
                  items={servers.map((server) => ({
                    value: server.id,
                    label: `${server.name}${server.failureDomain ? ` · ${server.failureDomain}` : ""}`,
                  }))}
                  onValueChange={(next) => {
                    if (!next) return;
                    setServerId(next);
                    setReport(undefined);
                    setError("");
                    resetReportFilters();
                  }}
                  value={serverId || null}
                >
                  <SelectTrigger className="sm:flex-1" id={selectId}>
                    <SelectValue placeholder={t("Select a server")} />
                  </SelectTrigger>
                  <SelectPopup>
                    {servers.map((server) => (
                      <SelectItem key={server.id} value={server.id}>
                        {server.name}
                        {server.failureDomain
                          ? ` · ${server.failureDomain}`
                          : ""}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
                {editable && (
                  <Button
                    className="w-full sm:w-auto"
                    disabled={pending || !serverId}
                    loading={pending}
                    onClick={() => void observe()}
                    type="button"
                  >
                    {t("Scan read-only")}
                  </Button>
                )}
              </div>
            </FormField>
          )}
          {servers &&
            servers.length > 0 &&
            selectedServer &&
            selectedSsh &&
            selectedObservation && (
              <div className="grid gap-3">
                <dl className="grid gap-4 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-3">
                  <OperationFact label={t("Selected server")}>
                    <span className="font-medium text-foreground">
                      {selectedServer.name}
                    </span>
                    <p className="mt-1 text-foreground/80 text-xs">
                      {selectedServer.failureDomain
                        ? t("Failure domain {name}", {
                            name: selectedServer.failureDomain,
                          })
                        : t("Failure domain not declared")}
                      {selectedServer.network
                        ? t(" · network {network}", {
                            network: selectedServer.network,
                          })
                        : ""}
                    </p>
                  </OperationFact>
                  <OperationFact label={t("SSH access")}>
                    <StatusBadge
                      label={selectedSsh.label}
                      value={selectedSsh.value}
                    />
                    <p className="mt-1 wrap-anywhere text-foreground/80 text-xs">
                      {selectedSsh.detail}
                    </p>
                    <Link
                      className="mt-1 inline-block text-xs text-foreground underline underline-offset-4 hover:text-muted-foreground"
                      href={`/app/servers/${encodeURIComponent(selectedServer.id)}`}
                    >
                      {t("Open server details")}
                    </Link>
                  </OperationFact>
                  <OperationFact label={t("SSH observation")}>
                    <StatusBadge
                      label={selectedObservation.label}
                      value={selectedObservation.value}
                    />
                    <p className="mt-1 text-foreground/80 text-xs">
                      {selectedObservation.detail}
                    </p>
                  </OperationFact>
                </dl>
                {!selectedSsh.ready && (
                  <Alert variant="warning">
                    <TriangleAlert aria-hidden="true" />
                    <AlertTitle>
                      {t("Scan unavailable on this server")}
                    </AlertTitle>
                    <AlertDescription className="text-foreground/80">
                      <p>
                        {t(
                          "{detail} The scan remains read-only and does not modify anything on the host.",
                          { detail: selectedSsh.detail },
                        )}
                      </p>
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            )}
        </div>
      </Section>
      {report && (
        <div className="grid gap-4">
          <Section
            status={
              <span className="flex flex-wrap items-center gap-1.5">
                <StatusBadge label={t("Read only")} value="read_only" />
                <StatusBadge
                  label={
                    report.lifecycle === "unmanaged"
                      ? t("Unmanaged")
                      : report.lifecycle
                  }
                  value="unmanaged"
                />
                {!report.observationHealth.fresh && (
                  <StatusBadge label={t("Stale observation")} value="stale" />
                )}
              </span>
            }
            title={t("Scan results")}
          >
            <div className="grid gap-4">
              <div className="flex flex-wrap items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
                  <FileInput aria-hidden="true" className="size-5" />
                </span>
                <div className="grid min-w-0 gap-0.5">
                  <p className="font-semibold text-base text-foreground">
                    {reportServerName}
                  </p>
                  <p className="text-muted-foreground text-sm">
                    {t(
                      "Observed on {date} · read-only · automatic adoption unavailable",
                      { date: formatDateTime(report.observedAt) },
                    )}
                  </p>
                </div>
              </div>
              <dl className="grid gap-4 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
                <OperationFact label={t("Network")}>
                  <span className="wrap-anywhere">
                    <code className="font-mono text-xs">
                      {report.network.cidr}
                    </code>{" "}
                    ·{" "}
                    <code className="font-mono text-xs">
                      {report.network.address}
                    </code>
                  </span>
                </OperationFact>
                <OperationFact label={t("SSH access")}>
                  <StatusBadge
                    label={
                      report.network.accessHealth === "ok"
                        ? t("Reachable")
                        : report.network.accessHealth
                    }
                    value={
                      report.network.accessHealth === "ok"
                        ? "connected"
                        : "failed"
                    }
                  />
                </OperationFact>
                <OperationFact label={t("Observation freshness")}>
                  <StatusBadge
                    label={
                      report.observationHealth.fresh
                        ? t("Fresh observation")
                        : t("Stale observation")
                    }
                    value={report.observationHealth.fresh ? "healthy" : "stale"}
                  />
                  {report.observationHealth.checkedAt && (
                    <p className="mt-1 text-muted-foreground text-xs">
                      {t("Checked on {date}", {
                        date: formatDateTime(
                          report.observationHealth.checkedAt,
                        ),
                      })}
                    </p>
                  )}
                </OperationFact>
                <OperationFact label={t("Adoption")}>
                  <span className="text-muted-foreground">
                    {t(
                      "Not available in this version: no resource is adopted or modified.",
                    )}
                  </span>
                </OperationFact>
              </dl>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="grid content-start gap-1 rounded-lg border bg-muted/20 p-3">
                  <p className="text-foreground/80 text-xs">
                    {t("Observed containers")}
                  </p>
                  <p className="font-semibold text-xl tabular-nums">
                    {report.resources.length}
                  </p>
                </div>
                <div className="grid content-start gap-1 rounded-lg border bg-muted/20 p-3">
                  <p className="text-foreground/80 text-xs">{t("Running")}</p>
                  <p className="font-semibold text-xl tabular-nums">
                    {runningCount}
                  </p>
                </div>
                <div className="grid content-start gap-1 rounded-lg border bg-muted/20 p-3">
                  <p className="text-foreground/80 text-xs">
                    {t("Inactive containers")}
                  </p>
                  <p className="font-semibold text-xl tabular-nums">
                    {inactiveCount}
                  </p>
                </div>
                <div className="grid content-start gap-1 rounded-lg border bg-muted/20 p-3">
                  <p className="text-foreground/80 text-xs">
                    {t("Observed volumes")}
                  </p>
                  <p className="font-semibold text-xl tabular-nums">
                    {report.volumes.length}
                  </p>
                </div>
              </div>
            </div>
          </Section>
          {report.conflicts.length > 0 && (
            <Alert variant="warning">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Reported conflicts")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <ul className="grid list-disc gap-1 ps-4">
                  {report.conflicts.map((conflict) => (
                    <li key={conflict}>{conflict}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
          {(report.warnings?.length ?? 0) > 0 && (
            <Alert role="note" variant="warning">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Points of attention")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <ul className="grid list-disc gap-1 ps-4">
                  {report.warnings?.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
          <Section
            bodyClassName="overflow-hidden p-0"
            status={
              <span className="text-muted-foreground text-xs tabular-nums">
                {report.resources.length === 1
                  ? t("{count} container", {
                      count: report.resources.length,
                    })
                  : t("{count} containers", {
                      count: report.resources.length,
                    })}
                {visibleResources.length !== report.resources.length
                  ? visibleResources.length === 1
                    ? t(" · {count} shown", {
                        count: visibleResources.length,
                      })
                    : t(" · {count} shown", {
                        count: visibleResources.length,
                      })
                  : ""}
              </span>
            }
            title={t("Observed containers")}
          >
            {report.resources.length === 0 ? (
              <div className="p-4">
                <div className="grid place-items-center gap-2 rounded-lg border border-dashed p-6 text-center">
                  <CheckCircle2
                    aria-hidden="true"
                    className="size-5 text-muted-foreground"
                  />
                  <p className="text-muted-foreground text-sm">
                    {t("No containers observed.")}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
                  <div className="relative w-full sm:w-64">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      aria-label={t("Search for a container")}
                      className="w-full [&_input]:ps-9"
                      onChange={(event) =>
                        setContainerQuery(event.target.value)
                      }
                      placeholder={t("Name, image, type or state")}
                      type="search"
                      value={containerQuery}
                    />
                  </div>
                  <Select
                    items={kindFilterOptions}
                    onValueChange={(value) => {
                      if (value) setContainerKind(value);
                    }}
                    value={containerKind}
                  >
                    <SelectTrigger
                      aria-label={t("Filter containers by type")}
                      className="w-full sm:w-44"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {kindFilterOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                  <Select
                    items={stateFilterOptions}
                    onValueChange={(value) => {
                      if (value) setContainerStateFilter(value);
                    }}
                    value={containerStateFilter}
                  >
                    <SelectTrigger
                      aria-label={t("Filter containers by state")}
                      className="w-full sm:w-44"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {stateFilterOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                  {(containerQuery ||
                    containerKind !== "all" ||
                    containerStateFilter !== "all") && (
                    <Button
                      onClick={() => {
                        setContainerQuery("");
                        setContainerKind("all");
                        setContainerStateFilter("all");
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      {t("Reset")}
                    </Button>
                  )}
                </div>
                {visibleResources.length > 0 ? (
                  <Table
                    render={scrollableTableRegion(
                      t("Observed containers in read-only mode"),
                    )}
                  >
                    <TableHeader>
                      <TableRow>
                        <TableHead className="ps-4">{t("Container")}</TableHead>
                        <TableHead>{t("Type")}</TableHead>
                        <TableHead>{t("Image")}</TableHead>
                        <TableHead>{t("State")}</TableHead>
                        <TableHead className="pe-4">{t("Lifecycle")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibleResources.map((resource) => (
                        <TableRow key={resource.externalId}>
                          <TableCell className="ps-4 font-medium">
                            <code className="wrap-anywhere font-mono text-xs">
                              {resource.name}
                            </code>
                          </TableCell>
                          <TableCell>
                            <Badge size="sm" variant="outline">
                              {kindLabel(resource.kind, t)}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <code className="wrap-anywhere block max-w-64 font-mono text-xs text-muted-foreground">
                              {resource.image}
                            </code>
                          </TableCell>
                          <TableCell>
                            <StatusBadge
                              label={resource.state}
                              value={containerState(resource.state)}
                            />
                          </TableCell>
                          <TableCell className="pe-4">
                            <StatusBadge
                              label={t("Unmanaged")}
                              value="unmanaged"
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <div className="p-4">
                    <Empty>
                      <EmptyHeader>
                        <EmptyTitle>{t("No results")}</EmptyTitle>
                        <EmptyDescription>
                          {t(
                            "Try another name, another image or another filter.",
                          )}
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  </div>
                )}
              </>
            )}
          </Section>
          <Section
            bodyClassName="overflow-hidden p-0"
            status={
              <span className="text-muted-foreground text-xs tabular-nums">
                {report.volumes.length === 1
                  ? t("{count} volume", { count: report.volumes.length })
                  : t("{count} volumes", { count: report.volumes.length })}
                {visibleVolumes.length !== report.volumes.length
                  ? visibleVolumes.length === 1
                    ? t(" · {count} shown", {
                        count: visibleVolumes.length,
                      })
                    : t(" · {count} shown", {
                        count: visibleVolumes.length,
                      })
                  : ""}
              </span>
            }
            title={t("Observed volumes")}
          >
            {report.volumes.length === 0 ? (
              <div className="p-4">
                <div className="grid place-items-center gap-2 rounded-lg border border-dashed p-6 text-center">
                  <CheckCircle2
                    aria-hidden="true"
                    className="size-5 text-muted-foreground"
                  />
                  <p className="text-muted-foreground text-sm">
                    {t("No volumes observed.")}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="border-b px-4 py-3">
                  <div className="relative w-full sm:max-w-64">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      aria-label={t("Search for a volume")}
                      className="w-full [&_input]:ps-9"
                      onChange={(event) => setVolumeQuery(event.target.value)}
                      placeholder={t("Volume name")}
                      type="search"
                      value={volumeQuery}
                    />
                  </div>
                </div>
                {visibleVolumes.length > 0 ? (
                  <Table
                    render={scrollableTableRegion(
                      t("Observed volumes in read-only mode"),
                    )}
                  >
                    <TableHeader>
                      <TableRow>
                        <TableHead className="ps-4">{t("Volume")}</TableHead>
                        <TableHead className="pe-4">{t("Lifecycle")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibleVolumes.map((volume) => (
                        <TableRow key={volume.externalId}>
                          <TableCell className="ps-4">
                            <code className="wrap-anywhere font-mono text-xs">
                              {volume.name}
                            </code>
                          </TableCell>
                          <TableCell className="pe-4">
                            <StatusBadge
                              label={t("Unmanaged")}
                              value="unmanaged"
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <div className="p-4">
                    <Empty>
                      <EmptyHeader>
                        <EmptyTitle>{t("No results")}</EmptyTitle>
                        <EmptyDescription>
                          {t("No volume matches this search.")}
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  </div>
                )}
              </>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}
