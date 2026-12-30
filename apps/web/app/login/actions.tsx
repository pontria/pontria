"use client";

import { Button } from "@ha-manager/ui/button";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useTranslations } from "../../lib/i18n/client";
import { Field } from "../app/field";

export async function send(
  path: string,
  method: "POST" | "PATCH",
  data: Record<string, string> = {},
) {
  return fetch(`/api/v1${path}`, {
    method,
    headers: {
      "Accept-Language": document.documentElement.lang || "en",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
}

async function responseMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body.message === "string" && body.message.trim().length > 0)
      return body.message;
  } catch {
    /* non-JSON proxy or network response */
  }
  return fallback;
}

export function CredentialForm({ initialized }: { initialized: boolean }) {
  const t = useTranslations();
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "");
    const credentials = { email: value("email"), password: value("password") };
    try {
      if (!initialized) {
        const setup = await send("/setup", "POST", {
          ...credentials,
          token: value("token"),
          name: value("name"),
          workspaceName: value("workspaceName"),
        });
        if (!setup.ok) {
          setError(
            await responseMessage(setup, t("Could not complete setup.")),
          );
          return;
        }
      }
      const login = await send("/auth/sign-in/email", "POST", credentials);
      if (!login.ok) {
        setError(t("Check your email address and password."));
        if (!initialized) router.refresh();
        return;
      }
      router.replace("/app");
      router.refresh();
    } catch {
      setError(t("Could not connect to the panel. Please try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      {!initialized && (
        <>
          <Field
            label={t("Workspace name")}
            name="workspaceName"
            maxLength={100}
          />
          <Field
            autoComplete="name"
            label={t("Your name")}
            maxLength={100}
            name="name"
          />
        </>
      )}
      <Field
        autoComplete="username"
        label={t("Email address")}
        maxLength={254}
        name="email"
        spellCheck={false}
        type="email"
      />
      <Field
        autoComplete={initialized ? "current-password" : "new-password"}
        hint={
          initialized
            ? undefined
            : t("Use at least 12 characters for the first account.")
        }
        label={t("Password")}
        maxLength={128}
        minLength={initialized ? undefined : 12}
        name="password"
        revealable
        type="password"
      />
      {!initialized && (
        <Field
          autoComplete="off"
          hint={t("Token provided with the Control Plane installation.")}
          label={t("Installation token")}
          maxLength={256}
          minLength={32}
          name="token"
          revealable
          spellCheck={false}
          type="password"
        />
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <Button type="submit" loading={pending} disabled={pending}>
        {initialized ? t("Sign in") : t("Create administrator account")}
      </Button>
    </form>
  );
}
