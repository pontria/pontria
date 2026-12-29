"""Verify PgBouncer PgBouncer pools and access chains on an isolated Docker lab."""

import json
import os
import pathlib
import runpy
import subprocess
import time
import urllib.parse
import uuid

os.environ.setdefault("HA_POSTGRES_IMAGE", os.getenv("HA_PGBOUNCER_IMAGE", "ha-manager:dev-pgbouncer"))
lab = runpy.run_path(str(pathlib.Path(__file__).with_name("postgres-docker.py")))
eventually = lab["eventually"]
HAPROXY = "haproxy@sha256:b0277d2d1dd31051fc74fe5f81b3ed1c9df10046b43a5ec3cf7eb3ce1e7a7d62"
HAPROXY_LOCAL = "haproxy:3.2-alpine"
PGBOUNCER = "docker.io/edoburu/pgbouncer@sha256:001ba8507c02529935f25116d7ca678b95a1112c7b1d8b682f6d986b8c76f28c"
HAPROXY_TAG = "haproxy:lab-pgbouncer"
PGBOUNCER_TAG = "pgbouncer:lab"


def access_test(call, plan, apply_plan, wait_operation, ready, diagnostic, inner, docker,
                psql, panel, origin, credentials, directory, hosts, aliases, servers,
                cluster_id, secrets_data, primary_member):
    server_ids = [server["id"] for server in servers]
    project = f"ha-pg-{cluster_id.replace('-', '')[:12]}"

    def get(point_id):
        return call(f"/access-points/{point_id}")

    def add_host(alias, zone):
        front = next(iter(json.loads(
            docker("inspect", hosts[3], "--format", "{{json .NetworkSettings.Networks}}").stdout
        )))
        network_cidr = docker(
            "network", "inspect", front, "--format", "{{(index .IPAM.Config 0).Subnet}}"
        ).stdout.strip()
        image = docker("inspect", hosts[3], "--format", "{{.Config.Image}}").stdout.strip()
        name = f"{alias}-{uuid.uuid4().hex[:8]}"
        docker("run", "-d", "--name", name, "--privileged", "--network", front,
               "--network-alias", alias, "-e", "LAB_SSH_PORT=22", image)
        eventually(
            lambda: inner(name, "version", "--format", "{{.Server.Version}}").stdout.strip(),
            "Docker in extra PgBouncer host", timeout=50,
        )
        eventually(
            lambda: docker("exec", name, "test", "-f", "/run/sshd/orchestration_host.pub").returncode == 0,
            "SSH host key in extra PgBouncer host", timeout=20,
        )
        server = call("/servers", {
            "name": alias, "address": alias, "port": 22, "username": "labssh", "route": "direct",
            "cidr": network_cidr, "failureDomain": zone, "bastionId": None,
        }, expected=201)
        docker("exec", "-i", name, "/bin/sh", "-c",
               "cat > /home/labssh/.ssh/authorized_keys",
               stdin=f"{server['connection']['publicKey']}\n")
        key = " ".join(docker("exec", name, "cat", "/run/sshd/orchestration_host.pub").stdout.split()[:2])
        fingerprint = docker("exec", name, "ssh-keygen", "-lf", "/run/sshd/orchestration_host.pub").stdout.split()[1]
        call(f"/servers/{server['id']}/verify-host-key", {"hostKey": key, "fingerprint": fingerprint})
        diagnostic(server["id"])
        hosts.append(name)
        aliases.append(alias)
        servers.append(server)
        server_ids.append(server["id"])
        return server

    def full_secrets():
        script = (
            "import { database, resolveSecret } from '@ha-manager/db';"
            "const db = await database();"
            "const c = await db.cluster.findUnique({ where: { id: process.argv[1] } });"
            "const creds = JSON.parse((await resolveSecret(c.workspaceId, c.credentialsSecretId)).toString('utf8'));"
            "const pki = JSON.parse((await resolveSecret(c.workspaceId, c.pkiSecretId)).toString('utf8'));"
            "console.log(JSON.stringify({ creds, pki }));"
        )
        output = docker(
            "exec", panel, "node", "--input-type=module", "--import", "tsx", "-e", script, cluster_id
        ).stdout
        return json.loads(output.strip().splitlines()[-1])

    def ca_dir_for(point, name):
        directory_path = pathlib.Path(directory) / f"ca-{name}"
        directory_path.mkdir(exist_ok=True)
        certificate = call(f"/access-points/{point['id']}/ca", raw=True)
        assert "PRIVATE KEY" not in certificate
        directory_path.joinpath("ca.crt").write_text(certificate)
        return directory_path

    def psql_client(alias, role, password, dbname, sql, port, ca_path, expected=0,
                    sslmode="verify-full", direct=False):
        result = docker(
            "run", "--rm", "--network", next(iter(json.loads(
                docker("inspect", hosts[0], "--format", "{{json .NetworkSettings.Networks}}").stdout
            ))),
            "-v", f"{ca_path}:/ca:ro",
            "-e", "PGPASSWORD",
            "-e", f"PGSSLMODE={sslmode}",
            "-e", "PGCONNECT_TIMEOUT=3",
            "-e", "PGCHANNELBINDING=disable",
            *(["-e", "PGSSLNEGOTIATION=direct"] if direct else []),
            *([] if sslmode == "disable" else ["-e", "PGSSLROOTCERT=/ca/ca.crt"]),
            "--entrypoint", "/usr/lib/postgresql/18/bin/psql",
            "ha-manager:lab-patroni",
            "-h", alias, "-p", str(port), "-U", role, "-d", dbname,
            "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql,
            check=False,
            env={**os.environ, "PGPASSWORD": password},
        )
        if expected == 0:
            assert result.returncode == 0, (alias, result.stderr, result.stdout, sql)
        else:
            assert result.returncode != 0, (alias, result.stdout, result.stderr, sql)
        return result.stdout.strip()

    def http_status(alias, port, path="/ready"):
        output = docker(
            "exec", panel, "node", "-e",
            f"fetch('http://{alias}:{port}{path}').then(r=>console.log(r.status)).catch(()=>console.log(503))",
        ).stdout.strip()
        return int(output.splitlines()[-1])

    def write_panel_file(path, content, mode="600"):
        directory_path = path.rsplit("/", 1)[0]
        docker("exec", "-i", panel, "/bin/sh", "-c",
               f"mkdir -p {directory_path} && umask 077 && cat > {path}",
               stdin=content)
        docker("exec", panel, "chmod", mode, path)

    def prisma_pg_test(mode):
        base = "/opt/ha-manager/packages/db/.pgbouncer-prisma"
        write_panel_file(f"{base}/schema.prisma", """generator client {
  provider = "prisma-client"
  output   = "client"
}
datasource db {
  provider = "postgresql"
}
model PgLedger {
  id      Int    @id
  payload String
  @@map("pgbouncer_prisma_ledger")
}
""")
        write_panel_file(f"{base}/prisma.config.ts", """import { defineConfig } from "prisma/config";
export default defineConfig({
  schema: "schema.prisma",
  datasource: { url: "postgresql://fixture:fixture@localhost:5432/fixture" },
});
""")
        jobs_url = (
            f"postgresql://{urllib.parse.quote(jobs_cred['ownerRole'])}:"
            f"{urllib.parse.quote(jobs_cred['password'])}@node-one:6432/lab_jobs"
        )
        finance_url = (
            f"postgresql://{urllib.parse.quote(finance_cred['ownerRole'])}:"
            f"{urllib.parse.quote(finance_cred['password'])}@node-one:6432/lab_finance"
        )
        write_panel_file(f"{base}/config.json",
                         json.dumps({"jobsUrl": jobs_url, "financeUrl": finance_url}))
        write_panel_file(f"{base}/pool-ca.crt", pathlib.Path(pool_ca, "ca.crt").read_text())
        write_panel_file(f"{base}/run.ts", """import { readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient } from "./client/client.ts";

const config = JSON.parse(readFileSync("./config.json", "utf8"));
const ca = readFileSync("./pool-ca.crt", "utf8");
const mode = process.argv[2] ?? "transaction";
const sslFor = () => ({ ca, rejectUnauthorized: true, servername: "node-one" });

if (mode === "transaction") {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: config.jobsUrl, ssl: sslFor() }),
  });
  try {
    await prisma.pgLedger.upsert({
      where: { id: 10 },
      create: { id: 10, payload: "prisma" },
      update: { payload: "prisma" },
    });
    const reads = await Promise.all(
      Array.from({ length: 12 }, () =>
        prisma.pgLedger.findMany({ orderBy: { id: "asc" } }),
      ),
    );
    if (!reads.every((rows) => rows.some((row) => row.id === 10 && row.payload === "prisma")))
      throw new Error("Prisma pooled read mismatch");
    console.log("PRISMA_TRANSACTION_OK", reads[0].length);
  } finally {
    await prisma.$disconnect();
  }
  const jobs = new pg.Pool({ connectionString: config.jobsUrl, ssl: sslFor(), max: 4 });
  const finance = new pg.Pool({ connectionString: config.financeUrl, ssl: sslFor(), max: 4 });
  try {
    await Promise.all(
      Array.from({ length: 20 }, (_, index) => {
        const expected = index % 2 === 0 ? "lab_jobs" : "lab_finance";
        const pool = index % 2 === 0 ? jobs : finance;
        return (async () => {
          const result = await pool.query({
            name: "pgbouncer_named_prepared",
            text: "SELECT $1::int AS n, current_database() AS db",
            values: [index],
          });
          if (Number(result.rows[0].n) !== index || result.rows[0].db !== expected)
            throw new Error(`pg prepared mismatch ${expected}`);
        })();
      }),
    );
    console.log("PG_TRANSACTION_PREPARED_OK");
  } finally {
    await jobs.end();
    await finance.end();
  }
} else {
  const client = new pg.Client({ connectionString: config.jobsUrl, ssl: sslFor() });
  await client.connect();
  try {
    await client.query("CREATE TEMP TABLE pgbouncer_session_temp(x int)");
    await client.query("INSERT INTO pgbouncer_session_temp VALUES (42)");
    const temp = await client.query("SELECT x FROM pgbouncer_session_temp");
    if (Number(temp.rows[0].x) !== 42) throw new Error("Session temp table mismatch");
    await client.query("SET application_name = 'pgbouncer_session'");
    const app = await client.query("SELECT current_setting('application_name') AS app");
    if (app.rows[0].app !== "pgbouncer_session") throw new Error("Session state mismatch");
    console.log("PG_SESSION_OK");
  } finally {
    await client.end();
  }
}
""")
        generated = docker(
            "exec", "-w", base, panel, "/opt/ha-manager/packages/db/node_modules/.bin/prisma",
            "generate", "--schema", "schema.prisma",
            check=False,
        )
        assert generated.returncode == 0, (generated.stdout, generated.stderr)
        result = docker(
            "exec", "-w", base, panel, "/opt/ha-manager/node_modules/.bin/tsx", "run.ts", mode,
            check=False,
        )
        assert result.returncode == 0, (result.stdout, result.stderr)
        if mode == "transaction":
            assert "PRISMA_TRANSACTION_OK" in result.stdout and "PG_TRANSACTION_PREPARED_OK" in result.stdout, result.stdout
        else:
            assert "PG_SESSION_OK" in result.stdout, result.stdout
        return result.stdout.strip()

    def fingerprint():
        rows = []
        for host in hosts[:3]:
            for kind in ("patroni", "etcd"):
                rows.append(inner(
                    host, "inspect", "--format", "{{.Id}} {{json .Mounts}} {{.RestartCount}}",
                    f"{project}-{kind}",
                ).stdout.strip())
            for name in ("pki/ca.crt", "configs/patroni.yml", "compose.yml"):
                rows.append(docker(
                    "exec", host, "sha256sum",
                    f"/home/labssh/.ha-manager/clusters/{cluster_id}/final/{name}",
                ).stdout.strip())
        return rows

    def change(point, placement, settings=None, blocked=False, expected=("succeeded",)):
        current = get(point["id"])
        for index in placement:
            diagnostic(server_ids[index])
        desired = {"placement": [server_ids[index] for index in placement]}
        if settings:
            desired["settings"] = settings
        prepared = plan({
            "kind": "access.scale", "resourceId": point["id"],
            "baseGeneration": current["generation"], "desired": desired,
        })
        if blocked:
            return prepared
        assert not prepared["blockingChecks"], prepared
        key = str(uuid.uuid4())
        job = apply_plan(prepared, key=key)["operationId"]
        assert apply_plan(prepared, key=key)["operationId"] == job
        try:
            return wait_operation(job, expected)
        except AssertionError:
            project_name = f"ha-ap-{point['id'].replace('-', '')}"
            for host in hosts:
                status = inner(host, "ps", "-a", "--filter",
                               f"label=com.docker.compose.project={project_name}", check=False)
                print("POOL PS", host, status.stdout.strip(), flush=True)
                for service in ("pool", "health", "proxy"):
                    cid = inner(host, "ps", "-aq", "--filter",
                                f"label=com.docker.compose.project={project_name}",
                                "--filter", f"label=com.docker.compose.service={service}",
                                check=False).stdout.strip()
                    if cid:
                        logs = inner(host, "logs", "--tail", "30", cid, check=False)
                        print(f"LOGS {host} {service}", logs.stdout, logs.stderr, flush=True)
            raise

    def pool_container(point, index, running=True):
        project_name = f"ha-ap-{point['id'].replace('-', '')}"
        return inner(
            hosts[index], "ps", "-q" if running else "-aq",
            "--filter", f"label=com.docker.compose.project={project_name}",
            "--filter", "label=com.docker.compose.service=pool",
        ).stdout.strip()

    def load_image(host, ref, tag):
        tar = docker("save", ref, binary=True).stdout
        output = docker(
            "exec", "-i", host, "docker", "--host", "unix:///var/run/docker.sock", "load",
            stdin=tar, binary=True,
        )
        text = output.stdout
        if isinstance(text, bytes):
            text = text.decode()
        loaded = None
        for line in text.splitlines():
            if "Loaded image ID:" in line:
                loaded = line.split("Loaded image ID:", 1)[1].strip()
        if loaded and loaded.startswith("sha256:"):
            inner(host, "tag", loaded, tag)
        else:
            outer_id = docker("image", "inspect", ref, "--format", "{{.Id}}").stdout.strip()
            inner(host, "tag", outer_id, tag)

    for host in (hosts[0], hosts[1], hosts[2], hosts[3]):
        load_image(host, HAPROXY_LOCAL, HAPROXY_TAG)

    database_rows = call(f"/clusters/{cluster_id}/databases")["items"]
    assert {row["name"] for row in database_rows} == {"lab_jobs", "lab_finance"}
    assert all(row["status"] == "ready" and row["secretRef"] for row in database_rows)
    assert "password" not in json.dumps(database_rows).lower()
    full = full_secrets()
    creds = full["creds"]
    assert len(creds["databases"]) == 2 and creds["health"]["database"] == "ha_health"
    jobs_cred = next(db for db in creds["databases"] if db["name"] == "lab_jobs")
    finance_cred = next(db for db in creds["databases"] if db["name"] == "lab_finance")
    health = creds["health"]
    cluster_ca_dir = pathlib.Path(directory) / "ca-cluster"
    cluster_ca_dir.mkdir(exist_ok=True)
    cluster_ca_dir.joinpath("ca.crt").write_text(full["pki"]["caCert"])
    before = fingerprint()

    # External role-aware HA endpoint: HAProxy passthrough with Patroni primary checks.
    external_config = """global
  maxconn 256
defaults
  mode tcp
  timeout connect 2s
  timeout client 5m
  timeout server 5m
frontend pg
  bind 0.0.0.0:25432
  mode tcp
  tcp-request connection reject unless { nbsrv(destination) eq 1 }
  default_backend destination
backend destination
  mode tcp
  balance roundrobin
  option httpchk
  http-check connect ssl
  http-check send meth GET uri /primary ver HTTP/1.1 hdr Host localhost
  http-check expect status 200
  default-server inter 1s fall 1 rise 2 init-state fully-down on-marked-down shutdown-sessions
""" + "\n".join(
        f"  server pg{i} {aliases[i]}:5432 check port 8008 check-ssl verify required ca-file /usr/local/etc/haproxy/ca.crt verifyhost pg-{i + 1}" for i in range(3)
    ) + "\n"
    docker("exec", "-i", hosts[3], "/bin/sh", "-c",
           "mkdir -p /tmp/pgbouncer-external && cat > /tmp/pgbouncer-external/haproxy.cfg",
           stdin=external_config)
    docker("exec", "-i", hosts[3], "/bin/sh", "-c",
           "cat > /tmp/pgbouncer-external/ca.crt", stdin=full["pki"]["caCert"])
    inner(hosts[3], "run", "-d", "--name", "pgbouncer-external-haproxy", "--network", "host",
          "-v", "/tmp/pgbouncer-external:/usr/local/etc/haproxy:ro", HAPROXY_TAG)
    time.sleep(4)
    eventually(
        lambda: psql_client("node-proxy", jobs_cred["ownerRole"], jobs_cred["password"],
                            "lab_jobs", "SELECT pg_is_in_recovery()", 25432,
                            cluster_ca_dir, sslmode="verify-ca") == "f",
        "external role-aware HAProxy reaches primary", timeout=30,
    )
    print("External role-aware TCP HAProxy endpoint reaches the PostgreSQL primary PASS", flush=True)

    # Chain draft creation, linked resources, pending placements and pool-only refusal.
    reject_static = call("/access-points", {
        "clusterId": cluster_id, "name": "pg-pool-static", "kind": "pgbouncer", "target": "write",
        "upstream": {"kind": "external", "host": "node-one", "port": 5432, "roleAware": True},
        "settings": {
            "port": 6433, "healthPort": 18084, "poolMode": "transaction", "maxClientConn": 20,
            "defaultPoolSize": 2, "reservePoolSize": 0, "maxPreparedStatements": 200,
            "serverConnectTimeout": 5, "queryTimeout": 0, "queryWaitTimeout": 120,
            "clientIdleTimeout": 0, "idleTransactionTimeout": 0,
        },
    }, expected=422)
    assert reject_static["code"] == "E_PREFLIGHT_INVALID", reject_static
    pool_settings = {
        "port": 6432, "healthPort": 18083, "poolMode": "transaction", "maxClientConn": 60,
        "defaultPoolSize": 2, "reservePoolSize": 0, "maxPreparedStatements": 200,
        "serverConnectTimeout": 5, "queryTimeout": 0, "queryWaitTimeout": 120,
        "clientIdleTimeout": 0, "idleTransactionTimeout": 0,
    }
    chain = call("/access-points/chains", {
        "clusterId": cluster_id, "name": "pg-app",
        "haproxyPlacement": [server_ids[0], server_ids[1], server_ids[2]],
        "poolPlacement": [server_ids[0]],
        "haproxySettings": {
            "port": 15432, "healthPort": 18080, "poolPort": 15435,
            "maxLagBytes": 0, "fallbackPrimary": False,
        },
        "poolSettings": pool_settings,
    }, expected=201)
    writer, pool = chain["upstream"], chain["pool"]
    assert writer["spec"]["kind"] == "haproxy" and pool["spec"]["kind"] == "pgbouncer"
    assert pool["upstream"]["id"] == writer["id"]
    assert set(writer["placement"]) == {server_ids[0], server_ids[1], server_ids[2]}
    assert pool["placement"] == [server_ids[0]]
    pool_missing = plan({
        "kind": "access.scale", "resourceId": pool["id"],
        "baseGeneration": pool["generation"],
        "desired": {"placement": [server_ids[0]]},
    })
    assert "E_PREFLIGHT_INVALID" in pool_missing["blockingChecks"], pool_missing
    assert any("HAProxy" in detail["message"] for detail in pool_missing["blockingDetails"]), pool_missing
    print("PgBouncer rejects a static cluster member and a pool-only chain before HAProxy exists PASS", flush=True)

    change(writer, [0, 1, 2])
    active_writer = get(writer["id"])
    assert active_writer["lifecycle"] == "ready" and len(active_writer["endpoints"]) == 3
    writer_ca = ca_dir_for(active_writer, "writer")
    direct_primary = psql_client(
        "node-one", jobs_cred["ownerRole"], jobs_cred["password"], "lab_jobs",
        "SELECT pg_is_in_recovery()", 15432, writer_ca, direct=True,
    )
    assert direct_primary == "f", direct_primary
    for cred in (jobs_cred, finance_cred):
        psql_client(
            "node-one", cred["ownerRole"], cred["password"], cred["name"],
            "CREATE TABLE IF NOT EXISTS ledger (id bigint PRIMARY KEY, payload text NOT NULL);"
            "INSERT INTO ledger(id, payload) VALUES (1, 'ready') ON CONFLICT (id) DO NOTHING;",
            15432, writer_ca, direct=True,
        )
    assert psql_client(
        "node-one", finance_cred["ownerRole"], finance_cred["password"], "lab_jobs",
        "SELECT 1", 15432, writer_ca, expected=1, direct=True,
    ) == ""

    # Pool deployment and scaling 1 -> 2 -> 3 -> 1 without touching data members.
    for host in (hosts[0], hosts[1], hosts[2]):
        load_image(host, PGBOUNCER, PGBOUNCER_TAG)
    change(pool, [0])
    active_pool = get(pool["id"])
    assert active_pool["lifecycle"] == "ready" and len(active_pool["endpoints"]) == 1
    pool_ca = ca_dir_for(active_pool, "pool")
    eventually(lambda: http_status("node-one", 18083) == 200, "PgBouncer health ready", timeout=30)
    first_pool = pool_container(active_pool, 0)
    assert first_pool

    def pool_sql(alias, cred, dbname, sql, expected=0, sslmode="verify-full", port=6432, ca=None, password=None):
        return psql_client(
            alias, cred["ownerRole"], password if password is not None else cred["password"],
            dbname, sql, port, ca or pool_ca, expected=expected, sslmode=sslmode,
        )

    assert pool_sql("node-one", jobs_cred, "lab_jobs",
                    "SELECT current_database(), current_user, ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()") == "lab_jobs|lab_jobs_owner|t"
    assert pool_sql("node-one", jobs_cred, "lab_jobs", "SELECT 1", expected=1,
                    password="wrong-password") == ""
    assert pool_sql("node-one", jobs_cred, "lab_jobs", "SELECT 1", expected=1, sslmode="disable") == ""
    assert pool_sql("node-one", finance_cred, "lab_jobs", "SELECT 1", expected=1) == ""
    print("PgBouncer pooled TLS/SCRAM path and database/role isolation PASS", flush=True)

    # Metrics authorization and absence of clear credentials in Pgbouncer config.
    pools_show = pool_sql("node-one", {"ownerRole": health["role"], "password": health["password"]},
                          "pgbouncer", "SHOW POOLS;")
    assert "lab_jobs" in pools_show, pools_show
    stats_show = pool_sql("node-one", {"ownerRole": health["role"], "password": health["password"]},
                          "pgbouncer", "SHOW STATS;")
    assert "lab_jobs" in stats_show and "pgbouncer" in stats_show, stats_show
    assert pool_sql("node-one", jobs_cred, "pgbouncer", "SHOW POOLS;", expected=1) == ""
    artifact_root = f"/home/labssh/.ha-manager/access/{active_pool['id']}/current"
    userlist = docker("exec", hosts[0], "cat", f"{artifact_root}/configs/userlist.txt").stdout
    ini = docker("exec", hosts[0], "cat", f"{artifact_root}/configs/pgbouncer.ini").stdout
    assert "SCRAM-SHA-256$" in userlist
    assert jobs_cred["password"] not in userlist and finance_cred["password"] not in userlist
    assert jobs_cred["password"] not in ini and "auth_type = scram-sha-256" in ini
    assert "server_tls_sslmode = verify-ca" in ini and "client_tls_sslmode = require" in ini
    print("Authorized SHOW POOLS/STATS, denied app role and SCRAM auth_file without clear passwords PASS", flush=True)
    psql_client(
        "node-one", jobs_cred["ownerRole"], jobs_cred["password"], "lab_jobs",
        "CREATE TABLE IF NOT EXISTS pgbouncer_prisma_ledger (id int PRIMARY KEY, payload text NOT NULL);"
        "INSERT INTO pgbouncer_prisma_ledger(id, payload) VALUES (1, 'ready') ON CONFLICT (id) DO NOTHING;",
        15432, writer_ca, direct=True,
    )
    client_output = prisma_pg_test("transaction")
    assert "PRISMA_TRANSACTION_OK" in client_output
    print("Prisma 7.10.1 + @prisma/adapter-pg 7.10.1 transaction pool and pg 8.23.1 named prepared statements across 2 DBs PASS", flush=True)

    for placement in ([0, 2], [0, 1, 2], [0]):
        change(pool, placement)
        current = get(pool["id"])
        assert len(current["endpoints"]) == len(placement), current
        assert current["budget"] and current["budget"]["sufficient"], current["budget"]
        assert pool_container(current, placement[0]) == first_pool
        assert fingerprint() == before
    assert pool_sql("node-one", finance_cred, "lab_finance",
                    "SELECT current_database(), current_user") == "lab_finance|lab_finance_owner"
    assert pool_sql("node-one", jobs_cred, "lab_jobs",
                    "SELECT count(*) FROM ledger") == "1"
    print("Pool scale 1->2->3->1 with unchanged PostgreSQL/etcd containers/config/volumes and 2 DB traffic PASS", flush=True)

    # Connection budget guardrail.
    huge_settings = {**pool_settings, "port": 6435, "healthPort": 18085,
                     "defaultPoolSize": 20, "reservePoolSize": 10}
    oversized = call("/access-points", {
        "clusterId": cluster_id, "name": "pg-pool-budget", "kind": "pgbouncer", "target": "write",
        "upstream": {"kind": "access", "accessPointId": writer["id"]},
        "settings": huge_settings,
    }, expected=201)
    blocked_budget = change(oversized, [0], blocked=True)
    assert "E_PREFLIGHT_INVALID" in blocked_budget["blockingChecks"], blocked_budget
    assert any("Insufficient connection budget" in detail["message"] for detail in blocked_budget["blockingDetails"]), blocked_budget
    assert get(writer["id"])["budget"] is None
    print("Connection budget accounts for PgBouncer replicas and direct reserve and blocks oversized pools PASS", flush=True)

    # Dependent upstream cannot lose a replica while the pool uses it.
    blocked_upstream = change(writer, [0, 1], blocked=True)
    assert "E_CONFLICT" in blocked_upstream["blockingChecks"], blocked_upstream

    # Controlled in-place reload to session mode, then return to transaction mode.
    session = change(pool, [0], {**pool_settings, "poolMode": "session"})
    assert session["state"] == "succeeded"
    assert pool_container(get(pool["id"]), 0) == first_pool
    assert pool_sql("node-one", jobs_cred, "lab_jobs", "SELECT setting FROM pg_settings WHERE name = 'server_version'") != ""
    session_output = prisma_pg_test("session")
    assert "PG_SESSION_OK" in session_output
    print("pg 8.23.1 session-mode temp table and SET session expectations PASS", flush=True)
    change(pool, [0], pool_settings)
    assert pool_container(get(pool["id"]), 0) == first_pool
    print("PgBouncer hot reload preserves the container and applies session/transaction settings PASS", flush=True)

    change(pool, [0, 2])
    pool_ca = ca_dir_for(get(pool["id"]), "pool")
    assert fingerprint() == before
    # External upstream pool on node-pool-e.
    add_host("node-pool-e", "zone-e")
    load_image(hosts[4], PGBOUNCER, PGBOUNCER_TAG)
    external_pool = call("/access-points", {
        "clusterId": cluster_id, "name": "pg-pool-external", "kind": "pgbouncer", "target": "write",
        "upstream": {"kind": "external", "host": "node-proxy", "port": 25432, "roleAware": True},
        "settings": {**pool_settings, "port": 6432, "healthPort": 18083},
    }, expected=201)
    change(external_pool, [4])
    external_active = get(external_pool["id"])
    external_ca = ca_dir_for(external_active, "pool-external")
    eventually(lambda: http_status("node-pool-e", 18083) == 200, "external pool health ready", timeout=30)
    old_primary = primary_member(cluster_id)
    old_identity = psql_client(
        "node-one", jobs_cred["ownerRole"], jobs_cred["password"], "lab_jobs",
        "SELECT inet_server_addr()", 6432, pool_ca,
    )
    assert old_identity
    current_cluster = call(f"/clusters/{cluster_id}")
    observed_members = (current_cluster.get("observed") or {}).get("members") or []
    sync_name = next((
        member["name"] for member in observed_members
        if member.get("patroniRole") == "sync_standby"
        and member["name"] != old_primary["memberName"]
    ), None)
    target = next((
        member for member in current_cluster["members"]
        if member["memberName"] == sync_name
    ), None) if sync_name else None
    if target is None:
        target = next(member for member in current_cluster["members"]
                      if member["memberName"] != old_primary["memberName"])
    switch_plan = plan({
        "kind": "cluster.switchover", "resourceId": cluster_id,
        "baseGeneration": current_cluster["generation"],
        "desired": {"targetMember": target["memberName"]},
    })
    assert not switch_plan["blockingChecks"], switch_plan
    wait_operation(apply_plan(switch_plan)["operationId"], timeout=120)
    eventually(
        lambda: call(f"/clusters/{cluster_id}")["health"] == "healthy",
        "healthy cluster after switchover", timeout=90,
    )
    new_identity = psql_client(
        "node-pool-e", finance_cred["ownerRole"], finance_cred["password"], "lab_finance",
        "SELECT inet_server_addr()", 6432, external_ca,
    )
    assert new_identity and new_identity != old_identity, (old_identity, new_identity)
    print("External proven role-aware HA path follows the primary after switchover PASS", flush=True)

    # Primary failure while Control Plane is down: pooled clients reconnect on surviving path.
    primary = primary_member(cluster_id)
    old_index = server_ids.index(primary["serverId"])
    old_identity = pool_sql("node-one", jobs_cred, "lab_jobs", "SELECT inet_server_addr()")
    docker("stop", panel)
    try:
        inner(hosts[old_index], "update", "--restart=no", f"{project}-patroni")
        inner(hosts[old_index], "kill", "--signal=KILL", f"{project}-patroni")
        def new_primary_through_pool():
            try:
                value = pool_sql("node-one", finance_cred, "lab_finance",
                                 "SELECT inet_server_addr(), pg_is_in_recovery()")
            except AssertionError:
                return None
            return value if value != f"{old_identity}|f" and value.endswith("|f") else None
        eventually(new_primary_through_pool, "reconnected pool after primary kill with panel down", timeout=90)
    finally:
        inner(hosts[old_index], "start", f"{project}-patroni", check=False)
        docker("start", panel)
    eventually(ready, "Control Plane after pool failover", timeout=75)
    eventually(lambda: call(f"/clusters/{cluster_id}")["health"] == "healthy", "cluster after failover", timeout=120)
    print("Pooled clients reconnect after primary failure while Control Plane is stopped PASS", flush=True)

    # Kill one managed HAProxy replica; surviving PgBouncer remains reachable, then recovery.
    proxy_cid = inner(hosts[0], "ps", "-q", "--filter", "label=com.docker.compose.project="
                      f"ha-ap-{writer['id'].replace('-', '')}", "--filter", "label=com.docker.compose.service=proxy").stdout.strip()
    assert proxy_cid
    inner(hosts[0], "stop", "--timeout", "2", proxy_cid)
    try:
        eventually(
            lambda: http_status("node-one", 18083) != 200,
            "pool on node-one fails closed without its HAProxy", timeout=35,
        )
        assert pool_sql("node-three", finance_cred, "lab_finance", "SELECT 1") == "1"
    finally:
        inner(hosts[0], "start", proxy_cid)
    eventually(lambda: http_status("node-one", 18083) == 200, "pool health after upstream proxy recovery", timeout=45)
    assert pool_sql("node-one", jobs_cred, "lab_jobs", "SELECT 1") == "1"
    print("Killing one HAProxy replica leaves a surviving paired path and pool health recovers after restore PASS", flush=True)

    if os.getenv("HA_PGBOUNCER_BROWSER") == "1":
        subprocess.run(
            ["node", "tests/e2e/pgbouncer-browser.mjs"], check=True,
            env={**os.environ, "HA_PGBOUNCER_TEST_ORIGIN": origin,
                 "HA_PGBOUNCER_TEST_EMAIL": credentials["email"], "HA_PGBOUNCER_TEST_PASSWORD": credentials["password"]},
        )


if __name__ == "__main__":
    lab["experiment"](
        access_test=access_test,
        databases=[
            {"name": "lab_jobs", "ownerRole": "lab_jobs_owner"},
            {"name": "lab_finance", "ownerRole": "lab_finance_owner"},
        ],
        extra_env={
            "HA_LAB_HAPROXY_IMAGE": HAPROXY_TAG,
            "HA_LAB_PGBOUNCER_IMAGE": PGBOUNCER_TAG,
        },
    )
