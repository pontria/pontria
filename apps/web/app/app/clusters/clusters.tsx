"use client";

import { postgresClusterDesired } from "@ha-manager/contracts";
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
  Database,
  Plus,
  RefreshCw,
  Search,
  Server as ServerIcon,
  Trash2,
  TriangleAlert,
  XIcon,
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
import { Spinner } from "@ha-manager/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@ha-manager/ui/table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useTranslations } from "../../../lib/i18n/client";
import { intlLocale } from "../../../lib/i18n/config";
import type { Translate } from "../../../lib/i18n/translate";
import {
  ClusterConfigManager,
  type ConfigPlan,
} from "../cluster-config-manager";
import { ClusterTabs } from "../cluster-tabs";
import { CopyButton } from "../copy-button";
import { Field, FormField } from "../field";
import {
  formatDateTime as formatDateTimeValue,
  getFormatLocale,
} from "../format";
import { Monitoring } from "../monitoring/monitoring";
import { PlanReviewPanel } from "../plan-review-panel";
import { ResourceHeader } from "../resource-list";
import { scrollableTableRegion } from "../scrollable-table-region";
import { Section } from "../section";
import { StatusBadge, statusLabel } from "../status-badge";
import { ClusterMaintenanceExtra } from "./cluster-maintenance-extra";

type Member = {
  memberName: string;
  serverId: string;
  serverName: string;
  failureDomain: string | null;
  actualRole: string;
  state: string;
  timeline: number | null;
  lagBytes: number | null;
  lastObservedAt: string | null;
};

type Consensus = {
  name: string;
  serverId: string;
  serverName: string;
  kind: string;
  state: string;
  lastObservedAt: string | null;
};

type Replication =
  | { mode: "asynchronous"; maximumLagOnFailoverBytes: number }
  | {
      mode: "synchronous";
      synchronousNodeCount: number;
      strict: boolean;
      maximumLagOnFailoverBytes: number;
    };

type DesiredSpec = {
  engine: "pg";
  name: string;
  versionRef: string;
  placement: {
    serverId: string;
    memberName: string;
    pgPort: number;
    patroniPort: number;
  }[];
  consensus: {
    serverId: string;
    name: string;
    clientPort: number;
    peerPort: number;
  }[];
  replication: Replication;
  fencing: { watchdogMode: string };
  resources: { memoryLimitMiB: number; cpuLimit: number; diskGiB: number };
  tls: { enabled: boolean };
  databases: { name: string; ownerRole: string }[];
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
  desiredSpec: DesiredSpec | null;
  observed: {
    checkedAt?: string;
    leaderName?: string | null;
    etcdHealthy?: string[];
    etcdQuorum?: boolean;
    etcdExpected?: number;
    members?: { name: string; patroniRole?: string }[];
  } | null;
  members: Member[];
  consensus: Consensus[];
  createdAt: string;
  updatedAt: string;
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
  blockingDetails?: { code: string; message: string }[];
  requiredConfirmation: string;
};

type Operation = {
  id: string;
  state: string;
  resourceKind?: string;
  resourceId?: string;
  cancelRequested?: boolean;
  errorCode?: string;
  errorMessage?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  steps: {
    id: string;
    state: string;
    actionKind: string;
    error?: { code: string; message: string };
  }[];
};

type DataTask = {
  id: string;
  kind: string;
  status: string;
  error: string | null;
};

const watchdogLabels: Record<string, string> = {
  auto: "Auto (uncertified)",
  off: "Off",
  required: "Required (blocks if not validated)",
};

function watchdogLabel(mode: string, t: Translate) {
  const label = watchdogLabels[mode];
  return label ? t(label) : mode;
}

const replicationPolicies: Record<
  "asynchronous" | "balanced" | "strict",
  { label: string; summary: string; detail: string }
> = {
  asynchronous: {
    label: "Available (asynchronous)",
    summary:
      "No replica acknowledgement is expected: writes remain available, but confirmed writes may be lost during a failover.",
    detail:
      "the primary commits without waiting for a replica. On failover, unreplicated writes may be lost (non-zero RPO).",
  },
  balanced: {
    label: "Balanced (sync)",
    summary:
      "Patroni waits for acknowledgement from the configured number of synchronous standbys; it may fall back to asynchronous if no standby is eligible.",
    detail:
      "writes wait for the configured synchronous standbys. If no standby is eligible, Patroni may fall back to asynchronous, with loss risk limited to the lag.",
  },
  strict: {
    label: "Durability first (strict)",
    summary:
      "Writes block while no eligible synchronous standby has acknowledged: no silent loss, reduced availability if replicas are missing.",
    detail:
      "without an eligible synchronous standby, writes block instead of falling back to asynchronous. No confirmed write is silently lost, at the cost of reduced availability.",
  },
};

function replicationHint(t: Translate) {
  return (
    <div className="grid gap-2">
      <p>{t("Trade-off between write availability and durability:")}</p>
      <ul className="grid list-disc gap-1.5 ps-4">
        {(["asynchronous", "balanced", "strict"] as const).map((policy) => (
          <li key={policy}>
            <strong className="font-semibold">
              {t(replicationPolicies[policy].label)}
            </strong>{" "}
            : {t(replicationPolicies[policy].detail)}
          </li>
        ))}
      </ul>
      <p>
        {t(
          "The number of synchronous standbys and the maximum lag refine the acknowledgement and promotion rule.",
        )}
      </p>
    </div>
  );
}

const watchdogPolicies: Record<
  "auto" | "off" | "required",
  { label: string; detail: string }
> = {
  auto: {
    label: "Auto (uncertified)",
    detail:
      "profile without anti-split-brain certification; no dedicated hardware validation is required.",
  },
  off: {
    label: "Off",
    detail: "hardware watchdog is disabled; no automatic fencing is expected.",
  },
  required: {
    label: "Required (blocks if not validated)",
    detail:
      "requires a validated hardware watchdog; preflight blocks until fencing is certified on the hosts.",
  },
};

function watchdogHint(t: Translate) {
  return (
    <div className="grid gap-2">
      <p>{t("Hardware fencing mode passed to Patroni:")}</p>
      <ul className="grid list-disc gap-1.5 ps-4">
        {(["auto", "off", "required"] as const).map((mode) => (
          <li key={mode}>
            <strong className="font-semibold">
              {t(watchdogPolicies[mode].label)}
            </strong>{" "}
            : {t(watchdogPolicies[mode].detail)}
          </li>
        ))}
      </ul>
      <p>
        {t(
          "None of these modes claims certified anti-split-brain protection in this version.",
        )}
      </p>
    </div>
  );
}

const blockingCheckLabels: Record<string, string> = {
  E_INVALID_REQUEST:
    "The plan request is invalid. Restart preparing the action.",
  E_UNAUTHORIZED: "Authentication is required to apply this plan.",
  E_FORBIDDEN: "Your role does not allow this action.",
  E_NOT_FOUND: "A resource referenced by the plan was not found.",
  E_CONFLICT:
    "A conflict prevents applying: name already in use, operation in progress or resource modified.",
  E_RATE_LIMIT: "Too many requests in a short time. Try again in a moment.",
  E_UNAVAILABLE: "The required service is temporarily unavailable.",
  E_PREFLIGHT_INVALID:
    "Unmet prerequisites: check server status, Docker and Compose, the target member and, in synchronous replication, synchronous standby eligibility.",
  E_SSH_UNREACHABLE:
    "A cluster server is unreachable over SSH. Check its diagnostic then restart the preview.",
  E_SSH_HOST_KEY_UNKNOWN: "The SSH host key is not yet verified on a server.",
  E_SSH_HOST_KEY_CHANGED:
    "The SSH host key has changed: verify the host before continuing.",
  E_SSH_AUTH: "SSH authentication refused on a cluster server.",
  E_SSH_PERMISSION: "The SSH account lacks required permissions on a server.",
  E_REMOTE_UNKNOWN:
    "The remote state could not be confirmed; an inspection is required.",
  E_PORT_CONFLICT:
    "A port required by the plan is already reserved or in use on a server. Free the port or choose another port.",
  E_QUORUM_UNSAFE:
    "etcd quorum lost or insufficient: restore quorum before any failover.",
  E_ROLE_AMBIGUOUS:
    "Member roles are ambiguous (multiple primaries or no identifiable primary).",
  E_BACKUP_REQUIRED: "A recent verified backup is required before this change.",
  E_STALE_PLAN:
    "The plan no longer matches the current generation. Re-run preparation.",
  E_UNSUPPORTED: "This topology change is not supported by this plan.",
  E_TLS: "A certificate or TLS configuration is invalid.",
  E_DRIFT:
    "Drift was detected between the declared state and the observed state.",
};

type PlanContext = {
  kind:
    | "cluster.switchover"
    | "cluster.restart"
    | "cluster.apply"
    | "cluster.config"
    | "cluster.reload";
  cluster: Cluster;
  targetMember: string;
};

function blockingCheckExplanation(
  code: string,
  context: PlanContext | undefined,
  t: Translate,
) {
  if (code === "E_PREFLIGHT_INVALID" && context) {
    const reasons: string[] = [];
    const { cluster, targetMember } = context;
    if (cluster.status !== "ready" || cluster.health !== "healthy") {
      reasons.push(
        t(
          "the cluster must be ready and healthy (currently {status} / {health})",
          {
            status: statusLabel(cluster.status, t),
            health: statusLabel(cluster.health, t),
          },
        ),
      );
    }
    const leaderName = cluster.observed?.leaderName ?? null;
    if (!leaderName) reasons.push(t("no primary server is identified"));
    if (context.kind === "cluster.switchover") {
      const target = cluster.members.find(
        (member) => member.memberName === targetMember,
      );
      if (!target) {
        reasons.push(
          t("target member {member} was not found", {
            member: targetMember,
          }),
        );
      } else if (
        target.actualRole !== "replica" ||
        target.memberName === leaderName
      ) {
        reasons.push(
          t(
            "target member {member} must be a replica (observed role: {role})",
            {
              member: targetMember,
              role: statusLabel(target.actualRole, t),
            },
          ),
        );
      }
      if (cluster.desiredSpec?.replication.mode === "synchronous") {
        const observedRole = cluster.observed?.members?.find(
          (member) => member.name === targetMember,
        )?.patroniRole;
        if (observedRole !== "sync_standby") {
          reasons.push(
            t(
              "in synchronous replication, Patroni only accepts a “sync_standby” candidate; {member} is observed as “{role}”",
              {
                member: targetMember,
                role: observedRole ?? t("unknown role"),
              },
            ),
          );
        }
      }
    }
    if (reasons.length > 0) {
      return t("Preflight blocked: {reasons}.", {
        reasons: reasons.join(" ; "),
      });
    }
  }
  const label = blockingCheckLabels[code];
  return label
    ? t(label)
    : t("Blocking prerequisite must be fixed before applying.");
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

function formatDate(value: string | null | undefined, t: Translate) {
  return formatDateTimeValue(value, t("None"));
}

function formatBytes(value: number | null, t: Translate) {
  if (value === null) return t("unknown");
  const locale = intlLocale(getFormatLocale());
  if (value < 1024) return `${value} ${t("B")}`;
  if (value < 1024 * 1024) {
    return `${(value / 1024).toLocaleString(locale, {
      maximumFractionDigits: 1,
    })} ${t("KB")}`;
  }
  return `${(value / (1024 * 1024)).toLocaleString(locale, {
    maximumFractionDigits: 1,
  })} ${t("MB")}`;
}

function replicationLabel(spec: DesiredSpec | null, t: Translate) {
  const replication = spec?.replication;
  if (!replication) return t("Unknown");
  if (replication.mode === "asynchronous") return t("Asynchronous");
  return replication.strict ? t("Strict synchronous") : t("Synchronous");
}

function replicationDetail(spec: DesiredSpec | null, t: Translate) {
  const replication = spec?.replication;
  if (!replication) return null;
  if (replication.mode === "asynchronous") {
    return t("Max lag before promotion: {bytes}", {
      bytes: formatBytes(replication.maximumLagOnFailoverBytes, t),
    });
  }
  const standbys = replication.synchronousNodeCount;
  const bytes = formatBytes(replication.maximumLagOnFailoverBytes, t);
  return standbys === 1
    ? t("1 synchronous standby · max lag {bytes}", { bytes })
    : t("{count} synchronous standbys · max lag {bytes}", {
        count: standbys,
        bytes,
      });
}

function replicationVariant(spec: DesiredSpec | null) {
  if (spec?.replication.mode === "synchronous" && spec.replication.strict) {
    return "info" as const;
  }
  return "outline" as const;
}

function quorumState(cluster: Cluster, t: Translate) {
  const healthyCount = cluster.observed?.etcdHealthy?.length ?? 0;
  const expected = cluster.observed?.etcdExpected ?? 3;
  const quorum = cluster.observed?.etcdQuorum;
  return {
    healthyCount,
    expected,
    value: quorum === undefined ? "unknown" : quorum ? "healthy" : "failed",
    label:
      quorum === undefined
        ? t("Quorum not checked")
        : quorum
          ? t("Quorum OK")
          : t("Quorum lost"),
  };
}

function engineSummary(cluster: Cluster, t: Translate) {
  const engine = `PostgreSQL${cluster.version ? ` ${cluster.version}` : ""}`;
  const members =
    cluster.members.length === 1
      ? t("1 member")
      : t("{count} members", { count: cluster.members.length });
  return `${engine} · ${members}`;
}

function clusterSummary(cluster: Cluster, t: Translate) {
  return t("{engine} · {replication} · generation {generation}", {
    engine: engineSummary(cluster, t),
    replication: replicationLabel(cluster.desiredSpec, t),
    generation: cluster.generation,
  });
}

async function request<T>(
  path: string,
  init:
    | { method?: string; headers?: Record<string, string>; body?: object }
    | undefined,
  fallbackMessage: string,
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
    throw new Error((body as { message?: string }).message ?? fallbackMessage);
  return body as T;
}

function key() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof crypto.getRandomValues === "function")
    crypto.getRandomValues(bytes);
  else
    for (let index = 0; index < bytes.length; index += 1)
      bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function clusterDesiredErrorMessage(
  issue: {
    path: PropertyKey[];
    message: string;
  },
  t: Translate,
) {
  const path = issue.path.map(String);
  const root = path[0];
  if (root === "name")
    return t(
      "The cluster name must start with a lowercase letter and contain only lowercase letters, digits, hyphens or underscores (63 characters max).",
    );
  if (root === "placement") {
    if (path.includes("memberName"))
      return t(
        "Each PostgreSQL member name must start with a lowercase letter and contain only lowercase letters, digits, hyphens or underscores.",
      );
    if (
      path.includes("pgPort") ||
      path.includes("patroniPort") ||
      issue.message.includes("differ")
    )
      return t(
        "PostgreSQL and Patroni ports must be integers between 1 and 65535 and differ for the same member.",
      );
    if (issue.message.includes("server")) return issue.message;
    return t("Select three distinct servers for the PostgreSQL members.");
  }
  if (root === "consensus") {
    if (path.includes("name"))
      return t(
        "Each etcd voter name must start with a lowercase letter and contain only lowercase letters, digits, hyphens or underscores.",
      );
    if (
      path.includes("clientPort") ||
      path.includes("peerPort") ||
      issue.message.includes("differ")
    )
      return t(
        "etcd client and peer ports must be integers between 1 and 65535 and differ for the same voter.",
      );
    if (issue.message.includes("server")) return issue.message;
    return t("Select three distinct servers for the etcd voters.");
  }
  if (root === "replication") {
    if (path.includes("synchronousNodeCount"))
      return t("The number of synchronous standbys must be 1 or 2.");
    return t(
      "The maximum lag before promotion must be a non-negative integer (in bytes).",
    );
  }
  if (root === "resources") {
    if (path.includes("cpuLimit"))
      return t(
        "CPU per member must be a positive number less than or equal to 64 (for example 0.5).",
      );
    return t(
      "Memory per member (MiB) and disk per member (GiB) must be positive integers.",
    );
  }
  if (root === "databases")
    return t(
      "The database and owner role must be valid identifiers (lowercase letters, digits or underscores, starting with a letter) and not reserved.",
    );
  if (root === "fencing") return t("Choose a valid watchdog mode.");
  return t("Check the form fields before previewing the plan.");
}

const planActionMeta: Record<string, { title: string; description: string }> = {
  clusterStage: {
    title: "Prepare files",
    description:
      "Upload Patroni, etcd, TLS, and pgBackRest configuration to the servers.",
  },
  clusterValidate: {
    title: "Validate configuration",
    description: "Check files and Docker Compose configuration before startup.",
  },
  clusterApply: {
    title: "Start nodes",
    description:
      "Create containers and start PostgreSQL, Patroni, and etcd services.",
  },
  clusterObserve: {
    title: "Observe cluster",
    description:
      "Wait for a single primary, etcd quorum, and streaming replicas.",
  },
  clusterProvision: {
    title: "Provision databases",
    description:
      "Create declared application roles and databases, then initialize pgBackRest.",
  },
  clusterSwitchover: {
    title: "Switch over primary",
    description:
      "Planned switchover to the target replica via the native Patroni API.",
  },
  clusterRestart: {
    title: "Restart member",
    description: "Controlled restart of the target member via the Patroni API.",
  },
  clusterConfig: {
    title: "Apply configuration",
    description:
      "Validate and apply custom settings, then reload members in a controlled way.",
  },
  clusterReload: {
    title: "Reload configuration",
    description:
      "Reload PostgreSQL configuration on all members via the Patroni API.",
  },
  prepare: {
    title: "Prepare operation",
    description: "Initial check of plan parameters.",
  },
};

function actionMeta(actionKind: string, t: Translate) {
  const meta = planActionMeta[actionKind];
  return meta
    ? { title: t(meta.title), description: t(meta.description) }
    : {
        title: t("Cluster step"),
        description: t("Technical step controlled by the plan."),
      };
}

type StepLike = {
  id: string;
  actionKind: string;
  state?: string;
  safetyClass?: string;
  error?: { code: string; message: string };
};

function groupSteps<T extends StepLike>(steps: T[]) {
  const groups: { actionKind: string; steps: T[] }[] = [];
  for (const step of steps) {
    const existing = groups.find(
      (group) => group.actionKind === step.actionKind,
    );
    if (existing) existing.steps.push(step);
    else groups.push({ actionKind: step.actionKind, steps: [step] });
  }
  return groups;
}

function stepTarget(
  step: StepLike,
  index: number,
  serverNames: Map<string, string>,
  t: Translate,
) {
  if (
    [
      "clusterObserve",
      "clusterProvision",
      "clusterConfig",
      "clusterReload",
      "prepare",
    ].includes(step.actionKind)
  )
    return null;
  const raw = step.id.includes(":")
    ? step.id.slice(step.id.indexOf(":") + 1)
    : "";
  if (!raw) return null;
  const known = serverNames.get(raw);
  if (known) return known;
  if (["clusterSwitchover", "clusterRestart"].includes(step.actionKind))
    return raw;
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(raw))
    return t("Server {index}", { index: index + 1 });
  return raw;
}

function humanErrorMessage(
  code: string | undefined,
  message: string | undefined,
  t: Translate,
) {
  const cleaned = message?.replace(/\s*\(E_[A-Z_]+\)\s*/g, " ").trim();
  if (code === "E_PREFLIGHT_INVALID" && cleaned && /docker/i.test(cleaned)) {
    return t(
      "Docker Engine and Compose are not available on a cluster server. Check the server diagnostic and restart the installation.",
    );
  }
  if (
    cleaned &&
    !/^The remote (cluster |Redis cluster )?action failed\.?$/i.test(cleaned) &&
    !/^(Cluster |Redis )?inspection failed\.?$/i.test(cleaned)
  ) {
    return cleaned;
  }
  const label = code ? blockingCheckLabels[code] : undefined;
  if (label) return t(label);
  return cleaned || t("The operation could not complete.");
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-foreground/70 text-xs">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

function planRisks(risks: string[], t: Translate) {
  const result: string[] = [];
  let failureDomains = false;
  for (const risk of risks) {
    if (/domaine de panne/i.test(risk)) {
      failureDomains = true;
      continue;
    }
    result.push(risk);
  }
  if (failureDomains)
    result.push(
      t(
        "Incomplete failure domains: physical distribution of data members and etcd voters is only partially guaranteed.",
      ),
    );
  return result;
}

function PlanReview({
  plan,
  context,
  serverNames,
  onApplied,
  onCancel,
}: {
  plan: Plan;
  context: PlanContext | undefined;
  serverNames: Map<string, string>;
  onApplied: (operationId: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  async function apply() {
    const result = await request<{ operationId: string }>(
      `/plans/${plan.planId}/apply`,
      {
        method: "POST",
        headers: {
          "Idempotency-Key": key(),
          "If-Match": `"${plan.baseGeneration}"`,
        },
        body: {
          specHash: plan.specHash,
          baseGeneration: plan.baseGeneration,
          approval: { confirmed: true as const },
        },
      },
      t("The panel could not process the request."),
    );
    onApplied(result.operationId);
  }
  const blockingItems = plan.blockingChecks.flatMap((check) => {
    const details =
      plan.blockingDetails?.filter((detail) => detail.code === check) ?? [];
    return details.length > 0
      ? details.map((detail) => detail.message)
      : [blockingCheckExplanation(check, context, t)];
  });
  return (
    <PlanReviewPanel
      title={t("PostgreSQL plan review")}
      plan={plan}
      phases={groupSteps(plan.steps).map((group) => ({
        key: group.actionKind,
        ...actionMeta(group.actionKind, t),
        safety: group.steps[0]?.safetyClass,
        targets: [
          ...new Set(
            group.steps
              .map((step, index) => stepTarget(step, index, serverNames, t))
              .filter((target): target is string => Boolean(target)),
          ),
        ],
      }))}
      blockers={[...new Set(blockingItems)]}
      risks={planRisks(plan.risks, t)}
      confirmationLabel={t(
        "I confirm applying this plan to the target cluster.",
      )}
      confirmationHint={t(
        "Applying will run the phases above on the target cluster.",
      )}
      blockedHint={t(
        "Confirmation is disabled while blocking prerequisites exist. Back returns you to the form with your values kept.",
      )}
      onCancel={onCancel}
      onApply={apply}
    />
  );
}

type OperationEvent = {
  id: number;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
};

type JournalLevel = "info" | "success" | "warning" | "error";

type JournalLine = {
  id: number;
  at: string;
  level: JournalLevel;
  message: string;
};

const journalEventTypes = [
  "operation.queued",
  "operation.state",
  "operation.cancel_requested",
  "operation.resumed",
  "operation.inspection_pending",
  "operation.waiting_operator",
  "step.started",
  "step.succeeded",
  "step.failed",
  "step.unknown",
  "step.recovered",
  "step.retry_after_inspection",
  "observation",
];

function journalTimeFormatter() {
  return new Intl.DateTimeFormat(intlLocale(getFormatLocale()), {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone: "UTC",
  });
}

function journalTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "--:--:--"
    : journalTimeFormatter().format(date);
}

const journalLevelClass: Record<JournalLevel, string> = {
  info: "text-foreground/90",
  success: "text-success-foreground",
  warning: "text-warning-foreground",
  error: "text-destructive-foreground",
};

function journalTarget(
  stepKey: string,
  actionKind: string,
  operation: Operation | undefined,
  serverNames: Map<string, string>,
  t: Translate,
) {
  const group = (operation?.steps ?? []).filter(
    (step) => step.actionKind === actionKind,
  );
  const index = group.findIndex((step) => step.id === stepKey);
  return stepTarget(
    { id: stepKey, actionKind },
    Math.max(index, 0),
    serverNames,
    t,
  );
}

function buildJournalLines(
  events: OperationEvent[],
  operation: Operation | undefined,
  serverNames: Map<string, string>,
  t: Translate,
) {
  const lines: JournalLine[] = [];
  const stepById = new Map(
    (operation?.steps ?? []).map((step) => [step.id, step]),
  );
  for (const event of events) {
    const payload = event.payload ?? {};
    const stepKey = typeof payload.step === "string" ? payload.step : "";
    const step = stepKey ? stepById.get(stepKey) : undefined;
    const actionKind =
      typeof payload.action === "string"
        ? payload.action
        : (step?.actionKind ?? "");
    const title = actionKind ? actionMeta(actionKind, t).title : "";
    const target =
      stepKey && actionKind
        ? journalTarget(stepKey, actionKind, operation, serverNames, t)
        : null;
    const suffix = target ? t(" on {target}", { target }) : "";
    const phase = title
      ? t("the “{title}” phase", { title })
      : t("the operation");
    let level: JournalLevel = "info";
    let message = "";
    switch (event.type) {
      case "operation.queued":
        message = t("Operation queued.");
        break;
      case "operation.resumed":
        message = t("Operation restarted: it has been requeued.");
        break;
      case "operation.cancel_requested":
        level = "warning";
        message = t("Operation stop requested.");
        break;
      case "operation.waiting_operator":
        level = "warning";
        message = t("Operator approval required to continue the operation.");
        break;
      case "operation.state": {
        const state = typeof payload.state === "string" ? payload.state : "";
        if (state === "queued") message = t("Operation queued.");
        else if (state === "running") message = t("Operation running.");
        else if (state === "succeeded") {
          level = "success";
          message = t("Operation completed successfully.");
        } else if (state === "failed") {
          level = "error";
          const code =
            typeof payload.errorCode === "string"
              ? payload.errorCode
              : operation?.errorCode;
          const detail = code
            ? humanErrorMessage(
                code,
                operation?.errorCode === code
                  ? operation.errorMessage
                  : undefined,
                t,
              )
            : undefined;
          message = detail
            ? t("The operation failed: {detail}", { detail })
            : t("The operation failed.");
        } else if (state === "canceled") {
          level = "warning";
          message = t("Operation canceled.");
        } else if (state === "blocked") {
          level = "warning";
          message = t(
            "Operation interrupted: a remote inspection is required.",
          );
        } else if (state === "waiting_operator") {
          level = "warning";
          message = t("Operation waiting for operator action.");
        } else if (state === "waiting_connection") {
          level = "warning";
          message = t("Operation waiting to reconnect to the server.");
        } else {
          message = t("Operation state updated.");
        }
        break;
      }
      case "step.started": {
        const attempt =
          typeof payload.attempt === "number" ? payload.attempt : 1;
        message =
          attempt > 1
            ? t("Retry ({attempt}) of {phase}{suffix}.", {
                attempt,
                phase,
                suffix,
              })
            : t("Starting {phase}{suffix}.", { phase, suffix });
        break;
      }
      case "step.succeeded":
        level = "success";
        message = title
          ? t("Phase “{title}” completed{suffix}.", { title, suffix })
          : t("Step completed{suffix}.", { suffix });
        break;
      case "step.failed": {
        level = "error";
        const code =
          typeof payload.code === "string" ? payload.code : step?.error?.code;
        const detail = code
          ? humanErrorMessage(code, step?.error?.message, t)
          : undefined;
        message = detail
          ? t("Failure of {phase}{suffix}: {detail}", {
              phase,
              suffix,
              detail,
            })
          : t("Failure of {phase}{suffix}.", { phase, suffix });
        break;
      }
      case "step.unknown":
        level = "warning";
        message = t(
          "Uncertain result for {phase}{suffix}. Remote inspection is required.",
          { phase, suffix },
        );
        break;
      case "operation.inspection_pending":
        level = "warning";
        if (payload.parked === true) {
          message = t(
            "Remote inspection paused after several attempts for {phase}{suffix}. Restart the inspection or stop the operation.",
            { phase, suffix },
          );
        } else {
          message = t("Remote inspection in progress for {phase}{suffix}.", {
            phase,
            suffix,
          });
        }
        break;
      case "step.recovered": {
        level = "success";
        const outcome =
          typeof payload.outcome === "string" ? payload.outcome : "";
        if (outcome === "confirmed") {
          message = t("Inspection confirmed: {phase}{suffix} is complete.", {
            phase,
            suffix,
          });
        } else if (outcome === "observed") {
          message = t(
            "Inspection confirmed: observed state matches for {phase}{suffix}.",
            { phase, suffix },
          );
        } else {
          message = t("Inspection confirmed for {phase}{suffix}.", {
            phase,
            suffix,
          });
        }
        break;
      }
      case "step.retry_after_inspection": {
        const outcome =
          typeof payload.outcome === "string" ? payload.outcome : "";
        const subject = title
          ? t("The “{title}” phase", { title })
          : t("The step");
        if (outcome === "absent") {
          message = t(
            "Inspection confirmed: the action had not been applied. {subject}{suffix} will be replayed.",
            { subject, suffix },
          );
        } else if (outcome === "retry") {
          level = "warning";
          message = t(
            "Inspection: the state is not compliant yet. {subject}{suffix} will be checked again.",
            { subject, suffix },
          );
        } else {
          message = t("Inspection complete: {phase}{suffix} will be resumed.", {
            phase,
            suffix,
          });
        }
        break;
      }
      case "observation": {
        const health = typeof payload.health === "string" ? payload.health : "";
        level = "success";
        message = health
          ? t("Resource observation complete: status {status}.", {
              status: statusLabel(health, t),
            })
          : t("Resource observation complete.");
        break;
      }
      default:
        break;
    }
    if (message) {
      lines.push({ id: event.id, at: event.createdAt, level, message });
    }
  }
  return lines;
}

function OperationStepIcon({ state }: { state: string }) {
  const t = useTranslations();
  if (state === "queued" || state === "running") {
    return (
      <Spinner
        aria-label={t("Operation in progress")}
        className="size-4 shrink-0 text-muted-foreground"
      />
    );
  }
  if (state === "succeeded") {
    return (
      <CheckCircle2
        aria-hidden="true"
        className="size-4 shrink-0 text-success-foreground"
      />
    );
  }
  if (state === "failed") {
    return (
      <TriangleAlert
        aria-hidden="true"
        className="size-4 shrink-0 text-destructive-foreground"
      />
    );
  }
  if (
    state === "blocked" ||
    state === "waiting_operator" ||
    state === "waiting_connection"
  ) {
    return (
      <TriangleAlert
        aria-hidden="true"
        className="size-4 shrink-0 text-warning-foreground"
      />
    );
  }
  if (state === "canceled") {
    return (
      <XIcon
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
    );
  }
  return (
    <Spinner
      aria-label={t("Step in progress")}
      className="size-4 shrink-0 text-muted-foreground"
    />
  );
}

function OperationPanel({
  operationId,
  writable,
  serverNames,
  onChanged,
}: {
  operationId: string;
  writable: boolean;
  serverNames: Map<string, string>;
  onChanged: () => void;
}) {
  const t = useTranslations();
  const [operation, setOperation] = useState<Operation>();
  const [events, setEvents] = useState<OperationEvent[]>([]);
  const [busy, setBusy] = useState<"resume" | "cancel" | null>(null);
  const [message, setMessage] = useState("");
  const [connectionError, setConnectionError] = useState(false);
  const [journalSettled, setJournalSettled] = useState(false);
  const [journalTruncated, setJournalTruncated] = useState(false);
  const [following, setFollowing] = useState(true);
  const [streamToken, setStreamToken] = useState(0);
  const journalRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef(false);
  const previousOperationId = useRef(operationId);
  const state = operation?.state ?? "";
  const steps = operation?.steps ?? [];
  const terminal = ["succeeded", "failed", "canceled"].includes(state);
  const operationReady = Boolean(operation);
  useEffect(() => {
    terminalRef.current = terminal;
  }, [terminal]);
  const refresh = useCallback(async () => {
    try {
      setOperation(
        await request<Operation>(
          `/operations/${operationId}`,
          undefined,
          t("The panel could not process the request."),
        ),
      );
    } catch {
      /* keep previous snapshot */
    }
  }, [operationId, t]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 1200);
    return () => clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    if (previousOperationId.current === operationId) return;
    previousOperationId.current = operationId;
    setEvents([]);
    setConnectionError(false);
    setJournalSettled(false);
    setJournalTruncated(false);
    setFollowing(true);
  }, [operationId]);
  useEffect(() => {
    const source = new EventSource(
      `/api/v1/operations/${encodeURIComponent(operationId)}/events?lastEventId=0&stream=${streamToken}`,
    );
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const markSettled = () => {
      setJournalSettled(true);
      clearTimeout(settleTimer);
    };
    source.onopen = () => {
      setConnectionError(false);
      clearTimeout(settleTimer);
      settleTimer = setTimeout(markSettled, 500);
    };
    source.onerror = () => {
      if (terminalRef.current) {
        source.close();
        setConnectionError(false);
      } else {
        setConnectionError(true);
      }
      markSettled();
    };
    const onEvent = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(event.data) as OperationEvent;
        setEvents((previous) => {
          if (previous.some((entry) => entry.id === parsed.id)) return previous;
          const next = [...previous, parsed].sort((a, b) => a.id - b.id);
          if (next.length > 200) {
            setJournalTruncated(true);
            return next.slice(-200);
          }
          return next;
        });
        markSettled();
      } catch {
        /* ignore malformed event */
      }
    };
    source.onmessage = onEvent;
    for (const type of journalEventTypes)
      source.addEventListener(type, onEvent);
    return () => {
      clearTimeout(settleTimer);
      source.close();
    };
  }, [operationId, streamToken]);
  const journalLines = buildJournalLines(events, operation, serverNames, t);
  const journalLineCount = journalLines.length;
  const journalText = journalLines
    .map((line) => `${journalTime(line.at)} ${line.message}`)
    .join("\n");
  const scrollJournalToBottom = useCallback(() => {
    const viewport = journalRef.current?.querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    );
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, []);
  useEffect(() => {
    if (!operationReady || !following || journalLineCount === 0) return;
    scrollJournalToBottom();
  }, [following, journalLineCount, operationReady, scrollJournalToBottom]);
  useEffect(() => {
    if (!operationReady) return;
    const viewport = journalRef.current?.querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    );
    if (!viewport) return;
    const onScroll = () => {
      const atBottom =
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 24;
      setFollowing(atBottom);
    };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    return () => viewport.removeEventListener("scroll", onScroll);
  }, [operationReady]);
  const hasUnknown = steps.some((step) => step.state === "unknown");
  const isInstall = steps.some((step) =>
    ["clusterStage", "clusterApply", "clusterProvision"].includes(
      step.actionKind,
    ),
  );
  const failed = state === "failed" || (state === "blocked" && !hasUnknown);
  const inspectRunning = state === "blocked" && hasUnknown;
  const inspectParked = state === "waiting_operator" && hasUnknown;
  const canResume =
    writable &&
    !hasUnknown &&
    ["failed", "blocked", "waiting_connection"].includes(state);
  const canInspect = writable && inspectParked;
  const canCancel =
    writable && !terminal && operation?.cancelRequested !== true;
  const succeededCount = steps.filter(
    (step) => step.state === "succeeded",
  ).length;
  const currentStep =
    steps.find((step) => step.state === "running") ??
    steps.find((step) => step.state === "failed" || step.state === "unknown") ??
    steps.find((step) => step.state === "pending") ??
    steps[steps.length - 1];
  const currentMeta = currentStep
    ? actionMeta(currentStep.actionKind, t)
    : null;
  const progressPercent =
    steps.length > 0 ? Math.round((succeededCount / steps.length) * 100) : 0;
  const progressTone =
    state === "succeeded"
      ? "bg-success"
      : state === "failed"
        ? "bg-destructive"
        : state === "blocked" ||
            state === "waiting_operator" ||
            state === "waiting_connection"
          ? "bg-warning"
          : state === "canceled"
            ? "bg-muted-foreground"
            : "bg-primary";
  async function act(path: "resume" | "cancel") {
    setBusy(path);
    setMessage("");
    try {
      await request(
        `/operations/${encodeURIComponent(operationId)}/${path}`,
        {
          method: "POST",
        },
        t("The panel could not process the request."),
      );
      if (path === "resume") setStreamToken((value) => value + 1);
      await refresh();
      onChanged();
    } catch (failure) {
      setMessage(
        failure instanceof Error
          ? failure.message
          : path === "cancel"
            ? t("Unable to stop the operation.")
            : t("Unable to resume the operation."),
      );
    } finally {
      setBusy(null);
    }
  }
  return (
    <Section
      status={operation ? <StatusBadge value={operation.state} /> : undefined}
      title={t("Operation")}
    >
      <div className="grid gap-4 text-sm">
        {operation ? (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
              <span>
                {isInstall
                  ? t("Cluster installation")
                  : t("Operation tracking")}
              </span>
              {steps.length > 0 && (
                <span className="tabular-nums">
                  {t("· {done}/{total} steps completed", {
                    done: succeededCount,
                    total: steps.length,
                  })}
                </span>
              )}
              {operation.startedAt && (
                <span>
                  {t("· Started on {date}", {
                    date: formatDate(operation.startedAt, t),
                  })}
                </span>
              )}
              {operation.finishedAt && (
                <span>
                  {t("· Finished on {date}", {
                    date: formatDate(operation.finishedAt, t),
                  })}
                </span>
              )}
            </div>
            {operation.errorMessage && (
              <Alert variant={state === "blocked" ? "warning" : "error"}>
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>
                  {state === "blocked"
                    ? t("Operation interrupted")
                    : t("The operation did not complete")}
                </AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {humanErrorMessage(
                      operation.errorCode,
                      operation.errorMessage,
                      t,
                    )}
                  </p>
                  {failed && (
                    <p className="text-xs">
                      {t(
                        "Fix the cause shown above, then restart the operation.",
                      )}
                    </p>
                  )}
                </AlertDescription>
              </Alert>
            )}
            {inspectRunning && (
              <Alert variant="warning">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Remote inspection in progress")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {t(
                      "The result of a step is uncertain. The worker checks the server's actual state before any resume.",
                    )}
                  </p>
                </AlertDescription>
              </Alert>
            )}
            {inspectParked && (
              <Alert variant="warning">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Remote inspection required")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {t(
                      "Automatic inspection could not complete. Check SSH access to the server, then restart the inspection or stop the operation.",
                    )}
                  </p>
                </AlertDescription>
              </Alert>
            )}
            {operation.cancelRequested && !terminal && (
              <Alert variant="info">
                <RefreshCw aria-hidden="true" className="animate-spin" />
                <AlertTitle>{t("Stop requested")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {t(
                      "The operation stops after the current step. Steps not executed will be skipped.",
                    )}
                  </p>
                </AlertDescription>
              </Alert>
            )}
            {steps.length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
                {t("No steps recorded.")}
              </p>
            ) : (
              <div className="grid gap-3">
                {currentMeta && (
                  <div className="flex items-center gap-2">
                    <OperationStepIcon state={state} />
                    <h3 className="font-medium text-sm">{currentMeta.title}</h3>
                  </div>
                )}
                <div className="grid gap-2">
                  <div
                    aria-label={t("Operation progress")}
                    aria-valuemax={steps.length}
                    aria-valuemin={0}
                    aria-valuenow={succeededCount}
                    aria-valuetext={t("{done} of {total} steps completed", {
                      done: succeededCount,
                      total: steps.length,
                    })}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                  >
                    <div
                      className={`h-full rounded-full transition-[width] ${progressTone}`}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  {currentMeta && (
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      {currentMeta.description}
                    </p>
                  )}
                </div>
              </div>
            )}
            <section className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <h3 className="font-medium text-sm">{t("Log")}</h3>
                  {journalLines.length > 0 && (
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {journalTruncated
                        ? t("Last 200 lines")
                        : journalLines.length === 1
                          ? t("1 line")
                          : t("{count} lines", {
                              count: journalLines.length,
                            })}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {!following && journalLines.length > 0 && (
                    <Button
                      onClick={() => {
                        setFollowing(true);
                        scrollJournalToBottom();
                      }}
                      size="xs"
                      variant="outline"
                    >
                      {t("Follow log")}
                    </Button>
                  )}
                  {journalLines.length > 0 && (
                    <CopyButton label={t("Copy log")} value={journalText} />
                  )}
                </div>
              </div>
              {connectionError && !terminal && (
                <p className="text-muted-foreground text-xs" role="status">
                  {t(
                    "Live stream reconnecting; operation tracking continues automatically.",
                  )}
                </p>
              )}
              <div className="min-w-0" ref={journalRef}>
                <ScrollArea
                  className="h-64 w-full min-w-0 rounded-lg border bg-muted/40"
                  overscrollContain
                >
                  {journalLines.length === 0 ? (
                    <div className="grid min-h-56 place-items-center p-4 text-center">
                      {!journalSettled ? (
                        <p
                          className="text-muted-foreground text-xs"
                          role="status"
                        >
                          {t("Loading log…")}
                        </p>
                      ) : connectionError && !terminal ? (
                        <p className="text-muted-foreground text-xs">
                          {t(
                            "Log temporarily unavailable. Operation tracking continues automatically.",
                          )}
                        </p>
                      ) : (
                        <p className="text-muted-foreground text-xs">
                          {t("No lines recorded yet.")}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div
                      aria-label={t("Operation log")}
                      aria-live="polite"
                      aria-relevant="additions"
                      className="p-3 font-mono text-xs leading-relaxed"
                      role="log"
                    >
                      <ol className="grid gap-1">
                        {journalLines.map((line) => (
                          <li
                            className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2"
                            key={line.id}
                          >
                            <time
                              className="text-foreground/70 tabular-nums"
                              dateTime={line.at}
                            >
                              {journalTime(line.at)}
                            </time>
                            <span
                              className={`wrap-anywhere ${journalLevelClass[line.level]}`}
                            >
                              {line.message}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </ScrollArea>
              </div>
            </section>
          </>
        ) : (
          <div className="grid gap-2" role="status">
            <p className="text-muted-foreground text-sm">
              {t("Loading operation…")}
            </p>
            <Skeleton className="h-16 w-full rounded-lg" />
          </div>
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
        {(canResume || canInspect || canCancel) && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            {canInspect && (
              <Button
                disabled={busy !== null}
                loading={busy === "resume"}
                onClick={() => void act("resume")}
              >
                {t("Restart inspection")}
              </Button>
            )}
            {canResume && (
              <Button
                disabled={busy !== null}
                loading={busy === "resume"}
                onClick={() => void act("resume")}
              >
                {isInstall ? t("Restart installation") : t("Resume operation")}
              </Button>
            )}
            {canCancel && (
              <Button
                disabled={busy !== null}
                loading={busy === "cancel"}
                onClick={() => void act("cancel")}
                variant="destructive-outline"
              >
                {t("Stop operation")}
              </Button>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}

function ClusterWizard({
  servers,
  onPlan,
  onCancel,
}: {
  servers: Server[];
  onPlan: (plan: Plan) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const replicationId = useId();
  const watchdogId = useId();
  const [replication, setReplication] = useState<
    "asynchronous" | "balanced" | "strict"
  >("strict");
  const [watchdog, setWatchdog] = useState<"auto" | "off" | "required">("auto");
  const [dataServers, setDataServers] = useState<(string | null)[]>([
    servers[0]?.id ?? null,
    servers[1]?.id ?? null,
    servers[2]?.id ?? null,
  ]);
  const [consensusServers, setConsensusServers] = useState<(string | null)[]>([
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
    const numberValue = (name: string) => {
      const raw = value(name).replace(",", ".");
      return raw === "" ? Number.NaN : Number(raw);
    };
    const databaseName = value("databaseName");
    const ownerRole = value("ownerRole");
    const desired = {
      engine: "pg" as const,
      name: value("name"),
      versionRef: "catalog:postgres-18.7" as const,
      placement: [0, 1, 2].map((index) => ({
        serverId: dataServers[index],
        memberName: value(`memberName${index}`),
        pgPort: numberValue(`pgPort${index}`),
        patroniPort: numberValue(`patroniPort${index}`),
      })),
      consensus: [0, 1, 2].map((index) => ({
        serverId: consensusServers[index],
        name: value(`etcdName${index}`),
        clientPort: numberValue(`clientPort${index}`),
        peerPort: numberValue(`peerPort${index}`),
      })),
      replication:
        replication === "asynchronous"
          ? {
              mode: "asynchronous" as const,
              maximumLagOnFailoverBytes: numberValue("maximumLag"),
            }
          : {
              mode: "synchronous" as const,
              synchronousNodeCount: numberValue("synchronousNodeCount"),
              strict: replication === "strict",
              maximumLagOnFailoverBytes: numberValue("maximumLag"),
            },
      fencing: { watchdogMode: watchdog },
      resources: {
        memoryLimitMiB: numberValue("memoryLimitMiB"),
        cpuLimit: numberValue("cpuLimit"),
        diskGiB: numberValue("diskGiB"),
      },
      tls: { enabled: true as const },
      databases:
        databaseName && ownerRole ? [{ name: databaseName, ownerRole }] : [],
    };
    const validation = postgresClusterDesired.safeParse(desired);
    if (!validation.success) {
      const issue = validation.error.issues[0];
      setMessage(
        issue
          ? clusterDesiredErrorMessage(issue, t)
          : t("Check the form fields before previewing the plan."),
      );
      setPending(false);
      return;
    }
    try {
      const plan = await request<Plan>(
        "/plans",
        {
          method: "POST",
          headers: { "Idempotency-Key": key() },
          body: {
            kind: "cluster.apply",
            resourceId: key(),
            baseGeneration: 1,
            desired: validation.data,
          },
        },
        t("The panel could not process the request."),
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
      <Section title={t("New PostgreSQL HA cluster")}>
        <Alert variant="warning">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Three verified servers required")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>
              {t(
                "Three verified servers are required. The failure domains provided are used as a warning for HA distribution.",
              )}
            </p>
          </AlertDescription>
        </Alert>
      </Section>
    );
  }
  return (
    <Section title={t("New PostgreSQL HA cluster")}>
      <form className="grid gap-5" onSubmit={submit}>
        <p className="text-muted-foreground text-sm">
          {t(
            "Define replication, placement of the three Patroni members and three etcd voters, then preview the plan before applying.",
          )}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            description={t(
              "Unique name in this workspace, lowercase (letters, digits, hyphens and underscores, 63 characters max). It identifies the cluster, its Docker volumes and secrets.",
            )}
            label={t("Cluster name")}
            name="name"
            placeholder="pg-lab"
          />
          <FormField
            description={t(replicationPolicies[replication].summary)}
            hint={replicationHint(t)}
            htmlFor={replicationId}
            label={t("Replication policy")}
            required
          >
            <Select
              items={[
                {
                  value: "asynchronous",
                  label: t("Available (asynchronous)"),
                },
                { value: "balanced", label: t("Balanced (sync)") },
                {
                  value: "strict",
                  label: t("Durability first (strict)"),
                },
              ]}
              onValueChange={(next) => {
                if (
                  next === "asynchronous" ||
                  next === "balanced" ||
                  next === "strict"
                )
                  setReplication(next);
              }}
              value={replication}
            >
              <SelectTrigger id={replicationId}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="asynchronous">
                  {t("Available (asynchronous)")}
                </SelectItem>
                <SelectItem value="balanced">{t("Balanced (sync)")}</SelectItem>
                <SelectItem value="strict">
                  {t("Durability first (strict)")}
                </SelectItem>
              </SelectPopup>
            </Select>
          </FormField>
          <Field
            defaultValue="1"
            hint={t(
              "Number of synchronous replicas whose acknowledgement is expected in synchronous mode (1 or 2). Ignored in asynchronous mode.",
            )}
            label={t("Synchronous standbys")}
            name="synchronousNodeCount"
            type="number"
          />
          <Field
            defaultValue="4096"
            hint={t(
              "Maximum gap (in bytes) tolerated before promoting a replica during a failover.",
            )}
            label={t("Max lag before promotion (bytes)")}
            name="maximumLag"
            type="number"
          />
        </div>
        <fieldset className="grid gap-3 rounded-lg border p-3">
          <legend className="px-1 font-medium text-sm">
            {t("PostgreSQL data placement")}
          </legend>
          {[0, 1, 2].map((index) => (
            <div
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              key={index}
            >
              <FormField
                hint={t(
                  "Verified server hosting this member's PostgreSQL/Patroni container. A server can host only one data member of the cluster; ports must remain free on the host.",
                )}
                htmlFor={`data-server-${index}`}
                label={t("Data server {index}", { index: index + 1 })}
              >
                <Select
                  items={options}
                  onValueChange={(next) =>
                    setDataServers((previous) =>
                      previous.map((item, at) => (at === index ? next : item)),
                    )
                  }
                  value={dataServers[index] ?? null}
                >
                  <SelectTrigger id={`data-server-${index}`}>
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
              </FormField>
              <Field
                defaultValue={
                  ["pg-one", "pg-two", "pg-three"][index] ??
                  `pg-node-${index + 1}`
                }
                hint={t(
                  "Stable Patroni member name (lowercase letters, digits, hyphens and underscores, starting with a letter). It identifies volumes and topology and must not change after creation.",
                )}
                label={t("Member name")}
                name={`memberName${index}`}
              />
              <Field
                defaultValue="5432"
                hint={t(
                  "TCP port listened on by PostgreSQL on this server (5432 by default). It must be free on the host and differ from other reserved cluster ports.",
                )}
                label={t("PostgreSQL port")}
                name={`pgPort${index}`}
                type="number"
              />
              <Field
                defaultValue="8008"
                hint={t(
                  "Patroni REST API TCP port (8008 by default), used for observations, restarts and switchovers. It must differ from the PostgreSQL port and remain free on the host.",
                )}
                label={t("Patroni port")}
                name={`patroniPort${index}`}
                type="number"
              />
            </div>
          ))}
        </fieldset>
        <fieldset className="grid gap-3 rounded-lg border p-3">
          <legend className="px-1 font-medium text-sm">
            {t("etcd (DCS) placement")}
          </legend>
          {[0, 1, 2].map((index) => (
            <div
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              key={index}
            >
              <FormField
                hint={t(
                  "Verified server hosting this etcd voter. A server can host only one etcd voter of the cluster; it can also host a PostgreSQL member if ports differ. All three voters must remain reachable to maintain quorum.",
                )}
                htmlFor={`etcd-server-${index}`}
                label={t("etcd server {index}", { index: index + 1 })}
              >
                <Select
                  items={options}
                  onValueChange={(next) =>
                    setConsensusServers((previous) =>
                      previous.map((item, at) => (at === index ? next : item)),
                    )
                  }
                  value={consensusServers[index] ?? null}
                >
                  <SelectTrigger id={`etcd-server-${index}`}>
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
              </FormField>
              <Field
                defaultValue={
                  ["etcd-one", "etcd-two", "etcd-three"][index] ??
                  `etcd-node-${index + 1}`
                }
                hint={t(
                  "Stable voter name in the etcd cluster (lowercase letters, digits, hyphens and underscores, starting with a letter). It identifies the DCS consensus member.",
                )}
                label={t("Voter name")}
                name={`etcdName${index}`}
              />
              <Field
                defaultValue="2379"
                hint={t(
                  "etcd client TCP port (2379 by default), used by Patroni to read and write the DCS. It must differ from the peer port and remain free on the host.",
                )}
                label={t("etcd client port")}
                name={`clientPort${index}`}
                type="number"
              />
              <Field
                defaultValue="2380"
                hint={t(
                  "etcd voter communication TCP port (2380 by default). It must differ from the client port and not collide with PostgreSQL ports on the same server.",
                )}
                label={t("etcd peer port")}
                name={`peerPort${index}`}
                type="number"
              />
            </div>
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormField
            hint={watchdogHint(t)}
            htmlFor={watchdogId}
            label={t("Watchdog")}
            required
          >
            <Select
              items={[
                { value: "auto", label: t("Auto (uncertified)") },
                { value: "off", label: t("Off") },
                {
                  value: "required",
                  label: t("Required (blocks if not validated)"),
                },
              ]}
              onValueChange={(next) => {
                if (next === "auto" || next === "off" || next === "required")
                  setWatchdog(next);
              }}
              value={watchdog}
            >
              <SelectTrigger id={watchdogId}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="auto">{t("Auto (uncertified)")}</SelectItem>
                <SelectItem value="off">{t("Off")}</SelectItem>
                <SelectItem value="required">
                  {t("Required (blocks if not validated)")}
                </SelectItem>
              </SelectPopup>
            </Select>
          </FormField>
          <Field
            defaultValue="768"
            hint={t(
              "Memory limit for each member's PostgreSQL container (768 MiB by default). Size according to shared_buffers and application load.",
            )}
            label={t("Memory per member (MiB)")}
            name="memoryLimitMiB"
            type="number"
          />
          <Field
            defaultValue="1.5"
            hint={t(
              "CPU limit for each member's PostgreSQL container (1.5 CPU by default), expressed as a number of cores.",
            )}
            label={t("CPU per member")}
            name="cpuLimit"
            step="any"
            type="number"
          />
          <Field
            defaultValue="10"
            hint={t(
              "Disk capacity reserved for each member's data (10 GiB by default). Docker volumes are preserved between lifecycles.",
            )}
            label={t("Disk per member (GiB)")}
            name="diskGiB"
            type="number"
          />
        </div>
        <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
          <Field
            description={t(
              "Optional: name of the database created after cluster bootstrap. Also fill in the owner role for the database to be created.",
            )}
            label={t("Application database (optional)")}
            name="databaseName"
            placeholder="lab_jobs"
            required={false}
          />
          <Field
            description={t(
              "Optional: PostgreSQL role owning the application database. Its password is generated and stored encrypted, never exposed in plans.",
            )}
            label={t("Owner role (optional)")}
            name="ownerRole"
            placeholder="lab_jobs_owner"
            required={false}
          />
        </div>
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
          <Button disabled={pending} loading={pending} type="submit">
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

function ClusterListSkeleton() {
  const t = useTranslations();
  return (
    <div
      aria-label={t("Loading clusters")}
      className="grid gap-3"
      role="status"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-8 w-full rounded-lg sm:max-w-sm" />
        <Skeleton className="h-8 w-52 rounded-lg" />
      </div>
      <Card className="min-w-0 overflow-hidden">
        <div className="divide-y">
          {[0, 1, 2].map((row) => (
            <div className="flex items-center gap-3 p-4" key={row}>
              <Skeleton className="size-9 shrink-0 rounded-lg" />
              <div className="grid min-w-0 flex-1 gap-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-52" />
              </div>
              <Skeleton className="h-5 w-20 rounded-sm" />
            </div>
          ))}
        </div>
      </Card>
      <span className="sr-only">{t("Loading clusters…")}</span>
    </div>
  );
}

function ClusterDetailSkeleton() {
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
        <Skeleton className="h-28 w-full rounded-lg" />
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
      <span className="sr-only">{t("Loading cluster…")}</span>
    </Card>
  );
}

function ClusterList({
  clusters,
  toolbar,
}: {
  clusters: Cluster[];
  toolbar: ReactNode;
}) {
  const t = useTranslations();
  const [query, setQuery] = useState("");
  const search = normalize(query.trim());
  const visible = clusters.filter((cluster) => {
    const quorum = quorumState(cluster, t);
    return normalize(
      [
        cluster.name,
        cluster.version ?? "",
        cluster.status,
        statusLabel(cluster.status, t),
        cluster.health,
        statusLabel(cluster.health, t),
        cluster.observed?.leaderName ?? "",
        replicationLabel(cluster.desiredSpec, t),
        quorum.label,
        ...cluster.members.map(
          (member) =>
            `${member.memberName} ${member.serverName} ${member.failureDomain ?? ""} ${statusLabel(member.actualRole, t)} ${statusLabel(member.state, t)}`,
        ),
        ...cluster.consensus.map(
          (member) =>
            `${member.name} ${member.serverName} ${statusLabel(member.state, t)}`,
        ),
      ].join(" "),
    ).includes(search);
  });
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-sm">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label={t("Search · PostgreSQL clusters")}
            className="w-full [&_input]:ps-9"
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search for a cluster, server or role")}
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
          <Table render={scrollableTableRegion(t("PostgreSQL clusters"))}>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-4">{t("Cluster")}</TableHead>
                <TableHead>{t("State")}</TableHead>
                <TableHead>{t("Replication")}</TableHead>
                <TableHead>{t("etcd quorum")}</TableHead>
                <TableHead>{t("Generation")}</TableHead>
                <TableHead className="pe-4">{t("Last observation")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((cluster) => {
                const quorum = quorumState(cluster, t);
                return (
                  <TableRow key={cluster.id}>
                    <TableCell className="ps-4">
                      <Link
                        className="flex min-w-0 items-center gap-3 py-1.5 outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
                        href={`/app/clusters/${encodeURIComponent(cluster.id)}`}
                        prefetch={false}
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
                          <Database aria-hidden="true" className="size-4" />
                        </span>
                        <span className="grid min-w-0 gap-1">
                          <span className="wrap-anywhere font-medium text-sm">
                            {cluster.name}
                          </span>
                          <span className="wrap-anywhere text-muted-foreground text-xs">
                            {engineSummary(cluster, t)}
                          </span>
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusBadge
                        value={
                          cluster.status === "ready"
                            ? cluster.health
                            : cluster.status
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <Badge
                        size="sm"
                        variant={replicationVariant(cluster.desiredSpec)}
                      >
                        {replicationLabel(cluster.desiredSpec, t)}
                      </Badge>
                      {cluster.desiredSpec?.replication.mode ===
                        "synchronous" &&
                        cluster.desiredSpec.replication.strict && (
                          <span className="sr-only">
                            {t("Durability first")}
                          </span>
                        )}
                    </TableCell>
                    <TableCell>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm tabular-nums">
                          {quorum.healthyCount}/{quorum.expected}
                        </span>
                        <StatusBadge
                          label={quorum.label}
                          value={quorum.value}
                        />
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm tabular-nums">
                        {cluster.generation}
                        {cluster.observedGeneration !== null &&
                          cluster.observedGeneration !== cluster.generation && (
                            <Badge
                              className="ms-1.5"
                              size="sm"
                              variant="warning"
                            >
                              {t("obs. {generation}", {
                                generation: cluster.observedGeneration,
                              })}
                            </Badge>
                          )}
                      </span>
                    </TableCell>
                    <TableCell className="pe-4 text-muted-foreground text-xs">
                      {formatDate(cluster.observed?.checkedAt, t)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t("No results")}</EmptyTitle>
              <EmptyDescription>
                {t("Try another name, server or role.")}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </Card>
    </div>
  );
}

function ServerLink({ serverId, name }: { serverId: string; name: string }) {
  return (
    <Link
      className="wrap-anywhere font-medium text-sm underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      href={`/app/servers/${encodeURIComponent(serverId)}`}
      prefetch={false}
    >
      {name}
    </Link>
  );
}

function MembersTable({
  cluster,
  editable,
  onAction,
}: {
  cluster: Cluster;
  editable: boolean;
  onAction: (
    cluster: Cluster,
    kind: "cluster.switchover" | "cluster.restart",
    targetMember: string,
  ) => void;
}) {
  const t = useTranslations();
  const roles = new Map(
    (cluster.observed?.members ?? []).map((member) => [
      member.name,
      member.patroniRole,
    ]),
  );
  if (cluster.members.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
        {t("No members observed.")}
      </p>
    );
  }
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table
        render={scrollableTableRegion(
          t("PostgreSQL members · {name}", { name: cluster.name }),
        )}
      >
        <TableHeader>
          <TableRow>
            <TableHead className="ps-3">{t("Member")}</TableHead>
            <TableHead>{t("Role")}</TableHead>
            <TableHead>{t("State")}</TableHead>
            <TableHead>{t("Host")}</TableHead>
            <TableHead>{t("Timeline / lag")}</TableHead>
            {editable && (
              <TableHead className="pe-3 text-right">{t("Actions")}</TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {cluster.members.map((member) => (
            <TableRow key={member.memberName}>
              <TableCell className="ps-3">
                <div className="grid gap-0.5">
                  <span className="font-medium text-sm">
                    {member.memberName}
                    {roles.get(member.memberName) && (
                      <span className="font-normal text-muted-foreground text-xs">
                        {" "}
                        · {roles.get(member.memberName)}
                      </span>
                    )}
                  </span>
                  {member.lastObservedAt && (
                    <span className="text-muted-foreground text-xs">
                      {t("Observed {date}", {
                        date: formatDate(member.lastObservedAt, t),
                      })}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <StatusBadge value={member.actualRole} />
              </TableCell>
              <TableCell>
                <StatusBadge value={member.state} />
              </TableCell>
              <TableCell>
                <div className="grid gap-0.5 leading-tight">
                  <ServerLink
                    name={member.serverName}
                    serverId={member.serverId}
                  />
                  {member.failureDomain && (
                    <span className="text-muted-foreground text-xs">
                      {member.failureDomain}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell className="text-muted-foreground text-xs">
                <div className="grid gap-0.5">
                  <span>
                    {t("Timeline {value}", {
                      value: member.timeline ?? "?",
                    })}
                  </span>
                  <span>
                    {t("Lag {value}", {
                      value: formatBytes(member.lagBytes, t),
                    })}
                  </span>
                </div>
              </TableCell>
              {editable && (
                <TableCell className="pe-3 text-right">
                  <div className="flex flex-wrap justify-end gap-2">
                    {member.actualRole === "replica" && (
                      <Button
                        onClick={() =>
                          onAction(
                            cluster,
                            "cluster.switchover",
                            member.memberName,
                          )
                        }
                        size="sm"
                        variant="outline"
                      >
                        {t("Switchover")}
                      </Button>
                    )}
                    <Button
                      onClick={() =>
                        onAction(cluster, "cluster.restart", member.memberName)
                      }
                      size="sm"
                      variant="outline"
                    >
                      {t("Restart")}
                    </Button>
                  </div>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ConsensusTable({ cluster }: { cluster: Cluster }) {
  const t = useTranslations();
  if (cluster.consensus.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
        {t("No etcd voters observed.")}
      </p>
    );
  }
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table
        render={scrollableTableRegion(
          t("etcd voters · {name}", { name: cluster.name }),
        )}
      >
        <TableHeader>
          <TableRow>
            <TableHead className="ps-3">{t("Voter")}</TableHead>
            <TableHead>{t("Server")}</TableHead>
            <TableHead>{t("State")}</TableHead>
            <TableHead className="pe-3">{t("Last observation")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cluster.consensus.map((member) => (
            <TableRow key={member.name}>
              <TableCell className="ps-3">
                <span className="font-medium text-sm">{member.name}</span>
                {member.kind && (
                  <span className="text-muted-foreground text-xs">
                    {" "}
                    · {member.kind}
                  </span>
                )}
              </TableCell>
              <TableCell>
                <ServerLink
                  name={member.serverName}
                  serverId={member.serverId}
                />
              </TableCell>
              <TableCell>
                <StatusBadge value={member.state} />
              </TableCell>
              <TableCell className="pe-3 text-muted-foreground text-xs">
                {formatDate(member.lastObservedAt, t)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function DeclaredConfiguration({ cluster }: { cluster: Cluster }) {
  const t = useTranslations();
  const spec = cluster.desiredSpec;
  if (!spec) {
    return (
      <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
        {t("No declared specification for this cluster.")}
      </p>
    );
  }
  const serverNames = new Map<string, string>();
  for (const member of cluster.members) {
    serverNames.set(member.serverId, member.serverName);
  }
  for (const member of cluster.consensus) {
    serverNames.set(member.serverId, member.serverName);
  }
  const serverName = (serverId: string) =>
    serverNames.get(serverId) ?? serverId;
  return (
    <div className="grid gap-5">
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label={t("Watchdog")}>
          <div className="grid gap-1">
            <Badge
              className="w-fit"
              size="sm"
              variant={
                spec.fencing.watchdogMode === "required" ? "warning" : "outline"
              }
            >
              {watchdogLabel(spec.fencing.watchdogMode, t)}
            </Badge>
            {spec.fencing.watchdogMode === "required" && (
              <span className="text-muted-foreground text-xs">
                {t("Blocks until fencing is validated.")}
              </span>
            )}
          </div>
        </Fact>
        <Fact label={t("TLS encryption")}>
          <span className="inline-flex items-center gap-1.5 font-medium text-sm">
            <StatusBadge
              label={spec.tls.enabled ? t("Enabled") : t("Disabled")}
              value={spec.tls.enabled ? "healthy" : "unknown"}
            />
          </span>
        </Fact>
        <Fact label={t("Resources per member")}>
          <span className="text-sm tabular-nums">
            {spec.resources.memoryLimitMiB} MiB ·{" "}
            {spec.resources.cpuLimit.toLocaleString(
              intlLocale(getFormatLocale()),
            )}{" "}
            CPU · {spec.resources.diskGiB} GiB
          </span>
        </Fact>
        <Fact label={t("Application databases")}>
          {spec.databases.length === 0 ? (
            <span className="text-muted-foreground text-xs">{t("None")}</span>
          ) : (
            <ul className="grid gap-1">
              {spec.databases.map((database) => (
                <li className="text-sm" key={database.name}>
                  <code className="font-mono text-xs">{database.name}</code>
                  <span className="text-muted-foreground text-xs">
                    {" "}
                    {t("· owner")}{" "}
                    <code className="font-mono">{database.ownerRole}</code>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Fact>
      </dl>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="grid gap-2">
          <h3 className="font-medium text-sm">{t("PostgreSQL placement")}</h3>
          <div className="overflow-hidden rounded-lg border">
            <Table
              render={scrollableTableRegion(
                t("PostgreSQL placement · {name}", { name: cluster.name }),
              )}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-3">{t("Member")}</TableHead>
                  <TableHead>{t("Server")}</TableHead>
                  <TableHead className="pe-3">{t("Ports")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {spec.placement.map((member) => (
                  <TableRow key={`${member.serverId}-${member.memberName}`}>
                    <TableCell className="ps-3 font-medium text-sm">
                      {member.memberName}
                    </TableCell>
                    <TableCell>
                      <ServerLink
                        name={serverName(member.serverId)}
                        serverId={member.serverId}
                      />
                    </TableCell>
                    <TableCell className="pe-3 font-mono text-xs">
                      {member.pgPort} · {member.patroniPort}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
        <section className="grid gap-2">
          <h3 className="font-medium text-sm">{t("etcd placement")}</h3>
          <div className="overflow-hidden rounded-lg border">
            <Table
              render={scrollableTableRegion(
                t("etcd placement · {name}", { name: cluster.name }),
              )}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-3">{t("Voter")}</TableHead>
                  <TableHead>{t("Server")}</TableHead>
                  <TableHead className="pe-3">{t("Ports")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {spec.consensus.map((member) => (
                  <TableRow key={`${member.serverId}-${member.name}`}>
                    <TableCell className="ps-3 font-medium text-sm">
                      {member.name}
                    </TableCell>
                    <TableCell>
                      <ServerLink
                        name={serverName(member.serverId)}
                        serverId={member.serverId}
                      />
                    </TableCell>
                    <TableCell className="pe-3 font-mono text-xs">
                      {member.clientPort} · {member.peerPort}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      </div>
    </div>
  );
}

function ClusterDeletionSection({
  cluster,
  onChanged,
}: {
  cluster: Cluster;
  onChanged: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [tasks, setTasks] = useState<DataTask[]>();
  const refreshTasks = useCallback(async () => {
    try {
      const { items } = await request<{ items: DataTask[] }>(
        `/clusters/${encodeURIComponent(cluster.id)}/tasks`,
        undefined,
        t("The panel could not process the request."),
      );
      setTasks(items);
    } catch {
      /* keep previous snapshot */
    }
  }, [cluster.id, t]);
  useEffect(() => {
    void refreshTasks();
    const timer = setInterval(() => void refreshTasks(), 3000);
    return () => clearInterval(timer);
  }, [refreshTasks]);
  const latestRetire = tasks?.find((task) => task.kind === "cluster_retire");
  const retired = cluster.status === "retired";
  const deleted = cluster.status === "deleted";
  const neverProvisioned =
    cluster.observedGeneration === null &&
    ["draft", "provisioning"].includes(cluster.status);
  const activeTask =
    latestRetire !== undefined &&
    ["queued", "running"].includes(latestRetire.status);
  useEffect(() => {
    if (!submitted || latestRetire?.status !== "succeeded") return;
    setSubmitted(false);
    onChanged();
    router.replace("/app/clusters");
  }, [latestRetire?.status, onChanged, router, submitted]);
  async function remove() {
    setPending(true);
    setError("");
    try {
      await request(
        `/clusters/${encodeURIComponent(cluster.id)}/retire`,
        {
          method: "POST",
          body: { confirmation, deleteVolumes: true },
        },
        t("The panel could not process the request."),
      );
      setConfirmation("");
      setSubmitted(true);
      await refreshTasks();
      onChanged();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Could not delete the cluster."),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Section title={t("Delete cluster")}>
      <div className="grid gap-4 text-sm">
        {deleted ? (
          <Alert variant="success">
            <CheckCircle2 aria-hidden="true" />
            <AlertTitle>{t("Cluster deleted")}</AlertTitle>
            <AlertDescription className="text-foreground/80">
              <p>
                {t(
                  "Containers, data volumes and port reservations have been deleted.",
                )}
              </p>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <p className="text-muted-foreground">
              {retired
                ? t(
                    "The cluster is retired and its volumes are still kept. Delete them permanently: this action is irreversible.",
                  )
                : t(
                    "Permanently delete the cluster: stop its containers, delete its data volumes and release its ports. This action is irreversible.",
                  )}
            </p>
            {neverProvisioned && (
              <Alert variant="warning">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Installation incomplete")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {t(
                      "Any residual containers and volumes will be deleted. No backup is required.",
                    )}
                  </p>
                </AlertDescription>
              </Alert>
            )}
            {error && (
              <Alert variant="error">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Unable to delete")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>{error}</p>
                </AlertDescription>
              </Alert>
            )}
            {latestRetire?.status === "failed" && (
              <Alert variant="error">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Deletion failed")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {latestRetire.error ??
                      t("The deletion task did not complete.")}
                  </p>
                </AlertDescription>
              </Alert>
            )}
            {activeTask && (
              <Alert variant="info">
                <RefreshCw aria-hidden="true" className="animate-spin" />
                <AlertTitle>{t("Deletion in progress")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {t(
                      "Containers are being stopped and volumes deleted. The page will update when finished.",
                    )}
                  </p>
                </AlertDescription>
              </Alert>
            )}
            <div className="grid gap-2 border-t pt-4 sm:grid-cols-[1fr_auto]">
              <Input
                aria-label={t("Cluster deletion confirmation")}
                placeholder={t("Enter {name}", { name: cluster.name })}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
              <Button
                disabled={
                  pending || activeTask || confirmation !== cluster.name
                }
                loading={pending}
                onClick={() => void remove()}
                variant="destructive-outline"
              >
                {!pending && <Trash2 aria-hidden="true" />}
                {retired ? t("Delete permanently") : t("Delete cluster")}
              </Button>
            </div>
          </>
        )}
      </div>
    </Section>
  );
}

function ClusterDetail({
  cluster,
  editable,
  onAction,
}: {
  cluster: Cluster;
  editable: boolean;
  onAction: (
    cluster: Cluster,
    kind: "cluster.switchover" | "cluster.restart",
    targetMember: string,
  ) => void;
}) {
  const t = useTranslations();
  const quorum = quorumState(cluster, t);
  const replicationDescription = replicationDetail(cluster.desiredSpec, t);
  return (
    <div className="grid gap-4">
      <Section
        status={
          <span className="flex flex-wrap items-center gap-1.5">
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
          </span>
        }
        title={t("Cluster state")}
      >
        <div className="grid gap-4">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Fact label={t("Replication")}>
              <div className="grid gap-1">
                <Badge
                  className="w-fit"
                  size="sm"
                  variant={replicationVariant(cluster.desiredSpec)}
                >
                  {replicationLabel(cluster.desiredSpec, t)}
                </Badge>
                {replicationDescription && (
                  <span className="text-muted-foreground text-xs">
                    {replicationDescription}
                  </span>
                )}
              </div>
            </Fact>
            <Fact label={t("Primary server")}>
              <span className="inline-flex items-center gap-1.5 font-medium text-sm">
                <ServerIcon
                  aria-hidden="true"
                  className="size-3.5 text-muted-foreground"
                />
                {cluster.observed?.leaderName ?? t("Unknown")}
              </span>
            </Fact>
            <Fact label={t("etcd quorum")}>
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-sm tabular-nums">
                  {quorum.healthyCount}/{quorum.expected}
                </span>
                <StatusBadge label={quorum.label} value={quorum.value} />
              </span>
            </Fact>
            <Fact label={t("Last observation")}>
              <span className="text-muted-foreground text-xs">
                {formatDate(cluster.observed?.checkedAt, t)}
              </span>
            </Fact>
          </dl>
        </div>
      </Section>
      <Section title={t("PostgreSQL members")}>
        <MembersTable
          cluster={cluster}
          editable={editable}
          onAction={onAction}
        />
      </Section>
      <Section title={t("etcd voters")}>
        <ConsensusTable cluster={cluster} />
      </Section>
      <Section title={t("Declared configuration")}>
        <DeclaredConfiguration cluster={cluster} />
      </Section>
    </div>
  );
}

type ClusterSection =
  "overview" | "databases" | "maintenance" | "configuration" | "danger";

export function Clusters({
  editable,
  admin,
  operationWritable,
  resourceId,
  section = "overview",
}: {
  editable: boolean;
  admin: boolean;
  operationWritable: boolean;
  resourceId?: string;
  section?: ClusterSection;
}) {
  const t = useTranslations();
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [servers, setServers] = useState<Server[]>();
  const [wizardError, setWizardError] = useState("");
  const [plan, setPlan] = useState<Plan>();
  const [planContext, setPlanContext] = useState<PlanContext>();
  const [selected, setSelected] = useState<string>();
  const [latestOperation, setLatestOperation] = useState<{
    id: string;
    state: string;
  }>();
  const [showWizard, setShowWizard] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const load = useCallback(async () => {
    try {
      let items: Cluster[];
      if (resourceId) {
        const fallbackMessage = t("The panel could not process the request.");
        const [cluster, operations] = await Promise.all([
          request<Cluster>(
            `/clusters/${encodeURIComponent(resourceId)}`,
            undefined,
            fallbackMessage,
          ),
          request<{ items: Operation[] }>(
            "/operations",
            undefined,
            fallbackMessage,
          ).catch(() => ({
            items: [] as Operation[],
          })),
        ]);
        items = [cluster];
        const latest = operations.items.find(
          (operation) =>
            operation.resourceKind === "cluster" &&
            operation.resourceId === resourceId,
        );
        setLatestOperation(
          latest ? { id: latest.id, state: latest.state } : undefined,
        );
      } else {
        const clusterList = await request<{ items: Cluster[] }>(
          "/clusters",
          undefined,
          t("The panel could not process the request."),
        );
        items = clusterList.items;
        setLatestOperation(undefined);
      }
      setClusters(
        items.filter(
          (cluster) =>
            cluster.engine === "pg" &&
            (resourceId
              ? cluster.status !== "deleted"
              : !["deleted", "retired"].includes(cluster.status)),
        ),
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
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!showWizard) return;
    let active = true;
    void request<{ items: Server[] }>(
      "/servers",
      undefined,
      t("The panel could not process the request."),
    )
      .then(({ items }) => {
        if (active) {
          setServers(items);
          setWizardError("");
        }
      })
      .catch(() => {
        if (active) {
          setWizardError(t("Unable to load servers."));
        }
      });
    return () => {
      active = false;
    };
  }, [showWizard, t]);

  async function prepareAction(
    cluster: Cluster,
    kind: "cluster.switchover" | "cluster.restart",
    targetMember: string,
  ) {
    setActionError("");
    try {
      const prepared = await request<Plan>(
        "/plans",
        {
          method: "POST",
          headers: { "Idempotency-Key": key() },
          body: {
            kind,
            resourceId: cluster.id,
            baseGeneration: cluster.generation,
            desired: { targetMember },
          },
        },
        t("The panel could not process the request."),
      );
      setPlan(prepared);
      setPlanContext({ kind, cluster, targetMember });
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : t("Could not prepare the action plan."),
      );
    }
  }

  async function prepareClusterApply(cluster: Cluster, desired: unknown) {
    const prepared = await request<Plan>(
      "/plans",
      {
        method: "POST",
        headers: { "Idempotency-Key": key() },
        body: {
          kind: "cluster.apply",
          resourceId: cluster.id,
          baseGeneration: cluster.generation,
          desired,
        },
      },
      t("The panel could not process the request."),
    );
    setPlan(prepared);
    setPlanContext({ kind: "cluster.apply", cluster, targetMember: "" });
  }

  const detail = resourceId ? clusters[0] : undefined;
  const serverNames = new Map<string, string>();
  for (const server of servers ?? []) serverNames.set(server.id, server.name);
  if (detail) {
    for (const member of detail.members) {
      serverNames.set(member.serverId, member.serverName);
    }
    for (const member of detail.consensus) {
      serverNames.set(member.serverId, member.serverName);
    }
  }
  const shownOperationId =
    selected ??
    (latestOperation && latestOperation.state !== "succeeded"
      ? latestOperation.id
      : undefined);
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
      {editable && !resourceId && !(plan && planContext === undefined) && (
        <Button
          aria-expanded={showWizard}
          onClick={() => {
            setWizardError("");
            if (showWizard) {
              setPlan(undefined);
              setPlanContext(undefined);
              setShowWizard(false);
              return;
            }
            setServers(undefined);
            setShowWizard(true);
          }}
        >
          {!showWizard && <Plus aria-hidden="true" />}
          {showWizard ? t("Close wizard") : t("New PostgreSQL cluster")}
        </Button>
      )}
    </>
  );

  return (
    <div className="grid min-w-0 gap-4">
      {resourceId && (
        <>
          <ResourceHeader
            {...(detail ? { description: clusterSummary(detail, t) } : {})}
            href="/app/clusters"
            label={t("PostgreSQL HA")}
            name={detail?.name}
            unavailable={Boolean(!detail && (loaded || message))}
          />
          {detail && (
            <ClusterTabs
              items={[
                {
                  href: `/app/clusters/${encodeURIComponent(detail.id)}`,
                  label: t("Overview"),
                },
                {
                  href: `/app/clusters/${encodeURIComponent(detail.id)}/databases`,
                  label: t("Databases and access"),
                },
                ...(editable
                  ? [
                      {
                        href: `/app/clusters/${encodeURIComponent(detail.id)}/maintenance`,
                        label: t("Maintenance"),
                      },
                    ]
                  : []),
                {
                  href: `/app/clusters/${encodeURIComponent(detail.id)}/configuration`,
                  label: t("Configuration"),
                },
                ...(admin
                  ? [
                      {
                        href: `/app/clusters/${encodeURIComponent(detail.id)}/danger`,
                        label: t("Danger zone"),
                      },
                    ]
                  : []),
              ]}
            />
          )}
        </>
      )}
      {resourceId && !loaded && !message && <ClusterDetailSkeleton />}
      {showWizard && !servers && !wizardError && (
        <Section title={t("New PostgreSQL HA cluster")}>
          <div
            aria-label={t("Loading servers")}
            className="grid gap-2"
            role="status"
          >
            <p className="text-muted-foreground text-sm">
              {t("Loading servers…")}
            </p>
            <Skeleton className="h-8 w-full rounded-lg" />
            <Skeleton className="h-8 w-2/3 rounded-lg" />
          </div>
        </Section>
      )}
      {showWizard && wizardError && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Servers unavailable")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{wizardError}</p>
          </AlertDescription>
        </Alert>
      )}
      {showWizard && servers && (
        <div className={plan ? "hidden" : undefined}>
          <ClusterWizard
            onCancel={() => setShowWizard(false)}
            onPlan={(prepared) => {
              setPlan(prepared);
              setPlanContext(undefined);
            }}
            servers={servers}
          />
        </div>
      )}
      {plan && (
        <PlanReview
          context={planContext}
          onApplied={(operationId) => {
            const fromWizard = planContext === undefined;
            setPlan(undefined);
            setPlanContext(undefined);
            if (fromWizard) setShowWizard(false);
            setSelected(operationId);
            void load();
          }}
          onCancel={() => {
            const returnToWizard = planContext === undefined;
            setPlan(undefined);
            setPlanContext(undefined);
            setShowWizard(returnToWizard);
          }}
          plan={plan}
          serverNames={serverNames}
        />
      )}
      {message && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>
            {resourceId
              ? t("PostgreSQL cluster unavailable")
              : t("PostgreSQL clusters unavailable")}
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
      {actionError && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Action failed")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{actionError}</p>
          </AlertDescription>
        </Alert>
      )}
      {shownOperationId && (
        <OperationPanel
          onChanged={() => void load()}
          operationId={shownOperationId}
          serverNames={serverNames}
          writable={operationWritable}
        />
      )}
      {resourceId && loaded && !detail && !message && (
        <Card>
          <Empty>
            <EmptyMedia variant="icon">
              <Database aria-hidden="true" />
            </EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>{t("Cluster not found")}</EmptyTitle>
              <EmptyDescription>
                {t(
                  "This cluster no longer exists in this workspace or the address is incorrect.",
                )}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Card>
      )}
      {!resourceId && !loaded && !message && <ClusterListSkeleton />}
      {!resourceId && loaded && clusters.length === 0 && (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {toolbar}
          </div>
          <Card>
            <Empty>
              <EmptyMedia variant="icon">
                <Database aria-hidden="true" />
              </EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>{t("No PostgreSQL cluster")}</EmptyTitle>
                <EmptyDescription>
                  {t(
                    "Create a Patroni + etcd cluster to spread data and consensus across three verified servers.",
                  )}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Card>
        </>
      )}
      {!resourceId && clusters.length > 0 && (
        <ClusterList clusters={clusters} toolbar={toolbar} />
      )}
      {detail && section === "overview" && (
        <ClusterDetail
          cluster={detail}
          editable={editable}
          onAction={(cluster, kind, targetMember) =>
            void prepareAction(cluster, kind, targetMember)
          }
        />
      )}
      {detail && section === "maintenance" && (
        <ClusterMaintenanceExtra
          admin={admin}
          cluster={detail}
          onPlanApply={(desired) => prepareClusterApply(detail, desired)}
          write={editable}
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
          cluster={detail}
          editable={editable}
          onPlan={(prepared: ConfigPlan, kind, targetMember) => {
            setActionError("");
            setPlan(prepared as Plan);
            setPlanContext({
              kind,
              cluster: detail,
              targetMember: targetMember ?? "",
            });
          }}
        />
      )}
      {detail && section === "danger" && admin && (
        <ClusterDeletionSection
          cluster={detail}
          onChanged={() => void load()}
        />
      )}
      {detail && section === "danger" && !admin && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Restricted access")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{t("The danger zone is reserved for administrators.")}</p>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
