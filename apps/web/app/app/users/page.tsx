import {
  can,
  type Permission,
  permissions,
  type WorkspaceRole,
} from "@ha-manager/auth";
import { database } from "@ha-manager/db";
import { notFound } from "next/navigation";
import { getTranslations } from "../../../lib/i18n/server";
import type { Translate } from "../../../lib/i18n/translate";
import { requireActor } from "../../../lib/session";
import { type PermissionRow, Users } from "./users";

function permissionLabels(t: Translate): Record<Permission, string> {
  return {
    "workspace:read": t("View the workspace, resources, and monitoring"),
    "workspace:edit": t("Change the workspace name and settings"),
    "users:read": t("List members and view their roles"),
    "users:write": t(
      "Add a member, change their role, or remove them from the workspace",
    ),
    "servers:write": t("Add, configure, and remove servers"),
    "servers:diagnose": t("Run diagnostics and SSH inventory"),
    "networks:write": t("Create and edit networks"),
    "deployments:write": t(
      "Manage deployments, clusters, access, exposures, and backups",
    ),
    "operations:write": t(
      "Create and apply plans, cancel operations, and acknowledge alerts",
    ),
  };
}

function permissionRows(t: Translate): PermissionRow[] {
  const labels = permissionLabels(t);
  return (Object.keys(permissions) as Permission[]).map((permission) => ({
    label: labels[permission],
    roles: {
      admin: can("admin", permission),
      operator: can("operator", permission),
      viewer: can("viewer", permission),
    },
  }));
}

export default async function UsersPage() {
  const t = await getTranslations();
  const actor = await requireActor();
  if (!can(actor.role, "users:read")) notFound();
  const db = await database();
  const members = await db.membership.findMany({
    where: { workspaceId: actor.workspaceId },
    select: {
      userId: true,
      role: true,
      user: { select: { name: true, email: true, createdAt: true } },
    },
    orderBy: { user: { email: "asc" } },
  });
  return (
    <Users
      currentUserId={actor.userId}
      editable={can(actor.role, "users:write")}
      initialMembers={members.map((member) => ({
        userId: member.userId,
        role: member.role as WorkspaceRole,
        user: {
          name: member.user.name,
          email: member.user.email,
          createdAt: member.user.createdAt.toISOString(),
        },
      }))}
      permissions={permissionRows(t)}
    />
  );
}
