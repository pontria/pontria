import { can } from "@ha-manager/auth";
import { requireActor } from "../../../../lib/session";
import { Networks } from "../networks";

export default async function DetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [actor, { id }] = await Promise.all([requireActor(), params]);
  return (
    <Networks editable={can(actor.role, "networks:write")} resourceId={id} />
  );
}
