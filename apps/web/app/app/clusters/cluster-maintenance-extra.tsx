"use client";

import { postgresClusterDesired } from "@ha-manager/contracts";
import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Button } from "@ha-manager/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@ha-manager/ui/card";
import { CheckCircle2, RefreshCw, TriangleAlert } from "@ha-manager/ui/icons";
import { Input } from "@ha-manager/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@ha-manager/ui/select";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import { useTranslations } from "../../../lib/i18n/client";
import { FormField } from "../field";
import { formatDateTime } from "../format";

type Server = { id: string; name: string; failureDomain: string | null };
type InternalCredentialsView =
  | {
      pending: boolean;
      pendingTargets: string[] | null;
      pendingSince: string | null;
      backupKeyId: string;
    }
  | {
      pending: boolean;
      pendingTargets: string[] | null;
      pendingSince: string | null;
    };

const pgTargets = [
  { value: "superuser", label: "Superuser" },
  { value: "replication", label: "Replication" },
  { value: "restapi", label: "Patroni REST" },
  { value: "health", label: "Health" },
  { value: "backup", label: "Backup" },
];
const redisTargets = [
  { value: "admin", label: "Admin" },
  { value: "replica", label: "Replica" },
  { value: "sentinel", label: "Sentinel" },
  { value: "sentinel-node", label: "Sentinel node" },
  { value: "client", label: "Client" },
];

async function request<T>(
  path: string,
  init: { method?: string; body?: object } | undefined,
  fallbackMessage: string,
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
  if (!response.ok) throw new Error(result?.message ?? fallbackMessage);
  return result as T;
}

export function ClusterMaintenanceExtra({
  cluster,
  write,
  admin,
  onPlanApply,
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
      serverId: string;
      serverName: string;
      actualRole: string;
      state: string;
    }[];
  };
  write: boolean;
  admin: boolean;
  onPlanApply: (desired: unknown) => Promise<void>;
}) {
  const t = useTranslations();
  const memberNameId = useId();
  const serverId = useId();
  const pgPortId = useId();
  const patroniPortId = useId();
  const removeMemberId = useId();
  const internalConfirmationId = useId();
  const pkiReasonId = useId();
  const [servers, setServers] = useState<Server[]>([]);
  const [internal, setInternal] = useState<InternalCredentialsView>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [newMemberName, setNewMemberName] = useState("");
  const [newServerId, setNewServerId] = useState("");
  const [newPgPort, setNewPgPort] = useState("5433");
  const [newPatroniPort, setNewPatroniPort] = useState("8011");
  const [removeMember, setRemoveMember] = useState("");
  const [targets, setTargets] = useState<string[]>(
    cluster.engine === "redis"
      ? redisTargets.map((entry) => entry.value)
      : pgTargets.map((entry) => entry.value),
  );
  const [internalConfirmation, setInternalConfirmation] = useState("");
  const [pkiReason, setPkiReason] = useState("");

  const desired = postgresClusterDesired.safeParse(cluster.desiredSpec);
  const targetOptions = cluster.engine === "redis" ? redisTargets : pgTargets;
  const placement = desired.success ? desired.data.placement : [];

  const refresh = useCallback(async () => {
    try {
      const [serverList, credentials] = await Promise.all([
        request<{ items: Server[] }>(
          "/servers",
          undefined,
          t("This action is unavailable."),
        ),
        request<InternalCredentialsView>(
          `/clusters/${encodeURIComponent(cluster.id)}/internal-credentials`,
          undefined,
          t("This action is unavailable."),
        ).catch(() => undefined),
      ]);
      setServers(serverList.items);
      if (credentials) setInternal(credentials);
    } catch {
      /* lists reload on the next render */
    }
  }, [cluster.id, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    setTargets(
      cluster.engine === "redis"
        ? redisTargets.map((entry) => entry.value)
        : pgTargets.map((entry) => entry.value),
    );
  }, [cluster.engine]);

  async function act(action: () => Promise<unknown>, success: string) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
      await refresh();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : t("Action failed."),
      );
    } finally {
      setPending(false);
    }
  }

  async function addReplica(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!desired.success) return;
    const pgPort = Number(newPgPort);
    const patroniPort = Number(newPatroniPort);
    await act(
      () =>
        onPlanApply({
          ...desired.data,
          placement: [
            ...desired.data.placement,
            {
              serverId: newServerId,
              memberName: newMemberName.trim(),
              pgPort,
              patroniPort,
            },
          ],
        }),
      t("Replica add plan preview ready."),
    );
    setNewMemberName("");
    setNewServerId("");
  }

  async function removeReplica(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!desired.success || !removeMember) return;
    await act(
      () =>
        onPlanApply({
          ...desired.data,
          placement: desired.data.placement.filter(
            (entry) => entry.memberName !== removeMember,
          ),
        }),
      t("Replica removal plan preview ready."),
    );
    setRemoveMember("");
  }

  async function rotateInternal(mode: "stage" | "apply") {
    await act(
      () =>
        request(
          `/clusters/${encodeURIComponent(cluster.id)}/internal-credentials/rotate`,
          {
            body: {
              mode,
              confirmation: internalConfirmation,
              ...(mode === "stage" ? { targets } : {}),
            },
          },
          t("This action is unavailable."),
        ),
      mode === "stage"
        ? t("Internal credentials rotation staged.")
        : t("Internal credentials rotation queued for apply."),
    );
    setInternalConfirmation("");
  }

  async function rotatePki() {
    await act(
      () =>
        request(
          `/clusters/${encodeURIComponent(cluster.id)}/rotate-pki`,
          {
            body: pkiReason.trim() ? { reason: pkiReason.trim() } : {},
          },
          t("This action is unavailable."),
        ),
      t("PKI rotation queued."),
    );
    setPkiReason("");
  }

  const usedServers = new Set(placement.map((entry) => entry.serverId));
  const serverOptions = servers
    .filter((entry) => !usedServers.has(entry.id))
    .map((entry) => ({
      value: entry.id,
      label: `${entry.name}${entry.failureDomain ? ` · ${entry.failureDomain}` : ""}`,
    }));
  const removableOptions =
    desired.success && desired.data.placement.length > 3
      ? desired.data.placement
          .filter((entry) => {
            const observed = cluster.members.find(
              (member) => member.memberName === entry.memberName,
            );
            return observed?.actualRole !== "primary";
          })
          .map((entry) => ({
            value: entry.memberName,
            label: `${entry.memberName} · ${
              cluster.members.find(
                (member) => member.memberName === entry.memberName,
              )?.serverName ?? entry.serverId
            }`,
          }))
      : [];

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      {error && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Cluster maintenance failed")}</AlertTitle>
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

      {cluster.engine === "pg" && write && desired.success && (
        <Card>
          <CardHeader>
            <CardTitle>{t("PostgreSQL topology")}</CardTitle>
            <p className="text-muted-foreground text-sm">
              {t(
                "Add a fourth replica or remove a non-primary replica. Any change produces a plan to preview and apply.",
              )}
            </p>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            {placement.length < 4 && serverOptions.length > 0 && (
              <form className="grid gap-3" onSubmit={addReplica}>
                <h3 className="font-medium">{t("Add replica")}</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <FormField
                    htmlFor={serverId}
                    label={t("Replica server")}
                    required
                  >
                    <Select
                      items={serverOptions}
                      onValueChange={(value) => {
                        if (value) setNewServerId(value);
                      }}
                      value={newServerId}
                    >
                      <SelectTrigger id={serverId}>
                        <SelectValue placeholder={t("Select")} />
                      </SelectTrigger>
                      <SelectPopup>
                        {serverOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </FormField>
                  <FormField
                    htmlFor={memberNameId}
                    label={t("Member name")}
                    required
                  >
                    <Input
                      id={memberNameId}
                      pattern="[a-z][a-z0-9_-]{0,62}"
                      placeholder="pg-four"
                      required
                      value={newMemberName}
                      onChange={(event) => setNewMemberName(event.target.value)}
                    />
                  </FormField>
                  <FormField
                    htmlFor={pgPortId}
                    label={t("PostgreSQL port")}
                    required
                  >
                    <Input
                      id={pgPortId}
                      max={65535}
                      min={1}
                      required
                      type="number"
                      value={newPgPort}
                      onChange={(event) => setNewPgPort(event.target.value)}
                    />
                  </FormField>
                  <FormField
                    htmlFor={patroniPortId}
                    label={t("Patroni port")}
                    required
                  >
                    <Input
                      id={patroniPortId}
                      max={65535}
                      min={1}
                      required
                      type="number"
                      value={newPatroniPort}
                      onChange={(event) =>
                        setNewPatroniPort(event.target.value)
                      }
                    />
                  </FormField>
                </div>
                <div>
                  <Button
                    disabled={pending || !newServerId || !newMemberName}
                    size="sm"
                    type="submit"
                    variant="outline"
                  >
                    {t("Preview add")}
                  </Button>
                </div>
              </form>
            )}
            {placement.length > 3 && removableOptions.length > 0 && (
              <form
                className="grid gap-3 border-t pt-4"
                onSubmit={removeReplica}
              >
                <h3 className="font-medium">{t("Remove replica")}</h3>
                <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                  <FormField
                    htmlFor={removeMemberId}
                    label={t("Replica to remove")}
                    required
                  >
                    <Select
                      items={removableOptions}
                      onValueChange={(value) => {
                        if (value) setRemoveMember(value);
                      }}
                      value={removeMember}
                    >
                      <SelectTrigger id={removeMemberId}>
                        <SelectValue placeholder={t("Select a replica")} />
                      </SelectTrigger>
                      <SelectPopup>
                        {removableOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </FormField>
                  <Button
                    disabled={pending || !removeMember}
                    size="sm"
                    type="submit"
                    variant="outline"
                  >
                    {t("Preview removal")}
                  </Button>
                </div>
                <p className="text-muted-foreground text-xs">
                  {t(
                    "Removal requires a recent verified backup and keeps the former member's data volume.",
                  )}
                </p>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      {admin && (
        <Card>
          <CardHeader>
            <CardTitle>{t("Internal credentials rotation")}</CardTitle>
            <p className="text-muted-foreground text-sm">
              {t(
                "Two-step rotation with exact name confirmation and a recent verified backup. Containers are restarted in a rolling fashion, primary last.",
              )}
            </p>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            {internal?.pending && (
              <Alert variant="warning">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Rotation pending apply")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>
                    {t("Staged targets: {targets}.", {
                      targets:
                        (internal.pendingTargets ?? []).join(", ") || t("all"),
                    })}
                    {internal.pendingSince
                      ? ` ${t("Since {date}.", {
                          date: formatDateTime(internal.pendingSince),
                        })}`
                      : ""}
                  </p>
                </AlertDescription>
              </Alert>
            )}
            {!internal?.pending && (
              <fieldset className="grid gap-2">
                <legend className="font-medium text-xs">
                  {t("Targets to stage")}
                </legend>
                <div className="flex flex-wrap gap-3">
                  {targetOptions.map((target) => (
                    <label
                      className="flex items-center gap-1.5 text-sm"
                      key={target.value}
                    >
                      <input
                        checked={targets.includes(target.value)}
                        onChange={(event) =>
                          setTargets((current) =>
                            event.target.checked
                              ? [...current, target.value]
                              : current.filter(
                                  (entry) => entry !== target.value,
                                ),
                          )
                        }
                        type="checkbox"
                      />
                      {t(target.label)}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <FormField
              htmlFor={internalConfirmationId}
              label={t("Cluster name confirmation")}
              required
            >
              <Input
                id={internalConfirmationId}
                placeholder={t("Enter {name}", { name: cluster.name })}
                value={internalConfirmation}
                onChange={(event) =>
                  setInternalConfirmation(event.target.value)
                }
              />
            </FormField>
            <div className="flex flex-wrap gap-2">
              {!internal?.pending ? (
                <Button
                  disabled={
                    pending ||
                    internalConfirmation !== cluster.name ||
                    targets.length === 0
                  }
                  onClick={() => void rotateInternal("stage")}
                  size="sm"
                  variant="outline"
                >
                  {t("Stage rotation")}
                </Button>
              ) : (
                <>
                  <Button
                    disabled={pending || internalConfirmation !== cluster.name}
                    onClick={() => void rotateInternal("apply")}
                    size="sm"
                    variant="outline"
                  >
                    {t("Apply rotation")}
                  </Button>
                  <Button
                    disabled={pending}
                    onClick={() => void refresh()}
                    size="sm"
                    variant="ghost"
                  >
                    <RefreshCw aria-hidden="true" />
                    {t("Refresh status")}
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {admin && cluster.engine === "pg" && (
        <Card>
          <CardHeader>
            <CardTitle>{t("PKI rotation")}</CardTitle>
            <p className="text-muted-foreground text-sm">
              {t(
                "Replaces the CA and node certificates in three overlapping steps, with rolling restart. Use only for clusters whose CA or certificates need renewal.",
              )}
            </p>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <FormField htmlFor={pkiReasonId} label={t("Reason (optional)")}>
              <Input
                id={pkiReasonId}
                placeholder={t("Annual renewal")}
                value={pkiReason}
                onChange={(event) => setPkiReason(event.target.value)}
              />
            </FormField>
            <div>
              <Button
                disabled={pending}
                onClick={() => void rotatePki()}
                size="sm"
                variant="outline"
              >
                {t("Start PKI rotation")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
