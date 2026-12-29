import { Monitoring } from "../monitoring";

export default function MetricsPage() {
  return <Monitoring alertsEditable={false} section="metrics" write={false} />;
}
