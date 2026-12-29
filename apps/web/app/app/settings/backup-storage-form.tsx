"use client";

import type {
  backupStorageSaveResult,
  backupStorageView,
} from "@ha-manager/contracts";
import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Badge } from "@ha-manager/ui/badge";
import { Button } from "@ha-manager/ui/button";
import {
  CheckCircle2,
  ChevronRight,
  TriangleAlert,
} from "@ha-manager/ui/icons";
import { Skeleton } from "@ha-manager/ui/skeleton";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import type { z } from "zod";
import { useTranslations } from "../../../lib/i18n/client";
import { Field, FormField } from "../field";
import { apiRequest } from "../operations-ui";

type Storage = z.infer<typeof backupStorageView>;
type SaveResult = z.infer<typeof backupStorageSaveResult>;

export function BackupStorageForm({ editable }: { editable: boolean }) {
  const t = useTranslations();
  const caCertId = useId();
  const [storage, setStorage] = useState<Storage>();
  const [loading, setLoading] = useState(true);
  const [endpoint, setEndpoint] = useState("");
  const [bucket, setBucket] = useState("");
  const [region, setRegion] = useState("us-east-1");
  const [port, setPort] = useState("443");
  const [accessKey, setAccessKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [caCert, setCaCert] = useState("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  const applyStorage = useCallback((next: Storage) => {
    setStorage(next);
    setEndpoint(next.endpoint ?? "");
    setBucket(next.bucket ?? "");
    setRegion(next.region || "us-east-1");
    setPort(String(next.port || 443));
    setAccessKey(next.accessKey ?? "");
    setSecretKey("");
    setCaCert(next.caCert ?? "");
  }, []);

  const load = useCallback(async () => {
    try {
      const next = await apiRequest<Storage>("/backup-storage");
      applyStorage(next);
      setError("");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Storage configuration unavailable."),
      );
    } finally {
      setLoading(false);
    }
  }, [applyStorage, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFeedback("");
    setError("");
    try {
      const parsedPort = Number(port);
      const result = await apiRequest<SaveResult>("/backup-storage", {
        method: "PUT",
        body: {
          endpoint: endpoint.trim(),
          bucket: bucket.trim(),
          region: region.trim() || "us-east-1",
          port: Number.isInteger(parsedPort) ? parsedPort : 0,
          accessKey: accessKey.trim(),
          secretKey: secretKey ? secretKey : null,
          caCert: caCert.trim() || null,
        },
      });
      applyStorage(result.storage);
      setFeedback(
        result.syncTasksQueued > 0
          ? result.syncTasksQueued === 1
            ? t("Saved. Syncing {count} PostgreSQL cluster.", {
                count: result.syncTasksQueued,
              })
            : t("Saved. Syncing {count} PostgreSQL clusters.", {
                count: result.syncTasksQueued,
              })
          : t("Saved."),
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t("Saving failed. Please try again."),
      );
    } finally {
      setPending(false);
    }
  }

  if (loading)
    return (
      <div className="grid max-w-2xl gap-3">
        <Skeleton className="h-8 w-full rounded-lg" />
        <Skeleton className="h-8 w-full rounded-lg" />
        <Skeleton className="h-8 w-full rounded-lg" />
      </div>
    );

  const hasStoredSecret = Boolean(storage?.configured && storage.hasSecretKey);

  return (
    <div className="grid max-w-2xl gap-4">
      <div>
        <Badge
          size="sm"
          variant={storage?.configured ? "success" : "secondary"}
        >
          {storage?.configured ? t("S3 configured") : t("S3 not configured")}
        </Badge>
      </div>
      {error && (
        <Alert variant="error">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t("Action failed")}</AlertTitle>
          <AlertDescription className="text-foreground/80">
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      )}
      <form className="grid gap-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-6">
          <Field
            className="sm:col-span-4"
            label={t("Endpoint")}
            name="endpoint"
            onChange={(event) => setEndpoint(event.target.value)}
            placeholder="s3.example.com"
            readOnly={!editable}
            required
            value={endpoint}
          />
          <Field
            className="sm:col-span-2"
            label={t("Port")}
            max={65535}
            min={1}
            name="port"
            onChange={(event) => setPort(event.target.value)}
            readOnly={!editable}
            required
            type="number"
            value={port}
          />
          <Field
            className="sm:col-span-4"
            label={t("Bucket")}
            name="bucket"
            onChange={(event) => setBucket(event.target.value)}
            placeholder="pontria-backups"
            readOnly={!editable}
            required
            value={bucket}
          />
          <Field
            className="sm:col-span-2"
            label={t("Region")}
            name="region"
            onChange={(event) => setRegion(event.target.value)}
            placeholder="us-east-1"
            readOnly={!editable}
            required
            value={region}
          />
          <Field
            className="sm:col-span-3"
            label={t("Access key")}
            name="accessKey"
            onChange={(event) => setAccessKey(event.target.value)}
            placeholder={t("Access key")}
            readOnly={!editable}
            required
            value={accessKey}
          />
          <Field
            autoComplete="new-password"
            className="sm:col-span-3"
            label={t("Secret key")}
            name="secretKey"
            onChange={(event) => setSecretKey(event.target.value)}
            placeholder={hasStoredSecret ? "••••••••" : t("Secret key")}
            readOnly={!editable}
            required={!hasStoredSecret}
            revealable
            type="password"
            value={secretKey}
          />
        </div>
        {hasStoredSecret && (
          <p className="text-muted-foreground text-xs">
            {t("Leave the secret key empty to keep the stored one.")}
          </p>
        )}
        <details className="group">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-md text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <ChevronRight
              aria-hidden="true"
              className="size-4 transition-transform group-open:rotate-90"
            />
            {t("CA certificate (optional)")}
          </summary>
          <FormField
            className="mt-3"
            htmlFor={caCertId}
            label={t("S3 CA certificate")}
          >
            <textarea
              className="min-h-28 w-full rounded-lg border border-input bg-input/30 p-2.5 font-mono text-xs leading-relaxed outline-none placeholder:text-muted-foreground/72 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-64"
              disabled={!editable}
              id={caCertId}
              name="caCert"
              onChange={(event) => setCaCert(event.target.value)}
              placeholder="-----BEGIN CERTIFICATE-----"
              spellCheck={false}
              value={caCert}
            />
          </FormField>
        </details>
        {editable && (
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={pending} loading={pending} type="submit">
              {t("Save")}
            </Button>
            <p
              aria-live="polite"
              className="flex items-center gap-1.5 text-muted-foreground text-sm"
            >
              {feedback && (
                <CheckCircle2
                  aria-hidden="true"
                  className="size-4 text-success"
                />
              )}
              {feedback}
            </p>
          </div>
        )}
      </form>
    </div>
  );
}
