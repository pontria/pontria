import { can } from "@ha-manager/auth";
import { requireActor } from "../../../lib/session";
import { AccessPoints } from "./access";

export default async function AccessPage() {
  const actor = await requireActor();
  return <AccessPoints editable={can(actor.role, "deployments:write")} />;
}
