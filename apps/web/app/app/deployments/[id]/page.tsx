import { can } from "@ha-manager/auth";
import { requireActor } from "../../../../lib/session";
import { Deployments } from "../deployments";

export default async function DetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [actor, { id }] = await Promise.all([requireActor(), params]);
  return (
    <Deployments
      editable={can(actor.role, "deployments:write")}
      cancelable={can(actor.role, "operations:write")}
      resourceId={id}
    />
  );
}
