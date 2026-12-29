import { can } from "@ha-manager/auth";
import { getTranslations } from "../../../lib/i18n/server";
import { requireActor } from "../../../lib/session";
import { PageHeader } from "../page-header";
import { ImportObservation } from "./import-observation";

export default async function ImportsPage() {
  const t = await getTranslations();
  const actor = await requireActor();
  return (
    <section className="grid gap-6">
      <PageHeader
        description={t(
          "Locate existing containers and volumes on a server. The scan is read-only.",
        )}
        title={t("Import")}
      />
      <ImportObservation editable={can(actor.role, "servers:diagnose")} />
    </section>
  );
}
