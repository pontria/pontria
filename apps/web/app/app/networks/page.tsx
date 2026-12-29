import { can } from "@ha-manager/auth";
import { getTranslations } from "../../../lib/i18n/server";
import { requireActor } from "../../../lib/session";
import { PageHeader } from "../page-header";
import { Networks } from "./networks";

export default async function NetworksPage() {
  const [actor, t] = await Promise.all([requireActor(), getTranslations()]);
  return (
    <section className="grid gap-6">
      <PageHeader
        description={t(
          "Inventory CIDR ranges, their type, allowed access points, and the reachability of attached servers.",
        )}
        title={t("Networks")}
      />
      <Networks editable={can(actor.role, "networks:write")} />
    </section>
  );
}
