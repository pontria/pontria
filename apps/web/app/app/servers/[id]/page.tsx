import { can } from "@ha-manager/auth";
import { requireActor } from "../../../../lib/session";
import { ServerInventory } from "../inventory";

export default async function DetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [actor, { id }] = await Promise.all([requireActor(), params]);
  return (
    <ServerInventory
      diagnosable={can(actor.role, "servers:diagnose")}
      editable={can(actor.role, "servers:write")}
      resourceId={id}
    />
  );
}
