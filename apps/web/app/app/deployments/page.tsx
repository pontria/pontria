import { can } from "@ha-manager/auth";
import { getTranslations } from "../../../lib/i18n/server";
import { requireActor } from "../../../lib/session";
import { PageHeader } from "../page-header";
import { Deployments } from "./deployments";

export default async function DeploymentsPage() {
  const [actor, t] = await Promise.all([requireActor(), getTranslations()]);
  return (
    <section className="grid gap-6">
      <PageHeader
        description={t("Find deployed services and track their operations.")}
        title={t("Deployments")}
      />
      <Deployments
        cancelable={can(actor.role, "operations:write")}
        editable={can(actor.role, "deployments:write")}
      />
    </section>
  );
}
