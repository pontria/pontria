import { can } from "@ha-manager/auth";
import { getTranslations } from "../../../lib/i18n/server";
import { requireActor } from "../../../lib/session";
import { PageHeader } from "../page-header";
import { RedisClusters } from "./redis";

export default async function RedisPage() {
  const [actor, t] = await Promise.all([requireActor(), getTranslations()]);
  return (
    <section className="grid gap-6">
      <PageHeader
        description={t("Find your Redis clusters and check their status.")}
        title="Redis HA"
      />
      <RedisClusters
        admin={actor.role === "admin"}
        editable={can(actor.role, "deployments:write")}
      />
    </section>
  );
}
