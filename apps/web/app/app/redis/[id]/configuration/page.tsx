import { can } from "@ha-manager/auth";
import { requireActor } from "../../../../../lib/session";
import { RedisClusters } from "../../redis";

export default async function RedisConfigurationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [actor, { id }] = await Promise.all([requireActor(), params]);
  return (
    <RedisClusters
      admin={actor.role === "admin"}
      editable={can(actor.role, "deployments:write")}
      resourceId={id}
      section="configuration"
    />
  );
}
