import { can } from "@ha-manager/auth";
import { requireActor } from "../../../lib/session";
import { Monitoring } from "./monitoring";

export default async function MonitoringPage() {
  const actor = await requireActor();
  return (
    <Monitoring
      alertsEditable={can(actor.role, "operations:write")}
      write={false}
    />
  );
}
