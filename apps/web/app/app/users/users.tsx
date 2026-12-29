"use client";

import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Badge, type BadgeProps } from "@ha-manager/ui/badge";
import { Button } from "@ha-manager/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@ha-manager/ui/empty";
import {
  Check,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
  Users as UsersIcon,
  XIcon,
} from "@ha-manager/ui/icons";
import { Input } from "@ha-manager/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@ha-manager/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@ha-manager/ui/table";
import { type FormEvent, useCallback, useId, useMemo, useState } from "react";
import { useTranslations } from "../../../lib/i18n/client";
import type { Translate } from "../../../lib/i18n/translate";
import { Field, FormField } from "../field";
import { formatDate } from "../format";
import { apiRequest } from "../operations-ui";
import { PageHeader } from "../page-header";
import { scrollableTableRegion } from "../scrollable-table-region";
import { Section } from "../section";
import { StatBand } from "../stat-band";

export type Role = "admin" | "operator" | "viewer";

export type Member = {
  userId: string;
  role: Role;
  user: { name: string; email: string; createdAt: string };
};

export type PermissionRow = {
  label: string;
  roles: Record<Role, boolean>;
};

function roleLabel(role: Role, t: Translate): string {
  if (role === "admin") return t("Administrator");
  if (role === "operator") return t("Operator");
  return t("Viewer");
}

function roleDescriptions(t: Translate): Record<Role, string> {
  return {
    admin: t(
      "Manages the workspace: members, servers, networks, deployments, operations, and settings.",
    ),
    operator: t(
      "Views resources and runs authorized operations, diagnostics, and alerts.",
    ),
    viewer: t(
      "Views the workspace, resources, and monitoring without taking action.",
    ),
  };
}

const roleBadgeVariant: Record<Role, BadgeProps["variant"]> = {
  admin: "default",
  operator: "info",
  viewer: "outline",
};

function roleOptions(t: Translate): { value: string; label: string }[] {
  return [
    { value: "admin", label: roleLabel("admin", t) },
    { value: "operator", label: roleLabel("operator", t) },
    { value: "viewer", label: roleLabel("viewer", t) },
  ];
}

function roleFilters(t: Translate) {
  return [{ value: "all", label: t("All roles") }, ...roleOptions(t)];
}

const roleOrder: Role[] = ["admin", "operator", "viewer"];

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

function sortMembers(list: Member[]) {
  return [...list].sort((left, right) =>
    left.user.email.localeCompare(right.user.email),
  );
}

function formatMemberSince(value: string) {
  return formatDate(value);
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

function AddMemberForm({
  onCreated,
  onCancel,
}: {
  onCreated: (member: Member) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const roleId = useId();
  const [role, setRole] = useState<Role>("viewer");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const confirmation = String(form.get("passwordConfirmation") ?? "");
    if (password !== confirmation) {
      setError(t("The two passwords do not match."));
      return;
    }
    setPending(true);
    try {
      const created = await apiRequest<Member>("/users", {
        method: "POST",
        body: { name, email, password, role },
      });
      onCreated(created);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Creating the member failed. Please try again."),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          autoComplete="off"
          description={t("Name displayed in the member list and sidebar.")}
          label={t("Full name")}
          maxLength={100}
          name="name"
          placeholder={t("Camille Martin")}
          required
        />
        <Field
          autoComplete="off"
          description={t(
            "Used as the sign-in identifier. One address per account.",
          )}
          label={t("Email address")}
          maxLength={254}
          name="email"
          placeholder={t("camille@example.com")}
          required
          type="email"
        />
        <FormField
          description={t("{description} The role can be changed later.", {
            description: roleDescriptions(t)[role],
          })}
          htmlFor={roleId}
          label={t("Role")}
          required
        >
          <Select
            items={roleOptions(t)}
            onValueChange={(value) => {
              if (
                value === "admin" ||
                value === "operator" ||
                value === "viewer"
              )
                setRole(value);
            }}
            value={role}
          >
            <SelectTrigger id={roleId}>
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {roleOptions(t).map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            autoComplete="new-password"
            description={t("At least 12 characters.")}
            label={t("Initial password")}
            maxLength={128}
            minLength={12}
            name="password"
            required
            type="password"
          />
          <Field
            autoComplete="new-password"
            label={t("Confirmation")}
            maxLength={128}
            minLength={12}
            name="passwordConfirmation"
            required
            type="password"
          />
        </div>
      </div>
      <p className="text-muted-foreground text-xs leading-relaxed">
        {t(
          "Share these credentials with the member over a secure channel. They can sign in immediately with this password.",
        )}
      </p>
      {error && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Unable to create")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button loading={pending} disabled={pending} type="submit">
          {t("Create member")}
        </Button>
        <Button onClick={onCancel} variant="outline">
          {t("Cancel")}
        </Button>
      </div>
    </form>
  );
}

export function Users({
  initialMembers,
  currentUserId,
  editable,
  permissions,
}: {
  initialMembers: Member[];
  currentUserId: string;
  editable: boolean;
  permissions: PermissionRow[];
}) {
  const t = useTranslations();
  const [members, setMembers] = useState(() => sortMembers(initialMembers));
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | Role>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [removal, setRemoval] = useState<Member | null>(null);
  const [removalConfirm, setRemovalConfirm] = useState("");
  const [removing, setRemoving] = useState(false);

  const counts = useMemo(
    () => ({
      total: members.length,
      admin: members.filter((member) => member.role === "admin").length,
      operator: members.filter((member) => member.role === "operator").length,
      viewer: members.filter((member) => member.role === "viewer").length,
    }),
    [members],
  );

  const search = normalize(query.trim());
  const visible = members.filter((member) => {
    if (roleFilter !== "all" && member.role !== roleFilter) return false;
    return normalize(
      [member.user.name, member.user.email, roleLabel(member.role, t)].join(
        " ",
      ),
    ).includes(search);
  });

  const resetFeedback = useCallback(() => {
    setActionError("");
    setFeedback("");
  }, []);

  function onCreated(member: Member) {
    setMembers((current) => sortMembers([...current, member]));
    setFormOpen(false);
    resetFeedback();
    setFeedback(
      t("{name} was added as {role}.", {
        name: member.user.name,
        role: roleLabel(member.role, t).toLowerCase(),
      }),
    );
  }

  async function changeRole(member: Member, role: Role) {
    if (member.role === role) return;
    resetFeedback();
    setUpdatingId(member.userId);
    try {
      const updated = await apiRequest<Member>(
        `/users/${encodeURIComponent(member.userId)}`,
        { method: "PATCH", body: { role } },
      );
      setMembers((current) =>
        sortMembers(
          current.map((entry) =>
            entry.userId === updated.userId ? updated : entry,
          ),
        ),
      );
      setFeedback(
        t("Role for {name} updated: {role}.", {
          name: updated.user.name,
          role: roleLabel(updated.role, t),
        }),
      );
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : t("The role could not be changed."),
      );
    } finally {
      setUpdatingId(null);
    }
  }

  async function removeMember() {
    if (!removal) return;
    resetFeedback();
    setRemoving(true);
    try {
      await apiRequest(`/users/${encodeURIComponent(removal.userId)}`, {
        method: "DELETE",
      });
      setMembers((current) =>
        current.filter((entry) => entry.userId !== removal.userId),
      );
      setFeedback(
        t("{name} was removed from the workspace.", {
          name: removal.user.name,
        }),
      );
      setRemoval(null);
      setRemovalConfirm("");
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : t("The member could not be removed."),
      );
    } finally {
      setRemoving(false);
    }
  }

  const confirmationMatches =
    removal !== null &&
    removalConfirm.trim().toLowerCase() === removal.user.email.toLowerCase();

  return (
    <div className="grid gap-6">
      <PageHeader
        actions={
          editable ? (
            <Button
              aria-expanded={formOpen}
              onClick={() => {
                resetFeedback();
                setFormOpen((open) => !open);
              }}
              variant={formOpen ? "outline" : "default"}
            >
              <Plus aria-hidden="true" />
              {formOpen ? t("Close form") : t("Add member")}
            </Button>
          ) : undefined
        }
        description={t(
          "Manage your workspace members and the permissions granted to each role.",
        )}
        title={t("Users")}
      />

      <StatBand
        columns={4}
        items={[
          {
            label: t("Members"),
            value: counts.total,
            hint: t("Accounts linked to this workspace."),
          },
          ...roleOrder.map((role) => ({
            label: roleLabel(role, t),
            value: counts[role],
            hint: roleDescriptions(t)[role],
          })),
        ]}
      />

      {editable && formOpen && (
        <Section title={t("New member")}>
          <AddMemberForm
            onCancel={() => setFormOpen(false)}
            onCreated={onCreated}
          />
        </Section>
      )}

      {removal && (
        <Section className="border-destructive/40" title={t("Remove member")}>
          <div className="grid max-w-2xl gap-4">
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>
                {t("Remove {name} from the workspace?", {
                  name: removal.user.name,
                })}
              </AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>
                  {t(
                    "Their account and sessions are deleted immediately. This action is irreversible; the audit log is kept.",
                  )}
                </p>
              </AlertDescription>
            </Alert>
            <Field
              autoComplete="off"
              description={t("Enter “{email}” to confirm removal.", {
                email: removal.user.email,
              })}
              label={t("Confirmation email address")}
              name="removalConfirmation"
              onChange={(event) => setRemovalConfirm(event.target.value)}
              placeholder={removal.user.email}
              required={false}
              value={removalConfirm}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={!confirmationMatches || removing}
                loading={removing}
                onClick={() => void removeMember()}
                variant="destructive"
              >
                <Trash2 aria-hidden="true" />
                {t("Remove permanently")}
              </Button>
              <Button
                onClick={() => {
                  setRemoval(null);
                  setRemovalConfirm("");
                }}
                variant="outline"
              >
                {t("Cancel")}
              </Button>
            </div>
          </div>
        </Section>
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
      <p
        aria-live="polite"
        className={feedback ? "text-muted-foreground text-sm" : "sr-only"}
      >
        {feedback}
      </p>

      <Section bodyClassName="overflow-hidden p-0" title={t("Members")}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <p className="text-muted-foreground text-sm">
            {members.length === 1
              ? t("{count} member linked to this workspace.", {
                  count: members.length,
                })
              : t("{count} members linked to this workspace.", {
                  count: members.length,
                })}
          </p>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-60">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                aria-label={t("Search for a member")}
                className="w-full [&_input]:ps-9"
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("Name, email, or role")}
                type="search"
                value={query}
              />
            </div>
            <Select
              items={roleFilters(t)}
              onValueChange={(value) => {
                if (
                  value === "all" ||
                  value === "admin" ||
                  value === "operator" ||
                  value === "viewer"
                )
                  setRoleFilter(value);
              }}
              value={roleFilter}
            >
              <SelectTrigger
                aria-label={t("Filter by role")}
                className="w-full sm:w-40"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {roleFilters(t).map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        </div>
        {visible.length > 0 ? (
          <Table render={scrollableTableRegion(t("Workspace members"))}>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-4">{t("Name")}</TableHead>
                <TableHead>{t("Email address")}</TableHead>
                <TableHead>{t("Member since")}</TableHead>
                <TableHead>{t("Role")}</TableHead>
                {editable && (
                  <TableHead className="pe-4 text-right">
                    {t("Actions")}
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((member) => {
                const isSelf = member.userId === currentUserId;
                const updating = updatingId === member.userId;
                return (
                  <TableRow key={member.userId}>
                    <TableCell className="ps-4">
                      <span className="flex items-center gap-3 font-medium text-sm">
                        <span
                          aria-hidden="true"
                          className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-muted/60 font-medium text-foreground text-xs"
                        >
                          {initials(member.user.name)}
                        </span>
                        <span className="wrap-anywhere flex flex-wrap items-center gap-1.5">
                          {member.user.name}
                          {isSelf && (
                            <Badge size="sm" variant="secondary">
                              {t("You")}
                            </Badge>
                          )}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="wrap-anywhere text-muted-foreground">
                      {member.user.email}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground text-xs">
                      {formatMemberSince(member.user.createdAt)}
                    </TableCell>
                    <TableCell>
                      {editable && !isSelf ? (
                        <Select
                          disabled={updating}
                          items={roleOptions(t)}
                          onValueChange={(value) => {
                            if (
                              value === "admin" ||
                              value === "operator" ||
                              value === "viewer"
                            )
                              void changeRole(member, value);
                          }}
                          value={member.role}
                        >
                          <SelectTrigger
                            aria-label={t("Role for {name}", {
                              name: member.user.name,
                            })}
                            className="w-40"
                            size="sm"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectPopup>
                            {roleOrder.map((role) => (
                              <SelectItem key={role} value={role}>
                                {roleLabel(role, t)}
                              </SelectItem>
                            ))}
                          </SelectPopup>
                        </Select>
                      ) : (
                        <Badge variant={roleBadgeVariant[member.role]}>
                          {roleLabel(member.role, t)}
                        </Badge>
                      )}
                    </TableCell>
                    {editable && (
                      <TableCell className="pe-4 text-right">
                        {isSelf ? (
                          <span className="text-muted-foreground text-xs">
                            {t("Current account")}
                          </span>
                        ) : (
                          <Button
                            aria-label={t("Remove {name}", {
                              name: member.user.name,
                            })}
                            onClick={() => {
                              resetFeedback();
                              setRemovalConfirm("");
                              setRemoval(member);
                            }}
                            size="sm"
                            variant="destructive-outline"
                          >
                            <Trash2 aria-hidden="true" />
                            {t("Remove")}
                          </Button>
                        )}
                      </TableCell>
                    )}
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
                {t("Try another name, address, or role.")}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </Section>

      <Section
        bodyClassName="overflow-hidden p-0"
        title={t("Roles and permissions")}
      >
        <p className="border-b px-4 py-3 text-muted-foreground text-sm">
          {t(
            "Each member has a single role. Permissions are enforced by the server on every request.",
          )}
        </p>
        <Table render={scrollableTableRegion(t("Roles and permissions"))}>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-4">{t("Permission")}</TableHead>
              {roleOrder.map((role) => (
                <TableHead className="text-center" key={role}>
                  {roleLabel(role, t)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {permissions.map((permission) => (
              <TableRow key={permission.label}>
                <TableCell className="ps-4 text-sm">
                  {permission.label}
                </TableCell>
                {roleOrder.map((role) => (
                  <TableCell className="text-center" key={role}>
                    {permission.roles[role] ? (
                      <span
                        aria-label={t("Allowed")}
                        className="inline-flex"
                        role="img"
                      >
                        <Check className="size-4 text-success" />
                      </span>
                    ) : (
                      <span
                        aria-label={t("Not allowed")}
                        className="inline-flex"
                        role="img"
                      >
                        <XIcon className="size-4 text-muted-foreground/60" />
                      </span>
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="flex items-start gap-2 border-t px-4 py-3 text-muted-foreground text-xs">
          <UsersIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>
            {t(
              "Only administrators can view and manage members. A workspace always keeps at least one administrator.",
            )}
          </p>
        </div>
      </Section>
    </div>
  );
}
