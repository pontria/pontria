"use client";

import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Badge } from "@ha-manager/ui/badge";
import { Button } from "@ha-manager/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@ha-manager/ui/card";
import {
  CheckCircle2,
  KeyRound,
  Plus,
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
import { useTranslations } from "../../../lib/i18n/client";
import type { Translate } from "../../../lib/i18n/translate";
import { CopyableCode } from "../copy-button";
import { FormField } from "../field";
import { formatDateTime } from "../format";
import { PasswordInput } from "../password-input";
import { scrollableTableRegion } from "../scrollable-table-region";
import { StatusBadge } from "../status-badge";

type RedisAcl = {
  id: string | null;
  username: string;
  role: string;
  policy: string;
  secretRef: { id: string; kind: string; version: number } | null;
  lastRotatedAt: string | null;
};

type RedisCredentials = {
  username: string;
  password: string;
  kind: string;
  policy: string;
  keyPattern: string;
  masterSet: string;
  sentinels: { name: string; host: string | null; port: number }[];
  uri: string | null;
  caCertificate: string | null;
};

async function request<T>(
  path: string,
  init: { method?: string; body?: object } | undefined,
  t: Translate,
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

export function RedisAccessManager({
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
  const usernameId = useId();
  const keyPatternId = useId();
  const passwordId = useId();
  const passwordModeId = useId();
  const policyId = useId();
  const credentialPasswordId = useId();
  const deleteConfirmationId = useId();
  const [acls, setAcls] = useState<RedisAcl[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [username, setUsername] = useState("");
  const [policy, setPolicy] = useState<
    "read_only" | "read_write" | "write_only"
  >("read_write");
  const [keyPattern, setKeyPattern] = useState("app:*");
  const [passwordMode, setPasswordMode] = useState<"generate" | "custom">(
    "generate",
  );
  const [password, setPassword] = useState("");
  const [credentialUser, setCredentialUser] = useState("");
  const [credentialPassword, setCredentialPassword] = useState("");
  const [revealed, setRevealed] = useState<RedisCredentials | null>(null);
  const [revealPending, setRevealPending] = useState(false);
  const [deleteAcl, setDeleteAcl] = useState<RedisAcl | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await request<{ items: RedisAcl[] }>(
        `/clusters/${encodeURIComponent(clusterId)}/redis-acls`,
        undefined,
        t,
      );
      setAcls(result.items);
      setError("");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Unable to load Redis access."),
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

  async function submitCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await act(
      () =>
        request(
          `/clusters/${encodeURIComponent(clusterId)}/redis-acls`,
          {
            body: {
              username: username.trim(),
              policy,
              keyPattern: keyPattern.trim(),
              ...(passwordMode === "custom" ? { password } : {}),
            },
          },
          t,
        ),
      t("Redis ACL user creation queued."),
    );
    setShowForm(false);
    setUsername("");
    setKeyPattern("app:*");
    setPasswordMode("generate");
    setPassword("");
  }

  async function revealCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!credentialUser) return;
    setRevealPending(true);
    setError("");
    setNotice("");
    try {
      const result = await request<RedisCredentials>(
        `/clusters/${encodeURIComponent(clusterId)}/redis-credentials`,
        {
          body: {
            username: credentialUser,
            password: credentialPassword,
          },
        },
        t,
      );
      setRevealed(result);
      setCredentialPassword("");
      setNotice(
        t("Redis credentials for {user} revealed.", { user: credentialUser }),
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Unable to reveal Redis credentials."),
      );
    } finally {
      setRevealPending(false);
    }
  }

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <div className="grid gap-1">
        <p className="font-medium text-sm">
          {t("Redis access for")}{" "}
          <span className="font-semibold">{clusterName}</span>
        </p>
        <p className="text-muted-foreground text-xs">
          {t(
            "Typed ACL users applied on all data nodes, with rotation, audited reveal and deletion.",
          )}
        </p>
      </div>

      {error && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Unable to manage Redis access")}</AlertTitle>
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

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground text-sm">
          {(acls ?? []).length === 1
            ? t("{count} user", { count: (acls ?? []).length })
            : t("{count} users", { count: (acls ?? []).length })}
        </p>
        {write && (
          <Button
            onClick={() => setShowForm((current) => !current)}
            size="sm"
            variant={showForm ? "outline" : "default"}
          >
            {!showForm && <Plus aria-hidden="true" />}
            {showForm ? t("Close form") : t("New ACL user")}
          </Button>
        )}
      </div>

      {showForm && write && (
        <Card>
          <CardHeader>
            <CardTitle>{t("Create a typed Redis ACL")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-4" onSubmit={submitCreate}>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField htmlFor={usernameId} label={t("User")} required>
                  <Input
                    id={usernameId}
                    pattern="[a-z][a-z0-9_-]{0,31}"
                    placeholder="app_orders"
                    required
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                  />
                </FormField>
                <FormField
                  htmlFor={policyId}
                  label={t("Typed policy")}
                  required
                >
                  <Select
                    items={[
                      { value: "read_only", label: t("Read only") },
                      { value: "read_write", label: t("Read/write") },
                      { value: "write_only", label: t("Write only") },
                    ]}
                    onValueChange={(value) => {
                      if (
                        value === "read_only" ||
                        value === "read_write" ||
                        value === "write_only"
                      )
                        setPolicy(value);
                    }}
                    value={policy}
                  >
                    <SelectTrigger id={policyId}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="read_only">
                        {t("Read only")}
                      </SelectItem>
                      <SelectItem value="read_write">
                        {t("Read/write")}
                      </SelectItem>
                      <SelectItem value="write_only">
                        {t("Write only")}
                      </SelectItem>
                    </SelectPopup>
                  </Select>
                </FormField>
                <FormField
                  htmlFor={keyPatternId}
                  label={t("Key pattern")}
                  required
                >
                  <Input
                    id={keyPatternId}
                    pattern="[a-z0-9:_-]{1,56}\*"
                    required
                    value={keyPattern}
                    onChange={(event) => setKeyPattern(event.target.value)}
                  />
                </FormField>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField
                  htmlFor={passwordModeId}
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
                        setPasswordMode(value);
                    }}
                    value={passwordMode}
                  >
                    <SelectTrigger id={passwordModeId}>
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
                {passwordMode === "custom" && (
                  <FormField
                    htmlFor={passwordId}
                    label={t("Custom password")}
                    required
                  >
                    <PasswordInput
                      autoComplete="new-password"
                      id={passwordId}
                      minLength={8}
                      onChange={(event) => setPassword(event.target.value)}
                      pattern=".{8,128}"
                      value={password}
                    />
                  </FormField>
                )}
              </div>
              <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
                <Button
                  onClick={() => {
                    setShowForm(false);
                    setUsername("");
                    setPassword("");
                  }}
                  type="button"
                  variant="outline"
                >
                  {t("Cancel")}
                </Button>
                <Button loading={pending} type="submit">
                  {t("Create ACL")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {(acls ?? []).length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground text-sm">
          {t("No Redis ACL user.")}
        </p>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-lg border">
          <Table render={scrollableTableRegion(t("Redis ACL users"))}>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-3">{t("User")}</TableHead>
                <TableHead>{t("Role")}</TableHead>
                <TableHead>{t("Policy")}</TableHead>
                <TableHead>{t("Secret")}</TableHead>
                <TableHead>{t("Last rotation")}</TableHead>
                <TableHead className="pe-3 text-right">
                  {t("Actions")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(acls ?? []).map((entry) => (
                <TableRow key={entry.username}>
                  <TableCell className="ps-3 font-medium">
                    <span className="inline-flex items-center gap-1.5">
                      <KeyRound
                        aria-hidden="true"
                        className="size-3.5 text-muted-foreground"
                      />
                      {entry.username}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge size="sm" variant="outline">
                      {entry.role === "client"
                        ? t("Default client")
                        : t("Application")}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-md text-xs">
                    <span className="wrap-anywhere">{entry.policy}</span>
                  </TableCell>
                  <TableCell>
                    <span className="text-muted-foreground text-xs">
                      {entry.secretRef
                        ? `v${entry.secretRef.version} · ${entry.secretRef.kind}`
                        : t("No secret")}
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-xs">
                    {entry.lastRotatedAt
                      ? formatDateTime(entry.lastRotatedAt)
                      : "—"}
                  </TableCell>
                  <TableCell className="pe-3 text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      {admin && entry.secretRef && (
                        <Button
                          disabled={pending}
                          onClick={() => {
                            setCredentialUser(entry.username);
                            setRevealed(null);
                            setCredentialPassword("");
                          }}
                          size="sm"
                          variant="outline"
                        >
                          {t("Credentials")}
                        </Button>
                      )}
                      {admin && write && entry.id && (
                        <Button
                          disabled={pending}
                          onClick={() =>
                            void act(
                              () =>
                                request(
                                  `/clusters/${encodeURIComponent(clusterId)}/redis-acls/${encodeURIComponent(entry.id!)}/rotate`,
                                  { method: "POST", body: {} },
                                  t,
                                ),
                              t("Redis ACL rotation queued."),
                            )
                          }
                          size="sm"
                          variant="outline"
                        >
                          {t("Rotate secret")}
                        </Button>
                      )}
                      {admin && entry.id && (
                        <Button
                          disabled={pending}
                          onClick={() => {
                            setDeleteAcl(entry);
                            setDeleteConfirmation("");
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

      {credentialUser && admin && (
        <Card>
          <CardHeader>
            <CardTitle>
              {t("Redis credentials for {user}", { user: credentialUser })}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            {!revealed ? (
              <form className="grid gap-3" onSubmit={revealCredentials}>
                <p className="text-muted-foreground">
                  {t(
                    "Confirm your administrator password to reveal the secret. This action is audited.",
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
                    onClick={() => setCredentialUser("")}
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
                  <span className="font-medium text-xs">{t("Redis user")}</span>
                  <CopyableCode
                    label={t("Copy Redis user")}
                    value={revealed.username}
                  />
                </div>
                <div className="grid gap-1">
                  <span className="font-medium text-xs">{t("Password")}</span>
                  <CopyableCode
                    label={t("Copy Redis password")}
                    value={revealed.password}
                  />
                </div>
                <div className="grid gap-1">
                  <span className="font-medium text-xs">
                    {t("Direct access to Redis primary")}
                  </span>
                  {revealed.uri ? (
                    <CopyableCode
                      label={t("Copy Redis URI")}
                      value={revealed.uri}
                    />
                  ) : (
                    <p className="text-muted-foreground text-xs">
                      {t("URI unavailable.")}
                    </p>
                  )}
                  <span className="text-muted-foreground text-xs">
                    {t("Primary set: {masterSet} · policy: {policy}{keys}", {
                      masterSet: revealed.masterSet,
                      policy: revealed.policy,
                      keys:
                        revealed.keyPattern !== "*"
                          ? t(" · keys ~{pattern}", {
                              pattern: revealed.keyPattern,
                            })
                          : "",
                    })}
                  </span>
                </div>
                {revealed.sentinels.length > 0 && (
                  <div className="grid gap-1">
                    <span className="font-medium text-xs">
                      {t("Sentinels (TLS)")}
                    </span>
                    <ul className="list-inside list-disc font-mono text-xs">
                      {revealed.sentinels.map((sentinel) => (
                        <li key={sentinel.name}>
                          {sentinel.name} ·{" "}
                          {sentinel.host ?? t("address unavailable")}:
                          {sentinel.port}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {revealed.caCertificate && (
                  <details className="grid gap-2 rounded-lg border p-3">
                    <summary className="cursor-pointer font-medium text-xs">
                      {t("Cluster TLS CA certificate")}
                    </summary>
                    <div className="grid gap-2 pt-2">
                      <CopyableCode
                        label={t("Copy Redis CA certificate")}
                        value={revealed.caCertificate}
                      />
                    </div>
                  </details>
                )}
                <div>
                  <Button
                    onClick={() => {
                      setRevealed(null);
                      setCredentialUser("");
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

      {deleteAcl && deleteAcl.id && admin && (
        <Card>
          <CardHeader>
            <CardTitle>
              {t("Delete ACL user {username}", {
                username: deleteAcl.username,
              })}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p className="text-muted-foreground">
              {t(
                "The user will be removed from all Redis data nodes. This action is irreversible.",
              )}
            </p>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <Input
                aria-label={t("Confirmation of Redis ACL user deletion")}
                id={deleteConfirmationId}
                placeholder={t("Enter {username}", {
                  username: deleteAcl.username,
                })}
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
              />
              <Button
                disabled={pending || deleteConfirmation !== deleteAcl.username}
                onClick={() =>
                  void act(
                    () =>
                      request(
                        `/clusters/${encodeURIComponent(clusterId)}/redis-acls/${encodeURIComponent(deleteAcl.id!)}`,
                        {
                          method: "DELETE",
                          body: { confirmation: deleteConfirmation },
                        },
                        t,
                      ),
                    t("Redis ACL user deletion queued."),
                  ).then(() => {
                    setDeleteAcl(null);
                    setDeleteConfirmation("");
                  })
                }
                variant="destructive-outline"
              >
                <Trash2 aria-hidden="true" />
                {t("Delete user")}
              </Button>
            </div>
            <div>
              <Button
                onClick={() => {
                  setDeleteAcl(null);
                  setDeleteConfirmation("");
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                {t("Cancel")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {(acls ?? []).length > 0 && !write && (
        <StatusBadge label={t("Read only")} value="read_only" />
      )}
    </div>
  );
}
