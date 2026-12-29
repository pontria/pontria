"use client";

import type { Diagnostic } from "@ha-manager/ssh-executor/transport";
import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Button } from "@ha-manager/ui/button";
import {
  Plus,
  RefreshCw,
  Server as ServerIcon,
  Trash2,
  TriangleAlert,
} from "@ha-manager/ui/icons";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@ha-manager/ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@ha-manager/ui/tooltip";
import { useRouter } from "next/navigation";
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
import { formatDateTime, formatNumber } from "../format";
import { ResourceHeader, ResourceList } from "../resource-list";
import { Section } from "../section";
import { StatusBadge, StatusDot, type StatusTone } from "../status-badge";
import { ServerUsage } from "./server-usage";

type Connection = {
  address: string;
  port: number;
  username: string;
  route: string;
  publicKey: string;
  hostFingerprint: string | null;
  verifiedAt: string | null;
  disabledAt: string | null;
  revokedAt: string | null;
  candidatePublicKey: string | null;
  candidateVerifiedAt: string | null;
};

type Server = {
  id: string;
  name: string;
  failureDomain: string | null;
  network: string | null;
  connection: Connection | null;
  observation: {
    checkedAt: string;
    expiresAt: string;
    outcome: Diagnostic;
  } | null;
  diagnostic: {
    state: string;
    kind: string;
    outcome: Diagnostic | null;
  } | null;
};
type Inventory = { items: Server[]; nextCursor: string | null };

const routes = [
  { value: "direct", label: "Direct" },
  { value: "private", label: "Private network" },
  { value: "bastion", label: "Via bastion" },
] as const;

async function request<T>(
  path: string,
  t: Translate,
  payload?: object,
  method: "GET" | "POST" | "DELETE" = payload === undefined ? "GET" : "POST",
): Promise<T> {
  const response = await fetch(
    `/api/v1/servers${path}`,
    payload === undefined
      ? { method, cache: "no-store" }
      : {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
  );
  if (!response.ok) {
    const error: { message?: string } = await response.json().catch(() => ({}));
    throw new Error(
      error.message ?? t("The panel could not process the request."),
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

function serverStates(server: Server, t: Translate) {
  const ssh = server.connection;
  const stale =
    Boolean(server.observation?.expiresAt) &&
    Date.parse(server.observation?.expiresAt ?? "") < Date.now();
  const observed = server.observation?.outcome;
  const facts = observed?.facts;
  let sshStatus: { value: string; label: string; variant: StatusTone };
  if (!ssh) {
    sshStatus = {
      value: "unknown",
      label: t("Not configured"),
      variant: "outline",
    };
  } else if (ssh.disabledAt) {
    sshStatus = {
      value: "unknown",
      label: t("Disabled"),
      variant: "secondary",
    };
  } else if (stale) {
    sshStatus = {
      value: "stale",
      label: t("Stale observation"),
      variant: "warning",
    };
  } else if (observed?.ssh === "connected") {
    sshStatus = { value: "ready", label: t("Connected"), variant: "success" };
  } else if (observed?.ssh === "failed") {
    sshStatus = {
      value: "failed",
      label: t("Refused or unreachable"),
      variant: "error",
    };
  } else {
    sshStatus = { value: "unknown", label: t("Unknown"), variant: "outline" };
  }
  let sftpStatus: { value: string; label: string; variant: StatusTone };
  if (!ssh || stale || ssh.disabledAt) {
    sftpStatus = { value: "unknown", label: t("Unknown"), variant: "outline" };
  } else if (observed?.sftp === "verified") {
    sftpStatus = {
      value: "verified",
      label: t("Transfer verified"),
      variant: "success",
    };
  } else if (observed?.sftp === "failed") {
    sftpStatus = { value: "failed", label: t("Failed"), variant: "error" };
  } else {
    sftpStatus = { value: "unknown", label: t("Unknown"), variant: "outline" };
  }
  let dockerStatus: { value: string; label: string; variant: StatusTone };
  if (!ssh || stale || !facts) {
    dockerStatus = {
      value: "unknown",
      label: t("Unknown"),
      variant: "outline",
    };
  } else if (facts.docker === "available") {
    dockerStatus = {
      value: "ready",
      label: facts.dockerVersion ?? t("Available"),
      variant: "success",
    };
  } else if (facts.docker === "missing") {
    dockerStatus = { value: "failed", label: t("Missing"), variant: "error" };
  } else if (facts.docker === "inaccessible") {
    dockerStatus = {
      value: "failed",
      label: t("Inaccessible"),
      variant: "error",
    };
  } else {
    dockerStatus = {
      value: "unknown",
      label: t("Unknown"),
      variant: "outline",
    };
  }
  return { ssh, stale, observed, facts, sshStatus, sftpStatus, dockerStatus };
}

export function ServerInventory({
  editable,
  diagnosable,
  resourceId,
}: {
  resourceId?: string;
  editable: boolean;
  diagnosable: boolean;
}) {
  const t = useTranslations();
  const [inventory, setInventory] = useState<Inventory>();
  const router = useRouter();
  const [cursor, setCursor] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [configuringId, setConfiguringId] = useState<string>();
  const [detail, setDetail] = useState<Server>();
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      if (resourceId) {
        setDetail(
          await request<Server>(`/${encodeURIComponent(resourceId)}`, t),
        );
      }
      if (!resourceId || configuringId) {
        setInventory(
          await request<Inventory>(cursor ? `?cursor=${cursor}` : "", t),
        );
      }
      setError("");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Inventory unavailable."),
      );
    }
  }, [cursor, resourceId, configuringId, t]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [refresh]);
  const servers = inventory?.items ?? [];
  const configuring = configuringId === detail?.id ? detail : undefined;

  const addButton = editable ? (
    <Button
      aria-expanded={showForm}
      onClick={() => setShowForm((value) => !value)}
    >
      {!showForm && <Plus aria-hidden="true" />}
      {showForm ? t("Close form") : t("Add server")}
    </Button>
  ) : null;

  return (
    <div className="grid gap-4">
      {resourceId && (
        <ResourceHeader
          href="/app/servers"
          label={t("Servers")}
          name={detail?.name}
          unavailable={Boolean(error) && !detail}
        />
      )}
      {detail && !detail.connection && editable && !configuring && (
        <div>
          <Button onClick={() => setConfiguringId(detail.id)}>
            {t("Configure SSH connection")}
          </Button>
        </div>
      )}
      {detail && !detail.connection && !editable && (
        <p className="text-muted-foreground text-sm">
          {t("The SSH connection still needs to be configured.")}
        </p>
      )}
      {showForm && (
        <NewServer
          servers={servers}
          onCreated={(created) => {
            setShowForm(false);
            setCursor("");
            router.push(`/app/servers/${encodeURIComponent(created.id)}`);
          }}
        />
      )}
      {configuring && (
        <NewServer
          key={configuring.id}
          legacy={configuring}
          servers={servers}
          onCancel={() => setConfiguringId(undefined)}
          onCreated={() => {
            setConfiguringId(undefined);
            setCursor("");
            void refresh();
          }}
        />
      )}
      {error && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Inventory unavailable")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{error}</p>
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
      {!resourceId && !inventory && !error && (
        <p role="status" className="text-muted-foreground text-sm">
          {t("Loading servers…")}
        </p>
      )}
      {!resourceId && inventory && (
        <ResourceList
          href="/app/servers"
          icon={ServerIcon}
          label={t("servers")}
          empty={t("No servers")}
          pageOnly={Boolean(cursor || inventory.nextCursor)}
          toolbar={addButton}
          items={servers.map((server) => {
            const { ssh, sshStatus } = serverStates(server, t);
            return {
              id: server.id,
              name: server.name,
              description: ssh ? ssh.address : t("Connection to configure"),
              status: (
                <StatusBadge
                  label={sshStatus.label}
                  value={sshStatus.value}
                  variant={sshStatus.variant}
                />
              ),
            };
          })}
        />
      )}
      {!resourceId && (cursor || inventory?.nextCursor) && (
        <div className="flex flex-wrap gap-2">
          {cursor && (
            <Button onClick={() => setCursor("")} variant="outline">
              {t("First page")}
            </Button>
          )}
          {inventory?.nextCursor && (
            <Button
              onClick={() => setCursor(inventory.nextCursor ?? "")}
              variant="outline"
            >
              {t("Next page")}
            </Button>
          )}
        </div>
      )}
      {detail?.connection && (
        <ServerDetails
          diagnosable={diagnosable}
          editable={editable}
          refresh={refresh}
          server={detail}
        />
      )}
    </div>
  );
}

function NewServer({
  servers,
  legacy,
  onCreated,
  onCancel,
}: {
  servers: Server[];
  legacy?: Server;
  onCreated: (server: Server) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations();
  const routeOptions = routes.map(({ value, label }) => ({
    value,
    label: t(label),
  }));
  const routeId = useId();
  const bastionControlId = useId();
  const [route, setRoute] =
    useState<(typeof routes)[number]["value"]>("direct");
  const [bastionId, setBastionId] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [port, setPort] = useState("22");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const duplicate = servers.find(
    (server) =>
      server.id !== legacy?.id &&
      server.connection &&
      server.connection.address.toLowerCase() ===
        address.trim().toLowerCase() &&
      server.connection.port === Number(port),
  );
  const bastions = servers
    .filter(
      ({ connection }) =>
        connection?.verifiedAt &&
        !connection.disabledAt &&
        connection.route !== "bastion",
    )
    .map(({ id, name }) => ({ value: id, label: name }));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setPending(true);
    const form = new FormData(event.currentTarget);
    try {
      const created = await request<Server>(
        legacy ? `/${legacy.id}/ssh-connection` : "",
        t,
        {
          name: form.get("name"),
          address: form.get("address"),
          port: Number(form.get("port")),
          username: form.get("username"),
          failureDomain: form.get("failureDomain"),
          route,
          bastionId: route === "bastion" ? bastionId : null,
        },
      );
      onCreated(created);
    } catch (failure) {
      setMessage(
        failure instanceof Error
          ? failure.message
          : t("Could not add the server."),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Section
      title={
        legacy
          ? t("Configure SSH for {name}", { name: legacy.name })
          : t("Add server")
      }
    >
      <form className="grid gap-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            hint={t("Name displayed in the inventory and lists.")}
            name="name"
            label={t("Server name")}
            {...(legacy ? { defaultValue: legacy.name, readOnly: true } : {})}
          />
          <Field
            hint={t(
              "IP address or hostname, without http:// or https://. The allowed network is inferred automatically.",
            )}
            name="address"
            label={t("SSH address")}
            placeholder={t("host.example.org")}
            value={address}
            onChange={(event) => setAddress(event.currentTarget.value)}
          />
          <Field
            hint={t("SSH service port. The usual value is 22.")}
            name="port"
            label={t("SSH port")}
            type="number"
            value={port}
            onChange={(event) => setPort(event.currentTarget.value)}
          />
          <Field
            hint={t("Dedicated account used by the panel to connect.")}
            name="username"
            label={t("Dedicated SSH account")}
          />
          <FormField
            hint={t("Network path used by the panel to reach the host.")}
            htmlFor={routeId}
            label={t("SSH path")}
            required
          >
            <Select
              value={route}
              items={routeOptions}
              onValueChange={(value) => {
                if (value) setRoute(value);
              }}
            >
              <SelectTrigger id={routeId}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {routeOptions.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </FormField>
          {route === "bastion" && (
            <FormField
              description={
                !bastions.length
                  ? t("First confirm a bastion host key in this space.")
                  : undefined
              }
              hint={t("Already verified bastion used to reach this server.")}
              htmlFor={bastionControlId}
              label={t("Verified bastion")}
              required
            >
              <Select
                value={bastionId}
                items={bastions}
                onValueChange={setBastionId}
              >
                <SelectTrigger
                  disabled={!bastions.length}
                  id={bastionControlId}
                >
                  <SelectValue placeholder={t("Select a bastion")} />
                </SelectTrigger>
                <SelectPopup>
                  {bastions.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </FormField>
          )}
        </div>
        <details className="rounded-lg border border-border/70 bg-muted/20 px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
            {t("Advanced options (high availability)")}
          </summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field
              hint={t(
                "Logical failure domain, for example eu-west-a. Optional for a standalone server; required with distinct values for nodes in an HA cluster.",
              )}
              label={t("Failure domain (optional)")}
              name="failureDomain"
              required={false}
            />
          </div>
        </details>
        {duplicate && (
          <Alert variant="warning">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("Server already present")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <p>
                {t(
                  "{name} already uses {address}:{port}. You can continue, especially for a test, but avoid duplicates in normal use.",
                  {
                    name: duplicate.name,
                    address: duplicate.connection?.address ?? "",
                    port: duplicate.connection?.port ?? "",
                  },
                )}
              </p>
            </AlertDescription>
          </Alert>
        )}
        {message && (
          <p role="alert" className="text-destructive text-sm">
            {message}
          </p>
        )}
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button type="submit" loading={pending}>
            {legacy ? t("Save connection") : t("Create server")}
          </Button>
          {onCancel && (
            <Button variant="outline" onClick={onCancel}>
              {t("Cancel")}
            </Button>
          )}
        </div>
      </form>
    </Section>
  );
}

const diagnosticMessages: Record<string, string> = {
  E_SSH_AUTH: "The server refuses the connection key.",
  E_SSH_BASTION_AUTH: "The bastion refuses the connection.",
  E_SSH_HOST_KEY_CHANGED:
    "The received key does not match the verified fingerprint.",
  E_SSH_HOST_KEY_UNKNOWN: "The fingerprint must be confirmed.",
  E_SSH_UNREACHABLE: "The SSH server is unreachable.",
  E_SSH_PERMISSION: "The SSH account cannot run the diagnostic.",
  E_SSH_ROUTE: "The SSH path is unavailable or outside the allowed network.",
  E_REMOTE_UNKNOWN:
    "The diagnostic was interrupted or its result is incomplete.",
  E_SFTP: "The verification transfer failed.",
  E_SSH_KEY_REVOKED: "The key was refused.",
  E_SSH_AUTH_STILL_VALID: "The old key is still accepted by the server.",
};

function CompactValues({
  values,
  empty,
  mono = true,
}: {
  values: string[];
  empty: string;
  mono?: boolean;
}) {
  if (values.length === 0) {
    return <span className="font-normal text-muted-foreground">{empty}</span>;
  }
  return (
    <span className="flex flex-wrap gap-1.5">
      {values.map((value) => (
        <code
          className={`max-w-full break-all rounded-md border bg-muted/40 px-1.5 py-0.5 leading-4 ${
            mono ? "font-mono text-[11px]" : "font-sans text-xs"
          }`}
          key={value}
        >
          {value}
        </code>
      ))}
    </span>
  );
}

function Fact({
  label,
  children,
  mono = false,
  copy,
}: {
  label: string;
  children?: ReactNode;
  mono?: boolean;
  copy?: string;
}) {
  const t = useTranslations();
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd
        className={
          copy
            ? "min-w-0"
            : mono
              ? "break-all font-mono text-foreground/90 text-xs"
              : "wrap-anywhere font-medium text-sm"
        }
      >
        {copy ? (
          <CopyableCode
            label={t("Copy {label}", { label: label.toLowerCase() })}
            value={copy}
          />
        ) : (
          children
        )}
      </dd>
    </div>
  );
}

function ServerDetails({
  server,
  refresh,
  editable,
  diagnosable,
}: {
  server: Server;
  refresh: () => Promise<void>;
  editable: boolean;
  diagnosable: boolean;
}) {
  const t = useTranslations();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [prerequisites, setPrerequisites] = useState<string[] | null>(null);
  const router = useRouter();
  const states = serverStates(server, t);
  const ssh = states.ssh;
  const busy =
    pending || ["queued", "running"].includes(server.diagnostic?.state ?? "");

  if (!ssh) return null;

  async function preflight() {
    setMessage("");
    try {
      const result = await request<{ prerequisites: string[] }>(
        `/${server.id}/preflight`,
        t,
      );
      setPrerequisites(result.prerequisites);
    } catch (failure) {
      setMessage(
        failure instanceof Error
          ? failure.message
          : t("Preflight is unavailable."),
      );
    }
  }

  async function perform(path: string, payload: object = {}) {
    setPending(true);
    setMessage("");
    try {
      await request(`/${server.id}/${path}`, t, payload);
      setShowVerify(false);
      setConfirmDisable(false);
      await refresh();
    } catch (failure) {
      setMessage(
        failure instanceof Error ? failure.message : t("This action failed."),
      );
    } finally {
      setPending(false);
    }
  }

  async function deleteServer() {
    setPending(true);
    setMessage("");
    setDeleteError("");
    try {
      await request(`/${server.id}`, t, undefined, "DELETE");
      router.push("/app/servers");
      router.refresh();
    } catch (failure) {
      setDeleteError(
        failure instanceof Error
          ? failure.message
          : t("Could not delete the server."),
      );
      setPending(false);
    }
  }

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void perform("verify-host-key", {
      hostKey: form.get("hostKey"),
      fingerprint: form.get("fingerprint"),
    });
  }

  const reachable = !states.stale && states.observed?.ssh === "connected";

  return (
    <div className="grid gap-4">
      <Section
        actions={
          <>
            {server.observation && (
              <Button
                onClick={() => void preflight()}
                size="sm"
                variant="outline"
              >
                {t("View prerequisites")}
              </Button>
            )}
            {diagnosable && ssh.verifiedAt && !ssh.disabledAt && (
              <Button
                disabled={busy}
                onClick={() => void perform("test-connection")}
                size="sm"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={busy ? "animate-spin" : undefined}
                />
                {t("Test connection")}
              </Button>
            )}
          </>
        }
        status={
          <StatusDot
            label={states.sshStatus.label}
            value={states.sshStatus.value}
            variant={states.sshStatus.variant}
          />
        }
        title={t("SSH connection")}
      >
        <div className="grid gap-5 text-sm">
          <div className="flex flex-wrap items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
              <ServerIcon aria-hidden="true" className="size-5" />
            </span>
            <div className="grid min-w-0 gap-0.5">
              <p className="font-semibold text-base text-foreground">
                {server.name}
              </p>
              <p className="text-muted-foreground text-sm">
                {ssh.address}:{ssh.port}
                {server.failureDomain ? ` · ${server.failureDomain}` : ""}
              </p>
            </div>
          </div>
          <dl className="grid gap-4 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <Fact label={t("SSH status")}>
              <StatusDot
                label={states.sshStatus.label}
                value={states.sshStatus.value}
                variant={states.sshStatus.variant}
              />
            </Fact>
            <Fact label={t("SFTP transfer")}>
              <StatusDot
                label={states.sftpStatus.label}
                value={states.sftpStatus.value}
                variant={states.sftpStatus.variant}
              />
            </Fact>
            <Fact label={t("Docker")}>
              <StatusDot
                label={states.dockerStatus.label}
                value={states.dockerStatus.value}
                variant={states.dockerStatus.variant}
              />
            </Fact>
            <Fact label={t("Last verification")}>
              <span className="font-normal text-muted-foreground text-xs">
                {server.observation
                  ? formatDateTime(server.observation.checkedAt)
                  : t("Never")}
              </span>
            </Fact>
          </dl>
          {server.diagnostic?.outcome?.code && (
            <p className="text-muted-foreground text-sm">
              {t(
                diagnosticMessages[server.diagnostic.outcome.code] ??
                  "Incomplete diagnostic.",
              )}
            </p>
          )}
          {busy && (
            <p role="status" className="text-muted-foreground text-sm">
              {!ssh.verifiedAt
                ? t("Connecting and verifying…")
                : t("Running diagnostic…")}
            </p>
          )}
          {server.diagnostic?.outcome?.bootstrap &&
            server.diagnostic.outcome.bootstrap !== "ready" &&
            server.diagnostic.outcome.bootstrap !== "installed" && (
              <Alert variant="warning">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>
                  {t("Automatic prerequisite installation")}
                </AlertTitle>
                <AlertDescription className="text-foreground/80">
                  {server.diagnostic.outcome.bootstrap === "root_required"
                    ? t(
                        "The SSH account must be root or have passwordless sudo to install Docker and Compose automatically.",
                      )
                    : server.diagnostic.outcome.bootstrap === "unsupported"
                      ? t(
                          "Distribution not supported for automatic installation. Install Docker Engine and Compose manually.",
                        )
                      : server.diagnostic.outcome.bootstrapDetail
                        ? t(
                            "Automatic installation of Docker and Compose failed ({detail}). Check the server repositories and rerun verification.",
                            {
                              detail: server.diagnostic.outcome.bootstrapDetail,
                            },
                          )
                        : t(
                            "Automatic installation of Docker and Compose failed. Check the server repositories and rerun verification.",
                          )}
                </AlertDescription>
              </Alert>
            )}
          {server.diagnostic?.outcome?.bootstrap === "installed" && (
            <Alert variant="success">
              <AlertTitle>{t("Docker and Compose installed")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                {t(
                  "The prerequisites were installed on the server. Rerun a diagnostic if the versions are not yet visible.",
                )}
              </AlertDescription>
            </Alert>
          )}
          {message && (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Action failed")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{message}</p>
              </AlertDescription>
            </Alert>
          )}
          {prerequisites && (
            <Alert variant={prerequisites.length ? "warning" : "success"}>
              {prerequisites.length > 0 && <TriangleAlert aria-hidden="true" />}
              <AlertTitle>{t("Docker prerequisites")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                {prerequisites.length ? (
                  <ul className="list-inside list-disc">
                    {prerequisites.map((entry) => (
                      <li key={entry}>{entry}</li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    {t(
                      "SSH, SFTP, Docker, and Compose prerequisites are all verified.",
                    )}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}
          {!ssh.verifiedAt && (
            <p className="text-muted-foreground text-xs">
              {t(
                "Configure and verify the host key to enable diagnostic actions.",
              )}
            </p>
          )}
        </div>
      </Section>

      <Section title={t("Server")}>
        {states.facts ? (
          <div className="grid gap-5 text-sm">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
                <ServerIcon aria-hidden="true" className="size-5" />
              </span>
              <div className="grid gap-0.5">
                <p className="font-medium text-sm">{server.name}</p>
                <p className="text-muted-foreground text-sm">
                  {reachable
                    ? t(
                        "The server is reachable, validated, and ready to host resources.",
                      )
                    : t(
                        "System information was collected during the last diagnostic.",
                      )}
                </p>
              </div>
            </div>
            <dl className="grid gap-4 border-t pt-4 sm:grid-cols-2 lg:grid-cols-3">
              <Fact label={t("Operating system")}>{states.facts.os}</Fact>
              <Fact label={t("Architecture")}>{states.facts.architecture}</Fact>
              <Fact label={t("Processors")}>
                {states.facts.cpuCount
                  ? formatNumber(states.facts.cpuCount)
                  : "–"}{" "}
                CPU
              </Fact>
              <Fact label={t("Memory")}>
                {states.facts.memoryMiB
                  ? formatNumber(states.facts.memoryMiB)
                  : "–"}{" "}
                {t("MiB")}
              </Fact>
              <Fact label={t("Free disk")}>
                {states.facts.availableDiskMiB
                  ? formatNumber(states.facts.availableDiskMiB)
                  : "–"}{" "}
                {t("MiB")}
              </Fact>
              <Fact label={t("Docker")}>
                {states.facts.dockerVersion ??
                  (states.facts.docker === "missing"
                    ? t("Missing")
                    : states.facts.docker === "inaccessible"
                      ? t("Inaccessible")
                      : t("Unknown"))}
              </Fact>
              <Fact label={t("Compose")}>
                {states.facts.composeVersion ?? t("Unavailable")}
              </Fact>
              <Fact label={t("Network")}>
                {states.facts.networkReported ? (
                  <CompactValues
                    empty={t("Empty")}
                    values={states.facts.addresses}
                  />
                ) : (
                  <span className="font-normal text-muted-foreground">
                    {t("Unknown")}
                  </span>
                )}
              </Fact>
              <Fact label={t("Listening ports")}>
                {states.facts.portsReported ? (
                  <CompactValues
                    empty={t("None")}
                    mono={false}
                    values={states.facts.listeningPorts.map(String)}
                  />
                ) : (
                  <span className="font-normal text-muted-foreground">
                    {t("Unknown")}
                  </span>
                )}
              </Fact>
              {states.facts.externalContainers.length > 0 && (
                <Fact label={t("Observed containers")}>
                  <CompactValues
                    empty={t("None")}
                    values={states.facts.externalContainers}
                  />
                </Fact>
              )}
            </dl>
            {states.facts.docker === "missing" && (
              <p className="text-muted-foreground text-sm">
                {t(
                  "Install Docker Engine and Compose on the server before deploying a service.",
                )}
              </p>
            )}
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">
            {t(
              "No system observation available. Run a diagnostic to collect the OS, hardware, and Docker.",
            )}
          </p>
        )}
      </Section>

      <ServerUsage
        enabled={Boolean(diagnosable && ssh.verifiedAt && !ssh.disabledAt)}
        serverId={server.id}
      />

      <Section
        actions={
          <>
            {editable && !ssh.disabledAt && !ssh.verifiedAt && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      disabled={busy}
                      onClick={() => void perform("connect")}
                      size="sm"
                    >
                      <RefreshCw
                        aria-hidden="true"
                        className={busy ? "animate-spin" : undefined}
                      />
                      {t("Verify and connect")}
                    </Button>
                  }
                />
                <TooltipPopup className="max-w-xs leading-relaxed" side="top">
                  {t(
                    "Connect with the public key, approve the host fingerprint on the first successful exchange, and install Docker and Compose if needed (root or sudo required).",
                  )}
                </TooltipPopup>
              </Tooltip>
            )}
            {editable && !ssh.disabledAt && ssh.verifiedAt && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      aria-expanded={showVerify}
                      onClick={() => setShowVerify((state) => !state)}
                      size="sm"
                      variant="outline"
                    >
                      {t("Verify a new fingerprint")}
                    </Button>
                  }
                />
                <TooltipPopup className="max-w-xs leading-relaxed" side="top">
                  {t(
                    "Replace the approved fingerprint after a reinstall or host change.",
                  )}
                </TooltipPopup>
              </Tooltip>
            )}
            {editable &&
              ssh.verifiedAt &&
              !ssh.disabledAt &&
              states.facts &&
              (states.facts.docker !== "available" ||
                !states.facts.composeVersion) && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        disabled={busy}
                        onClick={() => void perform("connect")}
                        size="sm"
                        variant="outline"
                      >
                        <RefreshCw
                          aria-hidden="true"
                          className={busy ? "animate-spin" : undefined}
                        />
                        {t("Install Docker and Compose")}
                      </Button>
                    }
                  />
                  <TooltipPopup className="max-w-xs leading-relaxed" side="top">
                    {t(
                      "Install or repair Docker Engine and Compose on the server if the SSH account is root or has passwordless sudo.",
                    )}
                  </TooltipPopup>
                </Tooltip>
              )}
            {editable &&
              ssh.verifiedAt &&
              !ssh.disabledAt &&
              !ssh.candidatePublicKey && (
                <Button
                  disabled={busy}
                  onClick={() => void perform("rotate-key")}
                  size="sm"
                  variant="outline"
                >
                  {t("Rotate SSH key")}
                </Button>
              )}
            {editable && ssh.candidatePublicKey && !ssh.candidateVerifiedAt && (
              <Button
                disabled={busy}
                onClick={() => void perform("rotate-key/verify")}
                size="sm"
                variant="outline"
              >
                {t("Test new key")}
              </Button>
            )}
            {editable && ssh.candidateVerifiedAt && (
              <Button
                disabled={busy}
                onClick={() => void perform("rotate-key/complete")}
                size="sm"
                variant="outline"
              >
                {t("Verify old key removal")}
              </Button>
            )}
            {editable &&
              !ssh.disabledAt &&
              !ssh.candidatePublicKey &&
              !confirmDisable && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        disabled={busy}
                        onClick={() => setConfirmDisable(true)}
                        size="sm"
                        variant="destructive-outline"
                      >
                        {t("Disable access")}
                      </Button>
                    }
                  />
                  <TooltipPopup className="max-w-xs leading-relaxed" side="top">
                    {t(
                      "Suspend diagnostics and start the controlled removal of the panel SSH key on the host.",
                    )}
                  </TooltipPopup>
                </Tooltip>
              )}
            {editable && ssh.disabledAt && !ssh.revokedAt && ssh.verifiedAt && (
              <Button
                disabled={busy}
                onClick={() => void perform("disable-access/verify")}
                size="sm"
                variant="outline"
              >
                {t("Confirm removal on the server")}
              </Button>
            )}
            {editable && ssh.disabledAt && ssh.revokedAt && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      disabled={busy}
                      onClick={() => void perform("regenerate-key")}
                      size="sm"
                    >
                      <RefreshCw
                        aria-hidden="true"
                        className={busy ? "animate-spin" : undefined}
                      />
                      {t("Regenerate access key")}
                    </Button>
                  }
                />
                <TooltipPopup className="max-w-xs leading-relaxed" side="top">
                  {t(
                    "Generate a new SSH key to reconnect the panel to this server. The new public key must be installed in authorized_keys.",
                  )}
                </TooltipPopup>
              </Tooltip>
            )}
          </>
        }
        title={t("Security and keys")}
      >
        <div className="grid gap-4 text-sm">
          <p className="text-muted-foreground text-sm text-pretty">
            {t(
              "Copy the panel public key into authorized_keys of the SSH account, then click Verify and connect: the panel approves the host fingerprint on the first successful exchange and installs Docker and Compose if needed. Disabling access suspends diagnostics and starts the controlled removal of the panel SSH key.",
            )}
          </p>
          <dl className="grid gap-4 sm:grid-cols-2">
            {ssh.hostFingerprint ? (
              <Fact
                copy={ssh.hostFingerprint}
                label={t("Host key fingerprint")}
              />
            ) : (
              <Fact label={t("Host key fingerprint")}>
                {t("To verify out of band")}
              </Fact>
            )}
            {editable && !ssh.revokedAt && (
              <Fact copy={ssh.publicKey} label={t("Panel public key")} />
            )}
          </dl>
          {editable && !ssh.verifiedAt && (
            <Alert role="note">
              <AlertDescription className="text-foreground/80">
                <p>
                  {t("Install this key in")} <code>authorized_keys</code>{" "}
                  {t("of the dedicated account, then click")}{" "}
                  <strong>{t("Verify and connect")}</strong>
                  {t(
                    ": the panel approves the host fingerprint on the first successful SSH exchange and checks it on every subsequent connection.",
                  )}
                </p>
              </AlertDescription>
            </Alert>
          )}
          {editable && !ssh.verifiedAt && !ssh.disabledAt && (
            <details className="rounded-lg border border-border/70 bg-muted/20 px-4 py-3">
              <summary className="cursor-pointer font-medium text-muted-foreground text-sm hover:text-foreground">
                {t("Manual fingerprint verification (advanced)")}
              </summary>
              <div className="mt-3 grid gap-3">
                <p className="text-muted-foreground text-xs">
                  {t(
                    "To pin the fingerprint out of band before any connection, get the host public key and its fingerprint from a trusted console.",
                  )}
                </p>
                <div>
                  <Button
                    aria-expanded={showVerify}
                    onClick={() => setShowVerify((state) => !state)}
                    size="sm"
                    variant="outline"
                  >
                    {showVerify
                      ? t("Close input")
                      : t("Enter an out-of-band verified fingerprint")}
                  </Button>
                </div>
              </div>
            </details>
          )}
          {ssh.candidatePublicKey && editable && (
            <Fact
              copy={ssh.candidatePublicKey}
              label={t("New public key to install")}
            />
          )}
          {ssh.candidateVerifiedAt && editable && (
            <Alert role="note" variant="info">
              <AlertDescription className="text-foreground/80">
                {t(
                  "The new key works. Remove the old one from the server before completing the rotation.",
                )}
              </AlertDescription>
            </Alert>
          )}
          {ssh.disabledAt && (
            <Alert role="note" variant="warning">
              <TriangleAlert aria-hidden="true" />
              <AlertDescription className="text-foreground/80">
                {ssh.revokedAt
                  ? t(
                      "Key removal confirmed on the server and secret deleted from the vault. Regenerate an access key to reconnect the panel.",
                    )
                  : t(
                      "Server-side removal pending. Remove the key from the dedicated account, then verify its rejection.",
                    )}
              </AlertDescription>
            </Alert>
          )}
          {confirmDisable && (
            <Alert variant="warning">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Disable SSH access")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>
                  {t(
                    "Upcoming diagnostics will be suspended. The key must then be removed from the SSH account on the server.",
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={busy}
                    onClick={() => void perform("disable-access")}
                    variant="destructive"
                  >
                    {t("Confirm disabling")}
                  </Button>
                  <Button
                    onClick={() => setConfirmDisable(false)}
                    variant="outline"
                  >
                    {t("Cancel")}
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}
          {showVerify && (
            <form
              className="grid gap-4 rounded-lg border border-border/70 bg-background/50 p-4"
              onSubmit={verify}
            >
              <Field
                hint={t("Ed25519 public key read from the server.")}
                label={t("Ed25519 host public key")}
                name="hostKey"
              />
              <Field
                hint={t("Fingerprint obtained from a trusted console.")}
                label={t("Out-of-band fingerprint")}
                name="fingerprint"
                placeholder={t("SHA256:…")}
              />
              <div className="flex flex-wrap gap-2">
                <Button loading={pending} type="submit">
                  {t("Save fingerprint")}
                </Button>
                <Button onClick={() => setShowVerify(false)} variant="outline">
                  {t("Cancel")}
                </Button>
              </div>
            </form>
          )}
        </div>
      </Section>

      {editable && (
        <Section title={t("Deletion")}>
          <div className="grid gap-4 text-sm">
            <p className="text-muted-foreground">
              {t(
                "Removing this server from the inventory deletes its private key from the vault. Remember to remove the public key from the authorized_keys file on the host. A server that still hosts managed resources cannot be deleted.",
              )}
            </p>
            {deleteError && (
              <Alert variant="error">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Unable to delete")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>{deleteError}</p>
                </AlertDescription>
              </Alert>
            )}
            {confirmDelete ? (
              <Alert variant="error">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>
                  {t("Delete {name}", { name: server.name })}
                </AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {t(
                      "This action permanently removes the server, its observations, and its diagnostics from the inventory. Remote resources are not deleted.",
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={busy}
                      onClick={() => void deleteServer()}
                      variant="destructive-outline"
                    >
                      <Trash2 aria-hidden="true" />
                      {t("Confirm deletion")}
                    </Button>
                    <Button
                      onClick={() => {
                        setConfirmDelete(false);
                        setDeleteError("");
                      }}
                      variant="outline"
                    >
                      {t("Cancel")}
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            ) : (
              <div>
                <Button
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                  size="sm"
                  variant="destructive-outline"
                >
                  <Trash2 aria-hidden="true" />
                  {t("Delete server")}
                </Button>
              </div>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}
