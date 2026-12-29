"use client";

import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Button } from "@ha-manager/ui/button";
import { Card } from "@ha-manager/ui/card";
import { CircleAlert, TriangleAlert } from "@ha-manager/ui/icons";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@ha-manager/ui/select";
import { Skeleton } from "@ha-manager/ui/skeleton";
import { type ComponentProps, type ReactNode, useId } from "react";
import { useTranslations } from "../../lib/i18n/client";
import { Field, FormField } from "./field";

export function ConnectivityFact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="min-w-0 wrap-anywhere text-sm">{children}</dd>
    </div>
  );
}

export function ConnectivityLoading({ label }: { label: string }) {
  return (
    <Card aria-label={label} className="grid gap-3 p-4" role="status">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
    </Card>
  );
}

export function ConnectivityError({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const t = useTranslations();
  return (
    <Alert variant="error">
      <CircleAlert aria-hidden="true" />
      <AlertTitle>{t("An error occurred")}</AlertTitle>
      <AlertDescription className="wrap-anywhere text-foreground/80">
        <p>{message}</p>
        {onRetry && (
          <div>
            <Button size="sm" variant="outline" onClick={onRetry}>
              {t("Refresh")}
            </Button>
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}

export function ConnectivityWarnings({ messages }: { messages: string[] }) {
  const t = useTranslations();
  if (!messages.length) return null;
  return (
    <Alert role="note" variant="warning">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>{t("Points of attention")}</AlertTitle>
      <AlertDescription className="wrap-anywhere text-foreground/80">
        <ul className="grid list-disc gap-1 ps-4">
          {messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

export function focusConnectivityForm(form: HTMLFormElement | null) {
  form?.focus();
}

export function socketAddress(host: string, port: number) {
  const address =
    host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${address}:${port}`;
}

export function ConnectivityChoice({
  label,
  value,
  items,
  onChange,
  hint,
  description,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string) => void;
  hint?: ReactNode;
  description?: string;
}) {
  const t = useTranslations();
  const id = useId();
  const descriptionId = `${id}-description`;
  return (
    <FormField label={label} htmlFor={id} hint={hint} hintOnPress>
      <Select
        items={items}
        value={value || null}
        onValueChange={(next) => next && onChange(next)}
      >
        <SelectTrigger
          id={id}
          aria-describedby={description ? descriptionId : undefined}
        >
          <SelectValue placeholder={t("Select")} />
        </SelectTrigger>
        <SelectPopup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      {description && (
        <p
          id={descriptionId}
          className="text-muted-foreground text-xs leading-relaxed"
        >
          {description}
        </p>
      )}
    </FormField>
  );
}

export function ConnectivityFormGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="grid min-w-0 gap-3 rounded-lg border p-3 sm:p-4">
      <legend className="px-1 font-medium text-sm">{title}</legend>
      {children}
    </fieldset>
  );
}

export function ConnectivityFormActions({
  pending,
  disabled,
  submitLabel,
  onClose,
}: {
  pending: boolean;
  disabled: boolean;
  submitLabel: string;
  onClose: () => void;
}) {
  const t = useTranslations();
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
      <Button
        type="button"
        variant="outline"
        onClick={onClose}
        disabled={pending}
      >
        {t("Close")}
      </Button>
      <Button type="submit" loading={pending} disabled={disabled}>
        {submitLabel}
      </Button>
    </div>
  );
}

export function ConnectivityField(props: ComponentProps<typeof Field>) {
  return <Field {...props} hintOnPress />;
}
