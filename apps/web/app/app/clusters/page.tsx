import { can } from "@ha-manager/auth";
import { getTranslations } from "../../../lib/i18n/server";
import { requireActor } from "../../../lib/session";
import { PageHeader } from "../page-header";
import { Clusters } from "./clusters";

export default async function ClustersPage() {
  const t = await getTranslations();
  const actor = await requireActor();
  return (
    <section className="grid gap-6">
      <PageHeader
        description={t(
          "Monitor Patroni + etcd PostgreSQL clusters, their quorum, replication and member health.",
        )}
        title={t("PostgreSQL HA")}
      />
      <Clusters
        admin={actor.role === "admin"}
        editable={can(actor.role, "deployments:write")}
        operationWritable={can(actor.role, "operations:write")}
      />
    </section>
  );
}
