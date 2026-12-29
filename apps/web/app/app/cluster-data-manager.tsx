"use client";

import type {
  databaseView,
  dataTaskView,
  pgRoleView,
} from "@ha-manager/contracts";
import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Badge } from "@ha-manager/ui/badge";
import { Button } from "@ha-manager/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@ha-manager/ui/card";
import {
  CheckCircle2,
  Database as DatabaseIcon,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
  TriangleAlert,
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
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import type { z } from "zod";
import { useTranslations } from "../../lib/i18n/client";
import type { Translate } from "../../lib/i18n/translate";
import { CopyableCode } from "./copy-button";
import { FormField } from "./field";
import { formatDateTime } from "./format";
import { PasswordInput } from "./password-input";
import { scrollableTableRegion } from "./scrollable-table-region";
import { StatusBadge } from "./status-badge";

type Database = z.infer<typeof databaseView>;
type Role = z.infer<typeof pgRoleView>;
type DataTask = z.infer<typeof dataTaskView>;
type RevealedCredentials = {
  username: string;
  password: string;
  kind: string;
  databases: string[];
  connections: {
    database: string;
    host: string | null;
    port: number | null;
    sslMode: string;
    primaryMember: string | null;
    uri: string | null;
  }[];
  caCertificate: string | null;
};
type Grant = "connect" | "read" | "write";

async function request<T>(
  path: string,
  t: Translate,
  init?: { method?: string; body?: object },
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

const taskLabels: Record<string, string> = {
  pg_create_database: "Database creation",
  pg_create_role: "Role creation",
  pg_drop_role: "Role deletion",
  pg_apply_grant: "Update access",
  pg_change_database_owner: "Owner change",
  pg_create_principal: "Role creation",
  pg_drop_database: "Database deletion",
  pg_migrate: "Migration",
  pg_migration: "Migration",
  pg_rotate_stage: "Prepare rotation",
  pg_rotate_apply: "Apply rotation",
};

function taskLabel(kind: string, t: Translate) {
  const label = taskLabels[kind];
  return label ? t(label) : kind;
}

function grantLabel(grants: string[], t: Translate) {
  if (grants.includes("write")) return t("Read/write");
  if (grants.includes("read")) return t("Read");
  return t("Sign in");
}

function roleStatusLabel(status: string, t: Translate) {
  if (status === "provisioning") return t("Creating");
  if (status === "ready") return t("Ready");
  if (status === "failed") return t("Failed");
  if (status === "retired") return t("Retired");
  return status;
}

export function ClusterDataManager({
  clusterId,
  clusterName,
  write,
  admin,
}: {
  clusterId: string;
  clusterName: string;
  write: boolean;
  admin: boolean;
}) {
  const t = useTranslations();
  const databaseNameId = useId();
  const ownerSelectId = useId();
  const newOwnerNameId = useId();
  const newOwnerPasswordId = useId();
  const newOwnerPasswordModeId = useId();
  const roleNameId = useId();
  const rolePasswordId = useId();
  const rolePasswordModeId = useId();
  const grantRoleIdInput = useId();
  const ownerTargetId = useId();
  const credentialPasswordId = useId();
  const migrationSqlId = useId();
  const migrationDatabaseId = useId();
  const [databases, setDatabases] = useState<Database[]>();
  const [roles, setRoles] = useState<Role[]>();
  const [tasks, setTasks] = useState<DataTask[]>();
  const [view, setView] = useState<"databases" | "roles" | "migrations">(
    "databases",
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showDatabaseForm, setShowDatabaseForm] = useState(false);
  const [showRoleForm, setShowRoleForm] = useState(false);
  const [ownerChoice, setOwnerChoice] = useState("postgres");
  const [newOwnerName, setNewOwnerName] = useState("");
  const [newOwnerPasswordMode, setNewOwnerPasswordMode] = useState<
    "generate" | "custom"
  >("generate");
  const [newOwnerPassword, setNewOwnerPassword] = useState("");
  const [roleName, setRoleName] = useState("");
  const [rolePasswordMode, setRolePasswordMode] = useState<
    "generate" | "custom"
  >("generate");
  const [rolePassword, setRolePassword] = useState("");
  const [selectedDatabaseId, setSelectedDatabaseId] = useState("");
  const [grantRoleId, setGrantRoleId] = useState("");
  const [grantRead, setGrantRead] = useState(true);
  const [grantWrite, setGrantWrite] = useState(false);
  const [editingGrantRoleId, setEditingGrantRoleId] = useState("");
  const [ownerTarget, setOwnerTarget] = useState("");
  const [transferObjects, setTransferObjects] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [credentialRoleId, setCredentialRoleId] = useState("");
  const [credentialPassword, setCredentialPassword] = useState("");
  const [revealed, setRevealed] = useState<RevealedCredentials | null>(null);
  const [revealPending, setRevealPending] = useState(false);
  const [deleteRoleId, setDeleteRoleId] = useState("");
  const [deleteRoleConfirmation, setDeleteRoleConfirmation] = useState("");
  const [migrationDatabase, setMigrationDatabase] = useState("");
  const [migrationSql, setMigrationSql] = useState("");

  const load = useCallback(async () => {
    try {
      const [databaseList, roleList, taskList] = await Promise.all([
        request<{ items: Database[] }>(
          `/clusters/${encodeURIComponent(clusterId)}/databases`,
          t,
        ),
        request<{ items: Role[] }>(
          `/clusters/${encodeURIComponent(clusterId)}/roles`,
          t,
        ),
        request<{ items: DataTask[] }>(
          `/clusters/${encodeURIComponent(clusterId)}/tasks`,
          t,
        ),
      ]);
      setDatabases(databaseList.items);
      setRoles(roleList.items);
      setTasks(taskList.items);
      setError("");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Unable to load databases and roles."),
      );
    }
  }, [clusterId, t]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [load]);

  async function act(action: () => Promise<unknown>, success: string) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
      await load();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : t("Action failed."),
      );
    } finally {
      setPending(false);
    }
  }

  const readyRoles = (roles ?? []).filter((role) => role.status === "ready");
  const selectedDatabase = (databases ?? []).find(
    (entry) => entry.id === selectedDatabaseId,
  );
  const selectedRole = (roles ?? []).find(
    (entry) => entry.id === credentialRoleId,
  );
  const deletingRole = (roles ?? []).find((entry) => entry.id === deleteRoleId);
  const ownerOptions = [
    {
      value: "postgres",
      label: t("postgres · built-in role (default)"),
    },
    ...readyRoles.map((role) => ({
      value: role.username,
      label: role.username,
    })),
    { value: "__new__", label: t("Create a new owner role…") },
  ];
  const changeOwnerOptions = [
    ...(selectedDatabase?.ownerRole !== "postgres"
      ? [{ value: "postgres", label: t("postgres · built-in role") }]
      : []),
    ...readyRoles
      .filter((role) => role.username !== selectedDatabase?.ownerRole)
      .map((role) => ({ value: role.username, label: role.username })),
  ];
  const grantRoleOptions = readyRoles
    .filter(
      (role) =>
        role.username !== selectedDatabase?.ownerRole &&
        (!selectedDatabase?.grants.some((grant) => grant.roleId === role.id) ||
          role.id === editingGrantRoleId),
    )
    .map((role) => ({ value: role.id, label: role.username }));

  function resetDatabaseForm() {
    setOwnerChoice("postgres");
    setNewOwnerName("");
    setNewOwnerPasswordMode("generate");
    setNewOwnerPassword("");
  }

  function resetRoleForm() {
    setRoleName("");
    setRolePasswordMode("generate");
    setRolePassword("");
  }

  function selectDatabase(databaseId: string) {
    setSelectedDatabaseId((current) =>
      current === databaseId ? "" : databaseId,
    );
    setEditingGrantRoleId("");
    setGrantRoleId("");
    setGrantRead(true);
    setGrantWrite(false);
    setOwnerTarget("");
    setTransferObjects(false);
    setDeleteConfirmation("");
  }

  async function submitDatabase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const creatingOwner = ownerChoice === "__new__";
    const ownerRole = creatingOwner ? newOwnerName.trim() : ownerChoice;
    if (!ownerRole) {
      setError(t("Enter the owner role name."));
      return;
    }
    await act(
      () =>
        request(`/clusters/${encodeURIComponent(clusterId)}/databases`, t, {
          body: {
            name,
            ownerRole,
            ...(creatingOwner
              ? {
                  newOwner:
                    newOwnerPasswordMode === "custom"
                      ? { password: newOwnerPassword }
                      : {},
                }
              : {}),
          },
        }),
      creatingOwner
        ? t("Owner role creation and database queued.")
        : t("Database creation queued."),
    );
    setShowDatabaseForm(false);
    resetDatabaseForm();
  }

  async function submitRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await act(
      () =>
        request(`/clusters/${encodeURIComponent(clusterId)}/roles`, t, {
          body: {
            username: roleName.trim(),
            ...(rolePasswordMode === "custom"
              ? { password: rolePassword }
              : {}),
          },
        }),
      t("Role creation queued."),
    );
    setShowRoleForm(false);
    resetRoleForm();
  }

  async function submitGrant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDatabase || !grantRoleId) return;
    const grants: Grant[] = [
      "connect",
      ...(grantRead ? (["read"] as const) : []),
      ...(grantWrite ? (["write"] as const) : []),
    ];
    await act(
      () =>
        request(
          `/clusters/${encodeURIComponent(clusterId)}/databases/${encodeURIComponent(selectedDatabase.id)}/grants`,
          t,
          { body: { roleId: grantRoleId, grants } },
        ),
      t("Access update queued."),
    );
    setEditingGrantRoleId("");
    setGrantRoleId("");
    setGrantRead(true);
    setGrantWrite(false);
  }

  async function submitOwner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDatabase || !ownerTarget) return;
    await act(
      () =>
        request(
          `/clusters/${encodeURIComponent(clusterId)}/databases/${encodeURIComponent(selectedDatabase.id)}/owner`,
          t,
          {
            body: {
              ownerRole: ownerTarget,
              transferObjects:
                selectedDatabase.ownerRole !== "postgres" && transferObjects,
            },
          },
        ),
      t("Owner change queued."),
    );
    setOwnerTarget("");
    setTransferObjects(false);
  }

  async function revealCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRole) return;
    setRevealPending(true);
    setError("");
    setNotice("");
    try {
      const result = await request<RevealedCredentials>(
        `/clusters/${encodeURIComponent(clusterId)}/roles/${encodeURIComponent(selectedRole.id)}/credentials`,
        t,
        { body: { password: credentialPassword } },
      );
      setRevealed(result);
      setCredentialPassword("");
      setNotice(
        t("Credentials for {username} revealed.", {
          username: selectedRole.username,
        }),
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Unable to reveal credentials."),
      );
    } finally {
      setRevealPending(false);
    }
  }

  const recentTasks = (tasks ?? []).slice(0, 10);

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <p className="font-medium text-sm">
            {t("Databases and roles for")}{" "}
            <span className="font-semibold">{clusterName}</span>
          </p>
          <p className="text-muted-foreground text-xs">
            {t(
              "A database owner has full implicit rights. For an application, prefer a dedicated owner role and a limited application role.",
            )}
          </p>
        </div>
      </div>

      {error && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>
            {t("Database and role management unavailable")}
          </AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      )}
      {notice && (
        <Alert role="status" variant="success">
          <CheckCircle2 aria-hidden="true" />
          <AlertDescription className="text-foreground/80">
            {notice}
          </AlertDescription>
        </Alert>
      )}

      <div
        aria-label={t("Database and role management")}
        className="flex w-full min-w-0 gap-5 overflow-x-auto border-b"
        role="tablist"
      >
        {(
          [
            ["databases", "Databases"],
            ["roles", "Roles and secrets"],
            ["migrations", "SQL migrations"],
          ] as const
        ).map(([key, label]) => {
          const active = view === key;
          return (
            <button
              aria-controls={`cluster-data-panel-${key}`}
              aria-selected={active}
              className={`-mb-px whitespace-nowrap border-b-2 pb-2.5 font-medium text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
              id={`cluster-data-tab-${key}`}
              key={key}
              onClick={() => setView(key)}
              role="tab"
              type="button"
            >
              {t(label)}
            </button>
          );
        })}
      </div>

      {view === "databases" && (
        <div
          aria-labelledby="cluster-data-tab-databases"
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3"
          id="cluster-data-panel-databases"
          role="tabpanel"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-sm">
              {(databases ?? []).length === 1
                ? t("{count} database", { count: (databases ?? []).length })
                : t("{count} databases", { count: (databases ?? []).length })}
            </p>
            {write && (
              <Button
                onClick={() => setShowDatabaseForm((current) => !current)}
                size="sm"
                variant={showDatabaseForm ? "outline" : "default"}
              >
                {!showDatabaseForm && <Plus aria-hidden="true" />}
                {showDatabaseForm ? t("Close form") : t("New database")}
              </Button>
            )}
          </div>

          {showDatabaseForm && write && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Create a PostgreSQL database")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form className="grid gap-4" onSubmit={submitDatabase}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField
                      htmlFor={databaseNameId}
                      label={t("Database name")}
                      required
                    >
                      <Input
                        id={databaseNameId}
                        name="name"
                        pattern="[a-z_][a-z0-9_]{0,62}"
                        placeholder="app_orders"
                        required
                      />
                    </FormField>
                    <FormField
                      htmlFor={ownerSelectId}
                      label={t("Owner")}
                      required
                    >
                      <Select
                        items={ownerOptions}
                        onValueChange={(value) => {
                          if (value) setOwnerChoice(value);
                        }}
                        value={ownerChoice}
                      >
                        <SelectTrigger id={ownerSelectId}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectPopup>
                          {ownerOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectPopup>
                      </Select>
                    </FormField>
                  </div>

                  {ownerChoice === "postgres" && (
                    <Alert variant="warning">
                      <TriangleAlert aria-hidden="true" />
                      <AlertTitle>{t("Built-in postgres owner")}</AlertTitle>
                      <AlertDescription className="text-foreground/80">
                        <p>
                          {t(
                            "The database will belong to the postgres superuser. It works immediately, but a dedicated owner role is recommended to isolate privileges.",
                          )}
                        </p>
                      </AlertDescription>
                    </Alert>
                  )}

                  {ownerChoice === "__new__" && (
                    <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
                      <FormField
                        htmlFor={newOwnerNameId}
                        label={t("New owner role name")}
                        required
                      >
                        <Input
                          id={newOwnerNameId}
                          pattern="[a-z_][a-z0-9_]{0,62}"
                          placeholder="app_orders_owner"
                          required
                          value={newOwnerName}
                          onChange={(event) =>
                            setNewOwnerName(event.target.value)
                          }
                        />
                      </FormField>
                      <FormField
                        htmlFor={newOwnerPasswordModeId}
                        label={t("Password")}
                        required
                      >
                        <Select
                          items={[
                            {
                              value: "generate",
                              label: t("Generate automatically"),
                            },
                            {
                              value: "custom",
                              label: t("Set a password"),
                            },
                          ]}
                          onValueChange={(value) => {
                            if (value === "generate" || value === "custom")
                              setNewOwnerPasswordMode(value);
                          }}
                          value={newOwnerPasswordMode}
                        >
                          <SelectTrigger id={newOwnerPasswordModeId}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectPopup>
                            <SelectItem value="generate">
                              {t("Generate automatically")}
                            </SelectItem>
                            <SelectItem value="custom">
                              {t("Set a password")}
                            </SelectItem>
                          </SelectPopup>
                        </Select>
                      </FormField>
                      {newOwnerPasswordMode === "custom" && (
                        <FormField
                          className="sm:col-span-2"
                          htmlFor={newOwnerPasswordId}
                          label={t("Custom password")}
                          required
                        >
                          <PasswordInput
                            autoComplete="new-password"
                            id={newOwnerPasswordId}
                            minLength={8}
                            onChange={(event) =>
                              setNewOwnerPassword(event.target.value)
                            }
                            pattern=".{8,128}"
                            value={newOwnerPassword}
                          />
                        </FormField>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
                    <Button
                      onClick={() => {
                        setShowDatabaseForm(false);
                        resetDatabaseForm();
                      }}
                      type="button"
                      variant="outline"
                    >
                      {t("Cancel")}
                    </Button>
                    <Button loading={pending} type="submit">
                      {t("Create database")}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          {(databases ?? []).length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground text-sm">
              {t("No databases. Create a database to get started.")}
            </p>
          ) : (
            <div className="min-w-0 overflow-hidden rounded-lg border">
              <Table render={scrollableTableRegion(t("Cluster databases"))}>
                <TableHeader>
                  <TableRow>
                    <TableHead className="ps-3">{t("Database")}</TableHead>
                    <TableHead>{t("Owner")}</TableHead>
                    <TableHead>{t("Application access")}</TableHead>
                    <TableHead>{t("Status")}</TableHead>
                    <TableHead className="pe-3 text-right">
                      {t("Actions")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(databases ?? []).map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="ps-3 font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          <DatabaseIcon
                            aria-hidden="true"
                            className="size-3.5 text-muted-foreground"
                          />
                          {entry.name}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge size="sm" variant="outline">
                          {entry.ownerRole}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {entry.grants.length === 0 ? (
                          <span className="text-muted-foreground text-xs">
                            {t("None")}
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {entry.grants.map((grant) => (
                              <Badge
                                key={grant.roleId}
                                size="sm"
                                variant="secondary"
                              >
                                {grant.username} · {grantLabel(grant.grants, t)}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          label={roleStatusLabel(entry.status, t)}
                          value={entry.status}
                        />
                      </TableCell>
                      <TableCell className="pe-3 text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            aria-expanded={selectedDatabaseId === entry.id}
                            onClick={() => selectDatabase(entry.id)}
                            size="sm"
                            variant="outline"
                          >
                            {selectedDatabaseId === entry.id
                              ? t("Close")
                              : t("Manage access")}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {selectedDatabase && (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="grid gap-1">
                    <CardTitle>{selectedDatabase.name}</CardTitle>
                    <p className="text-muted-foreground text-sm">
                      {t("Owner:")}{" "}
                      <span className="font-medium text-foreground">
                        {selectedDatabase.ownerRole}
                      </span>
                    </p>
                  </div>
                  {admin && selectedDatabase.ownerRole !== "postgres" && (
                    <Button
                      onClick={() => {
                        const owner = roles?.find(
                          (role) =>
                            role.username === selectedDatabase.ownerRole,
                        );
                        if (!owner) return;
                        setCredentialRoleId(owner.id);
                        setRevealed(null);
                        setCredentialPassword("");
                        setView("roles");
                      }}
                      size="sm"
                      variant="outline"
                    >
                      <KeyRound aria-hidden="true" />
                      {t("Owner credentials")}
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="grid gap-5 text-sm">
                <section className="grid gap-3">
                  <h3 className="font-medium">{t("Application access")}</h3>
                  {selectedDatabase.grants.length === 0 ? (
                    <p className="text-muted-foreground">
                      {t("No application role has access to this database.")}
                    </p>
                  ) : (
                    <div className="grid gap-2">
                      {selectedDatabase.grants.map((grant) => (
                        <div
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                          key={grant.roleId}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">
                              {grant.username}
                            </span>
                            <Badge size="sm" variant="secondary">
                              {grantLabel(grant.grants, t)}
                            </Badge>
                          </div>
                          {write && (
                            <div className="flex flex-wrap gap-2">
                              <Button
                                disabled={pending}
                                onClick={() => {
                                  setEditingGrantRoleId(grant.roleId);
                                  setGrantRoleId(grant.roleId);
                                  setGrantRead(grant.grants.includes("read"));
                                  setGrantWrite(grant.grants.includes("write"));
                                }}
                                size="sm"
                                variant="outline"
                              >
                                {t("Edit")}
                              </Button>
                              <Button
                                disabled={pending}
                                onClick={() =>
                                  void act(
                                    () =>
                                      request(
                                        `/clusters/${encodeURIComponent(clusterId)}/databases/${encodeURIComponent(selectedDatabase.id)}/grants/${encodeURIComponent(grant.roleId)}`,
                                        t,
                                        { method: "DELETE" },
                                      ),
                                    t("Access removal queued."),
                                  )
                                }
                                size="sm"
                                variant="destructive-outline"
                              >
                                {t("Remove")}
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {write && grantRoleOptions.length > 0 && (
                    <form
                      className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_auto_auto_auto]"
                      onSubmit={submitGrant}
                    >
                      <FormField
                        htmlFor={grantRoleIdInput}
                        label={t("Application role")}
                        required
                      >
                        <Select
                          items={grantRoleOptions}
                          onValueChange={(value) => {
                            if (!value) return;
                            setGrantRoleId(value);
                            if (!editingGrantRoleId) {
                              setGrantRead(true);
                              setGrantWrite(false);
                            }
                          }}
                          value={grantRoleId}
                        >
                          <SelectTrigger id={grantRoleIdInput}>
                            <SelectValue placeholder={t("Select a role")} />
                          </SelectTrigger>
                          <SelectPopup>
                            {grantRoleOptions.map((option) => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectPopup>
                        </Select>
                      </FormField>
                      <label className="flex items-center gap-1.5 self-end pb-1.5">
                        <input checked disabled type="checkbox" />{" "}
                        {t("connect")}
                      </label>
                      <label className="flex items-center gap-1.5 self-end pb-1.5">
                        <input
                          checked={grantRead}
                          onChange={(event) =>
                            setGrantRead(event.target.checked)
                          }
                          type="checkbox"
                        />{" "}
                        {t("read")}
                      </label>
                      <label className="flex items-center gap-1.5 self-end pb-1.5">
                        <input
                          checked={grantWrite}
                          onChange={(event) =>
                            setGrantWrite(event.target.checked)
                          }
                          type="checkbox"
                        />{" "}
                        {t("write")}
                      </label>
                      <div className="flex flex-wrap gap-2 sm:col-span-4">
                        <Button
                          disabled={pending || !grantRoleId}
                          loading={pending}
                          size="sm"
                          type="submit"
                        >
                          {editingGrantRoleId
                            ? t("Update access")
                            : t("Grant access")}
                        </Button>
                        {editingGrantRoleId && (
                          <Button
                            onClick={() => {
                              setEditingGrantRoleId("");
                              setGrantRoleId("");
                              setGrantRead(true);
                              setGrantWrite(false);
                            }}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            {t("Cancel changes")}
                          </Button>
                        )}
                      </div>
                    </form>
                  )}
                </section>

                {write && (
                  <section className="grid gap-3 border-t pt-4">
                    <h3 className="font-medium">{t("Change owner")}</h3>
                    <form
                      className="grid gap-3 sm:grid-cols-2"
                      onSubmit={submitOwner}
                    >
                      <FormField
                        htmlFor={ownerTargetId}
                        label={t("New owner")}
                        required
                      >
                        <Select
                          items={changeOwnerOptions}
                          onValueChange={(value) => {
                            if (value) setOwnerTarget(value);
                          }}
                          value={ownerTarget}
                        >
                          <SelectTrigger id={ownerTargetId}>
                            <SelectValue placeholder={t("Select a role")} />
                          </SelectTrigger>
                          <SelectPopup>
                            {changeOwnerOptions.map((option) => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectPopup>
                        </Select>
                      </FormField>
                      <label className="flex items-start gap-2 self-end pb-1.5 text-sm">
                        <input
                          checked={transferObjects}
                          disabled={selectedDatabase.ownerRole === "postgres"}
                          onChange={(event) =>
                            setTransferObjects(event.target.checked)
                          }
                          type="checkbox"
                        />
                        <span>
                          {t("Also transfer existing schema and objects")}
                          {selectedDatabase.ownerRole === "postgres" && (
                            <span className="block text-muted-foreground text-xs">
                              {t("Unavailable when the owner is postgres.")}
                            </span>
                          )}
                        </span>
                      </label>
                      <div className="sm:col-span-2">
                        <Button
                          disabled={pending || !ownerTarget}
                          loading={pending}
                          size="sm"
                          type="submit"
                          variant="outline"
                        >
                          {t("Change owner")}
                        </Button>
                      </div>
                    </form>
                  </section>
                )}

                {admin && (
                  <section className="grid gap-3 border-t pt-4">
                    <h3 className="font-medium text-destructive-foreground">
                      {t("Delete database")}
                    </h3>
                    <p className="text-muted-foreground text-xs">
                      {t(
                        "Requires a recent verified PostgreSQL backup. Cluster volumes and roles are not deleted.",
                      )}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                      <Input
                        aria-label={t("Database deletion confirmation")}
                        placeholder={t("Enter {name}", {
                          name: selectedDatabase.name,
                        })}
                        value={deleteConfirmation}
                        onChange={(event) =>
                          setDeleteConfirmation(event.target.value)
                        }
                      />
                      <Button
                        disabled={
                          pending ||
                          deleteConfirmation !== selectedDatabase.name
                        }
                        onClick={() =>
                          void act(
                            () =>
                              request(
                                `/clusters/${encodeURIComponent(clusterId)}/databases/${encodeURIComponent(selectedDatabase.id)}`,
                                t,
                                {
                                  method: "DELETE",
                                  body: { confirmation: deleteConfirmation },
                                },
                              ),
                            t("Database deletion queued."),
                          )
                        }
                        variant="destructive-outline"
                      >
                        <Trash2 aria-hidden="true" />
                        {t("Delete database")}
                      </Button>
                    </div>
                  </section>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {view === "roles" && (
        <div
          aria-labelledby="cluster-data-tab-roles"
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3"
          id="cluster-data-panel-roles"
          role="tabpanel"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-sm">
              {(roles ?? []).length === 1
                ? t("{count} role", { count: (roles ?? []).length })
                : t("{count} roles", { count: (roles ?? []).length })}
            </p>
            {write && (
              <Button
                onClick={() => setShowRoleForm((current) => !current)}
                size="sm"
                variant={showRoleForm ? "outline" : "default"}
              >
                {!showRoleForm && <Plus aria-hidden="true" />}
                {showRoleForm ? t("Close form") : t("New role")}
              </Button>
            )}
          </div>

          {showRoleForm && write && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Create a PostgreSQL role")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form className="grid gap-4" onSubmit={submitRole}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField
                      htmlFor={roleNameId}
                      label={t("Role name")}
                      required
                    >
                      <Input
                        id={roleNameId}
                        pattern="[a-z_][a-z0-9_]{0,62}"
                        placeholder="app_reader"
                        required
                        value={roleName}
                        onChange={(event) => setRoleName(event.target.value)}
                      />
                    </FormField>
                    <FormField
                      htmlFor={rolePasswordModeId}
                      label={t("Password")}
                      required
                    >
                      <Select
                        items={[
                          {
                            value: "generate",
                            label: t("Generate automatically"),
                          },
                          {
                            value: "custom",
                            label: t("Set a password"),
                          },
                        ]}
                        onValueChange={(value) => {
                          if (value === "generate" || value === "custom")
                            setRolePasswordMode(value);
                        }}
                        value={rolePasswordMode}
                      >
                        <SelectTrigger id={rolePasswordModeId}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectPopup>
                          <SelectItem value="generate">
                            {t("Generate automatically")}
                          </SelectItem>
                          <SelectItem value="custom">
                            {t("Set a password")}
                          </SelectItem>
                        </SelectPopup>
                      </Select>
                    </FormField>
                    {rolePasswordMode === "custom" && (
                      <FormField
                        className="sm:col-span-2"
                        htmlFor={rolePasswordId}
                        label={t("Custom password")}
                        required
                      >
                        <PasswordInput
                          autoComplete="new-password"
                          id={rolePasswordId}
                          minLength={8}
                          onChange={(event) =>
                            setRolePassword(event.target.value)
                          }
                          pattern=".{8,128}"
                          value={rolePassword}
                        />
                      </FormField>
                    )}
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {t(
                      "Create the role here, then grant it access to databases from the “Databases” tab.",
                    )}
                  </p>
                  <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
                    <Button
                      onClick={() => {
                        setShowRoleForm(false);
                        resetRoleForm();
                      }}
                      type="button"
                      variant="outline"
                    >
                      {t("Cancel")}
                    </Button>
                    <Button loading={pending} type="submit">
                      {t("Create role")}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          {(roles ?? []).length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground text-sm">
              {t(
                "No roles. Create a role to use it as an owner or authorize it on a database.",
              )}
            </p>
          ) : (
            <div className="min-w-0 overflow-hidden rounded-lg border">
              <Table render={scrollableTableRegion(t("Cluster roles"))}>
                <TableHeader>
                  <TableRow>
                    <TableHead className="ps-3">{t("Role")}</TableHead>
                    <TableHead>{t("Status")}</TableHead>
                    <TableHead>{t("Owned databases")}</TableHead>
                    <TableHead>{t("Granted access")}</TableHead>
                    <TableHead>{t("Secret")}</TableHead>
                    <TableHead className="pe-3 text-right">
                      {t("Actions")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(roles ?? []).map((role) => (
                    <TableRow key={role.id}>
                      <TableCell className="ps-3 font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          <KeyRound
                            aria-hidden="true"
                            className="size-3.5 text-muted-foreground"
                          />
                          {role.username}
                        </span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          label={roleStatusLabel(role.status, t)}
                          value={role.status}
                        />
                      </TableCell>
                      <TableCell>
                        {role.ownedDatabases.length === 0 ? (
                          <span className="text-muted-foreground text-xs">
                            —
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {role.ownedDatabases.map((entry) => (
                              <Badge key={entry.id} size="sm" variant="outline">
                                {entry.name}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        {role.grants.length === 0 ? (
                          <span className="text-muted-foreground text-xs">
                            —
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {role.grants.map((grant) => (
                              <Badge
                                key={grant.databaseId}
                                size="sm"
                                variant="secondary"
                              >
                                {grant.databaseName} ·{" "}
                                {grantLabel(grant.grants, t)}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <span className="text-muted-foreground text-xs">
                          {role.secretRef
                            ? t("v{version} · {kind}", {
                                version: role.secretRef.version,
                                kind: role.secretRef.kind,
                              })
                            : t("No secret")}
                          {role.pendingSecretRef
                            ? t(" · rotation pending v{version}", {
                                version: role.pendingSecretRef.version,
                              })
                            : ""}
                          {role.lastRotatedAt
                            ? t(" · rotated on {date}", {
                                date: formatDateTime(role.lastRotatedAt),
                              })
                            : ""}
                        </span>
                      </TableCell>
                      <TableCell className="pe-3 text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          {admin && role.secretRef && (
                            <Button
                              disabled={pending}
                              onClick={() => {
                                setCredentialRoleId(role.id);
                                setRevealed(null);
                                setCredentialPassword("");
                              }}
                              size="sm"
                              variant="outline"
                            >
                              {t("Credentials")}
                            </Button>
                          )}
                          {admin &&
                            write &&
                            role.secretRef &&
                            (role.secretRef.kind === "pg_credential" ||
                              role.secretRef.kind ===
                                "cluster-credentials") && (
                              <Button
                                disabled={
                                  pending ||
                                  role.status !== "ready" ||
                                  Boolean(role.pendingSecretRef)
                                }
                                onClick={() =>
                                  void act(
                                    () =>
                                      request(
                                        `/clusters/${encodeURIComponent(clusterId)}/roles/${encodeURIComponent(role.id)}/rotate`,
                                        t,
                                        {
                                          method: "POST",
                                          body: { mode: "stage" },
                                        },
                                      ),
                                    t(
                                      "Rotation prepared; the old secret remains active until applied.",
                                    ),
                                  )
                                }
                                size="sm"
                                variant="outline"
                              >
                                {t("Stage rotation")}
                              </Button>
                            )}
                          {admin && write && role.pendingSecretRef && (
                            <Button
                              disabled={pending}
                              onClick={() =>
                                void act(
                                  () =>
                                    request(
                                      `/clusters/${encodeURIComponent(clusterId)}/roles/${encodeURIComponent(role.id)}/rotate`,
                                      t,
                                      {
                                        method: "POST",
                                        body: { mode: "apply" },
                                      },
                                    ),
                                  t("Rotation applied."),
                                )
                              }
                              size="sm"
                              variant="outline"
                            >
                              {t("Apply rotation")}
                            </Button>
                          )}
                          {admin && (
                            <Button
                              disabled={pending}
                              onClick={() => {
                                setDeleteRoleId(role.id);
                                setDeleteRoleConfirmation("");
                              }}
                              size="sm"
                              variant="destructive-outline"
                            >
                              {t("Delete")}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {selectedRole && admin && selectedRole.secretRef && (
            <Card>
              <CardHeader>
                <CardTitle>
                  {t("Credentials for {username}", {
                    username: selectedRole.username,
                  })}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 text-sm">
                {!revealed ? (
                  <form className="grid gap-3" onSubmit={revealCredentials}>
                    <p className="text-muted-foreground">
                      {t(
                        "Confirm your administrator password to reveal the password. This action is audited.",
                      )}
                    </p>
                    <FormField
                      htmlFor={credentialPasswordId}
                      label={t("Administrator password")}
                      required
                    >
                      <PasswordInput
                        autoComplete="current-password"
                        id={credentialPasswordId}
                        onChange={(event) =>
                          setCredentialPassword(event.target.value)
                        }
                        value={credentialPassword}
                      />
                    </FormField>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={!credentialPassword}
                        loading={revealPending}
                        size="sm"
                        type="submit"
                      >
                        {t("Reveal credentials")}
                      </Button>
                      <Button
                        onClick={() => setCredentialRoleId("")}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {t("Close")}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="grid gap-3">
                    <div className="grid gap-1">
                      <span className="font-medium text-xs">
                        {t("PostgreSQL user")}
                      </span>
                      <CopyableCode
                        label={t("Copy PostgreSQL user")}
                        value={revealed.username}
                      />
                    </div>
                    <div className="grid gap-1">
                      <span className="font-medium text-xs">
                        {t("Password")}
                      </span>
                      <CopyableCode
                        label={t("Copy PostgreSQL password")}
                        value={revealed.password}
                      />
                    </div>
                    {revealed.connections.length > 0 && (
                      <div className="grid gap-2">
                        <span className="font-medium text-xs">
                          {t("Direct connection string to the primary")}
                        </span>
                        {revealed.connections.map((connection) => (
                          <div
                            className="grid min-w-0 gap-1"
                            key={connection.database}
                          >
                            <span className="text-muted-foreground text-xs">
                              {connection.database}
                              {connection.primaryMember
                                ? t(" · primary {member}", {
                                    member: connection.primaryMember,
                                  })
                                : ""}
                              {connection.host && connection.port
                                ? ` · ${connection.host}:${connection.port}`
                                : ""}
                              {` · sslmode=${connection.sslMode}`}
                            </span>
                            {connection.uri ? (
                              <CopyableCode
                                label={t("Copy connection string {database}", {
                                  database: connection.database,
                                })}
                                value={connection.uri}
                              />
                            ) : (
                              <p className="text-muted-foreground text-xs">
                                {t("Primary address unavailable for now.")}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {revealed.caCertificate && (
                      <details className="grid gap-2 rounded-lg border p-3">
                        <summary className="cursor-pointer font-medium text-xs">
                          {t("Cluster TLS CA certificate")}
                        </summary>
                        <div className="grid gap-2 pt-2">
                          <CopyableCode
                            label={t("Copy CA certificate")}
                            value={revealed.caCertificate}
                          />
                          <p className="text-muted-foreground text-xs">
                            {t(
                              "Save locally for a PostgreSQL connection with strict verification.",
                            )}
                          </p>
                        </div>
                      </details>
                    )}
                    <p className="text-muted-foreground text-xs">
                      {revealed.databases.length > 0
                        ? t("Accessible databases: {databases}.", {
                            databases: revealed.databases.join(", "),
                          })
                        : t("No accessible databases for now.")}{" "}
                      {t("Source:")}{" "}
                      {revealed.kind === "pg_credential"
                        ? t("role secret")
                        : t("initial cluster credentials")}
                      .
                    </p>
                    <div>
                      <Button
                        onClick={() => {
                          setRevealed(null);
                          setCredentialRoleId("");
                        }}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {t("Hide credentials")}
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          {deletingRole && admin && (
            <Card>
              <CardHeader>
                <CardTitle>
                  {t("Delete role {username}", {
                    username: deletingRole.username,
                  })}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm">
                {deletingRole.ownedDatabases.length > 0 ||
                deletingRole.grants.length > 0 ? (
                  <Alert variant="warning">
                    <TriangleAlert aria-hidden="true" />
                    <AlertTitle>{t("Deletion unavailable for now")}</AlertTitle>
                    <AlertDescription className="text-foreground/80">
                      <p>
                        {deletingRole.ownedDatabases.length > 0
                          ? t("This role still owns: {databases}.", {
                              databases: deletingRole.ownedDatabases
                                .map((entry) => entry.name)
                                .join(", "),
                            })
                          : ""}
                        {deletingRole.ownedDatabases.length > 0 &&
                        deletingRole.grants.length > 0
                          ? " "
                          : ""}
                        {deletingRole.grants.length > 0
                          ? t(
                              "Remove its granted access on databases before deleting.",
                            )
                          : ""}
                      </p>
                    </AlertDescription>
                  </Alert>
                ) : (
                  <>
                    <p className="text-muted-foreground">
                      {t(
                        "The role will be deleted from the PostgreSQL cluster. This action is irreversible.",
                      )}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                      <Input
                        aria-label={t("Role deletion confirmation")}
                        placeholder={t("Enter {name}", {
                          name: deletingRole.username,
                        })}
                        value={deleteRoleConfirmation}
                        onChange={(event) =>
                          setDeleteRoleConfirmation(event.target.value)
                        }
                      />
                      <Button
                        disabled={
                          pending ||
                          deleteRoleConfirmation !== deletingRole.username
                        }
                        onClick={() =>
                          void act(
                            () =>
                              request(
                                `/clusters/${encodeURIComponent(clusterId)}/roles/${encodeURIComponent(deletingRole.id)}`,
                                t,
                                {
                                  method: "DELETE",
                                  body: {
                                    confirmation: deleteRoleConfirmation,
                                  },
                                },
                              ),
                            t("Role deletion queued."),
                          ).then(() => {
                            setDeleteRoleId("");
                            setDeleteRoleConfirmation("");
                          })
                        }
                        variant="destructive-outline"
                      >
                        <Trash2 aria-hidden="true" />
                        {t("Delete role")}
                      </Button>
                    </div>
                  </>
                )}
                <div>
                  <Button
                    onClick={() => {
                      setDeleteRoleId("");
                      setDeleteRoleConfirmation("");
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t("Close")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {view === "migrations" && (
        <div
          aria-labelledby="cluster-data-tab-migrations"
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3"
          id="cluster-data-panel-migrations"
          role="tabpanel"
        >
          {write ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("Apply a SQL migration")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  className="grid gap-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    const sql = String(data.get("sql") ?? "");
                    void act(
                      () =>
                        request(
                          `/clusters/${encodeURIComponent(clusterId)}/migrations`,
                          t,
                          {
                            body: {
                              database: migrationDatabase,
                              sql,
                            },
                          },
                        ),
                      t("SQL migration queued."),
                    );
                    setMigrationSql("");
                  }}
                >
                  <FormField
                    htmlFor={migrationDatabaseId}
                    label={t("Target database")}
                    required
                  >
                    <Select
                      items={(databases ?? [])
                        .filter((entry) => entry.status === "ready")
                        .map((entry) => ({
                          value: entry.name,
                          label: entry.name,
                        }))}
                      onValueChange={(value) => {
                        if (value) setMigrationDatabase(value);
                      }}
                      value={migrationDatabase}
                    >
                      <SelectTrigger id={migrationDatabaseId}>
                        <SelectValue placeholder={t("Select a database")} />
                      </SelectTrigger>
                      <SelectPopup>
                        {(databases ?? [])
                          .filter((entry) => entry.status === "ready")
                          .map((entry) => (
                            <SelectItem key={entry.id} value={entry.name}>
                              {entry.name}
                            </SelectItem>
                          ))}
                      </SelectPopup>
                    </Select>
                  </FormField>
                  <FormField
                    description={t(
                      "Bounded DDL/DML statements executed in a single transaction under the database owner role. psql commands, COPY, roles, DROP, TRUNCATE, GRANT/REVOKE and comments are refused.",
                    )}
                    htmlFor={migrationSqlId}
                    label={t("SQL")}
                    required
                  >
                    <textarea
                      className="min-h-32 w-full rounded-lg border border-input bg-input/30 p-2.5 font-mono text-xs leading-relaxed outline-none placeholder:text-muted-foreground/72 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
                      id={migrationSqlId}
                      name="sql"
                      onChange={(event) => setMigrationSql(event.target.value)}
                      placeholder="ALTER TABLE app_orders ADD COLUMN note text;"
                      required
                      value={migrationSql}
                    />
                  </FormField>
                  <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
                    <Button
                      disabled={
                        pending || !migrationDatabase || !migrationSql.trim()
                      }
                      loading={pending}
                      type="submit"
                    >
                      {t("Apply migration")}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : (
            <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
              {t("SQL migration requires permission to modify deployments.")}
            </p>
          )}
          <Card>
            <CardHeader>
              <CardTitle>{t("Migration history")}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(tasks ?? []).filter((task) => task.kind === "pg_migration")
                .length === 0 ? (
                <p className="p-4 text-center text-muted-foreground text-sm">
                  {t("No migrations executed.")}
                </p>
              ) : (
                <div className="min-w-0 overflow-hidden">
                  <Table
                    render={scrollableTableRegion(t("SQL migration history"))}
                  >
                    <TableHeader>
                      <TableRow>
                        <TableHead className="ps-3">
                          {t("Database / task")}
                        </TableHead>
                        <TableHead>{t("Status")}</TableHead>
                        <TableHead>{t("Date")}</TableHead>
                        <TableHead className="pe-3">{t("Error")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(tasks ?? [])
                        .filter((task) => task.kind === "pg_migration")
                        .slice(0, 10)
                        .map((task) => (
                          <TableRow key={task.id}>
                            <TableCell className="ps-3 font-medium">
                              {taskLabel(task.kind, t)}
                            </TableCell>
                            <TableCell>
                              <StatusBadge value={task.status} />
                            </TableCell>
                            <TableCell className="text-muted-foreground text-xs">
                              <time dateTime={task.createdAt}>
                                {formatDateTime(task.createdAt)}
                              </time>
                            </TableCell>
                            <TableCell className="pe-3 text-destructive text-xs">
                              {task.error ?? "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("Recent cluster activity")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {recentTasks.length === 0 ? (
            <p className="p-4 text-center text-muted-foreground text-sm">
              {t("No tasks.")}
            </p>
          ) : (
            <div className="min-w-0 overflow-hidden">
              <Table
                render={scrollableTableRegion(t("Recent cluster activity"))}
              >
                <TableHeader>
                  <TableRow>
                    <TableHead className="ps-3">{t("Task")}</TableHead>
                    <TableHead>{t("Status")}</TableHead>
                    <TableHead>{t("Date")}</TableHead>
                    <TableHead className="pe-3">{t("Error")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentTasks.map((task) => (
                    <TableRow key={task.id}>
                      <TableCell className="ps-3 font-medium">
                        {taskLabel(task.kind, t)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge value={task.status} />
                      </TableCell>
                      <TableCell className="text-muted-foreground text-xs">
                        <time dateTime={task.createdAt}>
                          {formatDateTime(task.createdAt)}
                        </time>
                      </TableCell>
                      <TableCell className="pe-3 text-destructive text-xs">
                        {task.error ?? "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <Button
        className="w-fit"
        disabled={pending}
        onClick={() => void load()}
        size="sm"
        variant="outline"
      >
        <RefreshCw
          aria-hidden="true"
          className={pending ? "animate-spin" : undefined}
        />
        {t("Refresh")}
      </Button>
    </div>
  );
}
