import { can } from "@ha-manager/auth";
import { requireActor } from "../../../../../lib/session";
import { Clusters } from "../../clusters";

export default async function ClusterConfigurationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [actor, { id }] = await Promise.all([requireActor(), params]);
  return (
    <Clusters
      admin={actor.role === "admin"}
      editable={can(actor.role, "deployments:write")}
      operationWritable={can(actor.role, "operations:write")}
      resourceId={id}
      section="configuration"
    />
  );
}
