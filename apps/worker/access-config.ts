import type {
  accessProxySettings,
  pgbouncerSettings,
} from "@ha-manager/contracts";
import { accessProxyImage, pgbouncerImage } from "@ha-manager/ssh-executor";
import type { z } from "zod";
import { accessAddress } from "../web/lib/access-shared";

type Backend = {
  address: string;
  identity: string;
  pgPort: number;
  patroniPort: number;
};

export function proxyFiles(input: {
  address: string;
  actionId: string;
  target: "read" | "write";
  settings: z.infer<typeof accessProxySettings>;
  backends: Backend[];
  clusterCa: string;
  frontendPem: string;
}) {
  const { address, actionId, settings, target, backends } = input;
  if (
    ![address, ...backends.map((node) => node.address)].every(accessAddress) ||
    backends.some((node) => !/^[a-z][a-z0-9_-]{0,62}$/.test(node.identity)) ||
    !/^[a-f0-9-]{36}$/i.test(actionId)
  )
    throw new Error("Invalid proxy identity");

  const primary = target === "write";
  const role = (name: string, usePrimary: boolean) => `backend ${name}
  mode tcp
${usePrimary ? `  tcp-request content reject unless { nbsrv(${name}) eq 1 }\n` : ""}  balance roundrobin
  option httpchk
  http-check connect ssl
  http-check send meth GET uri ${usePrimary ? "/primary" : `/replica?lag=${settings.maxLagBytes}`} ver HTTP/1.1 hdr Host localhost
  http-check expect status 200
  default-server inter 1s fall 1 rise 2 init-state fully-down on-marked-down shutdown-sessions
${backends.map((node, index) => `  server pg${index} ${node.address}:${node.pgPort} ssl alpn postgresql verify required ca-file /run/ha/current/pki/ca.crt verifyhost ${node.identity} check port ${node.patroniPort} check-ssl`).join("\n")}
`;
  const passthrough = primary
    ? `frontend pool_tls
  bind ${address}:${settings.poolPort}
  mode tcp
  tcp-request connection reject unless { nbsrv(destination_tls) eq 1 }
  default_backend destination_tls
backend destination_tls
  mode tcp
  tcp-request content reject unless { nbsrv(destination_tls) eq 1 }
  balance roundrobin
  option httpchk
  http-check connect ssl
  http-check send meth GET uri /primary ver HTTP/1.1 hdr Host localhost
  http-check expect status 200
  default-server inter 1s fall 1 rise 2 init-state fully-down on-marked-down shutdown-sessions
${backends.map((node, index) => `  server pg${index} ${node.address}:${node.pgPort} check port ${node.patroniPort} check-ssl verify required ca-file /run/ha/current/pki/ca.crt verifyhost ${node.identity}`).join("\n")}
`
    : "";

  const fallback = !primary && settings.fallbackPrimary;
  return {
    "compose.yml": `services:
  proxy:
    image: ${accessProxyImage}
    network_mode: host
    command: ["haproxy", "-W", "-db", "-f", "/run/ha/current/configs/haproxy.cfg"]
    restart: unless-stopped
    stop_signal: SIGUSR1
    stop_grace_period: 10s
    read_only: true
    user: "${"$"}{HA_ACCESS_UID:?}:${"$"}{HA_ACCESS_GID:?}"
    cap_drop: ["ALL"]
    security_opt: ["no-new-privileges:true"]
    volumes:
      - "${"$"}{HA_ACCESS_ROOT:?}:/run/ha:ro"
`,
    "configs/haproxy.cfg": `global
  maxconn 512
  ssl-default-bind-options ssl-min-ver TLSv1.2
  ssl-default-server-options ssl-min-ver TLSv1.2
  hard-stop-after 8s
defaults
  mode tcp
  option clitcpka
  option srvtcpka
  timeout connect 2s
  timeout check 2s
  timeout client 5m
  timeout server 5m
frontend clients
  bind ${address}:${settings.port} ssl crt /run/ha/current/pki/frontend.pem alpn postgresql
${primary ? "  tcp-request connection reject unless { nbsrv(destination) eq 1 }\n" : ""}${fallback ? "  use_backend primary if { nbsrv(destination) lt 1 }\n" : ""}  default_backend destination
frontend health
  bind ${address}:${settings.healthPort}
  mode http
  timeout http-request 2s
  acl ready_path path /ready /ready-${actionId}
  http-request return status 200 if ready_path { nbsrv(destination) ${primary ? "eq 1" : "gt 0"} }
${fallback ? "  http-request return status 200 if ready_path { nbsrv(primary) eq 1 }\n" : ""}  http-request return status 503
${role("destination", primary)}${fallback ? role("primary", true) : ""}${settings.poolPort ? passthrough : ""}`,
    "pki/ca.crt": input.clusterCa,
    "pki/frontend.pem": input.frontendPem,
  };
}

type PoolCredentials = {
  name: string;
  ownerRole: string;
  password: string;
  scram?: string | undefined;
};

function quotedPgBouncer(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function pgpassField(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll(":", "\\:");
}

export function poolFiles(input: {
  address: string;
  actionId: string;
  settings: z.infer<typeof pgbouncerSettings>;
  databases: PoolCredentials[];
  health: {
    database: string;
    role: string;
    password: string;
    scram?: string | undefined;
  };
  upstream: { host: string; port: number };
  clusterCa: string;
  frontendCa: string;
  frontendCert: string;
  frontendKey: string;
}) {
  const { address, actionId, settings, upstream } = input;
  if (
    !accessAddress(address) ||
    !accessAddress(upstream.host) ||
    !/^[a-f0-9-]{36}$/i.test(actionId) ||
    !Number.isInteger(upstream.port) ||
    upstream.port < 1 ||
    upstream.port > 65535
  )
    throw new Error("Invalid pool identity");
  const rolePattern = /^[a-z_][a-z0-9_]{0,62}$/;
  const healthRole = input.health.role;
  const healthDatabase = input.health.database;
  if (
    !rolePattern.test(healthRole) ||
    !rolePattern.test(healthDatabase) ||
    input.databases.some(
      (database) =>
        !rolePattern.test(database.name) ||
        !rolePattern.test(database.ownerRole),
    )
  )
    throw new Error("Invalid pool credentials");
  const mappings = [...input.databases, { name: healthDatabase }].map(
    (database) =>
      `${database.name} = host=${upstream.host} port=${upstream.port} dbname=${database.name}`,
  );
  const users = [
    ...input.databases.map((database) => ({
      role: database.ownerRole,
      secret: database.scram ?? database.password,
    })),
    { role: healthRole, secret: input.health.scram ?? input.health.password },
  ];
  const userlist = `${users
    .map(
      (user) => `${quotedPgBouncer(user.role)} ${quotedPgBouncer(user.secret)}`,
    )
    .join("\n")}\n`;
  const pgpassEntry = (database: string) =>
    `${pgpassField(address)}:${settings.port}:${pgpassField(database)}:${pgpassField(healthRole)}:${pgpassField(input.health.password)}`;
  const pgpass = `${pgpassEntry(healthDatabase)}\n${pgpassEntry("pgbouncer")}\n`;
  const script = `#!/bin/sh
check() {
  PGPASSFILE=/run/ha/current/configs/pgpass \\
  PGSSLMODE=verify-full \\
  PGSSLROOTCERT=/run/ha/current/pki/frontend-ca.crt \\
  psql "host=${address} port=${settings.port} dbname=${healthDatabase} user=${healthRole}" -X -At -q -v ON_ERROR_STOP=1 -c "SELECT 1" >/dev/null 2>&1 &&
  PGPASSFILE=/run/ha/current/configs/pgpass \\
  PGSSLMODE=verify-full \\
  PGSSLROOTCERT=/run/ha/current/pki/frontend-ca.crt \\
  psql "host=${address} port=${settings.port} dbname=pgbouncer user=${healthRole}" -X -At -q -v ON_ERROR_STOP=1 -c "SHOW POOLS;" -c "SHOW STATS;" >/dev/null 2>&1
}
while :; do
  if check; then
    body=ok; code=200
  else
    body=unavailable; code=503
  fi
  {
    printf 'HTTP/1.1 %s Ready\\r\\nContent-Type: text/plain\\r\\nContent-Length: %s\\r\\nConnection: close\\r\\n\\r\\n%s' "$code" "\${#body}" "$body"
  } | nc -l -s ${address} -p ${settings.healthPort} -w 2 >/dev/null 2>&1 || true
done
`;
  return {
    "compose.yml": `services:
  pool:
    image: ${pgbouncerImage}
    pull_policy: never
    network_mode: host
    entrypoint: ["/usr/bin/pgbouncer"]
    command: ["/run/ha/current/configs/pgbouncer.ini"]
    restart: unless-stopped
    stop_grace_period: 10s
    read_only: true
    user: "${"$"}{HA_ACCESS_UID:?}:${"$"}{HA_ACCESS_GID:?}"
    cap_drop: ["ALL"]
    security_opt: ["no-new-privileges:true"]
    volumes:
      - "${"$"}{HA_ACCESS_ROOT:?}:/run/ha:ro"
    tmpfs:
      - /tmp
  health:
    image: ${pgbouncerImage}
    pull_policy: never
    network_mode: host
    entrypoint: ["/bin/sh", "/run/ha/current/health/health.sh"]
    restart: unless-stopped
    stop_grace_period: 2s
    read_only: true
    user: "${"$"}{HA_ACCESS_UID:?}:${"$"}{HA_ACCESS_GID:?}"
    cap_drop: ["ALL"]
    security_opt: ["no-new-privileges:true"]
    volumes:
      - "${"$"}{HA_ACCESS_ROOT:?}:/run/ha:ro"
    tmpfs:
      - /tmp
`,
    "configs/pgbouncer.ini": `[databases]
${mappings.join("\n")}

[pgbouncer]
listen_addr = ${address}
listen_port = ${settings.port}
unix_socket_dir =
pool_mode = ${settings.poolMode}
max_client_conn = ${settings.maxClientConn}
default_pool_size = ${settings.defaultPoolSize}
reserve_pool_size = ${settings.reservePoolSize}
reserve_pool_timeout = 5
max_prepared_statements = ${settings.maxPreparedStatements}
server_connect_timeout = ${settings.serverConnectTimeout}
query_timeout = ${settings.queryTimeout}
query_wait_timeout = ${settings.queryWaitTimeout}
client_idle_timeout = ${settings.clientIdleTimeout}
idle_transaction_timeout = ${settings.idleTransactionTimeout}
server_login_retry = 1
server_lifetime = 300
server_idle_timeout = 15
server_reset_query = DISCARD ALL
ignore_startup_parameters = extra_float_digits
auth_type = scram-sha-256
auth_file = /run/ha/current/configs/userlist.txt
stats_users = ${healthRole}
client_tls_sslmode = require
client_tls_key_file = /run/ha/current/pki/frontend.key
client_tls_cert_file = /run/ha/current/pki/frontend.crt
client_tls_protocols = secure
server_tls_sslmode = verify-ca
server_tls_ca_file = /run/ha/current/pki/ca.crt
server_tls_protocols = secure
log_connections = 0
log_disconnections = 0
log_stats = 0
`,
    "configs/userlist.txt": userlist,
    "configs/pgpass": pgpass,
    "health/health.sh": script,
    "pki/ca.crt": input.clusterCa,
    "pki/frontend-ca.crt": input.frontendCa,
    "pki/frontend.crt": input.frontendCert,
    "pki/frontend.key": input.frontendKey,
  };
}
