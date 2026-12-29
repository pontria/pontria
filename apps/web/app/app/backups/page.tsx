import { can } from "@ha-manager/auth";
import { getTranslations } from "../../../lib/i18n/server";
import { requireActor } from "../../../lib/session";
import { PageHeader } from "../page-header";
import { Backups } from "./backups";

export default async function BackupsPage() {
  const actor = await requireActor();
  const t = await getTranslations();
  return (
    <section className="grid gap-6">
      <PageHeader
        description={t("Plan your backups and follow restorations.")}
        title={t("Backups")}
      />
      <Backups editable={can(actor.role, "deployments:write")} />
    </section>
  );
}
