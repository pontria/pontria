import { can } from "@ha-manager/auth";
import { getTranslations } from "../../../lib/i18n/server";
import { requireActor } from "../../../lib/session";
import { PageHeader } from "../page-header";
import { ServerInventory } from "./inventory";

export default async function ServersPage() {
  const t = await getTranslations();
  const actor = await requireActor();
  return (
    <section className="grid gap-6">
      <PageHeader
        description={t("Add servers and verify their connection.")}
        title={t("Servers")}
      />
      <ServerInventory
        diagnosable={can(actor.role, "servers:diagnose")}
        editable={can(actor.role, "servers:write")}
      />
    </section>
  );
}
