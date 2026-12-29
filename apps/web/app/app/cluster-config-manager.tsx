"use client";

import {
  pgDcsTunables,
  pgParameterTunables,
  pgTuningSchema,
  redisDataTunables,
  redisSentinelTunables,
  redisTuningSchema,
  type TunableMeta,
} from "@ha-manager/contracts";
import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Badge } from "@ha-manager/ui/badge";
import { Button } from "@ha-manager/ui/button";
import {
  RefreshCw,
  RotateCcw,
  Settings2,
  TriangleAlert,
} from "@ha-manager/ui/icons";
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
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslations } from "../../lib/i18n/client";
import type { Translate } from "../../lib/i18n/translate";
import { CopyButton } from "./copy-button";
import { FormField } from "./field";
import { formatDateTime as formatDateTimeValue } from "./format";
import {
  ScrollableContentRegion,
  scrollableTableRegion,
} from "./scrollable-table-region";
import { Section } from "./section";

type ConfigResponse = {
  clusterId: string;
  engine: "pg" | "redis";
  generation: number;
  tuning: unknown;
  effective: unknown;
  files: { path: string; content: string }[];
  history: {
    id: string;
    generation: number;
    actorName: string;
    createdAt: string;
    tuning: unknown;
  }[];
  restartParameters: string[];
};

export type ConfigPlan = {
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
  requiredConfirmation?: string;
};

async function request<T>(
  path: string,
  t: Translate,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: object;
  },
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    cache: "no-store",
    ...(init?.body
      ? {
          method: init.method ?? "POST",
          body: JSON.stringify(init.body),
          headers: {
            "Content-Type": "application/json",
            ...(init.headers ?? {}),
          },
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

function newKey() {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

function tokenizeJson(value: string) {
  const tokens: {
    id: number;
    kind: "key" | "string" | "number" | "boolean" | "punct" | "space";
    text: string;
  }[] = [];
  let nextId = 0;
  const push = (
    kind: "key" | "string" | "number" | "boolean" | "punct" | "space",
    text: string,
  ) => {
    tokens.push({ id: nextId, kind, text });
    nextId += 1;
  };
  const pattern =
    /(\s+|"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b|[{}[\],:])/g;
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) push("space", value.slice(cursor, index));
    const text = match[0];
    if (text.startsWith('"')) {
      const rest = value.slice(index + text.length);
      const isKey = /^\s*:/.test(rest);
      push(isKey ? "key" : "string", text);
    } else if (/^(true|false|null)$/.test(text)) {
      push("boolean", text);
    } else if (/^-?\d/.test(text)) {
      push("number", text);
    } else if (/^\s+$/.test(text)) {
      push("space", text);
    } else {
      push("punct", text);
    }
    cursor = index + text.length;
  }
  if (cursor < value.length) push("string", value.slice(cursor));
  return tokens;
}

function JsonBlock({ value, label }: { value: string; label: string }) {
  const tokens = useMemo(() => tokenizeJson(value), [value]);
  const classes: Record<string, string> = {
    key: "font-medium text-foreground",
    string: "text-muted-foreground",
    number: "text-foreground",
    boolean: "font-medium text-foreground",
    punct: "text-muted-foreground",
    space: "",
  };
  return (
    <ScrollableContentRegion
      className="max-h-[32rem] overflow-auto rounded-lg border border-border/70 bg-muted/30 p-3 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
      label={label}
    >
      <pre className="font-mono text-xs leading-relaxed">
        <code>
          {tokens.map((token) => (
            <Fragment key={token.id}>
              <span className={classes[token.kind]}>{token.text}</span>
            </Fragment>
          ))}
        </code>
      </pre>
    </ScrollableContentRegion>
  );
}

function flattenTuning(value: unknown, prefix = "") {
  const result: Record<string, string> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    if (prefix) result[prefix] = JSON.stringify(value);
    return result;
  }
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      Object.assign(result, flattenTuning(entry, path));
    } else if (entry !== undefined) {
      result[path] = JSON.stringify(entry);
    }
  }
  return result;
}

function tuningDiff(current: unknown, next: unknown, t: Translate) {
  const before = flattenTuning(current);
  const after = flattenTuning(next);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys
    .filter((key) => before[key] !== after[key])
    .sort()
    .map((key) => ({
      key,
      before: before[key] ?? t("default value"),
      after: after[key] ?? t("default value"),
      reset: after[key] === undefined,
    }));
}

function parseTuning(
  engine: "pg" | "redis",
  text: string,
  t: Translate,
): { ok: true; value: unknown } | { ok: false; message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim() === "" ? "{}" : text);
  } catch {
    return {
      ok: false,
      message: t(
        "The JSON entered is invalid. Check the braces, quotes and commas.",
      ),
    };
  }
  const result =
    engine === "pg"
      ? pgTuningSchema.safeParse(parsed)
      : redisTuningSchema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    if (!issue) return { ok: false, message: t("Invalid settings.") };
    if (
      issue.code === "unrecognized_keys" &&
      "keys" in issue &&
      Array.isArray(issue.keys)
    )
      return {
        ok: false,
        message: t(
          "Unauthorized setting: {keys}. See the list of allowed settings below.",
          { keys: (issue.keys as string[]).join(", ") },
        ),
      };
    const path = issue.path.join(".");
    return {
      ok: false,
      message: path
        ? t("Invalid setting “{path}”: {message}", {
            path,
            message: issue.message,
          })
        : t("Invalid settings: {message}", { message: issue.message }),
    };
  }
  return { ok: true, value: result.data };
}

function formatDate(value: string) {
  return formatDateTimeValue(value, "—");
}

function metaDefault(meta: TunableMeta) {
  if (typeof meta.default === "boolean") return meta.default ? "true" : "false";
  return String(meta.default);
}

function TunableList({
  title,
  entries,
}: {
  title: string;
  entries: Record<string, TunableMeta>;
}) {
  const t = useTranslations();
  return (
    <div className="grid gap-2">
      <h4 className="font-medium text-sm">{title}</h4>
      <div className="overflow-hidden rounded-lg border">
        <Table render={scrollableTableRegion(title)}>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-3">{t("Key")}</TableHead>
              <TableHead>{t("Description")}</TableHead>
              <TableHead>{t("Default")}</TableHead>
              <TableHead className="pe-3">{t("Reload")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Object.entries(entries).map(([name, meta]) => (
              <TableRow key={name}>
                <TableCell className="ps-3 font-mono text-xs">{name}</TableCell>
                <TableCell className="text-muted-foreground text-xs">
                  {meta.label}
                </TableCell>
                <TableCell className="font-mono text-xs">
                  {meta.kind === "text" && meta.default === ""
                    ? t("empty")
                    : metaDefault(meta)}
                </TableCell>
                <TableCell className="pe-3">
                  {meta.restart ? (
                    <Badge size="sm" variant="warning">
                      {t("Restart")}
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground text-xs">
                      {t("Hot reload")}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export function ClusterConfigManager({
  cluster,
  editable,
  onPlan,
}: {
  cluster: {
    id: string;
    name: string;
    engine: string;
    generation: number;
    status: string;
    health: string;
    desiredSpec: unknown;
    members: {
      memberName: string;
      actualRole: string;
      state: string;
    }[];
  };
  editable: boolean;
  onPlan: (
    plan: ConfigPlan,
    kind: "cluster.config" | "cluster.reload" | "cluster.restart",
    targetMember?: string,
  ) => void;
}) {
  const t = useTranslations();
  const engine = cluster.engine === "redis" ? "redis" : "pg";
  const draftId = useId();
  const restartMemberId = useId();
  const [config, setConfig] = useState<ConfigResponse>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("{}");
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const lastGeneration = useRef(cluster.generation);
  const [restartMember, setRestartMember] = useState(
    cluster.members.find((member) => member.actualRole === "primary")
      ?.memberName ??
      cluster.members[0]?.memberName ??
      "",
  );

  const load = useCallback(async () => {
    try {
      const response = await request<ConfigResponse>(
        `/clusters/${encodeURIComponent(cluster.id)}/config`,
        t,
      );
      setConfig(response);
      setError("");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Configuration unavailable."),
      );
    } finally {
      setLoading(false);
    }
  }, [cluster.id, t]);

  useEffect(() => {
    if (lastGeneration.current !== cluster.generation) {
      lastGeneration.current = cluster.generation;
      setEditing(false);
      setFormError("");
    }
  }, [cluster.generation]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: configuration must refresh after applying a plan (generation).
  useEffect(() => {
    setLoading(true);
    void load();
  }, [load, cluster.generation]);

  useEffect(() => {
    if (
      restartMember &&
      cluster.members.some((member) => member.memberName === restartMember)
    )
      return;
    setRestartMember(
      cluster.members.find((member) => member.actualRole === "primary")
        ?.memberName ??
        cluster.members[0]?.memberName ??
        "",
    );
  }, [cluster.members, restartMember]);

  const parsedDraft = useMemo(
    () => (editing ? parseTuning(engine, draft, t) : null),
    [draft, editing, engine, t],
  );
  const diff = useMemo(
    () =>
      config && parsedDraft?.ok
        ? tuningDiff(config.tuning, parsedDraft.value, t)
        : [],
    [config, parsedDraft, t],
  );
  const draftRestart = useMemo(() => {
    if (engine !== "pg" || !parsedDraft?.ok) return [];
    const parameters =
      (
        parsedDraft.value as {
          postgresql?: { parameters?: Record<string, unknown> };
        }
      ).postgresql?.parameters ?? {};
    return Object.entries(parameters)
      .filter(([name]) => pgParameterTunables[name]?.restart)
      .map(([name]) => name);
  }, [engine, parsedDraft]);

  function startEditing() {
    setDraft(JSON.stringify(config?.tuning ?? {}, null, 2));
    setFormError("");
    setNotice("");
    setEditing(true);
  }

  async function preparePlan(
    kind: "cluster.config" | "cluster.reload" | "cluster.restart",
    desired: Record<string, unknown>,
    targetMember?: string,
  ) {
    setPending(true);
    setFormError("");
    setNotice("");
    try {
      const plan = await request<ConfigPlan>("/plans", t, {
        method: "POST",
        headers: { "Idempotency-Key": newKey() },
        body: {
          kind,
          resourceId: cluster.id,
          baseGeneration: cluster.generation,
          desired,
        },
      });
      onPlan(plan, kind, targetMember);
    } catch (failure) {
      setFormError(
        failure instanceof Error
          ? failure.message
          : t("Unable to prepare the plan."),
      );
    } finally {
      setPending(false);
    }
  }

  async function saveTuning() {
    if (!parsedDraft?.ok) {
      setFormError(parsedDraft?.message ?? t("Invalid settings."));
      return;
    }
    const base =
      cluster.desiredSpec && typeof cluster.desiredSpec === "object"
        ? (cluster.desiredSpec as Record<string, unknown>)
        : {};
    await preparePlan("cluster.config", {
      ...base,
      tuning: parsedDraft.value,
    });
  }

  async function reloadConfiguration() {
    await preparePlan("cluster.reload", {});
  }

  async function restartConfiguration() {
    if (!restartMember) {
      setFormError(t("Select a member to restart."));
      return;
    }
    await preparePlan(
      "cluster.restart",
      { targetMember: restartMember },
      restartMember,
    );
  }

  if (loading && !config)
    return (
      <p className="text-muted-foreground text-sm" role="status">
        {t("Loading configuration…")}
      </p>
    );
  if (error && !config)
    return (
      <Alert variant="error">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle>{t("Configuration unavailable")}</AlertTitle>
        <AlertDescription className="text-foreground/80">
          <p>{error}</p>
          <div>
            <Button onClick={() => void load()} size="sm" variant="outline">
              {t("Try again")}
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    );
  if (!config) return null;

  const effectiveJson = JSON.stringify(config.effective, null, 2);
  const allowedGroups =
    engine === "pg"
      ? [
          {
            title: t("Patroni dynamic configuration (DCS)"),
            entries: pgDcsTunables,
          },
          {
            title: t("PostgreSQL settings"),
            entries: pgParameterTunables,
          },
        ]
      : [
          {
            title: t("Redis settings (data nodes)"),
            entries: redisDataTunables,
          },
          {
            title: t("Sentinel settings"),
            entries: redisSentinelTunables,
          },
        ];

  return (
    <div className="grid gap-4">
      <Section
        actions={
          <>
            <CopyButton
              label={t("Copy effective configuration")}
              value={effectiveJson}
            />
            {editable && !editing && (
              <Button onClick={startEditing} size="sm" variant="outline">
                <Settings2 aria-hidden="true" />
                {t("Customize")}
              </Button>
            )}
          </>
        }
        status={
          <Badge size="sm" variant="outline">
            {t("generation {generation}", {
              generation: config.generation,
            })}
          </Badge>
        }
        title={t("CONFIG")}
      >
        <div className="grid gap-4">
          <p className="text-muted-foreground text-sm">
            {t("Effective cluster configuration")}{" "}
            <span className="font-medium text-foreground">{cluster.name}</span>.{" "}
            {t(
              "Secrets, ports, TLS, replication and volumes remain managed by the platform.",
            )}
          </p>
          {editing ? (
            <div className="grid gap-3">
              <FormField
                description={
                  engine === "pg"
                    ? t(
                        'Only edit allowed settings, for example { "dcs": { "loop_wait": 15 }, "postgresql": { "parameters": { "work_mem": "8MB" } } }.',
                      )
                    : t(
                        'Only edit allowed settings, for example { "redis": { "timeout": 300 }, "sentinel": { "down-after-milliseconds": 10000 } }.',
                      )
                }
                htmlFor={draftId}
                label={t("Custom settings (JSON)")}
                required
              >
                <textarea
                  className="min-h-64 w-full rounded-lg border border-input bg-input/30 p-2.5 font-mono text-xs leading-relaxed outline-none placeholder:text-muted-foreground/72 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
                  id={draftId}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    setFormError("");
                  }}
                  spellCheck={false}
                  value={draft}
                />
              </FormField>
              {parsedDraft && !parsedDraft.ok && (
                <Alert variant="error">
                  <TriangleAlert aria-hidden="true" />
                  <AlertTitle>{t("Invalid settings")}</AlertTitle>
                  <AlertDescription className="text-foreground/80">
                    <p>{parsedDraft.message}</p>
                  </AlertDescription>
                </Alert>
              )}
              {parsedDraft?.ok && diff.length > 0 && (
                <section className="grid gap-2 rounded-lg border bg-muted/20 p-3 text-sm">
                  <h3 className="font-medium">{t("Planned changes")}</h3>
                  <ul className="grid gap-1.5 text-xs">
                    {diff.map((entry) => (
                      <li className="flex flex-wrap gap-x-1.5" key={entry.key}>
                        <code className="font-mono font-medium">
                          {entry.key}
                        </code>
                        <span className="text-muted-foreground">
                          : {entry.before} →
                        </span>
                        <span className="text-foreground">
                          {entry.reset ? t("default value") : entry.after}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {draftRestart.length > 0 && (
                    <Alert variant="warning">
                      <TriangleAlert aria-hidden="true" />
                      <AlertTitle>{t("Restart required")}</AlertTitle>
                      <AlertDescription className="text-foreground/80">
                        <p>
                          {t(
                            "After applying, restart the members to enable: {parameters}. Hot reload only applies compatible parameters.",
                            { parameters: draftRestart.join(", ") },
                          )}
                        </p>
                      </AlertDescription>
                    </Alert>
                  )}
                </section>
              )}
              {formError && (
                <Alert variant="error" role="alert">
                  <TriangleAlert aria-hidden="true" />
                  <AlertTitle>{t("Action failed")}</AlertTitle>
                  <AlertDescription className="text-foreground/80">
                    <p>{formError}</p>
                  </AlertDescription>
                </Alert>
              )}
              <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
                <Button
                  disabled={pending}
                  onClick={() => {
                    setEditing(false);
                    setFormError("");
                  }}
                  size="sm"
                  variant="outline"
                >
                  {t("Cancel")}
                </Button>
                <Button
                  disabled={pending || !parsedDraft?.ok}
                  loading={pending}
                  onClick={() => void saveTuning()}
                  size="sm"
                >
                  {t("Preview plan")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground text-xs">
                  {t("Effective configuration (read-only)")}
                </span>
                {editable && !config && (
                  <span className="text-muted-foreground text-xs">
                    {t("Loading…")}
                  </span>
                )}
              </div>
              <JsonBlock
                label={t("Effective cluster configuration")}
                value={effectiveJson}
              />
            </div>
          )}
          {config.restartParameters.length > 0 && !editing && (
            <Alert variant="warning">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Restart pending")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>
                  {t(
                    "The following custom parameters require a PostgreSQL restart to become active: {parameters}.",
                    {
                      parameters: config.restartParameters.join(", "),
                    },
                  )}
                </p>
              </AlertDescription>
            </Alert>
          )}
          {notice && (
            <p className="text-success-foreground text-sm" role="status">
              {notice}
            </p>
          )}
          {error && (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Refresh failed")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{error}</p>
              </AlertDescription>
            </Alert>
          )}
          {formError && !editing && (
            <Alert variant="error" role="alert">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Action failed")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{formError}</p>
              </AlertDescription>
            </Alert>
          )}
          {editable && !editing && (
            <div className="flex flex-wrap items-end gap-3 border-t pt-3">
              {engine === "pg" ? (
                <>
                  <div className="grid gap-1.5">
                    <span className="font-medium text-[13px] text-muted-foreground">
                      {t("Member to restart")}
                    </span>
                    <Select
                      items={cluster.members.map((member) => ({
                        value: member.memberName,
                        label: `${member.memberName}${member.actualRole === "primary" ? t(" (primary)") : ""}`,
                      }))}
                      onValueChange={(value) => {
                        if (typeof value === "string") setRestartMember(value);
                      }}
                      value={restartMember}
                    >
                      <SelectTrigger
                        aria-label={t("Member to restart")}
                        id={restartMemberId}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {cluster.members.map((member) => (
                          <SelectItem
                            key={member.memberName}
                            value={member.memberName}
                          >
                            {member.memberName}
                            {member.actualRole === "primary"
                              ? t(" (primary)")
                              : ""}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={pending}
                      loading={pending}
                      onClick={() => void reloadConfiguration()}
                      size="sm"
                      variant="outline"
                    >
                      <RefreshCw aria-hidden="true" />
                      {t("Reload configuration")}
                    </Button>
                    <Button
                      disabled={pending || !restartMember}
                      loading={pending}
                      onClick={() => void restartConfiguration()}
                      size="sm"
                      variant="outline"
                    >
                      <RotateCcw aria-hidden="true" />
                      {t("Restart this member")}
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-muted-foreground text-xs">
                  {t(
                    "Redis and Sentinel settings are applied hot on each node, without a manual restart.",
                  )}
                </p>
              )}
            </div>
          )}
        </div>
      </Section>

      <Section title={t("Configuration files (read-only)")}>
        <div className="grid gap-2">
          {config.files.map((file) => (
            <details className="rounded-lg border" key={file.path}>
              <summary className="cursor-pointer list-none px-3 py-2 font-medium text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <span className="break-all font-mono text-xs">{file.path}</span>
              </summary>
              <div className="flex items-center justify-between gap-2 border-t border-border/70 px-3 py-1.5">
                <span className="text-muted-foreground text-xs">
                  {t("Read-only preview, secrets masked")}
                </span>
                <CopyButton
                  label={t("Copy {path}", { path: file.path })}
                  value={file.content}
                />
              </div>
              <ScrollableContentRegion
                className="max-h-[28rem] overflow-auto border-t border-border/70 bg-muted/30 p-3 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
                label={t("Content of {path}", { path: file.path })}
              >
                <pre className="font-mono text-xs leading-relaxed">
                  <code>{file.content}</code>
                </pre>
              </ScrollableContentRegion>
            </details>
          ))}
        </div>
      </Section>

      <Section title={t("Allowed settings")}>
        <details className="rounded-lg border">
          <summary className="cursor-pointer list-none px-3 py-2 font-medium text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            {t("Show customizable keys, default values and constraints")}
          </summary>
          <div className="grid gap-4 border-t border-border/70 p-3">
            {allowedGroups.map((group) => (
              <TunableList
                entries={group.entries}
                key={group.title}
                title={group.title}
              />
            ))}
          </div>
        </details>
      </Section>

      <Section title={t("Settings history")}>
        {config.history.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-muted-foreground text-sm">
            {t("No custom settings applied yet.")}
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border">
            <Table
              render={scrollableTableRegion(
                t("Settings history · {name}", {
                  name: cluster.name,
                }),
              )}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-3">{t("Generation")}</TableHead>
                  <TableHead>{t("Date")}</TableHead>
                  <TableHead>{t("Author")}</TableHead>
                  <TableHead className="pe-3">{t("Settings")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {config.history.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="ps-3 font-mono text-xs">
                      {entry.generation}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {formatDate(entry.createdAt)}
                    </TableCell>
                    <TableCell className="text-xs">{entry.actorName}</TableCell>
                    <TableCell className="pe-3">
                      <code className="block max-w-xl wrap-anywhere font-mono text-xs">
                        {JSON.stringify(entry.tuning)}
                      </code>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>
    </div>
  );
}
