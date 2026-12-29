"use client";

import type {
  accessView,
  exposureGuide,
  exposureView,
  operation,
} from "@ha-manager/contracts";
import { Button } from "@ha-manager/ui/button";
import { Globe } from "@ha-manager/ui/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { z } from "zod";
import { useTranslations } from "../../../lib/i18n/client";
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
import { formatDateTime } from "../format";
import { ResourceHeader, ResourceList } from "../resource-list";
import { Section } from "../section";
import { StatusBadge } from "../status-badge";

type Exposure = z.infer<typeof exposureView>;
type Guide = z.infer<typeof exposureGuide>;
type Access = z.infer<typeof accessView>;
type Operation = z.infer<typeof operation>;
type ExposureKind = "tcp_lb" | "dns_lb" | "vip";

const kindLabels: Record<string, string> = {
  private: "Private",
  direct: "Direct",
  tcp_lb: "Existing TCP load balancer",
  dns_lb: "Cloudflare LB",
  vip: "Floating IP",
};
const statusLabels: Record<string, string> = {
  draft: "Draft",
  configured: "Configured, unverified",
  verified: "Verified",
  degraded: "Degraded",
  retired: "Retired",
};
const healthLabels: Record<string, string> = {
  healthy: "Available",
  unhealthy: "Unavailable",
  stale: "Stale check",
  unknown: "Needs checking",
};
const defaultHealth = {
  kind: "http-functional" as const,
  path: "/ready",
  intervalSeconds: 10,
};

function kindLabel(kind: string, t: Translate) {
  const label = kindLabels[kind];
  return label ? t(label) : kind;
}

function statusLabel(value: string, t: Translate) {
  const label = statusLabels[value];
  return label ? t(label) : value;
}

function healthLabel(value: string, t: Translate) {
  const label = healthLabels[value];
  return label ? t(label) : value;
}

async function request<T>(
  path: string,
  init: { method?: string; body?: object } | undefined,
  t: Translate,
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
    throw new Error(result?.message ?? t("This action is unavailable."));
  return result as T;
}

function exposureDescription(kind: ExposureKind, t: Translate) {
  switch (kind) {
    case "tcp_lb":
      return t(
        "You declare the entry address of a load balancer you administer. Once configured, it sends new connections to an available proxy if another one goes down.",
      );
    case "dns_lb":
      return t(
        "You declare the hostname of a Cloudflare LB. Once configured, it sends new connections to an available proxy if another one goes down.",
      );
    case "vip":
      return t(
        "You declare a floating IP. Your network or hosting provider must allow it to move from one proxy to another.",
      );
  }
}

function hostnameFields(kind: ExposureKind, t: Translate) {
  switch (kind) {
    case "tcp_lb":
      return {
        label: t("Address used by applications"),
        hint: t(
          "Example: pg-prod.db.dev.test. Applications do not use a proxy's address. Proxies are configured behind the load balancer.",
        ),
        description: t(
          "Enter the DNS name or entry IP of the load balancer. A single address is enough, even with several proxies behind it.",
        ),
        placeholder: "pg-prod.db.dev.test",
      };
    case "dns_lb":
      return {
        label: t("Address used by applications"),
        hint: t(
          "Example: db.example.com. This is the hostname of the Cloudflare LB. Applications do not use a proxy's address.",
        ),
        description: t(
          "Enter the hostname of the Cloudflare LB. A single address is enough, even with several proxies behind it.",
        ),
        placeholder: "db.example.com",
      };
    case "vip":
      return {
        label: t("Floating IP address (optional)"),
        hint: t(
          "Example: 10.20.0.50. Leave empty if you are only documenting the mechanism.",
        ),
        description: t(
          "The same IP must be able to move from the first proxy to the second if the first goes down.",
        ),
        placeholder: "10.20.0.50",
      };
  }
}

function ExposureTypeExplanations() {
  const t = useTranslations();
  return (
    <ul className="grid gap-1.5">
      <li>
        <strong>{t("Existing TCP load balancer")}</strong>
        {t(
          " : you configure the load balancer and the list of proxies. Then, if a proxy goes down, the load balancer sends new connections to an available proxy. The application keeps the same address.",
        )}
      </li>
      <li>
        <strong>{t("Cloudflare LB")}</strong>
        {t(
          " : you configure the Cloudflare load balancer and the list of proxies. Then, if a proxy goes down, the LB sends new connections to an available proxy. The application keeps the same address.",
        )}
      </li>
      <li>
        <strong>{t("Floating IP")}</strong>
        {t(
          " : your applications use an IP that can move from one proxy to another if your network allows it. The failover mechanism is configured outside Pontria.",
        )}
      </li>
    </ul>
  );
}

function exposureTypeHint(t: Translate) {
  return (
    <div className="grid w-[min(22rem,calc(100vw-2.5rem))] gap-1.5">
      <p className="font-medium">{t("Which type should you choose?")}</p>
      <p>
        {t(
          "Pontria records the address. The load balancer, Cloudflare LB, or floating IP is configured on your side.",
        )}
      </p>
      <ExposureTypeExplanations />
    </div>
  );
}

function ProxyDestinations({ endpoints }: { endpoints: Access["endpoints"] }) {
  const t = useTranslations();
  if (endpoints.length === 0)
    return (
      <p className="text-muted-foreground text-sm">
        {t("No proxy available for this access point.")}
      </p>
    );
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {endpoints.map((endpoint) => (
        <li
          key={`${endpoint.name}-${endpoint.host}-${endpoint.port}`}
          className="grid min-w-0 gap-2 rounded-lg border p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="wrap-anywhere font-medium">{endpoint.name}</span>
            <StatusBadge
              value={endpoint.health}
              label={healthLabel(endpoint.health, t)}
            />
          </div>
          <CopyableCode
            label={t("Copy the address of {name}", { name: endpoint.name })}
            value={socketAddress(endpoint.host, endpoint.port)}
          />
          {(endpoint.healthPort || endpoint.failureDomain) && (
            <p className="wrap-anywhere text-muted-foreground text-xs">
              {[
                endpoint.healthPort &&
                  t("HTTP probe · {port}/ready", {
                    port: endpoint.healthPort,
                  }),
                endpoint.failureDomain,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function ExposureForm({
  accessPoints,
  pending,
  onSubmit,
  onClose,
}: {
  accessPoints: Access[];
  pending: boolean;
  onSubmit: (body: object) => void;
  onClose: () => void;
}) {
  const t = useTranslations();
  const candidates = accessPoints;
  const [accessPointId, setAccessPointId] = useState(candidates[0]?.id ?? "");
  const [kind, setKind] = useState<ExposureKind>("tcp_lb");
  const [tlsMode, setTlsMode] = useState<"passthrough" | "terminate">(
    "passthrough",
  );
  const [hostname, setHostname] = useState("");
  const [port, setPort] = useState("25432");
  const selected = candidates.find((point) => point.id === accessPointId);
  const proxyPort = selected?.endpoints[0]?.port;
  const healthPort = selected?.endpoints[0]?.healthPort;
  const healthHost = selected?.endpoints[0]?.host;
  const fields = hostnameFields(kind, t);
  const previewHost =
    hostname.trim() || (kind === "vip" ? t("Floating IP") : fields.placeholder);
  const previewAddress = port
    ? socketAddress(previewHost, Number(port) || 0)
    : previewHost;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const submittedHost = String(data.get("hostname") ?? "").trim();
    const health =
      kind === "tcp_lb" || kind === "dns_lb"
        ? {
            kind: "http-functional" as const,
            path: String(data.get("healthPath") || defaultHealth.path),
            intervalSeconds: Number(
              data.get("intervalSeconds") || defaultHealth.intervalSeconds,
            ),
          }
        : defaultHealth;
    const base = {
      accessPointId,
      kind,
      hostname: submittedHost || null,
      port: Number(data.get("port")),
      tlsMode,
      health,
    };
    const body =
      kind === "vip"
        ? { ...base, notes: String(data.get("notes") ?? "") }
        : base;
    if (kind === "vip" && !submittedHost) body.hostname = null;
    onSubmit(body);
  }
  return (
    <Section title={t("Declare external access")}>
      <form
        className="grid gap-5"
        onSubmit={submit}
        ref={focusConnectivityForm}
        tabIndex={-1}
      >
        <p className="max-w-prose text-muted-foreground text-sm">
          {t(
            "Pontria records the address your applications will use. The load balancer, Cloudflare LB, or floating IP is configured on your side.",
          )}
        </p>
        <ConnectivityFormGroup title={t("Destination")}>
          <Choice
            label={t("Proxy access point")}
            hint={t(
              "The exposure forwards connections to the proxies of this access point. For read and write, choose the one in Write mode, for example pg-prod-rw.",
            )}
            value={accessPointId}
            items={candidates.map((point) => ({
              value: point.id,
              label: `${point.spec.name} · ${point.clusterName}`,
            }))}
            onChange={setAccessPointId}
          />
          <Choice
            label={t("Exposure type")}
            hint={exposureTypeHint(t)}
            description={exposureDescription(kind, t)}
            value={kind}
            items={[
              { value: "tcp_lb", label: t("Existing TCP load balancer") },
              { value: "dns_lb", label: t("Cloudflare LB") },
              { value: "vip", label: t("Floating IP") },
            ]}
            onChange={(value) => setKind(value as ExposureKind)}
          />
        </ConnectivityFormGroup>
        <ConnectivityFormGroup title={t("Address and encryption")}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              name="hostname"
              label={fields.label}
              hint={fields.hint}
              description={fields.description}
              pattern="[a-zA-Z0-9][a-zA-Z0-9.\-]*[a-zA-Z0-9]"
              placeholder={fields.placeholder}
              required={kind !== "vip"}
              value={hostname}
              onChange={(event) => setHostname(event.target.value)}
            />
            <Field
              name="port"
              label={t("Exposed port")}
              type="number"
              min={1}
              max={65535}
              value={port}
              onChange={(event) => setPort(event.target.value)}
              hint={
                proxyPort
                  ? t(
                      "Port that applications connect to. The load balancer can listen here and forward to the proxies on {proxyPort}.",
                      { proxyPort },
                    )
                  : t("Port that applications connect to on this address.")
              }
              description={
                proxyPort
                  ? t(
                      "The proxies of this access point listen on port {proxyPort}.",
                      {
                        proxyPort,
                      },
                    )
                  : undefined
              }
            />
            <Choice
              label={t("TLS")}
              hint={t(
                "In passthrough mode, the load balancer forwards the TLS connection and the proxy presents its certificate. In termination mode, the load balancer presents its own certificate to clients.",
              )}
              description={
                tlsMode === "passthrough"
                  ? t(
                      "The certificate presented to applications is the proxy's.",
                    )
                  : t(
                      "The certificate presented to applications is the load balancer's.",
                    )
              }
              value={tlsMode}
              items={[
                { value: "passthrough", label: t("Passthrough (recommended)") },
                { value: "terminate", label: t("TLS termination") },
              ]}
              onChange={(value) =>
                setTlsMode(value as "passthrough" | "terminate")
              }
            />
          </div>
          {kind === "vip" && (
            <Field
              name="notes"
              label={t("Floating IP notes")}
              maxLength={500}
              required={false}
              placeholder={t("Private network or hosting provider service")}
              hint={t(
                "Explain how the address can move between servers, for example via ARP or the hosting provider's API.",
              )}
              description={t(
                "An approved client must verify the connection before the exposure is considered verified.",
              )}
            />
          )}
        </ConnectivityFormGroup>
        {(kind === "tcp_lb" || kind === "dns_lb") && (
          <ConnectivityFormGroup title={t("Load balancer health check")}>
            <p className="text-muted-foreground text-sm">
              {t(
                "These values are instructions to replicate on your load balancer. Pontria does not configure this check for you.",
              )}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                name="healthPath"
                label={t("Proxy health path")}
                defaultValue="/ready"
                hint={
                  healthHost && healthPort
                    ? t(
                        "Example: http://{host}:{port}/ready. A 200 response indicates that this proxy can accept connections.",
                        { host: healthHost, port: healthPort },
                      )
                    : t("HTTP route queried on each proxy's health port.")
                }
                description={t(
                  "The load balancer queries this route on each proxy listed below.",
                )}
              />
              <Field
                name="intervalSeconds"
                label={t("Health interval (s)")}
                type="number"
                min={5}
                max={300}
                defaultValue={10}
                hint={t(
                  "10 means a check every 10 seconds. Removing a failing proxy also depends on the number of failures required by your load balancer.",
                )}
              />
            </div>
          </ConnectivityFormGroup>
        )}
        <ConnectivityFormGroup title={t("Path and proxies to configure")}>
          <p className="wrap-anywhere text-sm">
            Application → <strong>{previewAddress}</strong>
            {kind === "tcp_lb" || kind === "dns_lb"
              ? t(" → an available proxy")
              : t(" → the proxy hosting the floating IP")}
            {selected ? ` → ${selected.spec.name}` : ""}
          </p>
          <ProxyDestinations endpoints={selected?.endpoints ?? []} />
        </ConnectivityFormGroup>
        <ConnectivityFormActions
          pending={pending}
          disabled={!accessPointId || candidates.length === 0}
          submitLabel={t("Create exposure")}
          onClose={onClose}
        />
      </form>
    </Section>
  );
}

function exposureAddress(exposure: Exposure) {
  return (
    exposure.endpoint ??
    (exposure.hostname && exposure.port
      ? socketAddress(exposure.hostname, exposure.port)
      : exposure.hostname)
  );
}

function ExposureDetail({
  exposure,
  guide,
  waitingOperation,
  editable,
  pending,
  onGuide,
  onVerify,
  onConfirmRemoval,
  onResume,
  onRetire,
}: {
  exposure: Exposure;
  guide: Guide | undefined;
  waitingOperation: Operation | undefined;
  editable: boolean;
  pending: boolean;
  onGuide: () => void;
  onVerify: () => void;
  onConfirmRemoval: () => void;
  onResume: () => void;
  onRetire: () => void;
}) {
  const t = useTranslations();
  const [confirmRetire, setConfirmRetire] = useState(false);
  const address = exposureAddress(exposure);
  const canModify =
    editable &&
    exposure.kind !== "private" &&
    exposure.kind !== "direct" &&
    exposure.status !== "retired";
  const unavailable = exposure.backends.some(
    (backend) => backend.health === "unhealthy" || backend.health === "stale",
  );
  return (
    <section
      aria-label={t("exposure-{id}", { id: exposure.id })}
      className="grid min-w-0 gap-4"
    >
      <ConnectivityWarnings messages={exposure.warnings} />
      <Section
        title={t("External access")}
        status={
          <StatusBadge
            value={exposure.status}
            label={statusLabel(exposure.status, t)}
          />
        }
        bodyClassName="grid gap-4"
      >
        <p className="wrap-anywhere text-sm">
          Application → <strong>{address ?? t("address not provided")}</strong>
          {exposure.kind === "tcp_lb" || exposure.kind === "dns_lb"
            ? t(" → an available proxy")
            : t(" → the proxy hosting the floating IP")}
          {` → ${exposure.accessPointName}`}
        </p>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Fact label={t("Access point")}>
            <Link
              className="underline underline-offset-4"
              href={`/app/access/${encodeURIComponent(exposure.accessPointId)}`}
            >
              {exposure.accessPointName}
            </Link>
            <p className="text-muted-foreground text-xs">
              {exposure.clusterName}
            </p>
          </Fact>
          <Fact label={t("Type")}>{kindLabel(exposure.kind, t)}</Fact>
          <Fact label={t("Last verification")}>
            {exposure.verifiedAt ? (
              <time dateTime={exposure.verifiedAt}>
                {formatDateTime(exposure.verifiedAt)}
              </time>
            ) : (
              t("Needs checking")
            )}
          </Fact>
          <Fact label={t("Address used by applications")}>
            {address ? (
              <CopyableCode
                label={t("Copy the address used by applications")}
                value={address}
              />
            ) : (
              t("Not provided")
            )}
          </Fact>
          {exposure.loadBalancer?.providerStatus && (
            <Fact label={t("Load balancer state")}>
              <StatusBadge value={exposure.loadBalancer.providerStatus} />
            </Fact>
          )}
          {exposure.tlsMode && (
            <Fact label={t("TLS")}>
              {exposure.tlsMode === "passthrough"
                ? t("Forwarded to proxy")
                : t("Terminated at load balancer")}
            </Fact>
          )}
        </dl>
      </Section>
      <Section
        title={t("Destination proxies")}
        bodyClassName="grid gap-3 text-sm"
      >
        <p className="text-muted-foreground">
          {t(
            "Configure these addresses behind the load balancer, Cloudflare LB, or floating IP. These are the proxies, never the data servers.",
          )}
        </p>
        {unavailable && (
          <p className="text-muted-foreground">
            {t(
              "A proxy marked Unavailable did not respond to the last check. Check the proxy, then the load balancer.",
            )}
          </p>
        )}
        {exposure.backends.length === 0 ? (
          <p className="text-muted-foreground">
            {t("No destination proxy available.")}
          </p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {exposure.backends.map((backend) => (
              <li
                key={backend.serverId}
                className="grid min-w-0 gap-2 rounded-lg border p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="wrap-anywhere font-medium">
                    {backend.serverName}
                  </span>
                  <StatusBadge
                    value={backend.health}
                    label={healthLabel(backend.health, t)}
                  />
                </div>
                <CopyableCode
                  label={t("Copy the address of {name}", {
                    name: backend.serverName,
                  })}
                  value={socketAddress(backend.host, backend.port)}
                />
                {(backend.healthPort || backend.failureDomain) && (
                  <p className="wrap-anywhere text-muted-foreground text-xs">
                    {[
                      backend.healthPort &&
                        t("HTTP probe · {port}/ready", {
                          port: backend.healthPort,
                        }),
                      backend.failureDomain,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section
        title={t("Verification and guide")}
        bodyClassName="grid gap-4 text-sm"
      >
        {waitingOperation && (
          <div className="grid gap-2 rounded-lg border p-3">
            <p>
              {t(
                "Pending operation: remove the old proxies from the load balancer, verify traffic to the new ones, confirm removal, then resume the operation.",
              )}
            </p>
            {editable && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={onConfirmRemoval}
                >
                  {t("Confirm backend removal")}
                </Button>
                <Button variant="outline" disabled={pending} onClick={onResume}>
                  {t("Resume operation")}
                </Button>
              </div>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {exposure.kind !== "private" && exposure.kind !== "direct" && (
            <Button
              variant="outline"
              aria-expanded={Boolean(guide)}
              disabled={pending}
              onClick={onGuide}
            >
              {guide ? t("Hide guide") : t("Show guide")}
            </Button>
          )}
          {canModify && (
            <>
              <Button variant="outline" disabled={pending} onClick={onVerify}>
                {t("Verify connection")}
              </Button>
              <Button
                variant="outline"
                aria-expanded={confirmRetire}
                disabled={pending}
                onClick={() => setConfirmRetire((value) => !value)}
              >
                {t("Retire exposure")}
              </Button>
            </>
          )}
        </div>
        {guide && (
          <div className="grid gap-2 rounded-lg border p-3">
            <h3 className="font-medium">{guide.title}</h3>
            <p>{t("Connection address")}</p>
            <CopyableCode
              label={t("Copy the guide address")}
              value={guide.endpoint}
            />
            <div>
              <p className="font-medium">{t("What to do on your side")}</p>
              <ol className="list-decimal pl-5">
                {guide.checklist.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ol>
            </div>
            <div>
              <p className="font-medium">{t("TLS")}</p>
              {guide.tls.instructions.map((item) => (
                <p key={item}>{item}</p>
              ))}
            </div>
            <div>
              <p className="font-medium">{t("Firewall and network")}</p>
              <ul className="list-disc pl-5">
                {guide.firewall.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            {guide.snippets.map((snippet) => (
              <div key={snippet.label} className="grid gap-1">
                <p className="font-medium">{snippet.label}</p>
                <CopyableCode
                  label={t("Copy · {label}", { label: snippet.label })}
                  value={snippet.text}
                />
              </div>
            ))}
          </div>
        )}
        {canModify && confirmRetire && (
          <div className="grid justify-items-start gap-2 rounded-lg border p-3">
            <p>
              {t(
                "Retirement archives the exposure in Pontria. The external configuration stays in service until it is removed at the provider.",
              )}
            </p>
            <Button variant="destructive" disabled={pending} onClick={onRetire}>
              {t("Confirm retirement")}
            </Button>
          </div>
        )}
      </Section>
    </section>
  );
}

export function Exposures({
  editable,
  resourceId,
}: {
  editable: boolean;
  resourceId?: string;
}) {
  const t = useTranslations();
  const router = useRouter();
  const autoGuideFor = useRef<string | null>(null);
  const [exposures, setExposures] = useState<Exposure[]>();
  const [accessPoints, setAccessPoints] = useState<Access[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [guides, setGuides] = useState<Record<string, Guide>>({});
  const [form, setForm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const [exposureList, accessList, operationList] = await Promise.all([
        request<{ items: Exposure[] }>("/exposures", undefined, t),
        request<{ items: Access[] }>("/access-points", undefined, t),
        request<{ items: Operation[] }>("/operations", undefined, t).catch(
          () => ({
            items: [] as Operation[],
          }),
        ),
      ]);
      setExposures(exposureList.items);
      setAccessPoints(accessList.items);
      setOperations(operationList.items);
      setLoadError("");
    } catch (failure) {
      setLoadError(
        failure instanceof Error
          ? failure.message
          : t("Exposures unavailable."),
      );
    }
  }, [t]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 8000);
    return () => clearInterval(timer);
  }, [refresh]);
  async function act(action: () => Promise<unknown>) {
    setPending(true);
    setError("");
    try {
      await action();
      await refresh();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : t("Action failed."),
      );
    } finally {
      setPending(false);
    }
  }
  async function create(body: object) {
    await act(async () => {
      const created = await request<Exposure>("/exposures", { body }, t);
      setForm(false);
      router.push(`/app/exposures/${encodeURIComponent(created.id)}`);
    });
  }
  const fetchGuide = useCallback(
    async (exposureId: string) => {
      const guide = await request<Guide>(
        `/exposures/${exposureId}/export-guide`,
        undefined,
        t,
      );
      setGuides((current) => ({ ...current, [exposureId]: guide }));
    },
    [t],
  );
  async function loadGuide(exposure: Exposure) {
    if (guides[exposure.id]) {
      setGuides((current) => {
        const next = { ...current };
        delete next[exposure.id];
        return next;
      });
      return;
    }
    await act(() => fetchGuide(exposure.id));
  }
  async function verify(exposure: Exposure) {
    await act(() =>
      request(`/exposures/${exposure.id}/verify`, { body: {} }, t),
    );
  }
  async function confirmRemoval(exposure: Exposure, operationId: string) {
    await act(() =>
      request(
        `/exposures/${exposure.id}/verify`,
        {
          body: { confirmBackendRemoval: true, operationId },
        },
        t,
      ),
    );
  }
  async function resume(operationId: string) {
    await act(() =>
      request(`/operations/${operationId}/resume`, { body: {} }, t),
    );
  }
  async function retire(exposure: Exposure) {
    await act(() =>
      request(
        `/exposures/${exposure.id}`,
        {
          method: "PATCH",
          body: { baseGeneration: exposure.generation, retired: true },
        },
        t,
      ),
    );
  }
  const candidates = accessPoints.filter(
    (point) =>
      point.lifecycle === "ready" &&
      (point.spec.kind === "haproxy" || point.spec.kind === "pgbouncer") &&
      point.endpoints.length > 0,
  );
  const actionable = (exposures ?? []).filter(
    (exposure) => exposure.kind !== "private" && exposure.kind !== "direct",
  );
  const listed = actionable.filter((exposure) => exposure.status !== "retired");
  const detail = resourceId
    ? actionable.find((item) => item.id === resourceId)
    : undefined;
  useEffect(() => {
    if (!detail) return;
    if (detail.kind === "private" || detail.kind === "direct") return;
    if (autoGuideFor.current === detail.id) return;
    autoGuideFor.current = detail.id;
    void fetchGuide(detail.id).catch((failure: unknown) => {
      setError(
        failure instanceof Error ? failure.message : t("Guide unavailable."),
      );
    });
  }, [detail, fetchGuide, t]);
  return (
    <div className="grid gap-4">
      {resourceId && (
        <ResourceHeader
          href="/app/exposures"
          label={t("Exposures")}
          name={detail?.accessPointName}
          unavailable={Boolean(exposures || loadError)}
        />
      )}
      {loadError && (
        <ConnectivityError message={loadError} onRetry={() => void refresh()} />
      )}
      {error && <ConnectivityError message={error} />}
      {!exposures && !loadError && (
        <ConnectivityLoading label={t("Loading exposures")} />
      )}
      {!resourceId && editable && exposures && candidates.length === 0 && (
        <p className="text-muted-foreground text-sm">
          {t("Enable a proxy in")}{" "}
          <Link className="underline underline-offset-4" href="/app/access">
            {t("Access points")}
          </Link>{" "}
          {t("to declare external access.")}
        </p>
      )}
      {form && (
        <ExposureForm
          accessPoints={candidates}
          pending={pending}
          onClose={() => setForm(false)}
          onSubmit={(body) => void create(body)}
        />
      )}
      {!resourceId && exposures && (
        <ResourceList
          href="/app/exposures"
          icon={Globe}
          label={t("exposures")}
          empty={t("No exposures")}
          toolbar={
            editable ? (
              <Button
                aria-expanded={form}
                disabled={candidates.length === 0}
                onClick={() => setForm((value) => !value)}
              >
                {t("Declare access")}
              </Button>
            ) : undefined
          }
          items={listed.map((exposure) => ({
            id: exposure.id,
            name: exposure.accessPointName,
            description: [
              kindLabel(exposure.kind, t),
              exposureAddress(exposure),
            ]
              .filter(Boolean)
              .join(" · "),
            status: (
              <StatusBadge
                value={exposure.status}
                label={statusLabel(exposure.status, t)}
              />
            ),
          }))}
        />
      )}
      {detail &&
        [detail].map((exposure) => {
          const waiting = operations.find(
            (operation) =>
              operation.state === "waiting_operator" &&
              operation.resourceKind === "accessPoint" &&
              operation.resourceId === exposure.accessPointId,
          );
          return (
            <ExposureDetail
              key={exposure.id}
              exposure={exposure}
              guide={guides[exposure.id]}
              waitingOperation={waiting}
              editable={editable}
              pending={pending}
              onGuide={() => void loadGuide(exposure)}
              onVerify={() => void verify(exposure)}
              onConfirmRemoval={() =>
                waiting && void confirmRemoval(exposure, waiting.id)
              }
              onResume={() => waiting && void resume(waiting.id)}
              onRetire={() => void retire(exposure)}
            />
          );
        })}
    </div>
  );
}
