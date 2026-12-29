"use client";

import { Badge, type BadgeProps } from "@ha-manager/ui/badge";
import { useTranslations } from "../../lib/i18n/client";
import type { Translate } from "../../lib/i18n/translate";

export type StatusTone = NonNullable<BadgeProps["variant"]>;

const statusLabels: Record<string, string> = {
  draft: "Draft",
  provisioning: "Provisioning",
  ready: "Ready",
  degraded: "Degraded",
  failed: "Failed",
  unhealthy: "Unhealthy",
  healthy: "Healthy",
  unknown: "Unknown",
  primary: "Primary",
  master: "Primary",
  replica: "Replica",
  streaming: "Streaming",
  running: "Running",
  disconnected: "Disconnected",
  stopped: "Stopped",
  healthy_etcd: "Healthy",
  queued: "Queued",
  succeeded: "Succeeded",
  canceled: "Canceled",
  blocked: "Blocked",
  pending: "Pending",
  skipped: "Skipped",
  open: "Open",
  acknowledged: "Acknowledged",
  resolved: "Resolved",
  updating: "Update",
  retiring: "Removal",
  retired: "Retired",
  deleted: "Deleted",
  unmanaged: "Unmanaged",
  read_only: "Read only",
  waiting_operator: "Operator approval",
  waiting_connection: "Waiting for connection",
  pending_approval: "Approvals required",
  warning: "Warning",
  critical: "Critical",
  high: "Critical",
  medium: "Warning",
  info: "Information",
};

export function statusLabel(value: string, t?: Translate): string {
  const label = statusLabels[value] ?? value;
  return t ? t(label) : label;
}

export function statusTone(value: string): StatusTone {
  switch (value) {
    case "ready":
    case "healthy":
    case "healthy_etcd":
    case "succeeded":
    case "streaming":
    case "verified":
    case "active":
    case "connected":
    case "available":
      return "success";
    case "running":
    case "provisioning":
    case "updating":
    case "info":
      return "info";
    case "degraded":
    case "pending":
    case "queued":
    case "blocked":
    case "waiting_operator":
    case "waiting_connection":
    case "retiring":
    case "unmanaged":
    case "warning":
    case "medium":
    case "stale":
      return "warning";
    case "failed":
    case "unhealthy":
    case "unreachable":
    case "critical":
    case "high":
    case "open":
      return "error";
    case "resolved":
      return "secondary";
    default:
      return "outline";
  }
}

const dotColors: Record<StatusTone, string> = {
  default: "bg-primary",
  destructive: "bg-destructive",
  error: "bg-destructive",
  info: "bg-info",
  outline: "bg-muted-foreground/70",
  secondary: "bg-muted-foreground/70",
  success: "bg-success",
  warning: "bg-warning",
};

const dotTextColors: Record<StatusTone, string> = {
  default: "text-foreground",
  destructive: "text-destructive-foreground",
  error: "text-destructive-foreground",
  info: "text-info-foreground",
  outline: "text-muted-foreground",
  secondary: "text-muted-foreground",
  success: "text-success-foreground",
  warning: "text-warning-foreground",
};

export function StatusDot({
  value,
  label,
  variant,
  className,
}: {
  value?: string | undefined;
  label?: string | undefined;
  variant?: BadgeProps["variant"] | undefined;
  className?: string | undefined;
}) {
  const t = useTranslations();
  const resolvedValue = value ?? label ?? "unknown";
  const tone = variant ?? statusTone(resolvedValue);
  const color = tone && tone in dotColors ? tone : ("outline" as StatusTone);
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-xs ${dotTextColors[color]} ${className ?? ""}`}
    >
      <span
        aria-hidden="true"
        className={`size-1.5 shrink-0 rounded-full ${dotColors[color]}`}
      />
      {label ? t(label) : statusLabel(resolvedValue, t)}
    </span>
  );
}

export function StatusBadge({
  value,
  label,
  variant,
  className,
}: {
  value?: string | undefined;
  label?: string | undefined;
  variant?: BadgeProps["variant"] | undefined;
  size?: BadgeProps["size"] | undefined;
  className?: string | undefined;
}) {
  return (
    <StatusDot
      className={className}
      label={label}
      value={value}
      variant={variant}
    />
  );
}

export function StatusPill({
  value,
  label,
  variant,
  size,
  className,
}: {
  value?: string | undefined;
  label?: string | undefined;
  variant?: BadgeProps["variant"] | undefined;
  size?: BadgeProps["size"] | undefined;
  className?: string | undefined;
}) {
  const t = useTranslations();
  const resolvedValue = value ?? label ?? "unknown";
  return (
    <Badge
      className={className}
      size={size}
      variant={variant ?? statusTone(resolvedValue)}
    >
      {label ? t(label) : statusLabel(resolvedValue, t)}
    </Badge>
  );
}
