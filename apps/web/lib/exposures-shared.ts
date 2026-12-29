import net from "node:net";
import type { exposureGuide, exposureView } from "@ha-manager/contracts";
import type { z } from "zod";

type Guide = z.infer<typeof exposureGuide>;
type Backend = Guide["backends"][number];
type Exposure = z.infer<typeof exposureView>;

export function exposureWarnings(exposure: Exposure): string[] {
  const warnings: string[] = [];
  if (exposure.backends.length < 2)
    warnings.push(
      "Fewer than two proxies: a single proxy does not cover a failure.",
    );
  if (
    exposure.backends.length > 1 &&
    new Set(exposure.backends.map((entry) => entry.failureDomain)).size <
      exposure.backends.length
  )
    warnings.push("Proxies share a failure domain.");
  if (exposure.kind === "dns_lb")
    warnings.push(
      "Cloudflare LB: configure the load balancer, proxies, and health checks in Cloudflare. Connection pools may delay failover.",
    );
  if (exposure.kind === "vip")
    warnings.push(
      "Floating IP: the network must allow address movement (L2/ARP/NDP) or the provider API. The exposure remains unverified until a client connects successfully.",
    );
  if (exposure.tlsMode === "passthrough" && exposure.clusterEngine === "pg")
    warnings.push(
      "TLS passed through to the proxy: the certificate presented is the proxy's. The client must trust the access point authority.",
    );
  return warnings;
}

export function buildExposureGuide(input: {
  exposure: Exposure;
  backends: Backend[];
  hostname: string | null;
  port: number | null;
  notes?: string | null;
}): Guide {
  const { exposure, backends } = input;
  const hostname = input.hostname ?? "<vip>";
  const port = input.port ?? 0;
  const endpoint = `${hostname}:${port}`;
  const health = {
    path: "/ready",
    intervalSeconds: 10,
  };
  const backendLines = backends.flatMap((backend) => [
    `server ${backend.serverName} ${backend.host}:${backend.port} check port ${backend.healthPort ?? backend.port} check-ssl?`,
    `# health: http://${backend.host}:${backend.healthPort ?? backend.port}/ready`,
  ]);
  const firewall = [
    `Allow approved client ranges to reach ${hostname}:${port} only.`,
    ...backends.map(
      (backend) =>
        `Allow the load balancer to reach ${backend.host}:${backend.port} et ${backend.host}:${backend.healthPort ?? backend.port}/ready.`,
    ),
    "Do not publish PostgreSQL/Redis data ports or Control Plane internal ports.",
    "Docker can bypass UFW/iptables: check effective nftables/DOCKER-USER rules and test from an external client.",
  ];
  const warnings = exposureWarnings(exposure);
  if (exposure.kind === "dns_lb")
    warnings.push(
      "Cloudflare LB: Pontria registers the hostname. Configure origins and health checks in Cloudflare.",
    );
  if (exposure.kind === "vip")
    warnings.push(
      "Floating IP: Pontria does not move the address. Validate L2/ARP support or the provider API before use.",
    );
  const tlsInstructions =
    exposure.tlsMode === "terminate"
      ? [
          "The load balancer terminates TLS: install a certificate whose name matches the address used by applications, and present the trusted authority to clients.",
          "For proxies, encrypt the second link or place them on a dedicated private network.",
        ]
      : [
          "For databases, pass TLS through to the proxy. Do not terminate it on the load balancer.",
          "Keep the access point authority and verify the name presented by the proxy.",
        ];
  const snippets = [
    {
      label:
        exposure.kind === "dns_lb"
          ? "Proxies to register in the Cloudflare LB"
          : "Proxies to register in the load balancer",
      text: backendLines.join("\n"),
    },
    {
      label: "Load balancer health check",
      text: `GET http://${backends[0]?.host ?? "<proxy>"}:${backends[0]?.healthPort ?? 18080}${health.path} every ${health.intervalSeconds}s. An HTTP 200 response is expected, otherwise the proxy is removed.`,
    },
    {
      label: "Client verification",
      text:
        exposure.clusterEngine === "redis"
          ? `redis-cli --tls --cacert <ca.pem> -h ${hostname} -p ${port} --user <role> --askpass`
          : `psql "host=${hostname} port=${port} dbname=<base> user=<role> sslmode=verify-full sslrootcert=<ca.pem>"`,
    },
  ];
  const checklist = [
    "Point the load balancer, Cloudflare LB, or floating IP to the listed proxies, never to the data servers.",
    `On the load balancer, check HTTP health of the proxies (${health.path}, HTTP 200 expected every ${health.intervalSeconds}s).`,
    ...(exposure.kind === "dns_lb"
      ? [
          "Create the Cloudflare LB with this hostname, register the listed proxies, then enable health checks.",
        ]
      : []),
    ...(exposure.kind === "vip"
      ? [
          "Confirm L2/ARP support or the provider API. Keep the status unverified until the client test succeeds.",
        ]
      : []),
    "Test the connection from an approved client, then verify the exposure in Pontria.",
    "During proxy replacement: register the new proxies, verify their health, remove the old ones, then confirm removal in Pontria.",
  ];
  const kindLabel =
    exposure.kind === "tcp_lb"
      ? "Existing TCP load balancer"
      : exposure.kind === "dns_lb"
        ? "Cloudflare LB"
        : exposure.kind === "vip"
          ? "Floating IP"
          : exposure.kind;
  return {
    exposureId: exposure.id,
    kind: exposure.kind,
    title: `${exposure.accessPointName} · ${kindLabel}`,
    endpoint,
    backends,
    tls: {
      mode: exposure.tlsMode ?? "passthrough",
      instructions: tlsInstructions,
    },
    firewall,
    health,
    checklist,
    warnings: [...new Set(warnings)],
    snippets,
  };
}

export function probeTcp(input: {
  host: string;
  port: number;
  timeoutMs?: number;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: input.host, port: input.port });
    const timer = setTimeout(() => socket.destroy(), input.timeoutMs ?? 3000);
    socket.once("connect", () => {
      clearTimeout(timer);
      socket.end();
      resolve(true);
    });
    socket.once("error", () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(false);
    });
  });
}
