import { can } from "@ha-manager/auth";
import { requireActor } from "../../../../lib/session";
import { Backups } from "../backups";

export default async function DetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [actor, { id }] = await Promise.all([requireActor(), params]);
  return (
    <Backups editable={can(actor.role, "deployments:write")} resourceId={id} />
  );
}
