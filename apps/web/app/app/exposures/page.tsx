import { can } from "@ha-manager/auth";
import { getTranslations } from "../../../lib/i18n/server";
import { requireActor } from "../../../lib/session";
import { PageHeader } from "../page-header";
import { Exposures } from "./exposures";

export default async function ExposuresPage() {
  const actor = await requireActor();
  const t = await getTranslations();
  return (
    <section className="grid gap-6">
      <PageHeader
        description={t(
          "Declare the address your applications will use to reach an access point.",
        )}
        title={t("Exposures")}
      />
      <Exposures editable={can(actor.role, "deployments:write")} />
    </section>
  );
}
