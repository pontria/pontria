"use client";

import type { DeploymentTemplate } from "@ha-manager/contracts";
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
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Server as ServerIcon,
  Trash2,
  TriangleAlert,
} from "@ha-manager/ui/icons";
import { Input } from "@ha-manager/ui/input";
import {
  Popover,
  PopoverDescription,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "@ha-manager/ui/popover";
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
import Image from "next/image";
import Link from "next/link";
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
import { CopyableCode, CopyButton } from "../copy-button";
import { Field, FormField } from "../field";
import {
  apiRequest,
  formatDate,
  formatDateTime,
  normalizeText,
  type Operation,
  OperationFact,
  OperationPanel,
  OperationsLoading,
  operationActionMetaFor,
  operationErrorLabels,
  requestKey,
} from "../operations-ui";
import { PasswordInput } from "../password-input";
import { PlanReviewPanel } from "../plan-review-panel";
import { ResourceHeader } from "../resource-list";
import { scrollableTableRegion } from "../scrollable-table-region";
import { Section } from "../section";
import { StatusBadge } from "../status-badge";

type Deployment = {
  id: string;
  name: string;
  kind: "stateless";
  serverId: string;
  serverName: string;
  generation: number;
  observedGeneration: number | null;
  status: string;
  health: string;
  desiredSpec: {
    kind: "stateless";
    name: string;
    serverId: string;
    image: string;
    containerPort: number;
    publishPort: number | null;
    bindIp: string;
    volume: { name: string; mountPath: string } | null;
    env?: { key: string; value: string }[];
    secrets?: { key: string; secretId: string }[];
    pullPolicy?: "never" | "missing";
    template?: { id: string; version: number } | null;
  };
  desiredSpecHash: string;
  configRevision: number;
  observed: Record<string, unknown> | null;
  instances: string[];
  volumes?: {
    id: string;
    serverId: string;
    serverName: string;
    name: string;
    mountPath: string;
    dataPath: string;
    lifecycle: string;
  }[];
  createdAt: string;
  updatedAt: string;
};

type VolumePurge = {
  id: string;
  deploymentId: string;
  status: string;
  reason: string | null;
  volumes: {
    serverId: string;
    serverName: string;
    name: string;
    lifecycle: string;
  }[];
  requestedBy: string;
  result: Record<string, unknown> | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const volumeLifecycleMessages: Record<string, string> = {
  retain: "Retained",
  deleted: "Deleted",
};

function volumeLifecycleLabel(value: string, t: Translate) {
  const label = volumeLifecycleMessages[value];
  return label ? t(label) : value;
}

const volumePurgeStatusMessages: Record<string, string> = {
  queued: "Purge queued",
  running: "Purge in progress",
  succeeded: "Volumes purged",
  failed: "Purge failed",
};

function volumePurgeStatusLabel(value: string, t: Translate) {
  const label = volumePurgeStatusMessages[value];
  return label ? t(label) : value;
}

type ServerConnection = {
  address: string;
  port: number;
  username: string;
  route?: string;
  bastionId?: string | null;
};

type Server = {
  id: string;
  name: string;
  connection?: ServerConnection | null;
};

function urlHost(address: string) {
  return address.includes(":") && !address.startsWith("[")
    ? `[${address}]`
    : address;
}

function accessPathOf(path: string | undefined) {
  return path?.startsWith("/") ? path : "/";
}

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
  blockingDetails?: { code: string; message: string }[];
  requiredConfirmation: string;
};

const statusMessages: Record<string, string> = {
  draft: "Draft",
  provisioning: "Provisioning",
  ready: "Ready",
  degraded: "Degraded",
  unreachable: "Unreachable",
  failed: "Failed",
  deleting: "Removing",
  deleted: "Retired",
};

function statusLabel(value: string, t: Translate) {
  const label = statusMessages[value];
  return label ? t(label) : value;
}

const healthMessages: Record<string, string> = {
  healthy: "Healthy",
  degraded: "Degraded",
  unhealthy: "Unhealthy",
  unknown: "Unknown",
};

function healthLabel(value: string, t: Translate) {
  const label = healthMessages[value];
  return label ? t(label) : value;
}

const templateCategoryLabels: Record<DeploymentTemplate["category"], string> = {
  observability: "Observability",
  "database-admin": "Database administration",
  notifications: "Notifications",
  backup: "Backups",
};

function templateCategoryLabel(
  category: DeploymentTemplate["category"],
  t: Translate,
) {
  return t(templateCategoryLabels[category]);
}

const templateCategoryVariants: Record<
  DeploymentTemplate["category"],
  "info" | "success" | "warning" | "default"
> = {
  observability: "info",
  "database-admin": "success",
  notifications: "warning",
  backup: "default",
};

const templateIconSources: Record<string, string> = {
  "uptime-kuma": "/template-icons/uptime-kuma.svg",
  adminer: "/template-icons/adminer.svg",
  pgadmin4: "/template-icons/pgadmin4.png",
  pgweb: "/template-icons/pgweb.png",
  gotify: "/template-icons/gotify.png",
  databasus: "/template-icons/databasus.svg",
};

const pullPolicyMessages: Record<string, string> = {
  never: "Never (image preloaded on the host)",
  missing: "If missing (Docker Compose pulls the image)",
};

function pullPolicyLabel(value: string, t: Translate) {
  const label = pullPolicyMessages[value];
  return label ? t(label) : value;
}

function generateSecretValue() {
  const alphabet =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_";
  const bytes = new Uint8Array(24);
  if (globalThis.crypto?.getRandomValues)
    globalThis.crypto.getRandomValues(bytes);
  else {
    for (let index = 0; index < bytes.length; index += 1)
      bytes[index] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function operationKindLabel(operation: Operation, t: Translate) {
  if (operation.kind === "service.apply") return t("Deployment");
  if (operation.kind === "service.remove") return t("Removal");
  const actions = operation.steps.map((step) => step.actionKind);
  if (actions.includes("drainService") || actions.includes("releasePort"))
    return t("Removal");
  if (actions.includes("applyService")) return t("Deployment");
  return t("Operation");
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
  async function apply() {
    const result = await apiRequest<{ operationId: string }>(
      `/plans/${plan.planId}/apply`,
      {
        method: "POST",
        headers: {
          "Idempotency-Key": requestKey(),
          "If-Match": `"${plan.baseGeneration}"`,
        },
        body: {
          specHash: plan.specHash,
          baseGeneration: plan.baseGeneration,
          approval: { confirmed: true as const },
        },
      },
    );
    onApplied(result.operationId);
  }
  const blockers = plan.blockingChecks.flatMap((check) => {
    const details =
      plan.blockingDetails?.filter((detail) => detail.code === check) ?? [];
    return details.length > 0
      ? details.map((detail) => detail.message)
      : [t(operationErrorLabels[check] ?? check)];
  });
  const withTargets = plan.steps.some((step) =>
    ["applyService", "drainService"].includes(step.actionKind),
  )
    ? [...plan.topologyDiff.added, ...plan.topologyDiff.removedAfterDrain]
    : [];
  return (
    <PlanReviewPanel
      blockedHint={t(
        "Confirmation is disabled while blocking prerequisites exist. Closing returns to the deployments list.",
      )}
      blockers={[...new Set(blockers)]}
      cancelLabel={t("Close")}
      confirmationHint={t(
        "Applying will execute the phases above on the target deployment.",
      )}
      confirmationLabel={t(
        "I confirm applying this plan to the target resource.",
      )}
      onApply={apply}
      onCancel={onCancel}
      phases={plan.steps.map((step) => ({
        key: step.id,
        ...operationActionMetaFor(step.actionKind, t),
        safety: step.safetyClass,
        targets: withTargets,
      }))}
      plan={plan}
      risks={plan.risks}
      title={t("Plan review")}
    />
  );
}

function DeploymentForm({
  servers,
  deployment,
  onPlan,
  onCancel,
}: {
  servers: Server[];
  deployment?: Deployment;
  onPlan: (plan: Plan) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const bindId = useId();
  const serverId = useId();
  const [bindIp, setBindIp] = useState<"127.0.0.1" | "0.0.0.0">(
    deployment?.desiredSpec.bindIp === "0.0.0.0" ? "0.0.0.0" : "127.0.0.1",
  );
  const [targetServer, setTargetServer] = useState<string | null>(
    deployment?.serverId ?? null,
  );
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const verified = servers.map((server) => ({
    value: server.id,
    label: server.name,
  }));
  const editing = Boolean(deployment);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setPending(true);
    const form = new FormData(event.currentTarget);
    const publish = String(form.get("publishPort") ?? "").trim();
    const volumeName = String(form.get("volumeName") ?? "").trim();
    try {
      const resourceId = deployment?.id ?? requestKey();
      const plan = await apiRequest<Plan>("/plans", {
        method: "POST",
        headers: { "Idempotency-Key": requestKey() },
        body: {
          kind: "service.apply",
          resourceId,
          baseGeneration: deployment?.generation ?? 1,
          desired: {
            kind: "stateless",
            name: String(form.get("name") ?? ""),
            serverId: targetServer,
            image: String(form.get("image") ?? ""),
            containerPort: Number(form.get("containerPort")),
            publishPort: publish ? Number(publish) : null,
            bindIp,
            volume: volumeName
              ? {
                  name: volumeName,
                  mountPath: String(form.get("mountPath") ?? "/data"),
                }
              : null,
            env: deployment?.desiredSpec.env ?? [],
            secrets: deployment?.desiredSpec.secrets ?? [],
            pullPolicy: deployment?.desiredSpec.pullPolicy ?? "never",
            template: deployment?.desiredSpec.template ?? null,
          },
        },
      });
      onPlan(plan);
    } catch (failure) {
      setMessage(
        failure instanceof Error
          ? failure.message
          : editing
            ? t("Unable to build edit plan.")
            : t("Unable to create plan."),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Section
      actions={
        <Button onClick={onCancel} size="sm" variant="outline">
          {t("Cancel")}
        </Button>
      }
      title={
        editing
          ? t("Edit deployment {name}", {
              name: deployment?.name ?? "",
            }).trim()
          : t("New stateless deployment")
      }
    >
      <form className="grid gap-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            description={t(
              "Unique service name in this workspace (lowercase, digits and hyphens).",
            )}
            defaultValue={deployment?.desiredSpec.name}
            hint={t("Unique service name in this workspace.")}
            label={t("Deployment name")}
            name="name"
            placeholder="web-lab"
          />
          <FormField
            description={t("Verified host on which the container will run.")}
            hint={t("Verified host on which the container will run.")}
            htmlFor={serverId}
            label={t("Target server")}
            required
          >
            <Select
              items={verified}
              onValueChange={setTargetServer}
              value={targetServer}
            >
              <SelectTrigger id={serverId}>
                <SelectValue placeholder={t("Select a server")} />
              </SelectTrigger>
              <SelectPopup>
                {verified.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </FormField>
          <Field
            className="sm:col-span-2"
            description={t(
              "Pinned or tagged Docker image reference available on the host.",
            )}
            defaultValue={
              deployment?.desiredSpec.image ?? "ha-manager-lab-stateless:1"
            }
            hint={t("Image available in the lab catalog.")}
            label={t("Image (catalog)")}
            name="image"
          />
          <Field
            description={t(
              "TCP port listened on by the process inside the container.",
            )}
            defaultValue={deployment?.desiredSpec.containerPort ?? 8080}
            hint={t("Port listened on by the process inside the container.")}
            label={t("Internal port")}
            name="containerPort"
            type="number"
          />
          <Field
            description={t(
              "Port exposed on the host. Leave empty not to publish.",
            )}
            defaultValue={deployment?.desiredSpec.publishPort ?? ""}
            hint={t("Port exposed on the host. Leave empty not to publish.")}
            label={t("Published port (optional)")}
            name="publishPort"
            placeholder="18080"
            required={false}
            type="number"
          />
          <FormField
            description={
              bindIp === "127.0.0.1"
                ? t(
                    "The tool stays on the host; its details provide an SSH tunnel command to open it from your workstation.",
                  )
                : t(
                    "The port is published on all server interfaces; protect access with a firewall, VPN or TLS reverse proxy.",
                  )
            }
            hint={t("How to access the tool interface.")}
            htmlFor={bindId}
            label={t("Tool access")}
            required
          >
            <Select
              items={[
                {
                  value: "127.0.0.1",
                  label: t("SSH tunnel (loopback)"),
                },
                {
                  value: "0.0.0.0",
                  label: t("Network (all interfaces)"),
                },
              ]}
              onValueChange={(value) => {
                if (value === "127.0.0.1" || value === "0.0.0.0")
                  setBindIp(value);
              }}
              value={bindIp}
            >
              <SelectTrigger id={bindId}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="127.0.0.1">
                  {t("SSH tunnel (loopback)")}
                </SelectItem>
                <SelectItem value="0.0.0.0">
                  {t("Network (all interfaces)")}
                </SelectItem>
              </SelectPopup>
            </Select>
          </FormField>
          <Field
            description={t(
              "Docker volume retained between redeployments (optional).",
            )}
            defaultValue={deployment?.desiredSpec.volume?.name ?? ""}
            hint={t("Docker volume retained between redeployments.")}
            label={t("Retained volume (optional)")}
            name="volumeName"
            placeholder="data"
            required={false}
          />
          <Field
            description={t(
              "Path where the volume is mounted in the container.",
            )}
            defaultValue={deployment?.desiredSpec.volume?.mountPath ?? "/data"}
            hint={t("Path where the volume is mounted in the container.")}
            label={t("Mount point")}
            name="mountPath"
          />
        </div>
        <p className="text-muted-foreground text-sm">
          {t(
            "No changes are applied before reviewing and confirming the plan. Named volumes are retained on removal.",
          )}
        </p>
        {message && (
          <Alert variant="error">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("Preview failed")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <p>{message}</p>
            </AlertDescription>
          </Alert>
        )}
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button
            disabled={!targetServer || pending}
            loading={pending}
            type="submit"
          >
            {t("Preview plan")}
          </Button>
          <Button onClick={onCancel} variant="outline">
            {t("Cancel")}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function TemplateGallery({
  templates,
  onSelect,
  onClose,
}: {
  templates: DeploymentTemplate[];
  onSelect: (template: DeploymentTemplate) => void;
  onClose: () => void;
}) {
  const t = useTranslations();
  const searchId = useId();
  const [query, setQuery] = useState("");
  const search = normalizeText(query.trim());
  const visible = templates.filter((template) =>
    normalizeText(
      [
        template.name,
        template.description,
        templateCategoryLabel(template.category, t),
      ].join(" "),
    ).includes(search),
  );
  return (
    <Section
      actions={
        <Button onClick={onClose} size="sm" variant="outline">
          {t("Close catalog")}
        </Button>
      }
      title={t("Tool catalog")}
    >
      <div className="grid gap-4">
        <div className="relative w-full sm:max-w-md">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <label className="sr-only" htmlFor={searchId}>
            {t("Search the tool catalog")}
          </label>
          <Input
            className="w-full [&_input]:ps-9"
            id={searchId}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search a tool, a purpose")}
            type="search"
            value={query}
          />
        </div>
        {visible.length > 0 ? (
          <ul className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visible.map((template) => (
              <li className="min-w-0" key={template.id}>
                <Card className="flex h-full min-w-0 flex-col gap-0 overflow-hidden p-4">
                  <div className="flex min-w-0 items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background p-1.5">
                        {templateIconSources[template.id] && (
                          <Image
                            alt=""
                            aria-hidden="true"
                            className="size-full object-contain"
                            height={36}
                            src={templateIconSources[template.id] ?? ""}
                            unoptimized
                            width={36}
                          />
                        )}
                      </span>
                      <h3 className="wrap-anywhere font-semibold text-sm leading-5">
                        {template.name}
                      </h3>
                    </div>
                    <Badge
                      size="sm"
                      variant={templateCategoryVariants[template.category]}
                    >
                      {templateCategoryLabel(template.category, t)}
                    </Badge>
                  </div>
                  <p className="mt-3 text-muted-foreground text-sm leading-relaxed">
                    {t(template.description)}
                  </p>
                  <dl className="mt-3 grid gap-1 border-t pt-3 text-xs sm:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="text-muted-foreground">
                        {t("Published port")}
                      </dt>
                      <dd className="font-mono">
                        {template.defaultBindIp}:{template.defaultPublishPort}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-muted-foreground">{t("Volume")}</dt>
                      <dd className="wrap-anywhere font-mono">
                        {template.volume
                          ? `${template.volume.name} → ${template.volume.mountPath}`
                          : t("None")}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-auto pt-4">
                    <div className="flex items-center justify-between gap-2 border-t pt-3">
                      <span className="text-muted-foreground text-xs">
                        v{template.version} · {template.license}
                      </span>
                      <Button
                        aria-label={t("Deploy {name}", {
                          name: template.name,
                        })}
                        onClick={() => onSelect(template)}
                        size="sm"
                        variant="outline"
                      >
                        {t("Deploy")}
                      </Button>
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t("No tools found")}</EmptyTitle>
              <EmptyDescription>
                {t("Try another name, purpose or category.")}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </div>
    </Section>
  );
}

function TemplateDeploymentForm({
  template,
  servers,
  deployment,
  onPlan,
  onCancel,
}: {
  template: DeploymentTemplate;
  servers: Server[];
  deployment?: Deployment;
  onPlan: (plan: Plan) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const formId = useId();
  const bindId = useId();
  const serverSelectId = useId();
  const editing = Boolean(deployment);
  const existingEnv = new Map(
    (deployment?.desiredSpec.env ?? []).map((entry) => [
      entry.key,
      entry.value,
    ]),
  );
  const existingSecretKeys = new Set(
    (deployment?.desiredSpec.secrets ?? []).map((entry) => entry.key),
  );
  const [name, setName] = useState(deployment?.desiredSpec.name ?? template.id);
  const [targetServer, setTargetServer] = useState<string | null>(
    deployment?.serverId ?? null,
  );
  const [publishPort, setPublishPort] = useState(
    String(deployment?.desiredSpec.publishPort ?? template.defaultPublishPort),
  );
  const [bindIp, setBindIp] = useState<"127.0.0.1" | "0.0.0.0">(
    deployment?.desiredSpec.bindIp === "0.0.0.0" ? "0.0.0.0" : "127.0.0.1",
  );
  const [envValues, setEnvValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      template.env
        .filter((field) => !field.secret)
        .map((field) => [
          field.key,
          existingEnv.get(field.key) ?? field.defaultValue ?? "",
        ]),
    ),
  );
  const [secretValues, setSecretValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      template.env
        .filter((field) => field.secret)
        .map((field) => [
          field.key,
          !editing && field.generate ? generateSecretValue() : "",
        ]),
    ),
  );
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const verified = servers.map((server) => ({
    value: server.id,
    label: server.name,
  }));
  const secretFields = template.env.filter((field) => field.secret);
  const plainFields = template.env.filter((field) => !field.secret);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setPending(true);
    try {
      const secrets: Record<string, string> = {};
      for (const field of secretFields) {
        const value = secretValues[field.key] ?? "";
        if (value !== "") secrets[field.key] = value;
      }
      const plan = await apiRequest<Plan>(
        `/deployments/templates/${encodeURIComponent(template.id)}/plan`,
        {
          method: "POST",
          headers: { "Idempotency-Key": requestKey() },
          body: {
            resourceId: deployment?.id ?? requestKey(),
            baseGeneration: deployment?.generation ?? 1,
            name,
            serverId: targetServer,
            publishPort: publishPort.trim() ? Number(publishPort) : null,
            bindIp,
            env: envValues,
            secrets,
          },
        },
      );
      onPlan(plan);
    } catch (failure) {
      setMessage(
        failure instanceof Error
          ? failure.message
          : t("Unable to preview template."),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Section
      actions={
        <Button onClick={onCancel} size="sm" variant="outline">
          {t("Cancel")}
        </Button>
      }
      status={
        <Badge size="sm" variant="secondary">
          {templateCategoryLabel(template.category, t)} · v{template.version}
        </Badge>
      }
      title={
        editing
          ? t("Edit {name}", {
              name: deployment?.name ?? template.name,
            })
          : t("Deploy {name}", { name: template.name })
      }
    >
      <form className="grid gap-4" onSubmit={submit}>
        <div className="grid gap-2">
          <p className="text-muted-foreground text-sm leading-relaxed">
            {t(template.description)}
          </p>
          <dl className="grid gap-3 border-t pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0">
              <dt className="text-muted-foreground">{t("Pinned image")}</dt>
              <dd className="wrap-anywhere font-mono">{template.image}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">{t("Internal port")}</dt>
              <dd className="font-mono">{template.containerPort}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">{t("Volume")}</dt>
              <dd className="wrap-anywhere font-mono">
                {template.volume
                  ? `${template.volume.name} → ${template.volume.mountPath}`
                  : t("None")}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">{t("License · source")}</dt>
              <dd className="wrap-anywhere">
                {template.license} ·{" "}
                <a
                  className="underline underline-offset-4 hover:text-foreground"
                  href={template.sourceUrl}
                  rel="noreferrer"
                  target="_blank"
                >
                  {t("official repository")}
                </a>
              </dd>
            </div>
          </dl>
        </div>
        {template.warnings.length > 0 && (
          <Alert role="note" variant="warning">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("Points of attention")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <ul className="grid list-inside list-disc gap-1">
                {template.warnings.map((warning) => (
                  <li key={warning}>{t(warning)}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
          <FormField
            description={t(
              "Unique service name in this workspace (lowercase, digits, hyphens and underscores).",
            )}
            htmlFor={`${formId}-name`}
            label={t("Deployment name")}
            required
          >
            <Input
              id={`${formId}-name`}
              name="name"
              onChange={(event) => setName(event.target.value)}
              placeholder={template.id}
              required
              value={name}
            />
          </FormField>
          <FormField
            description={t("Verified host on which the container will run.")}
            htmlFor={serverSelectId}
            label={t("Target server")}
            required
          >
            <Select
              items={verified}
              onValueChange={setTargetServer}
              value={targetServer}
            >
              <SelectTrigger id={serverSelectId}>
                <SelectValue placeholder={t("Select a server")} />
              </SelectTrigger>
              <SelectPopup>
                {verified.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </FormField>
          <FormField
            description={t(
              "Port exposed on the host. Leave empty not to publish.",
            )}
            htmlFor={`${formId}-port`}
            label={t("Published port")}
          >
            <Input
              id={`${formId}-port`}
              inputMode="numeric"
              min={1}
              max={65535}
              name="publishPort"
              onChange={(event) => setPublishPort(event.target.value)}
              placeholder={String(template.defaultPublishPort)}
              type="number"
              value={publishPort}
            />
          </FormField>
          <FormField
            description={
              bindIp === "127.0.0.1"
                ? t(
                    "The tool stays on the host; its details provide an SSH tunnel command to open it from your workstation.",
                  )
                : t(
                    "The port is published on all server interfaces; protect access with a firewall, VPN or TLS reverse proxy.",
                  )
            }
            htmlFor={bindId}
            label={t("Tool access")}
            required
          >
            <Select
              items={[
                {
                  value: "127.0.0.1",
                  label: t("SSH tunnel (loopback)"),
                },
                {
                  value: "0.0.0.0",
                  label: t("Network (all interfaces)"),
                },
              ]}
              onValueChange={(value) => {
                if (value === "127.0.0.1" || value === "0.0.0.0")
                  setBindIp(value);
              }}
              value={bindIp}
            >
              <SelectTrigger id={bindId}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="127.0.0.1">
                  {t("SSH tunnel (loopback)")}
                </SelectItem>
                <SelectItem value="0.0.0.0">
                  {t("Network (all interfaces)")}
                </SelectItem>
              </SelectPopup>
            </Select>
          </FormField>
        </div>
        {bindIp === "0.0.0.0" && (
          <Alert role="note" variant="warning">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("All interfaces exposed")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <p>
                {t(
                  "The tool will be reachable from the host network. Prefer loopback with an SSH tunnel or an authenticated reverse proxy.",
                )}
              </p>
            </AlertDescription>
          </Alert>
        )}
        {(plainFields.length > 0 || secretFields.length > 0) && (
          <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
            {plainFields.map((field) => {
              const fieldId = `${formId}-${field.key}`;
              if (field.type === "boolean") {
                const value = envValues[field.key] ?? "false";
                return (
                  <FormField
                    description={t(field.description)}
                    htmlFor={fieldId}
                    key={field.key}
                    label={t(field.label)}
                    required={field.required}
                  >
                    <Select
                      items={[
                        { value: "false", label: t("No") },
                        { value: "true", label: t("Yes") },
                      ]}
                      onValueChange={(next) =>
                        next &&
                        setEnvValues((current) => ({
                          ...current,
                          [field.key]: next,
                        }))
                      }
                      value={value}
                    >
                      <SelectTrigger id={fieldId}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        <SelectItem value="false">{t("No")}</SelectItem>
                        <SelectItem value="true">{t("Yes")}</SelectItem>
                      </SelectPopup>
                    </Select>
                  </FormField>
                );
              }
              return (
                <FormField
                  description={t(field.description)}
                  htmlFor={fieldId}
                  key={field.key}
                  label={t(field.label)}
                  required={field.required}
                >
                  <Input
                    autoComplete="off"
                    id={fieldId}
                    inputMode={field.type === "number" ? "numeric" : undefined}
                    maxLength={field.maxLength}
                    minLength={field.minLength}
                    name={field.key}
                    onChange={(event) =>
                      setEnvValues((current) => ({
                        ...current,
                        [field.key]: event.target.value,
                      }))
                    }
                    placeholder={
                      field.placeholder ? t(field.placeholder) : undefined
                    }
                    required={field.required}
                    type={
                      field.type === "email"
                        ? "email"
                        : field.type === "url"
                          ? "url"
                          : field.type === "number"
                            ? "number"
                            : "text"
                    }
                    value={envValues[field.key] ?? ""}
                  />
                </FormField>
              );
            })}
            {secretFields.map((field) => {
              const fieldId = `${formId}-${field.key}`;
              const keepExisting = editing && existingSecretKeys.has(field.key);
              const value = secretValues[field.key] ?? "";
              return (
                <FormField
                  description={
                    keepExisting
                      ? t(
                          "Leave empty to keep the existing secret, or enter a new value to replace it.",
                        )
                      : t(field.description)
                  }
                  htmlFor={fieldId}
                  key={field.key}
                  label={t(field.label)}
                  required={field.required && !keepExisting}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <PasswordInput
                      autoComplete="new-password"
                      className="min-w-0 flex-1"
                      id={fieldId}
                      maxLength={field.maxLength}
                      minLength={field.minLength}
                      name={field.key}
                      onChange={(event) =>
                        setSecretValues((current) => ({
                          ...current,
                          [field.key]: event.target.value,
                        }))
                      }
                      placeholder={
                        keepExisting
                          ? t("Secret kept if left empty")
                          : field.placeholder
                            ? t(field.placeholder)
                            : undefined
                      }
                      required={field.required && !keepExisting}
                      spellCheck={false}
                      value={value}
                    />
                    {field.generate && (
                      <Button
                        onClick={() =>
                          setSecretValues((current) => ({
                            ...current,
                            [field.key]: generateSecretValue(),
                          }))
                        }
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {t("Generate")}
                      </Button>
                    )}
                    {value !== "" && (
                      <CopyButton
                        label={t("Copy {name}", {
                          name: t(field.label),
                        })}
                        value={value}
                      />
                    )}
                  </div>
                </FormField>
              );
            })}
          </div>
        )}
        <p className="text-muted-foreground text-sm">
          {t(
            "Secrets are encrypted in Pontria and are never displayed again after creation. No changes are applied before reviewing and confirming the plan.",
          )}
        </p>
        {message && (
          <Alert variant="error">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("Preview failed")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <p>{message}</p>
            </AlertDescription>
          </Alert>
        )}
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button
            disabled={!targetServer || pending}
            loading={pending}
            type="submit"
          >
            {t("Preview plan")}
          </Button>
          <Button onClick={onCancel} variant="outline">
            {t("Cancel")}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function DeploymentDetailSkeleton() {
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
      <span className="sr-only">{t("Loading deployment…")}</span>
    </Card>
  );
}

function ServerLink({ serverId, name }: { serverId: string; name: string }) {
  return (
    <Link
      className="wrap-anywhere inline-flex items-center gap-1.5 font-medium text-sm underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      href={`/app/servers/${encodeURIComponent(serverId)}`}
      prefetch={false}
    >
      <ServerIcon
        aria-hidden="true"
        className="size-3.5 text-muted-foreground"
      />
      {name}
    </Link>
  );
}

function DeployMenu({
  onTemplate,
  onCustom,
}: {
  onTemplate: () => void;
  onCustom: () => void;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  function choose(action: () => void) {
    setOpen(false);
    action();
  }
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger render={<Button />}>
        <Rocket aria-hidden="true" />
        {t("Deploy")}
      </PopoverTrigger>
      <PopoverPopup
        align="end"
        className="w-80 max-w-[calc(100vw-2rem)]"
        sideOffset={6}
      >
        <div className="grid gap-3">
          <div className="grid gap-1">
            <PopoverTitle className="font-semibold text-sm leading-5">
              {t("Deploy")}
            </PopoverTitle>
            <PopoverDescription className="text-foreground/72 text-xs leading-relaxed">
              {t(
                "Choose a ready-to-use tool or configure a stateless service manually.",
              )}
            </PopoverDescription>
          </div>
          <div className="grid gap-2">
            <button
              className="grid w-full gap-1 rounded-lg border bg-background p-3 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => choose(onTemplate)}
              type="button"
            >
              <span className="flex items-center gap-2 font-medium text-sm">
                <Rocket
                  aria-hidden="true"
                  className="size-4 text-muted-foreground"
                />
                {t("From a template")}
              </span>
              <span className="text-foreground/72 text-xs leading-relaxed">
                {t(
                  "Catalog of ready-to-deploy tools: Uptime Kuma, pgAdmin 4, Gotify…",
                )}
              </span>
            </button>
            <button
              className="grid w-full gap-1 rounded-lg border bg-background p-3 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => choose(onCustom)}
              type="button"
            >
              <span className="flex items-center gap-2 font-medium text-sm">
                <Plus
                  aria-hidden="true"
                  className="size-4 text-muted-foreground"
                />
                {t("Custom")}
              </span>
              <span className="text-foreground/72 text-xs leading-relaxed">
                {t("Choose the image, ports, volume and access mode.")}
              </span>
            </button>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function DeploymentImage({ image }: { image: string }) {
  const separator = image.indexOf("@sha256:");
  const reference = separator === -1 ? image : image.slice(0, separator);
  const digest = separator === -1 ? null : image.slice(separator + 1);
  return (
    <span className="grid min-w-0 max-w-64 gap-0.5">
      <code className="block truncate font-mono text-xs" title={image}>
        {reference}
      </code>
      {digest && (
        <code
          className="block truncate font-mono text-[11px] text-muted-foreground"
          title={digest}
        >
          {digest.slice(0, 19)}…
        </code>
      )}
    </span>
  );
}

function DeploymentList({
  deployments,
  toolbar,
  onRefresh,
}: {
  deployments: Deployment[];
  toolbar: ReactNode;
  onRefresh: () => void;
}) {
  const t = useTranslations();
  const stateId = useId();
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  const search = normalizeText(query.trim());
  const states = [
    { value: "all", label: t("All states") },
    { value: "ready", label: statusLabel("ready", t) },
    { value: "degraded", label: statusLabel("degraded", t) },
    { value: "provisioning", label: statusLabel("provisioning", t) },
    { value: "failed", label: statusLabel("failed", t) },
    { value: "unreachable", label: statusLabel("unreachable", t) },
    { value: "deleting", label: statusLabel("deleting", t) },
    { value: "deleted", label: statusLabel("deleted", t) },
  ];
  const visible = deployments.filter((deployment) => {
    if (stateFilter !== "all" && deployment.status !== stateFilter)
      return false;
    return normalizeText(
      [
        deployment.name,
        deployment.serverName,
        deployment.desiredSpec.image,
        deployment.status,
        statusLabel(deployment.status, t),
        deployment.health,
        healthLabel(deployment.health, t),
      ].join(" "),
    ).includes(search);
  });
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative w-full sm:w-80">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label={t("Search · deployments")}
              className="w-full [&_input]:ps-9"
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Search a deployment, a server")}
              type="search"
              value={query}
            />
          </div>
          <label className="sr-only" htmlFor={stateId}>
            {t("Filter by state")}
          </label>
          <Select
            items={states}
            onValueChange={(value) => value && setStateFilter(value)}
            value={stateFilter}
          >
            <SelectTrigger className="w-full sm:w-44" id={stateId}>
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {states.map((state) => (
                <SelectItem key={state.value} value={state.value}>
                  {state.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
          <Button onClick={onRefresh} size="sm" variant="outline">
            <RefreshCw aria-hidden="true" />
            {t("Refresh")}
          </Button>
          {toolbar}
        </div>
      </div>
      <Card className="min-w-0 overflow-hidden">
        {visible.length > 0 ? (
          <Table render={scrollableTableRegion(t("Deployments"))}>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-4">{t("Deployment")}</TableHead>
                <TableHead>{t("State")}</TableHead>
                <TableHead>{t("Health")}</TableHead>
                <TableHead>{t("Image")}</TableHead>
                <TableHead>{t("Generation")}</TableHead>
                <TableHead className="pe-4">{t("Update")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((deployment) => (
                <TableRow key={deployment.id}>
                  <TableCell className="ps-4">
                    <Link
                      className="flex min-w-0 items-center gap-3 py-1.5 outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
                      href={`/app/deployments/${encodeURIComponent(deployment.id)}`}
                      prefetch={false}
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
                        <Rocket aria-hidden="true" className="size-4" />
                      </span>
                      <span className="grid min-w-0 gap-1">
                        <span className="wrap-anywhere font-medium text-sm">
                          {deployment.name}
                        </span>
                        <span className="wrap-anywhere text-muted-foreground text-xs">
                          {deployment.serverName}
                        </span>
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      label={statusLabel(deployment.status, t)}
                      value={deployment.status}
                    />
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      label={healthLabel(deployment.health, t)}
                      value={deployment.health}
                    />
                  </TableCell>
                  <TableCell className="max-w-64">
                    <DeploymentImage image={deployment.desiredSpec.image} />
                  </TableCell>
                  <TableCell>
                    <span className="text-sm tabular-nums">
                      {deployment.generation}
                      {deployment.observedGeneration !== null &&
                        deployment.observedGeneration !==
                          deployment.generation && (
                          <Badge className="ms-1.5" size="sm" variant="warning">
                            {t("obs. {generation}", {
                              generation: deployment.observedGeneration,
                            })}
                          </Badge>
                        )}
                    </span>
                  </TableCell>
                  <TableCell className="pe-4 text-muted-foreground text-xs">
                    {formatDate(deployment.updatedAt)}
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
                {t("Try another name, image, server or state.")}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </Card>
    </div>
  );
}

function DeploymentAccess({
  deployment,
  serverConnection,
  bastionConnection,
  accessPath,
}: {
  deployment: Deployment;
  serverConnection?: ServerConnection | null | undefined;
  bastionConnection?: ServerConnection | null | undefined;
  accessPath?: string | undefined;
}) {
  const t = useTranslations();
  const desired = deployment.desiredSpec;
  const path = accessPathOf(accessPath);
  if (deployment.status === "deleted" || deployment.status === "deleting") {
    return (
      <Section title={t("Access the tool")}>
        <p className="text-muted-foreground text-sm">
          {deployment.status === "deleted"
            ? t(
                "This deployment has been removed: the tool is no longer accessible.",
              )
            : t(
                "Removal is in progress: the tool will be inaccessible once the operation completes.",
              )}
        </p>
      </Section>
    );
  }
  if (desired.publishPort === null) {
    return (
      <Section title={t("Access the tool")}>
        <p className="text-muted-foreground text-sm leading-relaxed">
          {t(
            "No port is published for this deployment. Edit the deployment and enter a published port to open the tool interface.",
          )}
        </p>
      </Section>
    );
  }
  if (desired.bindIp === "0.0.0.0") {
    const directUrl = serverConnection?.address
      ? `http://${urlHost(serverConnection.address)}:${desired.publishPort}${path}`
      : null;
    return (
      <Section
        actions={
          directUrl ? (
            <Button
              render={<a href={directUrl} rel="noreferrer" target="_blank" />}
              size="sm"
            >
              {t("Open the tool")}
            </Button>
          ) : undefined
        }
        status={
          <Badge size="sm" variant="warning">
            {t("Network access")}
          </Badge>
        }
        title={t("Access the tool")}
      >
        <div className="grid gap-4">
          <Alert role="note" variant="warning">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("Port exposed on all interfaces")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <p>
                {t(
                  "The tool is reachable from the server network. Allow the port only for trusted networks and protect the interface with TLS and authentication, or a VPN.",
                )}
              </p>
            </AlertDescription>
          </Alert>
          {directUrl ? (
            <CopyableCode label={t("Copy tool address")} value={directUrl} />
          ) : (
            <p className="text-muted-foreground text-sm leading-relaxed">
              {t("The server SSH address is unavailable: use")}
              <code className="mx-1 font-mono text-xs">
                {t("http://<server-address>:{port}{path}", {
                  port: desired.publishPort,
                  path,
                })}
              </code>
              {t("from your browser.")}
            </p>
          )}
          <p className="text-muted-foreground text-xs leading-relaxed">
            {t(
              "Verify that the host firewall allows this port for your network. Without an explicit rule, access will remain blocked.",
            )}
          </p>
        </div>
      </Section>
    );
  }
  const localUrl = `http://127.0.0.1:${desired.publishPort}${path}`;
  const sshUser = serverConnection?.username ?? t("user");
  const sshHost = serverConnection?.address ?? t("server");
  const sshPort = serverConnection?.port ?? 22;
  const jump = bastionConnection
    ? ` -J ${bastionConnection.username}@${urlHost(bastionConnection.address)}${bastionConnection.port === 22 ? "" : `:${bastionConnection.port}`}`
    : "";
  const tunnelCommand = `ssh -N -L ${desired.publishPort}:127.0.0.1:${desired.publishPort} -p ${sshPort}${jump} ${sshUser}@${sshHost}`;
  return (
    <Section
      actions={
        <Button
          render={<a href={localUrl} rel="noreferrer" target="_blank" />}
          size="sm"
        >
          {t("Open the tool")}
        </Button>
      }
      status={
        <Badge size="sm" variant="outline">
          {t("SSH tunnel")}
        </Badge>
      }
      title={t("Access the tool")}
    >
      <div className="grid gap-4">
        <p className="text-muted-foreground text-sm leading-relaxed">
          {t(
            "The tool listens only on the server loopback interface. The SSH tunnel below makes it accessible in your browser at the address",
          )}{" "}
          <code className="wrap-anywhere font-mono text-xs">{localUrl}</code>
          {t(", without opening a port on the host network.")}
        </p>
        <ol className="grid list-inside list-decimal gap-3">
          <li className="grid min-w-0 gap-1.5">
            <span className="font-medium text-sm">
              {t("Run the command in a terminal:")}
            </span>
            <CopyableCode
              label={t("Copy SSH tunnel command")}
              value={tunnelCommand}
            />
          </li>
          <li className="grid min-w-0 gap-1.5">
            <span className="font-medium text-sm">
              {t("Open the tool in your browser:")}
            </span>
            <CopyableCode
              label={t("Copy local tool address")}
              value={localUrl}
            />
          </li>
          <li className="text-muted-foreground text-sm leading-relaxed">
            {t(
              "Keep the terminal open while using it. If the local port is already in use on your machine, replace the first number in the command and the port in the address with another free port.",
            )}
          </li>
        </ol>
        {!serverConnection && (
          <Alert role="note" variant="warning">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("Server SSH connection unavailable")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <p>
                {t("Replace")} <code className="font-mono">{t("user")}</code>{" "}
                {t("and")} <code className="font-mono">{t("server")}</code>{" "}
                {t("in the command with the host's SSH connection details.")}
              </p>
            </AlertDescription>
          </Alert>
        )}
      </div>
    </Section>
  );
}

function DeploymentVolumes({
  deployment,
  purges,
  editable,
  onRefresh,
}: {
  deployment: Deployment;
  purges: VolumePurge[];
  editable: boolean;
  onRefresh: () => void;
}) {
  const t = useTranslations();
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const volumes = deployment.volumes ?? [];
  const activeVolumes = volumes.filter(
    (volume) => volume.lifecycle !== "deleted",
  );
  const activePurge = purges.some(
    (purge) => purge.status === "queued" || purge.status === "running",
  );
  const latest = purges[0];
  if (volumes.length === 0 && purges.length === 0) return null;
  async function purge() {
    setPending(true);
    setError("");
    try {
      await apiRequest<VolumePurge>(
        `/deployments/${encodeURIComponent(deployment.id)}/volume-purges`,
        {
          method: "POST",
          headers: { "Idempotency-Key": requestKey() },
          body: {
            confirmation,
            reason: t("purge requested from the deployment page"),
          },
        },
      );
      setConfirmation("");
      onRefresh();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Unable to request purge."),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Section
      status={
        activePurge ? (
          <StatusBadge label={t("Purge in progress")} value="running" />
        ) : undefined
      }
      title={t("Retained volumes")}
    >
      <div className="grid gap-4">
        <ul className="grid gap-2">
          {volumes.map((volume) => (
            <li
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
              key={volume.id}
            >
              <div className="grid min-w-0 gap-0.5">
                <code className="wrap-anywhere font-mono text-xs">
                  {volume.name}
                </code>
                <span className="wrap-anywhere text-muted-foreground text-xs">
                  {volume.serverName} · {volume.mountPath}
                </span>
              </div>
              <Badge
                size="sm"
                variant={volume.lifecycle === "deleted" ? "outline" : "warning"}
              >
                {volumeLifecycleLabel(volume.lifecycle, t)}
              </Badge>
            </li>
          ))}
        </ul>
        {deployment.status !== "deleted" && activeVolumes.length > 0 && (
          <p className="text-muted-foreground text-sm leading-relaxed">
            {t(
              "The volume is retained on removal. Permanent purge will be available once the deployment has been removed.",
            )}
          </p>
        )}
        {deployment.status === "deleted" &&
          activeVolumes.length > 0 &&
          editable && (
            <div className="grid gap-3 border-t pt-4">
              <Alert role="note" variant="warning">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Irreversible purge")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {t(
                      "Permanently deletes the retained Docker volumes on the server. Make sure no container is using them and back up the data before continuing.",
                    )}
                  </p>
                </AlertDescription>
              </Alert>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <Input
                  aria-label={t("Volume purge confirmation")}
                  disabled={pending || activePurge}
                  onChange={(event) => setConfirmation(event.target.value)}
                  placeholder={t("Enter {name}", {
                    name: deployment.name,
                  })}
                  value={confirmation}
                />
                <Button
                  disabled={
                    pending || activePurge || confirmation !== deployment.name
                  }
                  loading={pending}
                  onClick={() => void purge()}
                  variant="destructive-outline"
                >
                  {!pending && <Trash2 aria-hidden="true" />}
                  {t("Purge volumes")}
                </Button>
              </div>
            </div>
          )}
        {deployment.status === "deleted" &&
          activeVolumes.length === 0 &&
          !activePurge && (
            <p className="text-muted-foreground text-sm leading-relaxed">
              {t("All volumes of this deployment have been deleted.")}
              {editable
                ? ` ${t("Delete the entry from the list to permanently remove the tool and free its name.")}`
                : ""}
            </p>
          )}
        {error && (
          <Alert variant="error">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("Purge failed")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <p>{error}</p>
            </AlertDescription>
          </Alert>
        )}
        {latest && (
          <div className="grid gap-2 border-t pt-4">
            <h3 className="font-medium text-sm">{t("Latest purge")}</h3>
            <Card className="min-w-0 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusBadge
                  label={volumePurgeStatusLabel(latest.status, t)}
                  value={latest.status}
                />
                <span className="text-muted-foreground text-xs">
                  {formatDateTime(latest.updatedAt)}
                </span>
              </div>
              <p className="mt-2 wrap-anywhere text-muted-foreground text-xs">
                {latest.volumes.length === 1
                  ? t("{count} volume", { count: latest.volumes.length })
                  : t("{count} volumes", { count: latest.volumes.length })}{" "}
                ·{" "}
                {latest.volumes
                  .map((volume) => `${volume.serverName} · ${volume.name}`)
                  .join(", ")}
              </p>
              {latest.error && (
                <p className="mt-2 wrap-anywhere text-destructive-foreground text-xs">
                  {latest.error}
                </p>
              )}
              {latest.reason && (
                <p className="mt-1 wrap-anywhere text-muted-foreground text-xs">
                  {t("Reason: {reason}", { reason: latest.reason })}
                </p>
              )}
            </Card>
          </div>
        )}
      </div>
    </Section>
  );
}

function DeploymentDetail({
  deployment,
  operations,
  volumePurges,
  editable,
  deletingFromList,
  templateName,
  accessPath,
  serverConnection,
  bastionConnection,
  onEdit,
  onPreflight,
  onShowOperation,
  onRemove,
  onVolumePurged,
  onDeleteFromList,
}: {
  deployment: Deployment;
  operations: Operation[];
  volumePurges: VolumePurge[];
  editable: boolean;
  deletingFromList: boolean;
  templateName?: string | undefined;
  accessPath?: string | undefined;
  serverConnection?: ServerConnection | null | undefined;
  bastionConnection?: ServerConnection | null | undefined;
  onEdit: () => void;
  onPreflight: () => void;
  onShowOperation: (operationId: string) => void;
  onRemove: () => void;
  onVolumePurged: () => void;
  onDeleteFromList: () => void;
}) {
  const t = useTranslations();
  const [preflight, setPreflight] = useState<{
    ready: boolean;
    issues: { code: string; message: string }[];
    checkedAt: string | null;
  }>();
  const [checking, setChecking] = useState(false);
  const [preflightError, setPreflightError] = useState("");
  const desired = deployment.desiredSpec;
  const latest = operations[0];
  const published = desired.publishPort
    ? `${desired.bindIp}:${desired.publishPort}`
    : t("None");
  const hasRetainedVolumes = (deployment.volumes ?? []).some(
    (volume) => volume.lifecycle !== "deleted",
  );
  const hasActivePurge = volumePurges.some(
    (purge) => purge.status === "queued" || purge.status === "running",
  );
  const canRemoveFromList =
    deployment.status === "deleted" &&
    !hasRetainedVolumes &&
    !hasActivePurge &&
    !deletingFromList;
  async function check() {
    setChecking(true);
    setPreflightError("");
    try {
      setPreflight(
        await apiRequest<{
          ready: boolean;
          issues: { code: string; message: string }[];
          checkedAt: string | null;
        }>(`/deployments/${encodeURIComponent(deployment.id)}/preflight`),
      );
      onPreflight();
    } catch (failure) {
      setPreflightError(
        failure instanceof Error
          ? failure.message
          : t("Preflight unavailable."),
      );
    } finally {
      setChecking(false);
    }
  }
  return (
    <div className="grid gap-4">
      <Section
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {editable &&
              !["deleted", "deleting"].includes(deployment.status) && (
                <Button onClick={onEdit} size="sm" variant="outline">
                  {t("Edit deployment")}
                </Button>
              )}
            {latest && (
              <Button
                onClick={() => onShowOperation(latest.id)}
                size="sm"
                variant="outline"
              >
                {t("Latest operation")}
              </Button>
            )}
            {editable &&
              !["deleted", "deleting"].includes(deployment.status) && (
                <Button onClick={onRemove} size="sm" variant="outline">
                  {t("Prepare removal")}
                </Button>
              )}
            {editable && canRemoveFromList && (
              <Button
                loading={deletingFromList}
                onClick={onDeleteFromList}
                size="sm"
                variant="destructive-outline"
              >
                {!deletingFromList && <Trash2 aria-hidden="true" />}
                {t("Delete from list")}
              </Button>
            )}
          </div>
        }
        status={
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusBadge
              label={statusLabel(deployment.status, t)}
              value={deployment.status}
            />
            <StatusBadge
              label={healthLabel(deployment.health, t)}
              value={deployment.health}
            />
            {deployment.observedGeneration !== null &&
              deployment.observedGeneration !== deployment.generation && (
                <StatusBadge
                  label={t("Observed generation {generation}", {
                    generation: deployment.observedGeneration,
                  })}
                  value="stale"
                />
              )}
          </span>
        }
        title={t("Deployment state")}
      >
        <div className="grid gap-4">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <OperationFact label={t("State")}>
              <StatusBadge
                label={statusLabel(deployment.status, t)}
                value={deployment.status}
              />
            </OperationFact>
            <OperationFact label={t("Health")}>
              <StatusBadge
                label={healthLabel(deployment.health, t)}
                value={deployment.health}
              />
            </OperationFact>
            <OperationFact label={t("Server")}>
              <ServerLink
                name={deployment.serverName}
                serverId={deployment.serverId}
              />
            </OperationFact>
            <OperationFact label={t("Container")}>
              {deployment.status === "deleted" ? (
                <span className="text-muted-foreground">{t("Retired")}</span>
              ) : deployment.instances.length > 0 ? (
                <code className="font-mono text-xs">
                  {deployment.instances[0]}
                </code>
              ) : (
                <span className="text-muted-foreground">
                  {t("No container")}
                </span>
              )}
            </OperationFact>
            <OperationFact label={t("Last updated")}>
              <span className="text-muted-foreground text-xs">
                {formatDateTime(deployment.updatedAt)}
              </span>
            </OperationFact>
            <OperationFact label={t("Created")}>
              <span className="text-muted-foreground text-xs">
                {formatDateTime(deployment.createdAt)}
              </span>
            </OperationFact>
            <OperationFact label={t("Configuration")}>
              <span className="text-sm tabular-nums">
                {t("revision {revision}", {
                  revision: deployment.configRevision,
                })}
              </span>
            </OperationFact>
            <OperationFact label={t("Published port")}>
              {desired.publishPort ? (
                <CopyableCode
                  label={t("Copy published address")}
                  value={published}
                />
              ) : (
                <span className="text-muted-foreground">{t("None")}</span>
              )}
            </OperationFact>
          </dl>
        </div>
      </Section>
      <DeploymentAccess
        accessPath={accessPath}
        bastionConnection={bastionConnection}
        deployment={deployment}
        serverConnection={serverConnection}
      />
      <DeploymentVolumes
        deployment={deployment}
        editable={editable}
        onRefresh={onVolumePurged}
        purges={volumePurges}
      />
      <Section title={t("Declared configuration")}>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <OperationFact label={t("Image")}>
            <code className="wrap-anywhere font-mono text-xs">
              {desired.image}
            </code>
          </OperationFact>
          <OperationFact label={t("Internal port")}>
            <span className="tabular-nums">{desired.containerPort}</span>
          </OperationFact>
          <OperationFact label={t("Listen address")}>
            <code className="font-mono text-xs">{desired.bindIp}</code>
          </OperationFact>
          <OperationFact label={t("Volume")}>
            {desired.volume ? (
              <span className="wrap-anywhere">
                <code className="font-mono text-xs">{desired.volume.name}</code>{" "}
                →{" "}
                <code className="font-mono text-xs">
                  {desired.volume.mountPath}
                </code>
              </span>
            ) : (
              <span className="text-muted-foreground">{t("None")}</span>
            )}
          </OperationFact>
          {desired.template && (
            <OperationFact label={t("Template")}>
              <span className="wrap-anywhere text-sm">
                {templateName ?? desired.template.id} · v
                {desired.template.version}
              </span>
            </OperationFact>
          )}
          <OperationFact label={t("Image pull policy")}>
            <span className="wrap-anywhere text-sm">
              {pullPolicyLabel(desired.pullPolicy ?? "never", t)}
            </span>
          </OperationFact>
          <OperationFact label={t("Configuration fingerprint")}>
            <span className="flex min-w-0 items-center gap-2">
              <code
                className="min-w-0 truncate font-mono text-xs"
                title={deployment.desiredSpecHash}
              >
                {deployment.desiredSpecHash.slice(0, 23)}…
              </code>
              <CopyButton
                label={t("Copy configuration fingerprint")}
                value={deployment.desiredSpecHash}
              />
            </span>
          </OperationFact>
        </dl>
      </Section>
      {((desired.env?.length ?? 0) > 0 ||
        (desired.secrets?.length ?? 0) > 0) && (
        <Section title={t("Variables and secrets")}>
          <dl className="grid gap-3 sm:grid-cols-2">
            {desired.env?.map((entry) => (
              <OperationFact key={entry.key} label={entry.key}>
                <code className="wrap-anywhere font-mono text-xs">
                  {entry.value}
                </code>
              </OperationFact>
            ))}
            {desired.secrets?.map((entry) => (
              <OperationFact key={entry.key} label={entry.key}>
                <span className="flex flex-wrap items-center gap-2">
                  <Badge size="sm" variant="outline">
                    {t("Encrypted secret")}
                  </Badge>
                  <span className="text-muted-foreground text-xs">
                    {t("Value not displayed")}
                  </span>
                </span>
              </OperationFact>
            ))}
          </dl>
        </Section>
      )}
      <Section
        actions={
          <Button
            loading={checking}
            onClick={() => void check()}
            size="sm"
            variant="outline"
          >
            {t("Check prerequisites")}
          </Button>
        }
        status={
          preflight ? (
            <StatusBadge
              label={
                preflight.ready
                  ? t("Prerequisites verified")
                  : t("Blocking prerequisites")
              }
              value={preflight.ready ? "ready" : "blocked"}
            />
          ) : undefined
        }
        title={t("Prerequisites")}
      >
        <div className="grid gap-3">
          {preflightError && (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Check failed")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{preflightError}</p>
              </AlertDescription>
            </Alert>
          )}
          {preflight ? (
            preflight.ready ? (
              <Alert variant="success">
                <CheckCircle2 aria-hidden="true" />
                <AlertTitle>{t("Prerequisites are met")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {t(
                      "The server is reachable, Docker and Compose are available and the published port is free.",
                    )}
                    {preflight.checkedAt
                      ? ` ${t("Last check: {date}.", {
                          date: formatDateTime(preflight.checkedAt),
                        })}`
                      : ""}
                  </p>
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="error">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Blocking prerequisites")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <ul className="grid list-inside list-disc gap-1">
                    {preflight.issues.map((issue) => (
                      <li key={`${issue.code}-${issue.message}`}>
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )
          ) : (
            <p className="text-muted-foreground text-sm">
              {t(
                "Run the check to verify SSH access, Docker, Compose and the availability of the published port on the target server.",
              )}
            </p>
          )}
        </div>
      </Section>
    </div>
  );
}

export function Deployments({
  editable,
  cancelable,
  resourceId,
}: {
  resourceId?: string;
  editable: boolean;
  cancelable: boolean;
}) {
  const t = useTranslations();
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [cursor, setCursor] = useState("");
  const [services, setServices] = useState<Deployment[]>([]);
  const [servers, setServers] = useState<Server[]>([]);
  const [templates, setTemplates] = useState<DeploymentTemplate[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [volumePurges, setVolumePurges] = useState<VolumePurge[]>([]);
  const [plan, setPlan] = useState<Plan>();
  const [selected, setSelected] = useState<string>();
  const [showForm, setShowForm] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [templateEditor, setTemplateEditor] = useState<{
    template: DeploymentTemplate;
    deployment?: Deployment;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [deletingFromList, setDeletingFromList] = useState(false);
  const router = useRouter();
  const refresh = useCallback(async () => {
    try {
      const [deployments, ops, serverList, templateList, purgeList] =
        await Promise.all([
          resourceId
            ? apiRequest<Deployment>(
                `/deployments/${encodeURIComponent(resourceId)}`,
              ).then((item) => ({ items: [item], nextCursor: null }))
            : apiRequest<{ items: Deployment[]; nextCursor: string | null }>(
                cursor
                  ? `/deployments?cursor=${encodeURIComponent(cursor)}`
                  : "/deployments",
              ),
          apiRequest<{ items: Operation[] }>(
            resourceId
              ? `/operations?resourceKind=deployment&resourceId=${encodeURIComponent(resourceId)}`
              : "/operations?resourceKind=deployment",
          ).catch(() => ({
            items: [] as Operation[],
          })),
          apiRequest<{ items: Server[] }>("/servers").catch(() => ({
            items: [] as Server[],
          })),
          apiRequest<{ items: DeploymentTemplate[] }>("/deployments/templates")
            .then((result) => result.items)
            .catch(() => [] as DeploymentTemplate[]),
          resourceId
            ? apiRequest<{ items: VolumePurge[] }>(
                `/deployments/${encodeURIComponent(resourceId)}/volume-purges`,
              )
                .then((result) => result.items)
                .catch(() => [] as VolumePurge[])
            : Promise.resolve([] as VolumePurge[]),
        ]);
      setServices(deployments.items);
      setNextCursor(deployments.nextCursor);
      setOperations(ops.items);
      setServers(serverList.items);
      setTemplates(templateList);
      setVolumePurges(purgeList);
      setMessage("");
    } catch (failure) {
      setMessage(
        failure instanceof Error ? failure.message : t("Data unavailable."),
      );
    } finally {
      setLoaded(true);
    }
  }, [cursor, resourceId, t]);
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
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function removeFromList(service: Deployment) {
    setActionError("");
    setDeletingFromList(true);
    try {
      await apiRequest<Record<string, never>>(
        `/deployments/${encodeURIComponent(service.id)}`,
        { method: "DELETE" },
      );
      if (resourceId) router.push("/app/deployments");
      else await refresh();
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : t("Unable to delete from list."),
      );
    } finally {
      setDeletingFromList(false);
    }
  }

  async function prepareRemove(service: Deployment) {
    setActionError("");
    try {
      const prepared = await apiRequest<Plan>("/plans", {
        method: "POST",
        headers: { "Idempotency-Key": requestKey() },
        body: {
          kind: "service.remove",
          resourceId: service.id,
          baseGeneration: service.generation,
        },
      });
      setPlan(prepared);
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : t("Unable to build removal plan."),
      );
    }
  }

  const detail = resourceId
    ? services.find((item) => item.id === resourceId)
    : undefined;
  const serviceIds = new Set(services.map((service) => service.id));
  const deploymentOperations = operations.filter(
    (operation) =>
      operation.resourceKind === "deployment" ||
      (operation.resourceKind === undefined && operation.resourceId
        ? serviceIds.has(operation.resourceId)
        : false),
  );
  const detailServer = detail
    ? servers.find((server) => server.id === detail.serverId)
    : undefined;
  const detailBastion = detailServer?.connection?.bastionId
    ? servers.find((server) => server.id === detailServer.connection?.bastionId)
    : undefined;
  const detailTemplate = detail?.desiredSpec.template
    ? templates.find((entry) => entry.id === detail.desiredSpec.template?.id)
    : undefined;
  const detailOperations = resourceId
    ? deploymentOperations.filter(
        (operation) => operation.resourceId === resourceId,
      )
    : [];
  const recentOperations = deploymentOperations.filter(
    (operation) => operation.resourceId !== undefined,
  );

  return (
    <div className="grid min-w-0 gap-4">
      {resourceId && (
        <ResourceHeader
          {...(detail
            ? {
                description: `${detail.serverName} · ${detail.desiredSpec.image} · ${t("generation {generation}", { generation: detail.generation })}`,
              }
            : {})}
          href="/app/deployments"
          label={t("Deployments")}
          name={detail?.name}
          unavailable={Boolean(!detail && (loaded || message))}
        />
      )}
      {resourceId && !loaded && !message && <DeploymentDetailSkeleton />}
      {!resourceId && showCatalog && !templateEditor && (
        <TemplateGallery
          onClose={() => setShowCatalog(false)}
          onSelect={(template) => setTemplateEditor({ template })}
          templates={templates}
        />
      )}
      {!resourceId && templateEditor && (
        <div className={plan ? "hidden" : undefined}>
          <TemplateDeploymentForm
            key={`new-${templateEditor.template.id}`}
            onCancel={() => setTemplateEditor(null)}
            onPlan={(prepared) => setPlan(prepared)}
            servers={servers}
            template={templateEditor.template}
          />
        </div>
      )}
      {showForm && !resourceId && (
        <div className={plan ? "hidden" : undefined}>
          <DeploymentForm
            onCancel={() => {
              setShowForm(false);
            }}
            onPlan={(prepared) => {
              setPlan(prepared);
            }}
            servers={servers}
          />
        </div>
      )}
      {plan && (
        <PlanReview
          onApplied={(operationId) => {
            setPlan(undefined);
            setShowForm(false);
            setShowCatalog(false);
            setTemplateEditor(null);
            setSelected(operationId);
            void refresh();
          }}
          onCancel={() => setPlan(undefined)}
          plan={plan}
        />
      )}
      {message && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>
            {resourceId
              ? t("Deployment unavailable")
              : t("Deployments unavailable")}
          </AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{message}</p>
            <div>
              <Button onClick={() => void reload()} size="sm" variant="outline">
                {t("Try again")}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
      {actionError && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Action failed")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{actionError}</p>
          </AlertDescription>
        </Alert>
      )}
      {!resourceId && !loaded && !message && (
        <OperationsLoading label={t("Loading deployments…")} />
      )}
      {!resourceId && loaded && services.length === 0 && !message && (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              disabled={refreshing}
              onClick={() => void reload()}
              size="sm"
              variant="outline"
            >
              <RefreshCw aria-hidden="true" />
              {t("Refresh")}
            </Button>
            {editable && (
              <DeployMenu
                onCustom={() => {
                  setShowCatalog(false);
                  setTemplateEditor(null);
                  setShowForm(true);
                }}
                onTemplate={() => {
                  setShowForm(false);
                  setTemplateEditor(null);
                  setShowCatalog(true);
                }}
              />
            )}
          </div>
          <Card>
            <Empty>
              <EmptyMedia variant="icon">
                <Rocket aria-hidden="true" />
              </EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>{t("No deployments")}</EmptyTitle>
                <EmptyDescription>
                  {t(
                    "Deploy a tool from the catalog or configure a stateless service on a verified server to get started.",
                  )}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Card>
        </>
      )}
      {!resourceId && loaded && services.length > 0 && (
        <DeploymentList
          deployments={services}
          onRefresh={() => void reload()}
          toolbar={
            editable ? (
              <DeployMenu
                onCustom={() => {
                  setShowCatalog(false);
                  setTemplateEditor(null);
                  setShowForm(true);
                }}
                onTemplate={() => {
                  setShowForm(false);
                  setTemplateEditor(null);
                  setShowCatalog(true);
                }}
              />
            ) : undefined
          }
        />
      )}
      {!resourceId && (cursor || nextCursor) && (
        <div className="flex gap-2">
          {cursor && (
            <Button onClick={() => setCursor("")} size="sm" variant="outline">
              {t("First page")}
            </Button>
          )}
          {nextCursor && (
            <Button
              onClick={() => setCursor(nextCursor)}
              size="sm"
              variant="outline"
            >
              {t("Next page")}
            </Button>
          )}
        </div>
      )}
      {resourceId && loaded && !detail && !message && (
        <Card>
          <Empty>
            <EmptyMedia variant="icon">
              <Rocket aria-hidden="true" />
            </EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>{t("Deployment not found")}</EmptyTitle>
              <EmptyDescription>
                {t(
                  "This deployment no longer exists in this workspace or the address is incorrect.",
                )}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Card>
      )}
      {resourceId &&
        detail &&
        templateEditor &&
        templateEditor.deployment?.id === detail.id && (
          <div className={plan ? "hidden" : undefined}>
            <TemplateDeploymentForm
              key={`edit-${detail.id}`}
              deployment={detail}
              onCancel={() => setTemplateEditor(null)}
              onPlan={(prepared) => setPlan(prepared)}
              servers={servers}
              template={templateEditor.template}
            />
          </div>
        )}
      {resourceId && detail && showForm && (
        <div className={plan ? "hidden" : undefined}>
          <DeploymentForm
            deployment={detail}
            onCancel={() => {
              setShowForm(false);
            }}
            onPlan={(prepared) => setPlan(prepared)}
            servers={servers}
          />
        </div>
      )}
      {detail && (
        <DeploymentDetail
          accessPath={detailTemplate?.accessPath}
          bastionConnection={detailBastion?.connection ?? null}
          deletingFromList={deletingFromList}
          deployment={detail}
          editable={editable}
          onDeleteFromList={() => void removeFromList(detail)}
          onEdit={() => {
            const templateRef = detail.desiredSpec.template;
            const template = templateRef
              ? templates.find((entry) => entry.id === templateRef.id)
              : undefined;
            if (template) {
              setShowForm(false);
              setTemplateEditor({ template, deployment: detail });
              return;
            }
            setTemplateEditor(null);
            setShowForm(true);
          }}
          onPreflight={() => void refresh()}
          onRemove={() => void prepareRemove(detail)}
          onShowOperation={(operationId) => setSelected(operationId)}
          operations={detailOperations}
          onVolumePurged={() => void refresh()}
          serverConnection={detailServer?.connection ?? null}
          templateName={detailTemplate?.name}
          volumePurges={volumePurges}
        />
      )}
      {resourceId && selected && (
        <OperationPanel
          contextLabel={
            detail
              ? t("Deployment {name}", { name: detail.name })
              : t("Operation tracking")
          }
          onChanged={() => void refresh()}
          operationId={selected}
          writable={cancelable}
        />
      )}
      {!resourceId && recentOperations.length > 0 && (
        <Section title={t("Recent operations")}>
          <Table render={scrollableTableRegion(t("Recent operations"))}>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-0">{t("Operation")}</TableHead>
                <TableHead>{t("Resource")}</TableHead>
                <TableHead>{t("State")}</TableHead>
                <TableHead>{t("Date")}</TableHead>
                <TableHead className="pe-0 text-right">
                  {t("Tracking")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recentOperations.slice(0, 10).map((operation) => {
                const service = services.find(
                  (entry) => entry.id === operation.resourceId,
                );
                return (
                  <TableRow key={operation.id}>
                    <TableCell className="ps-0 font-medium text-sm">
                      {operationKindLabel(operation, t)}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {service?.name ?? t("Deleted resource")}
                    </TableCell>
                    <TableCell>
                      <StatusBadge value={operation.state} />
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {formatDate(operation.createdAt)}
                    </TableCell>
                    <TableCell className="pe-0 text-right">
                      <Button
                        onClick={() => setSelected(operation.id)}
                        size="xs"
                        variant="outline"
                      >
                        {t("View")}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Section>
      )}
      {!resourceId && selected && (
        <OperationPanel
          contextLabel={t("Operation tracking")}
          onChanged={() => void refresh()}
          operationId={selected}
          writable={cancelable}
        />
      )}
    </div>
  );
}

export function OperationTimeline({
  operationId,
  cancelable,
  accessRecovery = false,
  onChanged,
}: {
  operationId: string;
  cancelable: boolean;
  accessRecovery?: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations();
  return (
    <OperationPanel
      allowOperatorResume={accessRecovery}
      cancelable={cancelable}
      contextLabel={
        accessRecovery ? t("Access point") : t("Operation tracking")
      }
      onChanged={onChanged}
      operationId={operationId}
      writable={cancelable || accessRecovery}
    />
  );
}
