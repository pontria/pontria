"use client";

import { Button } from "@ha-manager/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@ha-manager/ui/select";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { useTranslations } from "../../lib/i18n/client";
import { persistLocaleCookie } from "../../lib/i18n/client-cookie";
import {
  type Locale,
  localeLabels,
  locales,
  normalizeLocale,
} from "../../lib/i18n/config";
import { translate } from "../../lib/i18n/translate";
import { send } from "../login/actions";
import { Field, FormField } from "./field";

export function SettingsForm({
  name,
  locale: initialLocale,
  editable,
}: {
  name: string;
  locale: string;
  editable: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const languageId = useId();
  const [locale, setLocale] = useState<Locale>(normalizeLocale(initialLocale));
  const [feedback, setFeedback] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFeedback("");
    const form = new FormData(event.currentTarget);
    try {
      const result = await send("/settings", "PATCH", {
        name: String(form.get("name") ?? ""),
        locale,
      });
      if (!result.ok) throw new Error();
      persistLocaleCookie(locale);
      document.documentElement.lang = locale;
      setFeedback(translate(locale, "Settings saved."));
      router.refresh();
    } catch {
      setFeedback(translate(locale, "Saving failed. Please try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid max-w-md justify-items-start gap-4">
      <Field
        className="w-full"
        defaultValue={name}
        description={t("This name appears in the navigation and breadcrumb.")}
        hint={t("Use a short name that workspace members will recognize.")}
        label={t("Workspace name")}
        maxLength={100}
        name="name"
        readOnly={!editable}
      />
      <FormField
        className="w-full"
        description={t("Language displayed in the panel for all members.")}
        htmlFor={languageId}
        label={t("Interface language")}
        required
      >
        <Select
          disabled={!editable}
          items={locales.map((value) => ({
            value,
            label: localeLabels[value],
          }))}
          onValueChange={(value) => {
            if (value) setLocale(normalizeLocale(value));
          }}
          value={locale}
        >
          <SelectTrigger id={languageId}>
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {locales.map((value) => (
              <SelectItem key={value} value={value}>
                {localeLabels[value]}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </FormField>
      {editable && (
        <Button type="submit" loading={pending} disabled={pending}>
          {t("Save")}
        </Button>
      )}
      <p aria-live="polite" className="text-muted-foreground text-sm">
        {feedback}
      </p>
    </form>
  );
}
