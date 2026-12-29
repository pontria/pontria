export type WorkspaceRole = "admin" | "operator" | "viewer";

export interface WorkspaceActor {
  userId: string;
  workspaceId: string;
  role: WorkspaceRole;
}

export * from "./config";
export { authentication } from "./runtime";

export const permissions = {
  "workspace:read": ["viewer", "operator", "admin"],
  "workspace:edit": ["admin"],
  "users:read": ["admin"],
  "users:write": ["admin"],
  "servers:write": ["admin"],
  "servers:diagnose": ["admin", "operator"],
  "networks:write": ["admin"],
  "deployments:write": ["admin"],
  "operations:write": ["admin", "operator"],
} satisfies Record<string, WorkspaceRole[]>;

export type Permission = keyof typeof permissions;

export function can(role: WorkspaceRole, permission: Permission): boolean {
  const allowed: WorkspaceRole[] = permissions[permission];
  return allowed.includes(role);
}
export * from "./rate-limit";
