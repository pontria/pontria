import { can } from "@ha-manager/auth";
import { database } from "@ha-manager/db";
import { getTranslations } from "../../../lib/i18n/server";
import { requireActor } from "../../../lib/session";
import { SettingsForm } from "../actions";
import { PageHeader } from "../page-header";
import { Section } from "../section";
import { AlertEmailForm } from "./alert-email-form";
import { BackupStorageForm } from "./backup-storage-form";

export default async function SettingsPage() {
  const t = await getTranslations();
  const actor = await requireActor();
  const db = await database();
  const workspace = await db.workspace.findUniqueOrThrow({
    where: { id: actor.workspaceId },
    select: { name: true, locale: true },
  });
  return (
    <section className="grid gap-6">
      <PageHeader
        description={t("Manage your workspace name and preferences.")}
        title={t("Settings")}
      />
      <Section className="max-w-3xl" title={t("Workspace")}>
        <p className="mb-4 text-muted-foreground text-sm">
          {t("The name is shared by all members of this Control Plane.")}
        </p>
        <SettingsForm
          editable={can(actor.role, "workspace:edit")}
          locale={workspace.locale}
          name={workspace.name}
        />
      </Section>
      <Section className="max-w-3xl" title={t("S3 configuration")}>
        <p className="mb-4 text-muted-foreground text-sm">
          {t(
            "S3 storage used by backups. Each policy then chooses local, S3, or both.",
          )}
        </p>
        <BackupStorageForm editable={can(actor.role, "workspace:edit")} />
      </Section>
      <Section className="max-w-3xl" title={t("Email alerts")}>
        <p className="mb-4 text-muted-foreground text-sm">
          {t(
            "Monitoring alert notifications via self-hosted SMTP or the Resend API.",
          )}
        </p>
        <AlertEmailForm editable={can(actor.role, "workspace:edit")} />
      </Section>
    </section>
  );
}
