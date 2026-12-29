import { can } from "@ha-manager/auth";
import { requireActor } from "../../../../lib/session";
import { Monitoring } from "../monitoring";

export default async function ClusterSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ cluster?: string | string[] }>;
}) {
  const [actor, { cluster }] = await Promise.all([
    requireActor(),
    searchParams,
  ]);
  return (
    <Monitoring
      admin={actor.role === "admin"}
      alertsEditable={false}
      initialClusterId={typeof cluster === "string" ? cluster : ""}
      key={typeof cluster === "string" ? cluster : ""}
      section="maintenance"
      write={can(actor.role, "deployments:write")}
    />
  );
}
