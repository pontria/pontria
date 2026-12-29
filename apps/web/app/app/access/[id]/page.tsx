import { can } from "@ha-manager/auth";
import { requireActor } from "../../../../lib/session";
import { AccessPoints } from "../access";

export default async function DetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [actor, { id }] = await Promise.all([requireActor(), params]);
  return (
    <AccessPoints
      editable={can(actor.role, "deployments:write")}
      resourceId={id}
    />
  );
}
