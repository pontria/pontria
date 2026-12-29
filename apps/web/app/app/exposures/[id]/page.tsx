import { can } from "@ha-manager/auth";
import { requireActor } from "../../../../lib/session";
import { Exposures } from "../exposures";

export default async function DetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [actor, { id }] = await Promise.all([requireActor(), params]);
  return (
    <Exposures
      editable={can(actor.role, "deployments:write")}
      resourceId={id}
    />
  );
}
