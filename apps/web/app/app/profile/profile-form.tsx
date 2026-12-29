"use client";

import type { profilePasswordResult, profileView } from "@ha-manager/contracts";
import { Alert, AlertDescription, AlertTitle } from "@ha-manager/ui/alert";
import { Badge, type BadgeProps } from "@ha-manager/ui/badge";
import { Button } from "@ha-manager/ui/button";
import { CheckCircle2, TriangleAlert } from "@ha-manager/ui/icons";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import type { z } from "zod";
import { useTranslations } from "../../../lib/i18n/client";
import type { Translate } from "../../../lib/i18n/translate";
import { Field } from "../field";
import { formatDate } from "../format";
import { apiRequest } from "../operations-ui";
import { Section } from "../section";

type Profile = z.infer<typeof profileView>;
type PasswordResult = z.infer<typeof profilePasswordResult>;

const roleBadgeVariant: Record<Profile["role"], BadgeProps["variant"]> = {
  admin: "default",
  operator: "info",
  viewer: "outline",
};

function roleLabel(role: Profile["role"], t: Translate): string {
  if (role === "admin") return t("Administrator");
  if (role === "operator") return t("Operator");
  return t("Viewer");
}

export function ProfileForm({ initialProfile }: { initialProfile: Profile }) {
  const t = useTranslations();
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [name, setName] = useState(initialProfile.name);
  const [email, setEmail] = useState(initialProfile.email);
  const [profilePending, setProfilePending] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState("");
  const [profileError, setProfileError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [passwordPending, setPasswordPending] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState("");
  const [passwordError, setPasswordError] = useState("");

  async function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileError("");
    setProfileFeedback("");
    setProfilePending(true);
    try {
      const updated = await apiRequest<Profile>("/profile", {
        method: "PATCH",
        body: { name: name.trim(), email: email.trim() },
      });
      setProfile(updated);
      setName(updated.name);
      setEmail(updated.email);
      setProfileFeedback(t("Profile saved."));
      router.refresh();
    } catch (failure) {
      setProfileError(
        failure instanceof Error
          ? failure.message
          : t("Saving the profile failed. Please try again."),
      );
    } finally {
      setProfilePending(false);
    }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError("");
    setPasswordFeedback("");
    if (newPassword !== confirmation) {
      setPasswordError(t("The two passwords do not match."));
      return;
    }
    if (newPassword.length < 12) {
      setPasswordError(
        t("The new password must be at least 12 characters long."),
      );
      return;
    }
    setPasswordPending(true);
    try {
      const result = await apiRequest<PasswordResult>("/profile/password", {
        method: "PATCH",
        body: { currentPassword, newPassword },
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      setPasswordFeedback(
        result.otherSessionsRevoked === 0
          ? t("Password changed.")
          : result.otherSessionsRevoked === 1
            ? t("Password changed. 1 other session signed out.")
            : t("Password changed. {count} other sessions signed out.", {
                count: result.otherSessionsRevoked,
              }),
      );
    } catch (failure) {
      setPasswordError(
        failure instanceof Error
          ? failure.message
          : t("Changing the password failed. Please try again."),
      );
    } finally {
      setPasswordPending(false);
    }
  }

  return (
    <>
      <Section className="max-w-3xl" title={t("Personal information")}>
        <div className="mb-5 flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
          <Badge size="sm" variant={roleBadgeVariant[profile.role]}>
            {roleLabel(profile.role, t)}
          </Badge>
          <span>{t("Workspace {name}", { name: profile.workspaceName })}</span>
          <span aria-hidden="true" className="hidden sm:inline">
            ·
          </span>
          <span>
            {t("Member since {date}", {
              date: formatDate(profile.createdAt),
            })}
          </span>
        </div>
        <form className="grid max-w-md gap-4" onSubmit={submitProfile}>
          <Field
            autoComplete="name"
            description={t("Name displayed in the sidebar and member list.")}
            label={t("Full name")}
            maxLength={100}
            name="name"
            onChange={(event) => setName(event.target.value)}
            required
            value={name}
          />
          <Field
            autoComplete="email"
            description={t(
              "Used as the sign-in identifier. One address per account.",
            )}
            label={t("Email address")}
            maxLength={254}
            name="email"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />
          {profileError && (
            <Alert variant="error">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("Save failed")}</AlertTitle>
              <AlertDescription className="text-foreground/80">
                <p>{profileError}</p>
              </AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              disabled={profilePending}
              loading={profilePending}
              type="submit"
            >
              {t("Save profile")}
            </Button>
            <p
              aria-live="polite"
              className="flex items-center gap-1.5 text-muted-foreground text-sm"
            >
              {profileFeedback && (
                <CheckCircle2
                  aria-hidden="true"
                  className="size-4 text-success"
                />
              )}
              {profileFeedback}
            </p>
          </div>
        </form>
      </Section>

      <Section className="max-w-3xl" title={t("Password")}>
        <p className="mb-4 text-muted-foreground text-sm leading-relaxed">
          {t(
            "The new password must be at least 12 characters long. Your other active sessions will be signed out after the change.",
          )}
        </p>
        {profile.hasPassword ? (
          <form className="grid max-w-md gap-4" onSubmit={submitPassword}>
            <Field
              autoComplete="current-password"
              label={t("Current password")}
              maxLength={128}
              name="currentPassword"
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
              revealable
              type="password"
              value={currentPassword}
            />
            <Field
              autoComplete="new-password"
              description={t("At least 12 characters.")}
              label={t("New password")}
              maxLength={128}
              minLength={12}
              name="newPassword"
              onChange={(event) => setNewPassword(event.target.value)}
              required
              revealable
              type="password"
              value={newPassword}
            />
            <Field
              autoComplete="new-password"
              label={t("Confirm new password")}
              maxLength={128}
              minLength={12}
              name="passwordConfirmation"
              onChange={(event) => setConfirmation(event.target.value)}
              required
              revealable
              type="password"
              value={confirmation}
            />
            {passwordError && (
              <Alert variant="error">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{t("Unable to change")}</AlertTitle>
                <AlertDescription className="text-foreground/80">
                  <p>{passwordError}</p>
                </AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                disabled={passwordPending}
                loading={passwordPending}
                type="submit"
              >
                {t("Change password")}
              </Button>
              <p
                aria-live="polite"
                className="flex items-center gap-1.5 text-muted-foreground text-sm"
              >
                {passwordFeedback && (
                  <CheckCircle2
                    aria-hidden="true"
                    className="size-4 text-success"
                  />
                )}
                {passwordFeedback}
              </p>
            </div>
          </form>
        ) : (
          <p className="text-muted-foreground text-sm">
            {t("This account does not use a local password.")}
          </p>
        )}
      </Section>
    </>
  );
}
