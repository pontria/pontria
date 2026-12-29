"use client";

import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Badge } from "@ha-manager/ui/badge";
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
  CheckCircle2,
  Network as NetworkIcon,
  Plus,
  RefreshCw,
  Search,
  Server as ServerIcon,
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
  useState,
} from "react";
import { useTranslations } from "../../../lib/i18n/client";
import type { Translate } from "../../../lib/i18n/translate";
import { CopyableCode } from "../copy-button";
import { Field, FormField } from "../field";
import { formatDateTime as formatDateTimeValue } from "../format";
import { ResourceHeader } from "../resource-list";
import { scrollableTableRegion } from "../scrollable-table-region";
import { Section } from "../section";
import { StatusBadge, type StatusTone } from "../status-badge";

type Network = {
  id: string;
  name: string;
  type: string;
  cidr: string;
  allowedEndpoints: string[];
  serverCount: number;
  createdAt: string;
  updatedAt: string;
};

type DiagnosticServer = {
  id: string;
  name: string;
  failureDomain: string | null;
  ssh: string;
  checkedAt: string | null;
  expiresAt: string | null;
  addresses: string[];
  reservations: { protocol: string; address: string; port: number }[];
};

type Diagnostics = {
  network: Network;
  servers: DiagnosticServer[];
  failureDomains: Record<string, string[]>;
  pairwise: {
    from: string;
    to: string;
    path: string;
    latencyMs: number | null;
  }[];
  warnings: string[];
  latencyNote: string;
};

const types = [
  { value: "existing", label: "Existing network" },
  { value: "overlay", label: "Overlay network" },
] as const;

const typeHelp: Record<string, string> = {
  existing:
    "Existing network: SSH access subnet, LAN, or existing routed range.",
  overlay:
    "Internal mesh network (NetBird, WireGuard, Tailscale) for server-to-server communication.",
};

function typeLabel(type: string, t: Translate) {
  const label = types.find((entry) => entry.value === type)?.label;
  return label ? t(label) : type;
}

function typeDescription(type: string, t: Translate) {
  const description = typeHelp[type];
  return description ? t(description) : undefined;
}

function typeVariant(type: string) {
  return type === "overlay" ? "info" : "outline";
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

function formatDate(value: string) {
  return formatDateTimeValue(value, "—");
}

function sshState(ssh: string): {
  value: string;
  label: string;
  variant: StatusTone;
} {
  switch (ssh) {
    case "connected":
      return { value: "connected", label: "Connected", variant: "success" };
    case "stale":
      return {
        value: "stale",
        label: "Stale observation",
        variant: "warning",
      };
    case "unverified":
      return {
        value: "unverified",
        label: "Host key not verified",
        variant: "warning",
      };
    case "disabled":
      return {
        value: "disabled",
        label: "SSH access disabled",
        variant: "secondary",
      };
    case "failed":
      return { value: "failed", label: "Unreachable", variant: "error" };
    default:
      return { value: "unknown", label: "Unknown", variant: "outline" };
  }
}

async function request<T>(
  path: string,
  init: { method?: string; body?: object } | undefined,
  fallbackMessage: string,
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    cache: "no-store",
    ...(init?.method ? { method: init.method } : {}),
    ...(init?.body
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(init.body),
        }
      : {}),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error((body as { message?: string }).message ?? fallbackMessage);
  return body as T;
}

function NetworkForm({
  network,
  onDone,
  onCancel,
}: {
  network?: Network;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const t = useTranslations();
  const typeId = useId();
  const typeOptions = types.map((entry) => ({
    value: entry.value,
    label: t(entry.label),
  }));
  const [type, setType] = useState(network?.type ?? "existing");
  const [endpointsText, setEndpointsText] = useState(
    network?.allowedEndpoints.join(", ") ?? "",
  );
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const endpoints = endpointsText
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      if (network) {
        await request(
          `/networks/${network.id}`,
          {
            method: "PATCH",
            body: {
              name: String(form.get("name") ?? ""),
              type,
              allowedEndpoints: endpoints,
            },
          },
          t("The panel could not process the request."),
        );
      } else {
        await request(
          "/networks",
          {
            method: "POST",
            body: {
              name: String(form.get("name") ?? ""),
              type,
              cidr: String(form.get("cidr") ?? ""),
              allowedEndpoints: endpoints,
            },
          },
          t("The panel could not process the request."),
        );
      }
      onDone();
    } catch (failure) {
      setMessage(
        failure instanceof Error ? failure.message : t("Save failed."),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <form className="grid gap-4" onSubmit={submit}>
      {network && (
        <p className="text-muted-foreground text-sm">
          {t("CIDR range {cidr}, cannot be changed after creation.", {
            cidr: network.cidr,
          })}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          description={t("Name displayed in lists and forms.")}
          label={t("Network name")}
          name="name"
          placeholder="prod-private"
          required
          {...(network ? { defaultValue: network.name } : {})}
        />
        {!network && (
          <Field
            description={t(
              "Network address range in CIDR format (IPv4 or IPv6).",
            )}
            label={t("CIDR")}
            name="cidr"
            placeholder="10.42.0.0/24"
            required
          />
        )}
        <FormField
          description={typeDescription(type, t)}
          hint={t("Declarative type used to qualify the network.")}
          htmlFor={typeId}
          label={t("Network type")}
          required
        >
          <Select
            value={type}
            items={typeOptions}
            onValueChange={(value) => {
              if (value) setType(value);
            }}
          >
            <SelectTrigger id={typeId}>
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {typeOptions.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </FormField>
        <Field
          className="sm:col-span-2"
          description={
            endpoints.length
              ? endpoints.length === 1
                ? t("{count} access point declared.", {
                    count: endpoints.length,
                  })
                : t("{count} access points declared.", {
                    count: endpoints.length,
                  })
              : t(
                  "Allowed addresses and ports, separated by commas. No access point declared.",
                )
          }
          label={t("Allowed access points (comma-separated)")}
          name="endpoints"
          onChange={(event) => setEndpointsText(event.currentTarget.value)}
          placeholder="10.20.0.11:5432, 10.20.0.11:6432"
          required={false}
          value={endpointsText}
        />
      </div>
      {message && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Save failed")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{message}</p>
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button loading={pending} type="submit">
          {network ? t("Save") : t("Create network")}
        </Button>
        {onCancel && (
          <Button onClick={onCancel} variant="outline">
            {t("Cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}

function NetworkListSkeleton() {
  const t = useTranslations();
  return (
    <div
      aria-label={t("Loading networks")}
      className="grid gap-3"
      role="status"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-8 w-full rounded-lg sm:max-w-sm" />
        <Skeleton className="h-8 w-36 rounded-lg" />
      </div>
      <Card className="min-w-0 overflow-hidden">
        <div className="divide-y">
          {[0, 1, 2].map((row) => (
            <div className="flex items-center gap-3 p-4" key={row}>
              <Skeleton className="size-9 shrink-0 rounded-lg" />
              <div className="grid min-w-0 flex-1 gap-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-5 w-16 rounded-sm" />
            </div>
          ))}
        </div>
      </Card>
      <span className="sr-only">{t("Loading networks…")}</span>
    </div>
  );
}

function DetailSkeleton() {
  const t = useTranslations();
  return (
    <Card className="min-w-0 overflow-hidden" role="status">
      <CardHeader className="border-b">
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
      </CardHeader>
      <CardContent className="grid gap-5 p-4 md:p-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div className="grid gap-2" key={item}>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-8 w-full rounded-lg" />
            </div>
          ))}
        </div>
        <Skeleton className="h-20 w-full rounded-lg" />
      </CardContent>
      <span className="sr-only">{t("Loading network…")}</span>
    </Card>
  );
}

function NetworkList({
  networks,
  toolbar,
}: {
  networks: Network[];
  toolbar: ReactNode;
}) {
  const t = useTranslations();
  const [query, setQuery] = useState("");
  const search = normalize(query.trim());
  const visible = networks.filter((network) =>
    normalize(
      [
        network.name,
        network.cidr,
        typeLabel(network.type, t),
        ...network.allowedEndpoints,
      ].join(" "),
    ).includes(search),
  );
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-sm">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label={t("Search · networks")}
            className="w-full [&_input]:ps-9"
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search a network, a CIDR, an endpoint")}
            type="search"
            value={query}
          />
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
          {toolbar}
        </div>
      </div>
      <Card className="min-w-0 overflow-hidden">
        {visible.length > 0 ? (
          <Table render={scrollableTableRegion(t("Networks"))}>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-4">{t("Network")}</TableHead>
                <TableHead>{t("Type")}</TableHead>
                <TableHead>{t("CIDR")}</TableHead>
                <TableHead>{t("Servers")}</TableHead>
                <TableHead className="pe-4 text-right">
                  {t("Access points")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((network) => (
                <TableRow key={network.id}>
                  <TableCell className="ps-4">
                    <Link
                      className="flex min-w-0 items-center gap-3 py-1.5 outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
                      href={`/app/networks/${encodeURIComponent(network.id)}`}
                      prefetch={false}
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
                        <NetworkIcon aria-hidden="true" className="size-4" />
                      </span>
                      <span className="wrap-anywhere font-medium text-sm">
                        {network.name}
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Badge size="sm" variant={typeVariant(network.type)}>
                      {typeLabel(network.type, t)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <code className="wrap-anywhere font-mono text-xs">
                      {network.cidr}
                    </code>
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5 text-sm tabular-nums">
                      <ServerIcon
                        aria-hidden="true"
                        className="size-3.5 text-muted-foreground"
                      />
                      {network.serverCount}
                    </span>
                  </TableCell>
                  <TableCell className="pe-4 text-right text-muted-foreground text-xs tabular-nums">
                    {network.allowedEndpoints.length > 0
                      ? network.allowedEndpoints.length === 1
                        ? t("{count} declared", {
                            count: network.allowedEndpoints.length,
                          })
                        : t("{count} declared", {
                            count: network.allowedEndpoints.length,
                          })
                      : t("None")}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t("No results")}</EmptyTitle>
              <EmptyDescription>
                {t("Try another name, CIDR, or endpoint.")}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </Card>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function DiagnosticReport({
  network,
  diagnostics,
}: {
  network: Network;
  diagnostics: Diagnostics;
}) {
  const t = useTranslations();
  const names = new Map(
    diagnostics.servers.map((server) => [server.id, server.name]),
  );
  const domainEntries = Object.entries(diagnostics.failureDomains);
  const totalReservations = diagnostics.servers.reduce(
    (total, server) => total + server.reservations.length,
    0,
  );
  return (
    <div className="grid gap-4">
      {diagnostics.warnings.length > 0 ? (
        <Alert variant="warning">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>
            {diagnostics.warnings.length === 1
              ? t("{count} warning detected", {
                  count: diagnostics.warnings.length,
                })
              : t("{count} warnings detected", {
                  count: diagnostics.warnings.length,
                })}
          </AlertTitle>
          <AlertDescription className="text-foreground/80">
            <ul className="list-inside list-disc">
              {diagnostics.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : (
        <Alert variant="success">
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>{t("Network diagnostic passed")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            {t(
              "No overlap, incomplete SSH access, or shared failure domain was detected.",
            )}
          </AlertDescription>
        </Alert>
      )}
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label={t("Servers analyzed")}>
          <span className="font-medium text-sm tabular-nums">
            {diagnostics.servers.length}
          </span>
        </Fact>
        <Fact label={t("Failure domains")}>
          <span className="font-medium text-sm tabular-nums">
            {domainEntries.length}
          </span>
        </Fact>
        <Fact label={t("Reserved ports")}>
          <span className="font-medium text-sm tabular-nums">
            {totalReservations}
          </span>
        </Fact>
        <Fact label={t("Pairwise latency")}>
          <span className="text-muted-foreground text-xs">
            {t("Not measured by the worker")}
          </span>
        </Fact>
      </dl>
      {domainEntries.length > 0 && (
        <div className="grid gap-1.5">
          <h4 className="font-medium text-muted-foreground text-xs">
            {t("Breakdown by failure domain")}
          </h4>
          <ul className="flex flex-wrap gap-2">
            {domainEntries.map(([domain, members]) => (
              <li
                className="flex min-w-0 max-w-full flex-wrap items-center gap-2 rounded-lg border bg-muted/20 px-2.5 py-1.5 text-xs"
                key={domain}
              >
                <Badge
                  size="sm"
                  variant={domain === "unknown" ? "warning" : "outline"}
                >
                  {domain}
                </Badge>
                <span className="wrap-anywhere text-foreground/80">
                  {members.join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <section className="grid gap-2">
        <h4 className="font-medium text-sm">{t("Network servers")}</h4>
        {diagnostics.servers.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
            {t("No server attached to this network.")}
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border">
            <Table
              render={scrollableTableRegion(
                t("Servers in network {name}", { name: network.name }),
              )}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-3">{t("Server")}</TableHead>
                  <TableHead>{t("SSH status")}</TableHead>
                  <TableHead>{t("Domain")}</TableHead>
                  <TableHead>{t("Observed addresses")}</TableHead>
                  <TableHead className="pe-3">{t("Reserved ports")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {diagnostics.servers.map((server) => {
                  const state = sshState(server.ssh);
                  return (
                    <TableRow key={server.id}>
                      <TableCell className="ps-3">
                        <div className="grid gap-0.5">
                          <Link
                            className="wrap-anywhere font-medium text-sm underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            href={`/app/servers/${encodeURIComponent(server.id)}`}
                            prefetch={false}
                          >
                            {server.name}
                          </Link>
                          {server.checkedAt && (
                            <span className="text-muted-foreground text-xs">
                              {t("Checked {date}", {
                                date: formatDate(server.checkedAt),
                              })}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          label={state.label}
                          value={state.value}
                          variant={state.variant}
                        />
                      </TableCell>
                      <TableCell className="text-muted-foreground text-xs">
                        {server.failureDomain ?? t("Not defined")}
                      </TableCell>
                      <TableCell>
                        {server.addresses.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {server.addresses.map((address) => (
                              <code
                                className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]"
                                key={address}
                              >
                                {address}
                              </code>
                            ))}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">
                            {t("None")}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="pe-3">
                        {server.reservations.length > 0 ? (
                          <div className="grid gap-1">
                            {server.reservations.map((reservation) => (
                              <code
                                className="font-mono text-xs"
                                key={`${reservation.protocol}-${reservation.address}-${reservation.port}`}
                              >
                                {reservation.protocol} {reservation.address}:
                                {reservation.port}
                              </code>
                            ))}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">
                            {t("None")}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
      <section className="grid gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="font-medium text-sm">{t("Pairwise links")}</h4>
          <p className="text-muted-foreground text-xs">
            {diagnostics.latencyNote}
          </p>
        </div>
        {diagnostics.pairwise.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
            {t("No link to evaluate.")}
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border">
            <Table
              render={scrollableTableRegion(
                t("Pairwise links · {name}", { name: network.name }),
              )}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-3">{t("From")}</TableHead>
                  <TableHead>{t("To")}</TableHead>
                  <TableHead>{t("Path")}</TableHead>
                  <TableHead className="pe-3">{t("Latency")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {diagnostics.pairwise.map((entry) => (
                  <TableRow key={`${entry.from}-${entry.to}`}>
                    <TableCell className="ps-3 text-sm">
                      {names.get(entry.from) ?? entry.from}
                    </TableCell>
                    <TableCell className="text-sm">
                      {names.get(entry.to) ?? entry.to}
                    </TableCell>
                    <TableCell>
                      <Badge
                        size="sm"
                        variant={
                          entry.path === "shared-address"
                            ? "warning"
                            : "outline"
                        }
                      >
                        {entry.path === "shared-address"
                          ? t("Shared address")
                          : t("Routed network")}
                      </Badge>
                    </TableCell>
                    <TableCell className="pe-3 text-muted-foreground text-xs">
                      {entry.latencyMs === null
                        ? t("Not measured")
                        : `${entry.latencyMs} ms`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}

function NetworkDetail({
  network,
  editable,
  editing,
  onEdit,
  onCancelEdit,
  onDoneEdit,
  diagnostics,
  diagnosticPending,
  diagnosticError,
  onDiagnose,
}: {
  network: Network;
  editable: boolean;
  editing: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onDoneEdit: () => void;
  diagnostics: Diagnostics | undefined;
  diagnosticPending: boolean;
  diagnosticError: string | undefined;
  onDiagnose: () => void;
}) {
  const t = useTranslations();
  return (
    <Card
      aria-label={network.name}
      className="min-w-0 overflow-hidden"
      key={network.id}
    >
      <CardHeader className="border-b">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1">
            <CardTitle>{t("Network configuration")}</CardTitle>
            <p className="wrap-anywhere text-muted-foreground text-sm">
              {typeLabel(network.type, t)} · {network.cidr} ·{" "}
              {network.serverCount === 1
                ? t("{count} server", { count: network.serverCount })
                : t("{count} servers", { count: network.serverCount })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {editable && !editing && (
              <Button onClick={onEdit} size="sm" variant="outline">
                {t("Edit")}
              </Button>
            )}
            <Button
              disabled={diagnosticPending}
              loading={diagnosticPending}
              onClick={onDiagnose}
              size="sm"
              variant="outline"
            >
              {!diagnosticPending && (
                <RefreshCw aria-hidden="true" className="size-3.5" />
              )}
              {t("Diagnose")}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="grid gap-5 p-4 md:p-6">
        {editing ? (
          <div className="grid gap-3">
            <h3 className="font-medium text-sm">{t("Edit network")}</h3>
            <NetworkForm
              network={network}
              onCancel={onCancelEdit}
              onDone={onDoneEdit}
            />
          </div>
        ) : (
          <div className="grid gap-4">
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Fact label={t("Network type")}>
                <div className="grid gap-1.5">
                  <Badge
                    className="w-fit"
                    size="sm"
                    variant={typeVariant(network.type)}
                  >
                    {typeLabel(network.type, t)}
                  </Badge>
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    {typeDescription(network.type, t) ??
                      t("Declared network type.")}
                  </p>
                </div>
              </Fact>
              <Fact label={t("CIDR range")}>
                <CopyableCode label={t("Copy CIDR")} value={network.cidr} />
              </Fact>
              <Fact label={t("Attached servers")}>
                <span className="inline-flex items-center gap-1.5 font-medium text-sm tabular-nums">
                  <ServerIcon
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground"
                  />
                  {network.serverCount}
                </span>
              </Fact>
              <Fact label={t("Last updated")}>
                <span className="text-muted-foreground text-xs">
                  {formatDate(network.updatedAt)}
                </span>
              </Fact>
            </dl>
            <section className="grid gap-2 border-t pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium text-sm">
                  {t("Allowed access points")}
                </h3>
                <Badge size="sm" variant="outline">
                  {network.allowedEndpoints.length}
                </Badge>
              </div>
              {network.allowedEndpoints.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
                  {t("No allowed access point.")}
                </p>
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {network.allowedEndpoints.map((endpoint) => (
                    <li className="min-w-0" key={endpoint}>
                      <CopyableCode
                        label={t("Copy {endpoint}", { endpoint })}
                        value={endpoint}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
        <section
          aria-label={t("Network diagnostics for {name}", {
            name: network.name,
          })}
          className="grid gap-3 border-t pt-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium text-sm">{t("Diagnostics")}</h3>
            {diagnostics && (
              <StatusBadge
                label={
                  diagnostics.warnings.length > 0 ? t("Warnings") : t("Passed")
                }
                value={diagnostics.warnings.length > 0 ? "warning" : "healthy"}
                variant={
                  diagnostics.warnings.length > 0 ? "warning" : "success"
                }
              />
            )}
            {diagnostics && (
              <span className="text-muted-foreground text-xs">
                {diagnostics.servers.length === 1
                  ? t("{count} server", {
                      count: diagnostics.servers.length,
                    })
                  : t("{count} servers", {
                      count: diagnostics.servers.length,
                    })}{" "}
                ·{" "}
                {diagnostics.warnings.length === 1
                  ? t("{count} warning", {
                      count: diagnostics.warnings.length,
                    })
                  : t("{count} warnings", {
                      count: diagnostics.warnings.length,
                    })}
              </span>
            )}
          </div>
          {diagnosticPending ? (
            <div className="grid gap-2" role="status">
              <p className="text-muted-foreground text-sm">
                {t("Running diagnostic…")}
              </p>
              <Skeleton className="h-16 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          ) : diagnosticError ? (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Diagnostics unavailable")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{diagnosticError}</p>
              </AlertDescription>
            </Alert>
          ) : diagnostics ? (
            <DiagnosticReport diagnostics={diagnostics} network={network} />
          ) : (
            <p className="rounded-lg border border-dashed p-4 text-muted-foreground text-sm">
              {t(
                "Run a diagnostic to check observations, host keys, failure domains, and reserved ports.",
              )}
            </p>
          )}
        </section>
      </CardContent>
    </Card>
  );
}

export function Networks({
  editable,
  resourceId,
}: {
  editable: boolean;
  resourceId?: string;
}) {
  const t = useTranslations();
  const [loaded, setLoaded] = useState(false);
  const [networks, setNetworks] = useState<Network[]>([]);
  const [diagnostics, setDiagnostics] = useState<Record<string, Diagnostics>>(
    {},
  );
  const [diagnosticPending, setDiagnosticPending] = useState<string>();
  const [diagnosticErrors, setDiagnosticErrors] = useState<
    Record<string, string>
  >({});
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [message, setMessage] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setNetworks(
        await request<Network[]>(
          "/networks",
          undefined,
          t("The panel could not process the request."),
        ),
      );
      setMessage("");
    } catch (failure) {
      setMessage(
        failure instanceof Error ? failure.message : t("Networks unavailable."),
      );
    } finally {
      setLoaded(true);
      setRefreshing(false);
    }
  }, [t]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  async function diagnose(id: string) {
    setDiagnosticPending(id);
    setDiagnosticErrors((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    try {
      const result = await request<Diagnostics>(
        `/networks/${id}/diagnostics`,
        undefined,
        t("The panel could not process the request."),
      );
      setDiagnostics((previous) => ({ ...previous, [id]: result }));
    } catch (failure) {
      setDiagnosticErrors((previous) => ({
        ...previous,
        [id]:
          failure instanceof Error
            ? failure.message
            : t("Diagnostics unavailable."),
      }));
    } finally {
      setDiagnosticPending(undefined);
    }
  }
  const detail = resourceId
    ? networks.find((item) => item.id === resourceId)
    : undefined;
  const toolbar = (
    <>
      <Button
        disabled={refreshing}
        onClick={() => void refresh()}
        size="sm"
        variant="outline"
      >
        <RefreshCw
          aria-hidden="true"
          className={refreshing ? "animate-spin" : undefined}
        />
        {t("Refresh")}
      </Button>
      {editable && !resourceId && (
        <Button
          aria-expanded={showForm}
          onClick={() => setShowForm((value) => !value)}
        >
          {!showForm && <Plus aria-hidden="true" />}
          {showForm ? t("Close form") : t("Add network")}
        </Button>
      )}
    </>
  );
  return (
    <div className="grid min-w-0 gap-4">
      {resourceId && (
        <ResourceHeader
          {...(detail
            ? {
                description: `${typeLabel(detail.type, t)} · ${detail.cidr}`,
              }
            : {})}
          href="/app/networks"
          label={t("Networks")}
          name={detail?.name}
          unavailable={Boolean(!detail && (loaded || message))}
        />
      )}
      {resourceId && !loaded && !message && <DetailSkeleton />}
      {message && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>
            {resourceId ? t("Network unavailable") : t("Networks unavailable")}
          </AlertTitle>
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
      {resourceId && loaded && !detail && !message && (
        <Card>
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t("Network not found")}</EmptyTitle>
              <EmptyDescription>
                {t(
                  "This network no longer exists in this workspace or the address is incorrect.",
                )}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Card>
      )}
      {!resourceId && showForm && (
        <Section title={t("Add network")}>
          <NetworkForm
            onCancel={() => setShowForm(false)}
            onDone={() => {
              setShowForm(false);
              void refresh();
            }}
          />
        </Section>
      )}
      {!resourceId && !loaded && !message && <NetworkListSkeleton />}
      {!resourceId && loaded && networks.length === 0 && !message && (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {toolbar}
          </div>
          <Card>
            <Empty>
              <EmptyMedia variant="icon">
                <NetworkIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>{t("No network")}</EmptyTitle>
                <EmptyDescription>
                  {t(
                    "Create a network to describe an address range, its type, and allowed access points.",
                  )}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Card>
        </>
      )}
      {!resourceId && networks.length > 0 && (
        <NetworkList networks={networks} toolbar={toolbar} />
      )}
      {detail && (
        <NetworkDetail
          diagnosticError={diagnosticErrors[detail.id]}
          diagnosticPending={diagnosticPending === detail.id}
          diagnostics={diagnostics[detail.id]}
          editable={editable}
          editing={editing === detail.id}
          network={detail}
          onCancelEdit={() => setEditing(undefined)}
          onDiagnose={() => void diagnose(detail.id)}
          onDoneEdit={() => {
            setEditing(undefined);
            void refresh();
          }}
          onEdit={() => setEditing(detail.id)}
        />
      )}
    </div>
  );
}
