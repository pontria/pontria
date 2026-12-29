"use client";

import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Button } from "@ha-manager/ui/button";
import { Card } from "@ha-manager/ui/card";
import {
  CheckCircle2,
  RefreshCw,
  TriangleAlert,
  XIcon,
} from "@ha-manager/ui/icons";
import { ScrollArea } from "@ha-manager/ui/scroll-area";
import { Skeleton } from "@ha-manager/ui/skeleton";
import { Spinner } from "@ha-manager/ui/spinner";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslations } from "../../lib/i18n/client";
import { intlLocale } from "../../lib/i18n/config";
import { type Translate, translate } from "../../lib/i18n/translate";
import { CopyButton } from "./copy-button";
import {
  formatDateTime as formatDateTimeValue,
  getFormatLocale,
} from "./format";
import { Section } from "./section";
import { StatusBadge } from "./status-badge";

export type OperationStep = {
  id: string;
  state: string;
  actionKind: string;
  attempt: number;
  dependsOn: string[];
  remoteActionId?: string | null;
  error?: { code: string; message: string; requestId?: string };
};

export type Operation = {
  id: string;
  planId: string;
  kind?: string;
  state: string;
  resourceKind?: string;
  resourceId?: string;
  cancelRequested?: boolean;
  errorCode?: string;
  errorMessage?: string;
  createdAt?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  steps: OperationStep[];
};

export async function apiRequest<T>(
  path: string,
  init?: { method?: string; headers?: Record<string, string>; body?: object },
): Promise<T> {
  const method = init?.method ?? (init?.body ? "POST" : undefined);
  const response = await fetch(`/api/v1${path}`, {
    cache: "no-store",
    ...(method ? { method } : {}),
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
        "The panel could not process the request.",
    );
  return body as T;
}

export function requestKey() {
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

export function normalizeText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

export function formatDate(value: string | null | undefined, t?: Translate) {
  const locale = getFormatLocale();
  return formatDateTimeValue(value, t ? t("None") : translate(locale, "None"));
}

export function formatDateTime(value: string | null | undefined) {
  return formatDateTimeValue(value, "—");
}

export function formatBytes(value: number | null | undefined, t?: Translate) {
  const locale = getFormatLocale();
  const tr = t ?? ((key: string) => translate(locale, key));
  if (value === null || value === undefined) return tr("Unknown");
  const tag = intlLocale(locale);
  if (value < 1024) return `${value} ${tr("B")}`;
  if (value < 1024 * 1024) {
    return `${(value / 1024).toLocaleString(tag, {
      maximumFractionDigits: 1,
    })} ${tr("KB")}`;
  }
  if (value < 1024 * 1024 * 1024) {
    return `${(value / (1024 * 1024)).toLocaleString(tag, {
      maximumFractionDigits: 1,
    })} ${tr("MB")}`;
  }
  return `${(value / (1024 * 1024 * 1024)).toLocaleString(tag, {
    maximumFractionDigits: 2,
  })} ${tr("GB")}`;
}

export function formatDuration(
  start: string | null | undefined,
  end: string | null | undefined,
) {
  if (!start || !end) return "—";
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs)
    return "—";
  const seconds = Math.round((endMs - startMs) / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  if (minutes < 60)
    return `${minutes} min${remaining > 0 ? ` ${remaining} s` : ""}`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}

export function OperationFact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-foreground/70 text-xs">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

export const operationErrorLabels: Record<string, string> = {
  E_INVALID_REQUEST: "The request is invalid.",
  E_UNAUTHORIZED: "Authentication is required.",
  E_FORBIDDEN: "Your role does not allow this action.",
  E_NOT_FOUND: "A referenced resource could not be found.",
  E_CONFLICT:
    "A conflict prevents the action: resource modified or operation in progress.",
  E_RATE_LIMIT: "Too many requests in a short time. Try again in a moment.",
  E_UNAVAILABLE: "The required service is temporarily unavailable.",
  E_PREFLIGHT_INVALID:
    "Prerequisites not met: check the target server, Docker and Compose, and the selected ports.",
  E_SSH_UNREACHABLE:
    "The server is unreachable over SSH. Check its diagnostics.",
  E_SSH_HOST_KEY_UNKNOWN:
    "The SSH host key has not been verified on this server yet.",
  E_SSH_HOST_KEY_CHANGED:
    "The SSH host key has changed: verify the host before continuing.",
  E_SSH_AUTH: "SSH authentication was refused by the server.",
  E_SSH_PERMISSION: "The SSH account does not have the required permissions.",
  E_REMOTE_UNKNOWN:
    "The remote state could not be confirmed; an inspection is required.",
  E_PORT_CONFLICT:
    "A required port is already reserved or in use on the server. Free the port or choose another one.",
  E_QUORUM_UNSAFE:
    "etcd quorum lost or insufficient: restore quorum before any failover.",
  E_ROLE_AMBIGUOUS:
    "Member roles are ambiguous (multiple primaries or no identifiable primary).",
  E_BACKUP_REQUIRED: "A recent verified backup is required before this change.",
  E_STALE_PLAN:
    "The plan no longer matches the current generation. Re-run preparation.",
  E_UNSUPPORTED:
    "This action is not supported by the plan or the target server.",
  E_TLS: "A certificate or TLS configuration is invalid.",
  E_DRIFT:
    "Drift was detected between the declared state and the observed state.",
};

export function humanOperationError(
  code: string | undefined,
  message: string | undefined,
  t?: Translate,
) {
  const cleaned = message?.replace(/\s*\(E_[A-Z_]+\)\s*/g, " ").trim();
  if (
    cleaned &&
    !/^The remote (cluster |Redis cluster )?action failed\.?$/i.test(cleaned) &&
    !/^(Cluster |Redis )?inspection failed\.?$/i.test(cleaned)
  )
    return cleaned;
  if (code && operationErrorLabels[code]) {
    const label = operationErrorLabels[code];
    return t ? t(label) : translate(getFormatLocale(), label);
  }
  if (cleaned) return cleaned;
  return t
    ? t("The operation could not complete.")
    : translate(getFormatLocale(), "The operation could not complete.");
}

export const operationActionMeta: Record<
  string,
  { title: string; description: string }
> = {
  stageConfig: {
    title: "Prepare configuration",
    description: "Prepare Compose files and service artifacts before transfer.",
  },
  validateConfig: {
    title: "Validate configuration",
    description: "Check the Docker Compose configuration on the target server.",
  },
  applyService: {
    title: "Deploy service",
    description: "Create or update the service container and isolated network.",
  },
  inspectService: {
    title: "Verify service",
    description:
      "Check the started container and record the actual observation.",
  },
  drainService: {
    title: "Remove service",
    description:
      "Stop containers and remove the service network; volumes are retained.",
  },
  releasePort: {
    title: "Release port",
    description: "Release the reservation of the port published on the server.",
  },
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

export function operationActionMetaFor(actionKind: string, t?: Translate) {
  const meta = operationActionMeta[actionKind] ?? {
    title: "Controlled step",
    description: "Technical step executed by the worker according to the plan.",
  };
  return t ? { title: t(meta.title), description: t(meta.description) } : meta;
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

const journalTimeFormatters = new Map<string, Intl.DateTimeFormat>();

function journalTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  const tag = intlLocale(getFormatLocale());
  let formatter = journalTimeFormatters.get(tag);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(tag, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZone: "UTC",
    });
    journalTimeFormatters.set(tag, formatter);
  }
  return formatter.format(date);
}

const journalLevelClass: Record<JournalLevel, string> = {
  info: "text-foreground/90",
  success: "text-success-foreground",
  warning: "text-warning-foreground",
  error: "text-destructive-foreground",
};

const stateLabels: Record<string, string> = {
  queued: "Queued",
  running: "Running",
  waiting_connection: "Waiting for connection",
  waiting_operator: "Operator approval",
  succeeded: "Succeeded",
  failed: "Failed",
  canceled: "Canceled",
  blocked: "Blocked",
  healthy: "Healthy",
  degraded: "Degraded",
  unhealthy: "Unhealthy",
  unknown: "Unknown",
};

function stateLabel(value: string, t?: Translate) {
  const label = stateLabels[value];
  if (!label) return value;
  return t ? t(label) : label;
}

function buildJournalLines(
  events: OperationEvent[],
  operation: Operation | undefined,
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
    const title = actionKind ? operationActionMetaFor(actionKind, t).title : "";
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
            ? humanOperationError(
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
            ? t("New attempt ({attempt}) for {phase}.", {
                attempt,
                phase,
              })
            : t("Starting {phase}.", { phase });
        break;
      }
      case "step.succeeded":
        level = "success";
        message = title
          ? t("“{title}” phase completed.", { title })
          : t("Step completed.");
        break;
      case "step.failed": {
        level = "error";
        const code =
          typeof payload.code === "string" ? payload.code : step?.error?.code;
        const detail = code
          ? humanOperationError(code, step?.error?.message, t)
          : undefined;
        message = detail
          ? t("Failure in {phase}: {detail}", { phase, detail })
          : t("Failure in {phase}.", { phase });
        break;
      }
      case "step.unknown":
        level = "warning";
        message = t(
          "Uncertain result for {phase}. A remote inspection is required.",
          { phase },
        );
        break;
      case "operation.inspection_pending":
        level = "warning";
        if (payload.parked === true) {
          message = t(
            "Remote inspection paused after several attempts for {phase}. Restart the inspection or stop the operation.",
            { phase },
          );
        } else {
          message = t("Remote inspection in progress for {phase}.", { phase });
        }
        break;
      case "step.recovered": {
        level = "success";
        const outcome =
          typeof payload.outcome === "string" ? payload.outcome : "";
        if (outcome === "confirmed") {
          message = t("Inspection confirmed: {phase} is complete.", {
            phase,
          });
        } else if (outcome === "observed") {
          message = t(
            "Inspection confirmed: the observed state matches for {phase}.",
            { phase },
          );
        } else {
          message = t("Inspection confirmed for {phase}.", { phase });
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
            "Inspection confirmed: the action had not been applied. {subject} will be retried.",
            { subject },
          );
        } else if (outcome === "retry") {
          level = "warning";
          message = t(
            "Inspection: the state does not match yet. {subject} will be checked again.",
            { subject },
          );
        } else {
          message = t("Inspection complete: {phase} will be resumed.", {
            phase,
          });
        }
        break;
      }
      case "observation": {
        const health = typeof payload.health === "string" ? payload.health : "";
        level = "success";
        message = health
          ? t("Resource observation complete: state {state}.", {
              state: stateLabel(health, t),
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

export function OperationPanel({
  operationId,
  writable,
  cancelable = writable,
  allowOperatorResume = false,
  onChanged,
  contextLabel = "Operation tracking",
}: {
  operationId: string;
  writable: boolean;
  cancelable?: boolean;
  allowOperatorResume?: boolean;
  onChanged: () => void;
  contextLabel?: string;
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
      setOperation(await apiRequest<Operation>(`/operations/${operationId}`));
    } catch {
      /* keep previous snapshot */
    }
  }, [operationId]);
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
  const journalLines = buildJournalLines(events, operation, t);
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
  const failed = state === "failed" || (state === "blocked" && !hasUnknown);
  const inspectRunning = state === "blocked" && hasUnknown;
  const inspectParked = state === "waiting_operator" && hasUnknown;
  const canResume =
    writable &&
    !hasUnknown &&
    ["failed", "blocked", "waiting_connection"].includes(state);
  const canInspect =
    writable &&
    (inspectParked || (allowOperatorResume && state === "waiting_operator"));
  const canCancel =
    cancelable && !terminal && operation?.cancelRequested !== true;
  const succeededCount = steps.filter(
    (step) => step.state === "succeeded",
  ).length;
  const currentStep =
    steps.find((step) => step.state === "running") ??
    steps.find((step) => step.state === "failed" || step.state === "unknown") ??
    steps.find((step) => step.state === "pending") ??
    steps[steps.length - 1];
  const currentMeta = currentStep
    ? operationActionMetaFor(currentStep.actionKind, t)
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
      await apiRequest(
        `/operations/${encodeURIComponent(operationId)}/${path}`,
        {
          method: "POST",
        },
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
    <section aria-label={t("Operation timeline")} className="min-w-0">
      <Section
        status={
          operation ? (
            <StatusBadge
              label={stateLabel(operation.state, t)}
              value={operation.state}
            />
          ) : undefined
        }
        title={t("Operation")}
      >
        <div className="grid gap-4 text-sm">
          {operation ? (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
                <span>{t(contextLabel)}</span>
                {steps.length > 0 && (
                  <span className="tabular-nums">
                    {t("· {completed}/{total} steps completed", {
                      completed: succeededCount,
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
                      {humanOperationError(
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
                      <h3 className="font-medium text-sm">
                        {currentMeta.title}
                      </h3>
                    </div>
                  )}
                  <div className="grid gap-2">
                    <div
                      aria-label={t("Operation progress")}
                      aria-valuemax={steps.length}
                      aria-valuemin={0}
                      aria-valuenow={succeededCount}
                      aria-valuetext={t(
                        "{completed} of {total} steps completed",
                        {
                          completed: succeededCount,
                          total: steps.length,
                        },
                      )}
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
                    <h3 className="font-medium text-sm">
                      {t("Operation log")}
                    </h3>
                    {journalLines.length > 0 && (
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {journalTruncated
                          ? t("Last 200 lines")
                          : t(
                              journalLines.length === 1
                                ? "{count} line"
                                : "{count} lines",
                              { count: journalLines.length },
                            )}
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
                <p className="text-muted-foreground text-xs">
                  {t(
                    "Redacted events, with no secrets or raw technical identifiers.",
                  )}
                </p>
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
                  {allowOperatorResume && state === "waiting_operator"
                    ? t("Restart remote inspection")
                    : t("Restart inspection")}
                </Button>
              )}
              {canResume && (
                <Button
                  disabled={busy !== null}
                  loading={busy === "resume"}
                  onClick={() => void act("resume")}
                >
                  {t("Resume operation")}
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
    </section>
  );
}

export function OperationsLoading({
  label,
  rows = 3,
}: {
  label: string;
  rows?: number;
}) {
  const t = useTranslations();
  return (
    <div aria-label={t(label)} className="grid gap-3" role="status">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-8 w-full rounded-lg sm:max-w-sm" />
        <Skeleton className="h-8 w-36 rounded-lg" />
      </div>
      <Card className="min-w-0 overflow-hidden">
        <div className="divide-y">
          {["r1", "r2", "r3", "r4", "r5"].slice(0, rows).map((row) => (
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
      <span className="sr-only">{t(label)}</span>
    </div>
  );
}
