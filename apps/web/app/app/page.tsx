import { can } from "@ha-manager/auth";
import { database } from "@ha-manager/db";
import { Badge, type BadgeProps } from "@ha-manager/ui/badge";
import { Button } from "@ha-manager/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@ha-manager/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@ha-manager/ui/empty";
import {
  Activity,
  ArrowRight,
  Boxes,
  CheckCircle2,
  CircleAlert,
  Database,
  Globe,
  KeyRound,
  type LucideIcon,
  Plus,
  Rocket,
  Server,
} from "@ha-manager/ui/icons";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@ha-manager/ui/table";
import Link from "next/link";
import type { ReactNode } from "react";
import { getTranslations } from "../../lib/i18n/server";
import type { Translate } from "../../lib/i18n/translate";
import { requireActor } from "../../lib/session";
import {
  formatDateTime as formatDateTimeValue,
  formatNumber,
  formatShortDateTime,
  plural,
} from "./format";
import { OverviewRefresh } from "./overview-refresh";
import { PageHeader } from "./page-header";
import { scrollableTableRegion } from "./scrollable-table-region";
import { StatBand, type StatTone } from "./stat-band";
import { StatusBadge } from "./status-badge";

function formatDateTime(value: Date | null, t: Translate): string {
  return formatDateTimeValue(value, t("Never"));
}

function formatCompactDateTime(value: Date): string {
  return formatShortDateTime(value, "—");
}

function formatRelative(value: Date | null, now: Date, t: Translate): string {
  if (!value) return t("Never");
  const diff = Math.max(0, now.getTime() - value.getTime());
  if (diff < 60_000) return t("just now");
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return t("{minutes} min ago", { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("{hours} h ago", { hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return t("{days} d ago", { days });
  return formatShortDateTime(value, "—");
}

type BadgeVariant = BadgeProps["variant"];

type ResourceRef = {
  label: string;
  kindLabel: string;
  href?: string;
};

const resourceKindLabels: Record<string, string> = {
  server: "Server",
  cluster: "Cluster",
  accessPoint: "Access point",
  backupPolicy: "Backup policy",
  backupRun: "Backup",
  restoreRun: "Restore",
  deployment: "Deployment",
  exposure: "Exposure",
  network: "Network",
  controlPlane: "Control Plane",
};

function canonicalResourceKind(kind: string): string {
  if (kind === "access_point") return "accessPoint";
  if (kind === "service") return "deployment";
  if (kind === "backup") return "backupRun";
  return kind;
}

function resourceKindLabel(kind: string | null, t: Translate): string | null {
  if (!kind) return null;
  const canonical = canonicalResourceKind(kind);
  const label = resourceKindLabels[canonical];
  return label ? t(label) : kind.replaceAll("_", " ");
}

const operationKindLabels: Record<string, string> = {
  "service.apply": "Deployment",
  "service.remove": "Deployment removal",
  "cluster.config": "Cluster configuration",
  "cluster.apply": "Plan application",
  "cluster.reload": "Configuration reload",
  "cluster.switchover": "Switchover",
  "cluster.restart": "Cluster restart",
  "cluster.retire": "Cluster removal",
  cluster_replace_consensus: "Voter replacement",
  cluster_purge_volumes: "Volume purge",
  cluster_rotate_pki: "PKI rotation",
  cluster_rotate_credentials: "Credential rotation",
  cluster_sync_backup_config: "Backup synchronization",
  "access.scale": "Access point scaling",
  "access.retire": "Access point removal",
  pg_create_role: "Role creation",
  pg_drop_role: "Role deletion",
  pg_apply_grant: "Grant assignment",
  pg_create_database: "Database creation",
  pg_drop_database: "Database deletion",
  pg_change_database_owner: "Owner change",
  pg_migration: "SQL migration",
  redis_acl_create: "Redis ACL creation",
  redis_acl_delete: "Redis ACL deletion",
  redis_acl_rotate: "Redis ACL rotation",
  deploy: "Deployment",
  update: "Update",
  scale: "Scaling",
  failover: "Failover",
  switchover: "Switchover",
  restart: "Restart",
  retire: "Removal",
  backup: "Backup",
  restore: "Restore",
  rotate: "Rotation",
  replace: "Replacement",
  create: "Creation",
  delete: "Deletion",
};

function operationLabel(kind: string, t: Translate): string {
  const label = operationKindLabels[kind];
  return (
    (label ? t(label) : undefined) ??
    kind
      .replaceAll(/[._]/g, " ")
      .replace(/^\p{Ll}/u, (letter) => letter.toUpperCase())
  );
}

const ruleLabels: Record<string, string> = {
  ssh_stale: "Stale SSH observation",
  disk_low: "Low disk space",
  no_primary: "No primary identified",
  ambiguous_primary: "Ambiguous primary",
  no_quorum: "Quorum lost",
  replication_lag: "Replication lag",
  proxy_unhealthy: "Proxy replica unavailable",
  backup_stale: "Stale backup",
  backup_failed: "Failed backup",
  health_stale: "Stale health observation",
  restore_failed: "Failed restore",
  worker_stale: "Worker unavailable",
  recette_operationnelle: "Check alert",
};

const targetLabels: Record<string, string> = {
  primary: "Primary",
  replica: "Replica",
  read: "Read",
  direct: "Direct",
};

function isRemovedCluster(cluster: { name: string; status: string }): boolean {
  return (
    cluster.name.includes("#deleted-") ||
    cluster.status === "deleted" ||
    cluster.status === "retired"
  );
}

function clusterState(
  cluster: { health: string; status: string },
  t: Translate,
): {
  label: string;
  variant: BadgeVariant;
} {
  if (cluster.status === "failed" || cluster.health === "unhealthy")
    return { label: t("Unhealthy"), variant: "error" };
  if (cluster.status === "degraded" || cluster.health === "degraded")
    return { label: t("Degraded"), variant: "warning" };
  if (cluster.health === "healthy")
    return { label: t("Healthy"), variant: "success" };
  if (cluster.status === "draft")
    return { label: t("Draft"), variant: "outline" };
  return { label: t("Unknown"), variant: "outline" };
}

function clusterAttentionRank(
  cluster: {
    health: string;
    status: string;
  },
  t: Translate,
): number {
  const state = clusterState(cluster, t);
  if (state.variant === "error") return 0;
  if (state.variant === "warning") return 1;
  if (state.variant === "success") return 3;
  return 2;
}

function latestObservation(cluster: {
  members: { lastObservedAt: Date | null }[];
  consensus: { lastObservedAt: Date | null }[];
}): Date | null {
  let latest: Date | null = null;
  for (const member of [...cluster.members, ...cluster.consensus]) {
    if (member.lastObservedAt && (!latest || member.lastObservedAt > latest))
      latest = member.lastObservedAt;
  }
  return latest;
}

function operationState(
  state: string,
  t: Translate,
): {
  label: string;
  variant: BadgeVariant;
} {
  const labels: Record<string, { label: string; variant: BadgeVariant }> = {
    succeeded: { label: t("Succeeded"), variant: "success" },
    failed: { label: t("Failed"), variant: "error" },
    running: { label: t("Running"), variant: "info" },
    queued: { label: t("Queued"), variant: "outline" },
    pending: { label: t("Pending"), variant: "outline" },
    waiting_operator: {
      label: t("Operator approval"),
      variant: "warning",
    },
    waiting_connection: {
      label: t("Waiting for connection"),
      variant: "warning",
    },
    blocked: { label: t("Blocked"), variant: "warning" },
    canceled: { label: t("Canceled"), variant: "secondary" },
    skipped: { label: t("Skipped"), variant: "secondary" },
  };
  return labels[state] ?? { label: state, variant: "outline" };
}

function accessLifecycle(
  lifecycle: string,
  t: Translate,
): {
  label: string;
  variant: BadgeVariant;
} {
  const labels: Record<string, { label: string; variant: BadgeVariant }> = {
    ready: { label: t("Ready"), variant: "success" },
    draft: { label: t("Draft"), variant: "outline" },
    updating: { label: t("Update"), variant: "info" },
    degraded: { label: t("Degraded"), variant: "warning" },
    retiring: { label: t("Removal"), variant: "warning" },
    retired: { label: t("Retired"), variant: "secondary" },
    unmanaged: { label: t("Unmanaged"), variant: "warning" },
  };
  return labels[lifecycle] ?? { label: lifecycle, variant: "outline" };
}

function alertSeverity(
  severity: string,
  t: Translate,
): {
  label: string;
  variant: BadgeVariant;
} {
  if (severity === "critical" || severity === "high")
    return { label: t("Critical"), variant: "error" };
  if (severity === "warning" || severity === "medium")
    return { label: t("Warning"), variant: "warning" };
  return { label: severity, variant: "outline" };
}

const severityPriority: Record<string, number> = {
  critical: 0,
  high: 0,
  warning: 1,
  medium: 1,
  info: 2,
};

export default async function OverviewPage() {
  const t = await getTranslations();
  const { workspaceId, role } = await requireActor();
  const db = await database();
  const where = { workspaceId };
  const now = new Date();
  const [
    workspace,
    serverCount,
    verifiedSshCount,
    clusterRows,
    accessPoints,
    operations,
    exposures,
    openAlertCount,
    openAlerts,
  ] = await db.$transaction([
    db.workspace.findUniqueOrThrow({
      where: { id: workspaceId },
      select: { name: true },
    }),
    db.server.count({ where }),
    db.server.count({
      where: {
        ...where,
        sshConnection: {
          is: {
            verifiedAt: { not: null },
            disabledAt: null,
            revokedAt: null,
          },
        },
      },
    }),
    db.cluster.findMany({
      where,
      select: {
        id: true,
        name: true,
        engine: true,
        status: true,
        health: true,
        generation: true,
        observedGeneration: true,
        updatedAt: true,
        members: {
          select: { actualRole: true, state: true, lastObservedAt: true },
        },
        consensus: {
          select: { state: true, kind: true, lastObservedAt: true },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
    db.accessPoint.findMany({
      where: {
        workspaceId,
        lifecycle: { not: "retired" },
        ...(role === "admin" ? {} : { kind: { not: "direct_admin" } }),
      },
      select: {
        id: true,
        name: true,
        kind: true,
        lifecycle: true,
        target: true,
        updatedAt: true,
        cluster: { select: { name: true, engine: true } },
        upstream: { select: { name: true } },
        replicas: { select: { status: true, health: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
    db.operation.findMany({
      where,
      select: {
        id: true,
        kind: true,
        state: true,
        resourceKind: true,
        resourceId: true,
        createdAt: true,
        updatedAt: true,
        finishedAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    db.exposure.count({
      where: { accessPoint: { workspaceId }, status: { not: "retired" } },
    }),
    db.alert.count({ where: { workspaceId, status: "open" } }),
    db.alert.findMany({
      where: { workspaceId, status: "open" },
      select: {
        id: true,
        severity: true,
        message: true,
        resourceKind: true,
        resourceId: true,
        rule: true,
        lastSeenAt: true,
      },
      orderBy: { lastSeenAt: "desc" },
      take: 50,
    }),
  ]);

  const removedClusters = clusterRows.filter(isRemovedCluster);
  const activeClusters = clusterRows
    .filter((cluster) => !isRemovedCluster(cluster))
    .sort(
      (left, right) =>
        clusterAttentionRank(left, t) - clusterAttentionRank(right, t) ||
        right.updatedAt.getTime() - left.updatedAt.getTime(),
    );

  const referenced = [
    ...operations.map((entry) => ({
      resourceKind: entry.resourceKind,
      resourceId: entry.resourceId,
    })),
    ...openAlerts.map((entry) => ({
      resourceKind: entry.resourceKind,
      resourceId: entry.resourceId,
    })),
  ].filter((entry): entry is { resourceKind: string; resourceId: string } =>
    Boolean(entry.resourceKind && entry.resourceId),
  );
  function idsFor(canonicalKind: string): string[] {
    return [
      ...new Set(
        referenced
          .filter(
            (entry) =>
              canonicalResourceKind(entry.resourceKind) === canonicalKind,
          )
          .map((entry) => entry.resourceId),
      ),
    ];
  }

  const serverIds = idsFor("server");
  const clusterIds = idsFor("cluster");
  const accessPointIds = idsFor("accessPoint");
  const deploymentIds = idsFor("deployment");
  const networkIds = idsFor("network");
  const policyIds = idsFor("backupPolicy");
  const backupRunIds = idsFor("backupRun");
  const restoreIds = idsFor("restoreRun");
  const exposureIds = idsFor("exposure");

  const [
    refServers,
    refClusters,
    refAccessPoints,
    refDeployments,
    refNetworks,
    refPolicies,
    refBackupRuns,
    refRestores,
    refExposures,
  ] = await Promise.all([
    db.server.findMany({
      where: { workspaceId, id: { in: serverIds } },
      select: { id: true, name: true },
    }),
    db.cluster.findMany({
      where: { workspaceId, id: { in: clusterIds } },
      select: { id: true, name: true, engine: true, status: true },
    }),
    db.accessPoint.findMany({
      where: { workspaceId, id: { in: accessPointIds } },
      select: { id: true, name: true },
    }),
    db.serviceInstance.findMany({
      where: { workspaceId, id: { in: deploymentIds } },
      select: { id: true, name: true },
    }),
    db.network.findMany({
      where: { workspaceId, id: { in: networkIds } },
      select: { id: true, name: true },
    }),
    db.backupPolicy.findMany({
      where: { workspaceId, id: { in: policyIds } },
      select: { id: true, name: true },
    }),
    db.backupRun.findMany({
      where: { workspaceId, id: { in: backupRunIds } },
      select: { id: true, cluster: { select: { name: true } } },
    }),
    db.restoreRun.findMany({
      where: { workspaceId, id: { in: restoreIds } },
      select: { id: true },
    }),
    db.exposure.findMany({
      where: {
        accessPoint: { workspaceId },
        id: { in: exposureIds },
      },
      select: { id: true, hostname: true, endpoint: true },
    }),
  ]);

  const references = new Map<string, ResourceRef>();
  function register(kind: string, id: string, reference: ResourceRef) {
    references.set(`${kind}:${id}`, reference);
  }
  for (const server of refServers)
    register("server", server.id, {
      label: server.name,
      kindLabel: t("Server"),
      href: `/app/servers/${encodeURIComponent(server.id)}`,
    });
  for (const cluster of refClusters) {
    const removed = isRemovedCluster(cluster);
    const baseName = cluster.name.split("#deleted-")[0] ?? cluster.name;
    register("cluster", cluster.id, {
      label: removed
        ? `${baseName} (${cluster.status === "retired" ? t("retired") : t("deleted")})`
        : cluster.name,
      kindLabel:
        cluster.engine === "redis"
          ? t("Redis cluster")
          : t("PostgreSQL cluster"),
      ...(removed
        ? {}
        : {
            href:
              cluster.engine === "redis"
                ? `/app/redis/${encodeURIComponent(cluster.id)}`
                : `/app/clusters/${encodeURIComponent(cluster.id)}`,
          }),
    });
  }
  for (const point of refAccessPoints)
    register("accessPoint", point.id, {
      label: point.name,
      kindLabel: t("Access point"),
      href: `/app/access/${encodeURIComponent(point.id)}`,
    });
  for (const deployment of refDeployments)
    register("deployment", deployment.id, {
      label: deployment.name,
      kindLabel: t("Deployment"),
      href: `/app/deployments/${encodeURIComponent(deployment.id)}`,
    });
  for (const network of refNetworks)
    register("network", network.id, {
      label: network.name,
      kindLabel: t("Network"),
      href: `/app/networks/${encodeURIComponent(network.id)}`,
    });
  for (const policy of refPolicies)
    register("backupPolicy", policy.id, {
      label: policy.name,
      kindLabel: t("Backup policy"),
      href: `/app/backups/${encodeURIComponent(policy.id)}`,
    });
  for (const run of refBackupRuns)
    register("backupRun", run.id, {
      label: run.cluster?.name ?? t("Control Plane"),
      kindLabel: t("Backup"),
      href: `/app/backups/${encodeURIComponent(run.id)}`,
    });
  for (const restore of refRestores)
    register("restoreRun", restore.id, {
      label: t("Isolated restore"),
      kindLabel: t("Restore"),
      href: `/app/backups/${encodeURIComponent(restore.id)}`,
    });
  for (const exposure of refExposures)
    register("exposure", exposure.id, {
      label:
        exposure.hostname ?? exposure.endpoint ?? t("Exposure without address"),
      kindLabel: t("Exposure"),
      href: `/app/exposures/${encodeURIComponent(exposure.id)}`,
    });

  function referenceFor(
    kind: string | null,
    id: string | null,
  ): ResourceRef | undefined {
    if (!kind) return undefined;
    const canonical = canonicalResourceKind(kind);
    if (canonical === "controlPlane")
      return { label: t("Control Plane"), kindLabel: t("Control Plane") };
    if (!id) return undefined;
    return references.get(`${canonical}:${id}`);
  }

  const pgClusters = activeClusters.filter(
    (cluster) => cluster.engine === "pg",
  );
  const redisClusters = activeClusters.filter(
    (cluster) => cluster.engine === "redis",
  );
  const healthCounts = {
    healthy: activeClusters.filter((cluster) => cluster.health === "healthy")
      .length,
    degraded: activeClusters.filter((cluster) => cluster.health === "degraded")
      .length,
    unhealthy: activeClusters.filter(
      (cluster) => cluster.health === "unhealthy",
    ).length,
    unknown: activeClusters.filter(
      (cluster) =>
        cluster.health !== "healthy" &&
        cluster.health !== "degraded" &&
        cluster.health !== "unhealthy",
    ).length,
  };
  const healthSegments = [
    {
      key: "healthy",
      label: t("Healthy"),
      count: healthCounts.healthy,
      bar: "bg-success",
    },
    {
      key: "degraded",
      label: t("Degraded"),
      count: healthCounts.degraded,
      bar: "bg-warning",
    },
    {
      key: "unhealthy",
      label: t("Failed"),
      count: healthCounts.unhealthy,
      bar: "bg-destructive",
    },
    {
      key: "unknown",
      label: t("Unknown"),
      count: healthCounts.unknown,
      bar: "bg-muted-foreground/40",
    },
  ].filter((segment) => segment.count > 0);
  const populated =
    serverCount + activeClusters.length + accessPoints.length + exposures > 0;
  const prioritizedAlerts = [...openAlerts]
    .sort(
      (left, right) =>
        (severityPriority[left.severity] ?? 3) -
          (severityPriority[right.severity] ?? 3) ||
        right.lastSeenAt.getTime() - left.lastSeenAt.getTime(),
    )
    .slice(0, 5);
  const clusterFootnote =
    [
      removedClusters.length > 0
        ? plural(
            removedClusters.length,
            t("hidden deleted cluster"),
            t("hidden deleted clusters"),
          )
        : null,
      activeClusters.length > 6
        ? t("{clusters}, 6 shown", {
            clusters: plural(
              activeClusters.length,
              t("active cluster"),
              t("active clusters"),
            ),
          })
        : null,
    ]
      .filter(Boolean)
      .join(" · ") ||
    plural(activeClusters.length, t("active cluster"), t("active clusters"));
  const kpis: {
    label: string;
    href: string;
    icon: LucideIcon;
    value: string;
    hint: ReactNode;
    tone?: StatTone;
  }[] = [
    {
      label: t("Servers"),
      href: "/app/servers",
      icon: Server,
      value: formatNumber(serverCount),
      hint:
        serverCount === 0
          ? t("No host registered")
          : `${verifiedSshCount}/${serverCount} ${t(
              serverCount > 1
                ? "verified SSH connections"
                : "verified SSH connection",
            )}`,
    },
    {
      label: t("PostgreSQL HA"),
      href: "/app/clusters",
      icon: Database,
      value: formatNumber(pgClusters.length),
      hint:
        pgClusters.length === 0
          ? t("No cluster")
          : pgClusters.filter((cluster) => cluster.health === "healthy")
                .length > 1
            ? t("{healthy} healthy out of {total}", {
                healthy: pgClusters.filter(
                  (cluster) => cluster.health === "healthy",
                ).length,
                total: pgClusters.length,
              })
            : t("{healthy} healthy out of {total}", {
                healthy: pgClusters.filter(
                  (cluster) => cluster.health === "healthy",
                ).length,
                total: pgClusters.length,
              }),
    },
    {
      label: t("Redis HA"),
      href: "/app/redis",
      icon: KeyRound,
      value: formatNumber(redisClusters.length),
      hint:
        redisClusters.length === 0
          ? t("No cluster")
          : redisClusters.filter((cluster) => cluster.health === "healthy")
                .length > 1
            ? t("{healthy} healthy out of {total}", {
                healthy: redisClusters.filter(
                  (cluster) => cluster.health === "healthy",
                ).length,
                total: redisClusters.length,
              })
            : t("{healthy} healthy out of {total}", {
                healthy: redisClusters.filter(
                  (cluster) => cluster.health === "healthy",
                ).length,
                total: redisClusters.length,
              }),
    },
    {
      label: t("Access points"),
      href: "/app/access",
      icon: Globe,
      value: formatNumber(accessPoints.length),
      hint: plural(exposures, t("exposure"), t("exposures")),
    },
    {
      label: t("Open alerts"),
      href: "/app/monitoring",
      icon: CircleAlert,
      value: formatNumber(openAlertCount),
      tone: openAlertCount > 0 ? "error" : "default",
      hint:
        openAlertCount === 0 ? (
          <Badge size="sm" variant="success">
            <CheckCircle2 aria-hidden="true" />
            {t("No alert")}
          </Badge>
        ) : (
          <Badge size="sm" variant="error">
            <CircleAlert aria-hidden="true" />
            {t("Needs review")}
          </Badge>
        ),
    },
  ];

  function resourceReferenceNode(
    kind: string | null,
    id: string | null,
  ): ReactNode {
    const reference = referenceFor(kind, id);
    if (reference?.href)
      return (
        <Link
          className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          href={reference.href}
          prefetch={false}
        >
          {reference.label}
        </Link>
      );
    if (reference)
      return <span className="text-foreground">{reference.label}</span>;
    const kindLabel = resourceKindLabel(kind, t);
    return kindLabel ? <span>{kindLabel}</span> : null;
  }

  return (
    <section className="grid gap-6">
      <PageHeader
        actions={
          <>
            {can(role, "servers:write") && (
              <Button render={<Link href="/app/servers" />} size="sm">
                <Plus aria-hidden="true" />
                {t("Add server")}
              </Button>
            )}
            {can(role, "deployments:write") && (
              <Button
                render={<Link href="/app/deployments" />}
                size="sm"
                variant="outline"
              >
                <Rocket aria-hidden="true" />
                {t("Deploy")}
              </Button>
            )}
            <OverviewRefresh updatedAt={now.toISOString()} />
          </>
        }
        description={t("Resource status and recent activity for {name}.", {
          name: workspace.name,
        })}
        title={t("Overview")}
      />

      <StatBand columns={5} items={kpis} />

      {!populated ? (
        <Card>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Boxes aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>{t("Empty workspace")}</EmptyTitle>
              <EmptyDescription>
                {t(
                  "This workspace does not contain any resources yet. Add a server to start deploying HA clusters.",
                )}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <div className="flex flex-wrap justify-center gap-2">
                <Button render={<Link href="/app/servers" />}>
                  {t("Open server inventory")}
                </Button>
                <Button render={<Link href="/app/imports" />} variant="outline">
                  {t("Import existing resources")}
                </Button>
              </div>
            </EmptyContent>
          </Empty>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] xl:items-start">
          <div className="grid content-start gap-4 max-xl:contents">
            <Card className="order-1 min-w-0 overflow-hidden xl:order-none">
              <CardHeader className="border-b">
                <h2 className="font-heading font-semibold text-lg leading-none">
                  {t("HA clusters")}
                </h2>
                <CardDescription>
                  {t("Observed health, generation drift, and last report.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {activeClusters.length === 0 ? (
                  <Empty className="py-8">
                    <EmptyHeader>
                      <EmptyTitle>{t("No active cluster")}</EmptyTitle>
                      <EmptyDescription>
                        {t(
                          "Create a PostgreSQL or Redis cluster to track its health here.",
                        )}
                      </EmptyDescription>
                    </EmptyHeader>
                    {can(role, "deployments:write") && (
                      <EmptyContent>
                        <Button
                          render={<Link href="/app/clusters" />}
                          size="sm"
                          variant="outline"
                        >
                          {t("Create a cluster")}
                        </Button>
                      </EmptyContent>
                    )}
                  </Empty>
                ) : (
                  <>
                    <div className="grid gap-2 border-b px-6 py-4">
                      <div
                        aria-hidden="true"
                        className="flex h-1.5 overflow-hidden rounded-full bg-muted"
                      >
                        {healthSegments.map((segment) => (
                          <span
                            className={segment.bar}
                            key={segment.key}
                            style={{
                              width: `${(segment.count / activeClusters.length) * 100}%`,
                            }}
                          />
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
                        {healthSegments.map((segment) => (
                          <span
                            className="inline-flex items-center gap-1.5"
                            key={segment.key}
                          >
                            <span
                              aria-hidden="true"
                              className={`size-2 rounded-full ${segment.bar}`}
                            />
                            {segment.label}
                            <span className="tabular-nums text-foreground">
                              {segment.count}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                    <Table render={scrollableTableRegion(t("HA clusters"))}>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="ps-6">{t("Cluster")}</TableHead>
                          <TableHead>{t("State")}</TableHead>
                          <TableHead>{t("Members")}</TableHead>
                          <TableHead>{t("Generation")}</TableHead>
                          <TableHead className="pe-6">
                            {t("Last report")}
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {activeClusters.slice(0, 6).map((cluster) => {
                          const state = clusterState(cluster, t);
                          const observed = latestObservation(cluster);
                          const drift =
                            cluster.observedGeneration !== null &&
                            cluster.observedGeneration !== cluster.generation;
                          return (
                            <TableRow key={cluster.id}>
                              <TableCell className="ps-6">
                                <Link
                                  className="font-medium underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                  href={`/app/${cluster.engine === "redis" ? "redis" : "clusters"}/${encodeURIComponent(cluster.id)}`}
                                  prefetch={false}
                                >
                                  {cluster.name}
                                </Link>
                                <span className="block text-muted-foreground text-xs">
                                  {cluster.engine === "redis"
                                    ? "Redis"
                                    : "PostgreSQL"}
                                </span>
                              </TableCell>
                              <TableCell>
                                <StatusBadge
                                  label={state.label}
                                  variant={state.variant}
                                />
                              </TableCell>
                              <TableCell className="tabular-nums text-muted-foreground text-xs">
                                {cluster.members.length}{" "}
                                {cluster.members.length === 1
                                  ? t("member")
                                  : t("members")}
                              </TableCell>
                              <TableCell>
                                {cluster.observedGeneration === null ? (
                                  <span className="text-muted-foreground text-xs">
                                    —
                                  </span>
                                ) : drift ? (
                                  <StatusBadge
                                    label={t("Drift {observed}/{generation}", {
                                      observed: cluster.observedGeneration,
                                      generation: cluster.generation,
                                    })}
                                    variant="warning"
                                  />
                                ) : (
                                  <span className="tabular-nums text-muted-foreground text-xs">
                                    {cluster.observedGeneration}/
                                    {cluster.generation}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell
                                className="pe-6 text-muted-foreground text-xs"
                                title={formatDateTime(observed, t)}
                              >
                                {formatRelative(observed, now, t)}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </>
                )}
              </CardContent>
              {activeClusters.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t px-6 py-3">
                  <span className="text-muted-foreground text-xs">
                    {clusterFootnote}
                  </span>
                  <Button
                    render={<Link href="/app/clusters" />}
                    size="sm"
                    variant="ghost"
                  >
                    {t("Open clusters")}
                    <ArrowRight aria-hidden="true" />
                  </Button>
                </div>
              )}
            </Card>
            <Card className="order-3 min-w-0 overflow-hidden xl:order-none">
              <CardHeader className="border-b">
                <h2 className="font-heading font-semibold text-lg leading-none">
                  {t("Recent activity")}
                </h2>
                <CardDescription>
                  {t("Latest operations and their status.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {operations.length === 0 ? (
                  <Empty className="py-8">
                    <EmptyHeader>
                      <EmptyTitle>{t("No operation recorded")}</EmptyTitle>
                      <EmptyDescription>
                        {t(
                          "Deployments, backups, and rotations will appear here.",
                        )}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <ul className="grid">
                    {operations.map((operation) => {
                      const state = operationState(operation.state, t);
                      const label = operationLabel(operation.kind, t);
                      const reference = referenceFor(
                        operation.resourceKind,
                        operation.resourceId,
                      );
                      const kindLabel = resourceKindLabel(
                        operation.resourceKind,
                        t,
                      );
                      const showKindLabel =
                        !reference &&
                        kindLabel !== null &&
                        !label.toLowerCase().includes(kindLabel.toLowerCase());
                      return (
                        <li
                          className="flex items-start justify-between gap-3 border-b px-6 py-2.5 last:border-0"
                          key={operation.id}
                        >
                          <div className="grid min-w-0 gap-1">
                            <p className="wrap-anywhere font-medium text-sm">
                              {label}
                            </p>
                            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground text-xs">
                              {reference ? (
                                <>
                                  {resourceReferenceNode(
                                    operation.resourceKind,
                                    operation.resourceId,
                                  )}
                                  <span aria-hidden="true">·</span>
                                </>
                              ) : showKindLabel ? (
                                <>
                                  <span>{kindLabel}</span>
                                  <span aria-hidden="true">·</span>
                                </>
                              ) : null}
                              <time
                                dateTime={operation.createdAt.toISOString()}
                                title={formatDateTime(operation.createdAt, t)}
                              >
                                {formatCompactDateTime(operation.createdAt)}
                              </time>
                            </p>
                          </div>
                          <StatusBadge
                            className="shrink-0"
                            label={state.label}
                            variant={state.variant}
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
              <div className="border-t px-6 py-3">
                <Button
                  render={<Link href="/app/deployments" />}
                  size="sm"
                  variant="ghost"
                >
                  <Activity aria-hidden="true" />
                  {t("Open deployments")}
                  <ArrowRight aria-hidden="true" />
                </Button>
              </div>
            </Card>
          </div>
          <div className="grid content-start gap-4 max-xl:contents">
            <Card className="order-2 min-w-0 overflow-hidden xl:order-none">
              <CardHeader className="border-b">
                <h2 className="font-heading font-semibold text-lg leading-none">
                  {t("Alerts")}
                </h2>
                <CardDescription>
                  {t("Open incidents, sorted by priority.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {prioritizedAlerts.length === 0 ? (
                  <Empty className="py-8">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <CheckCircle2 aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>{t("No open alert")}</EmptyTitle>
                      <EmptyDescription>
                        {t("No incident requires action at the moment.")}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <ul className="grid">
                    {prioritizedAlerts.map((alert) => {
                      const severity = alertSeverity(alert.severity, t);
                      const kindLabel = resourceKindLabel(
                        alert.resourceKind,
                        t,
                      );
                      const hasResource =
                        Boolean(
                          referenceFor(alert.resourceKind, alert.resourceId),
                        ) || Boolean(kindLabel);
                      return (
                        <li
                          className="flex items-start justify-between gap-3 border-b px-6 py-2.5 last:border-0"
                          key={alert.id}
                        >
                          <div className="grid min-w-0 gap-1">
                            <p className="wrap-anywhere font-medium text-sm">
                              {alert.message}
                            </p>
                            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground text-xs">
                              {resourceReferenceNode(
                                alert.resourceKind,
                                alert.resourceId,
                              )}
                              {hasResource && <span aria-hidden="true">·</span>}
                              <span>
                                {t(
                                  ruleLabels[alert.rule] ??
                                    alert.rule.replaceAll("_", " "),
                                )}
                              </span>
                              <span aria-hidden="true">·</span>
                              <time
                                dateTime={alert.lastSeenAt.toISOString()}
                                title={formatDateTime(alert.lastSeenAt, t)}
                              >
                                {formatCompactDateTime(alert.lastSeenAt)}
                              </time>
                            </p>
                          </div>
                          <StatusBadge
                            className="shrink-0"
                            label={severity.label}
                            variant={severity.variant}
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
              <div className="border-t px-6 py-3">
                <Button
                  render={<Link href="/app/monitoring" />}
                  size="sm"
                  variant="ghost"
                >
                  <CircleAlert aria-hidden="true" />
                  {t("Open monitoring")}
                  <ArrowRight aria-hidden="true" />
                </Button>
              </div>
            </Card>
            <Card className="order-4 min-w-0 overflow-hidden xl:order-none">
              <CardHeader className="border-b">
                <h2 className="font-heading font-semibold text-lg leading-none">
                  {t("Access points")}
                </h2>
                <CardDescription>
                  {t("Ready replicas and published entry points.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {accessPoints.length === 0 ? (
                  <Empty className="py-8">
                    <EmptyHeader>
                      <EmptyTitle>{t("No active access point")}</EmptyTitle>
                      <EmptyDescription>
                        {t("Declare an access point to expose a cluster.")}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <Table render={scrollableTableRegion(t("Access points"))}>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="ps-6">
                          {t("Access point")}
                        </TableHead>
                        <TableHead>{t("Replicas")}</TableHead>
                        <TableHead className="pe-6">{t("State")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {accessPoints.slice(0, 6).map((point) => {
                        const lifecycle = accessLifecycle(point.lifecycle, t);
                        const ready = point.replicas.filter(
                          (replica) => replica.status === "ready",
                        ).length;
                        const total = point.replicas.length;
                        const ratio = total === 0 ? 0 : (ready / total) * 100;
                        return (
                          <TableRow key={point.id}>
                            <TableCell className="ps-6">
                              <Link
                                className="font-medium underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                href={`/app/access/${encodeURIComponent(point.id)}`}
                                prefetch={false}
                              >
                                {point.name}
                              </Link>
                              <span className="block text-muted-foreground text-xs">
                                {point.cluster.name} ·{" "}
                                {t(targetLabels[point.target] ?? point.target)}
                                {point.upstream
                                  ? ` · ${t("via {name}", { name: point.upstream.name })}`
                                  : ""}
                              </span>
                            </TableCell>
                            <TableCell>
                              {total === 0 ? (
                                <span className="text-muted-foreground text-xs">
                                  {t("None")}
                                </span>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <div
                                    aria-hidden="true"
                                    className="h-1.5 w-12 overflow-hidden rounded-full bg-muted"
                                  >
                                    <span
                                      className="block h-full rounded-full bg-primary"
                                      style={{ width: `${ratio}%` }}
                                    />
                                  </div>
                                  <span className="tabular-nums text-muted-foreground text-xs">
                                    {ready}/{total}
                                  </span>
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="pe-6">
                              <StatusBadge
                                label={lifecycle.label}
                                variant={lifecycle.variant}
                              />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
              <div className="border-t px-6 py-3">
                <Button
                  render={<Link href="/app/access" />}
                  size="sm"
                  variant="ghost"
                >
                  <Globe aria-hidden="true" />
                  {t("Open access points")}
                  <ArrowRight aria-hidden="true" />
                </Button>
              </div>
            </Card>
          </div>
        </div>
      )}
    </section>
  );
}
