"""Verify operations real backups/PITR/restores, DB/ACL management and monitoring."""

import datetime
import http.cookiejar
import json
import os
import pathlib
import runpy
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

os.environ.setdefault("HA_POSTGRES_IMAGE", os.getenv("HA_OPS_IMAGE", "ha-manager:dev-ops"))
lab = runpy.run_path(str(pathlib.Path(__file__).with_name("postgres-docker.py")))
docker = lab["docker"]
eventually = lab["eventually"]
experiment = lab["experiment"]

PANEL_IMAGE = os.getenv("HA_OPS_IMAGE", "ha-manager:dev-ops")
PREFIX = f"ha-ops-{uuid.uuid4().hex[:9]}"
REDIS_DIGEST_REF = "redis:8.4.10@sha256:e27dca3017a2e3f5d4aae584ad19e44657ffcb9ec0d39baabba471ea3946a2e6"
HAPROXY_LOCAL = "haproxy:3.2-alpine"
HAPROXY_TAG = "haproxy:lab-ops"
S3_STATE = {}


def http_json(origin, client, path, data=None, expected=200, headers=None):
    merged = {"Origin": origin, **(headers or {})}
    payload = None
    if data is not None:
        merged["Content-Type"] = "application/json"
        payload = json.dumps(data, ensure_ascii=False).encode()
    request = urllib.request.Request(
        f"{origin}/api/v1{path}",
        payload,
        merged,
        method="POST" if data is not None else "GET",
    )
    try:
        response = client.open(request, timeout=20)
    except urllib.error.HTTPError as error:
        body = json.load(error)
        allowed = expected if isinstance(expected, tuple) else (expected,)
        assert error.code in allowed, (path, expected, error.code, body)
        return body
    with response:
        assert response.status == expected, (path, expected, response.status)
        return json.load(response)


def generate_certs(directory):
    cert_dir = pathlib.Path(directory) / "s3-certs"
    cert_dir.mkdir(mode=0o755)
    subprocess.run(
        [
            "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
            "-keyout", str(cert_dir / "ca.key"), "-out", str(cert_dir / "ca.crt"),
            "-days", "2", "-subj", "/CN=ha-ops-lab-ca",
            "-addext", "basicConstraints=critical,CA:TRUE",
            "-addext", "keyUsage=critical,keyCertSign,cRLSign",
        ],
        check=True, capture_output=True,
    )
    subprocess.run(
        [
            "openssl", "req", "-newkey", "rsa:2048", "-nodes",
            "-keyout", str(cert_dir / "server.key"),
            "-out", str(cert_dir / "server.csr"),
            "-subj", "/CN=backup-tls",
        ],
        check=True, capture_output=True,
    )
    ext = cert_dir / "ext.cnf"
    ext.write_text(
        "subjectAltName=DNS:backup-tls,DNS:localhost,IP:127.0.0.1\n"
        "extendedKeyUsage=serverAuth\n"
    )
    subprocess.run(
        [
            "openssl", "x509", "-req", "-in", str(cert_dir / "server.csr"),
            "-CA", str(cert_dir / "ca.crt"), "-CAkey", str(cert_dir / "ca.key"),
            "-CAcreateserial", "-out", str(cert_dir / "server.crt"),
            "-days", "2", "-extfile", str(ext),
        ],
        check=True, capture_output=True,
    )
    proxy = pathlib.Path(directory) / "s3-proxy.mjs"
    proxy.write_text(
        """import tls from "node:tls";
import net from "node:net";
import fs from "node:fs";
const server = tls.createServer({
  key: fs.readFileSync("/certs/server.key"),
  cert: fs.readFileSync("/certs/server.crt"),
}, (socket) => {
  console.log("TLS_PROXY_CONNECTION");
  const upstream = net.connect(5000, "moto-s3", () => {
    socket.pipe(upstream);
    upstream.pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});
server.on("tlsClientError", () => console.log("TLS_PROXY_CLIENT_ERROR"));
server.listen(5443, "0.0.0.0", () => console.log("TLS_PROXY_READY"));
"""
    )
    return cert_dir, proxy


with tempfile.TemporaryDirectory(prefix=PREFIX) as workdir:
    cert_dir, proxy_script = generate_certs(workdir)

    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        moto_port = probe.getsockname()[1]

    def setup_s3(front, inner, docker, **kwargs):
        moto_name = f"{PREFIX}-moto"
        proxy_name = f"{PREFIX}-tls-proxy"
        docker(
            "run", "-d", "--name", moto_name, "--network", front,
            "--network-alias", "moto-s3", "-p", f"127.0.0.1:{moto_port}:5000",
            "motoserver/moto:latest",
        )
        S3_STATE["moto"] = moto_name
        S3_STATE["proxy"] = proxy_name

        def moto_ready():
            try:
                request = urllib.request.Request(
                    f"http://127.0.0.1:{moto_port}/",
                    method="GET",
                )
                with urllib.request.urlopen(request, timeout=2) as response:
                    return response.status == 200
            except Exception:
                return False

        eventually(moto_ready, "moto ready", timeout=30, interval=0.5)
        request = urllib.request.Request(
            f"http://127.0.0.1:{moto_port}/ha-ops-lab", method="PUT", data=b""
        )
        with urllib.request.urlopen(request, timeout=5) as response:
            assert response.status == 200
        docker(
            "run", "-d", "--name", proxy_name, "--network", front,
            "--network-alias", "backup-tls",
            "-v", f"{cert_dir}:/certs:ro",
            "-v", f"{proxy_script}:/proxy.mjs:ro",
            "--entrypoint", "node", PANEL_IMAGE, "/proxy.mjs",
        )

        def proxy_ready():
            logs = docker("logs", proxy_name, check=False)
            return "TLS_PROXY_READY" in (logs.stdout + logs.stderr)

        eventually(proxy_ready, "TLS proxy ready", timeout=20, interval=0.3)
        kwargs["call"](
            "/backup-storage",
            {
                "enabled": True,
                "endpoint": "backup-tls",
                "bucket": "ha-ops-lab",
                "region": "us-east-1",
                "port": 5443,
                "accessKey": "lab-access-key",
                "secretKey": "lab-secret-key-ops",
                "caCert": pathlib.Path(cert_dir, "ca.crt").read_text(encoding="utf8"),
            },
            expected=200,
            method="PUT",
        )

    def access_test(
        call, plan, apply_plan, wait_operation, ready, diagnostic, inner, docker,
        psql, panel, origin, credentials, directory, hosts, aliases, servers,
        cluster_id, secrets_data, primary_member,
    ):
        cluster_secret_cache = {}
        front = next(iter(json.loads(docker(
            "inspect", panel, "--format", "{{json .NetworkSettings.Networks}}"
        ).stdout)))

        def panel_js(code, *args):
            result = subprocess.run(
                ["docker", "exec", panel, "node", "--input-type=module", "--import", "tsx", "-e", code, *args],
                capture_output=True, text=True,
            )
            if result.returncode != 0:
                print("PANEL SCRIPT FAILED", result.stdout[-2000:], result.stderr[-2000:], flush=True)
                result.check_returncode()
            return result.stdout.strip().splitlines()[-1]

        def read_secret(secret_id):
            code = (
                "import { database, resolveSecret } from '@ha-manager/db';"
                "const db=await database();"
                "const s=await db.secret.findUnique({where:{id:process.argv[1]}});"
                "const b=await resolveSecret(s.workspaceId,s.id);"
                "console.log(b.toString('utf8'));"
            )
            return panel_js(code, secret_id)

        def read_cluster_secret(cid):
            if cid in cluster_secret_cache:
                return cluster_secret_cache[cid]
            code = (
                "import { database, resolveSecret } from '@ha-manager/db';"
                "const db = await database();"
                "const c = await db.cluster.findUnique({ where: { id: process.argv[1] } });"
                "const creds = JSON.parse((await resolveSecret(c.workspaceId, c.credentialsSecretId)).toString('utf8'));"
                "const pki = JSON.parse((await resolveSecret(c.workspaceId, c.pkiSecretId)).toString('utf8'));"
                "console.log(JSON.stringify({creds, ca: pki.caCert, nodes: pki.nodes}));"
            )
            value = json.loads(panel_js(code, cid))
            cluster_secret_cache[cid] = value
            return value

        def role_secret(role_id):
            code = (
                "import { database, resolveSecret } from '@ha-manager/db';"
                "const db=await database();"
                "const p=await db.clusterRole.findUnique({where:{id:process.argv[1]}});"
                "const out={};"
                "for (const [key,id] of [['current',p.secretId],['pending',p.pendingSecretId]]) {"
                " if (!id) continue; const b=await resolveSecret(p.clusterId ? (await db.cluster.findUnique({where:{id:p.clusterId}})).workspaceId : '', id);"
                " if (b) { out[key]=JSON.parse(b.toString('utf8')); b.fill(0); }"
                "}"
                "console.log(JSON.stringify(out));"
            )
            return json.loads(panel_js(code, role_id))

        def wait_task(cid, task_id, timeout=120):
            def finished():
                task = call(f"/clusters/{cid}/tasks/{task_id}")
                if task["status"] == "failed":
                    raise AssertionError(("task failed", task))
                return task if task["status"] == "succeeded" else None

            return eventually(finished, f"task {task_id}", timeout=timeout, interval=0.4)

        def wait_backup(backup_id, timeout=150):
            def finished():
                run = call(f"/backups/{backup_id}")
                if run["status"] == "failed":
                    raise AssertionError(("backup failed", run))
                return run if run["status"] == "verified" else None

            return eventually(finished, f"backup {backup_id}", timeout=timeout, interval=0.5)

        def wait_restore(restore_id, timeout=180):
            def finished():
                run = call(f"/restores/{restore_id}")
                if run["status"] == "failed":
                    for host in hosts[:3]:
                        logs = docker(
                            "exec", host, "docker", "--host", "unix:///var/run/docker.sock",
                            "logs", "--tail", "60", f"ha-restore-{restore_id}",
                            check=False,
                        )
                        if logs.stdout or logs.stderr:
                            print("RESTORE CONTAINER LOGS", host, logs.stdout[-2500:], logs.stderr[-2500:], flush=True)
                    raise AssertionError(("restore failed", run))
                return run if run["status"] == "succeeded" else None

            return eventually(finished, f"restore {restore_id}", timeout=timeout, interval=0.5)

        def alias_for_server(server_id):
            return aliases[[entry["id"] for entry in servers].index(server_id)]

        def host_for_server(server_id):
            return hosts[[entry["id"] for entry in servers].index(server_id)]

        def load_image(host, ref, tag):
            tar = docker("save", ref, binary=True).stdout
            output = docker(
                "exec", "-i", host, "docker", "--host", "unix:///var/run/docker.sock", "load",
                stdin=tar, binary=True,
            ).stdout
            if isinstance(output, bytes):
                output = output.decode()
            loaded = None
            for line in output.splitlines():
                if "Loaded image ID:" in line:
                    loaded = line.split("Loaded image ID:", 1)[1].strip()
            if loaded and loaded.startswith("sha256:"):
                inner(host, "tag", loaded, tag)
            else:
                outer_id = docker("image", "inspect", ref, "--format", "{{.Id}}").stdout.strip()
                inner(host, "tag", outer_id, tag)

        def write_tls(name, data):
            tls_dir = pathlib.Path(directory) / f"ops-tls-{name}"
            tls_dir.mkdir(mode=0o755)
            tls_dir.joinpath("ca.crt").write_text(data["ca"], encoding="utf8")
            node = next(iter(data["nodes"].values()))
            tls_dir.joinpath("node.crt").write_text(node["cert"], encoding="utf8")
            tls_dir.joinpath("node.key").write_text(node["key"], encoding="utf8")
            return tls_dir

        def redis_cli(tls_dir, host, port, args, username=None, password=None, expected_ok=True):
            command = [
                "docker", "run", "--rm", "--network", front, "-v", f"{tls_dir}:/tls:ro",
                "--entrypoint", "redis-cli", REDIS_DIGEST_REF,
                "--tls", "--cacert", "/tls/ca.crt", "--cert", "/tls/node.crt", "--key", "/tls/node.key",
                "--no-auth-warning", "-h", host, "-p", str(port),
            ]
            if username:
                command += ["--user", username]
            if password:
                command += ["-a", password]
            command += list(args)
            result = subprocess.run(command, capture_output=True, text=True)
            combined = (result.stdout + result.stderr).strip()
            if expected_ok:
                assert result.returncode == 0 and not combined.startswith("(error)") and "NOPERM" not in combined and "NOAUTH" not in combined, (
                    host, port, args, result.returncode, combined,
                )
            return combined

        def wait_redis_healthy(cid, timeout=120):
            def healthy():
                current = call(f"/clusters/{cid}")
                observed = current.get("observed") or {}
                if (
                    current["engine"] == "redis"
                    and current["health"] == "healthy"
                    and current["status"] == "ready"
                    and observed.get("sentinelQuorum") is True
                    and len(observed.get("sentinelHealthy") or []) == 3
                    and observed.get("sentinelAgreement") == 3
                    and len(observed.get("leaders") or []) == 1
                    and sorted(m["actualRole"] for m in current["members"]) == ["primary", "replica", "replica"]
                ):
                    return current
                return None

            return eventually(healthy, "healthy Redis cluster", timeout=timeout, interval=0.5)

        def worker_signal(signal):
            code = (
                "const fs=require('fs');const sig=process.argv[1];const out=[];"
                "for(const p of fs.readdirSync('/proc')){if(!/^\\d+$/.test(p)||p===String(process.pid))continue;"
                "try{const cmd=fs.readFileSync('/proc/'+p+'/cmdline','utf8');"
                "if(cmd.includes('apps/worker/main.ts')){process.kill(Number(p),sig);out.push(p)}}catch{}}"
                "console.log(out.join(' '));"
            )
            return docker("exec", panel, "node", "-e", code, signal).stdout.strip()

        def observe_script(body):
            code = (
                "import { database, Prisma } from '@ha-manager/db';"
                "import { observeOperations } from './apps/worker/operations-monitor.ts';"
                "const db=await database();"
                "const workspace=await db.workspace.findFirst();"
                "const workspaceId=workspace.id;"
                + body
                + "\nawait observeOperations(db);\n"
                "const alerts=await db.alert.findMany({where:{workspaceId},orderBy:{lastSeenAt:'desc'}});"
                "const metrics=await db.metricSample.findMany({where:{workspaceId},orderBy:{id:'desc'},take:300});"
                "console.log(JSON.stringify({alerts,metrics}));"
            )
            return json.loads(panel_js(code))

        restore_containers = []
        panel2 = None
        cp2_volume = None
        try:
            primary = primary_member(cluster_id)
            primary_alias = alias_for_server(primary["serverId"])
            primary_host = host_for_server(primary["serverId"])
            project = f"ha-pg-{cluster_id.replace('-', '')[:12]}"
            pg_role = secrets_data["role"]
            pg_password = secrets_data["password"]
            pg_db = secrets_data["db"]

            # ---- PostgreSQL DB, role, grants, staged rotation, migration ----
            owner_task = call(f"/clusters/{cluster_id}/roles", {
                "username": "app_orders_owner",
            }, expected=202)
            wait_task(cluster_id, owner_task["id"])
            roles = call(f"/clusters/{cluster_id}/roles")["items"]
            owner_role = next(item for item in roles if item["username"] == "app_orders_owner")
            owner_secret_ref = owner_role["secretRef"]
            owner_creds = json.loads(read_secret(owner_secret_ref["id"]))
            assert owner_creds["username"] == "app_orders_owner"
            db_task = call(f"/clusters/{cluster_id}/databases", {
                "name": "app_orders", "ownerRole": "app_orders_owner",
            }, expected=202)
            db_task = wait_task(cluster_id, db_task["id"])
            assert "password" not in json.dumps(db_task), db_task
            databases = call(f"/clusters/{cluster_id}/databases")["items"]
            app_db = next(item for item in databases if item["name"] == "app_orders")
            assert app_db["secretRef"]["kind"] == "pg_credential" and app_db["secretRef"]["id"] == owner_secret_ref["id"]
            assert owner_creds["password"] not in json.dumps(databases)
            psql(primary_alias, "app_orders_owner", owner_creds["password"], "app_orders",
                 "CREATE TABLE orders (id int PRIMARY KEY, label text); INSERT INTO orders VALUES (1,'paid');")
            flags = psql(primary_alias, pg_role, pg_password, pg_db,
                         "SELECT datname FROM pg_database WHERE datname='app_orders'")
            assert flags == "app_orders"

            reader_task = call(f"/clusters/{cluster_id}/roles", {
                "username": "app_orders_reader",
            }, expected=202)
            wait_task(cluster_id, reader_task["id"])
            roles = call(f"/clusters/{cluster_id}/roles")["items"]
            reader_role = next(item for item in roles if item["username"] == "app_orders_reader")
            reader_ref = reader_role["secretRef"]
            reader_creds = json.loads(read_secret(reader_ref["id"]))
            assert reader_creds["password"] not in json.dumps(reader_role)
            grant_task = call(f"/clusters/{cluster_id}/databases/{app_db['id']}/grants", {
                "roleId": reader_role["id"],
                "grants": ["connect", "read"],
            }, expected=202)
            wait_task(cluster_id, grant_task["id"])
            roles = call(f"/clusters/{cluster_id}/roles")["items"]
            reader = next(item for item in roles if item["username"] == "app_orders_reader")
            assert reader["grants"] == [{
                "databaseId": app_db["id"], "databaseName": "app_orders",
                "grants": ["connect", "read"],
            }]
            assert psql(primary_alias, "app_orders_reader", reader_creds["password"], "app_orders",
                        "SELECT label FROM orders WHERE id=1") == "paid"
            denied_insert = docker(
                "run", "--rm", "--network", front, "-v", f"{pathlib.Path(directory) / 'ca'}:/ca:ro",
                "-e", "PGPASSWORD", "-e", "PGSSLMODE=verify-full", "-e", "PGSSLROOTCERT=/ca/ca.crt",
                "--entrypoint", "/usr/lib/postgresql/18/bin/psql", "ha-manager:lab-patroni",
                "-h", primary_alias, "-p", "5432", "-U", "app_orders_reader", "-d", "app_orders",
                "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", "INSERT INTO orders VALUES (2,'x')",
                check=False, env={**os.environ, "PGPASSWORD": reader_creds["password"]},
            )
            assert denied_insert.returncode != 0, denied_insert.stdout
            denied_other_db = docker(
                "run", "--rm", "--network", front, "-v", f"{pathlib.Path(directory) / 'ca'}:/ca:ro",
                "-e", "PGPASSWORD", "-e", "PGSSLMODE=verify-full", "-e", "PGSSLROOTCERT=/ca/ca.crt",
                "--entrypoint", "/usr/lib/postgresql/18/bin/psql", "ha-manager:lab-patroni",
                "-h", primary_alias, "-p", "5432", "-U", "app_orders_reader", "-d", "lab_jobs",
                "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", "SELECT 1",
                check=False, env={**os.environ, "PGPASSWORD": reader_creds["password"]},
            )
            assert denied_other_db.returncode != 0, denied_other_db.stdout
            flags = psql(primary_alias, pg_role, pg_password, pg_db,
                         "SELECT rolsuper::int::text||rolcreatedb::int::text||rolcreaterole::int::text||rolreplication::int::text||rolbypassrls::int::text FROM pg_roles WHERE rolname='app_orders_reader'")
            assert flags == "00000", flags
            print("PostgreSQL database/role grants isolation and no secret leaks PASS", flush=True)

            migration_task = call(f"/clusters/{cluster_id}/migrations", {
                "database": "app_orders",
                "sql": "CREATE TABLE migration_probe (id int PRIMARY KEY, value text); INSERT INTO migration_probe VALUES (1, 'ok');",
            }, expected=202)
            wait_task(cluster_id, migration_task["id"])
            assert psql(primary_alias, "app_orders_reader", reader_creds["password"], "app_orders",
                        "SELECT value FROM migration_probe WHERE id=1") == "ok"
            bad_sql = call(f"/clusters/{cluster_id}/migrations", {
                "database": "app_orders",
                "sql": "COPY migration_probe TO PROGRAM 'id';",
            }, expected=422)
            assert bad_sql["code"] == "E_PREFLIGHT_INVALID", bad_sql
            print("Direct typed migration endpoint and unsafe SQL rejection PASS", flush=True)

            # Drop is refused before any verified recent backup.
            no_backup_drop = call(f"/clusters/{cluster_id}/databases/{app_db['id']}", {
                "confirmation": "app_orders",
            }, expected=422, method="DELETE")
            assert no_backup_drop["code"] == "E_PREFLIGHT_INVALID", no_backup_drop

            # Rotation staged: old works until apply, then old denied and new works.
            before = role_secret(reader["id"])["current"]["password"]
            stage_task = call(f"/clusters/{cluster_id}/roles/{reader['id']}/rotate", {
                "mode": "stage",
            }, expected=202)
            stage_task = wait_task(cluster_id, stage_task["id"])
            assert stage_task["result"]["staged"] is True
            pending_secret = role_secret(reader["id"])["pending"]["password"]
            assert pending_secret != before
            assert psql(primary_alias, "app_orders_reader", before, "app_orders", "SELECT 1") == "1"
            apply_task = call(f"/clusters/{cluster_id}/roles/{reader['id']}/rotate", {
                "mode": "apply",
            }, expected=202)
            wait_task(cluster_id, apply_task["id"])
            old_denied = docker(
                "run", "--rm", "--network", front, "-v", f"{pathlib.Path(directory) / 'ca'}:/ca:ro",
                "-e", "PGPASSWORD", "-e", "PGSSLMODE=verify-full", "-e", "PGSSLROOTCERT=/ca/ca.crt",
                "--entrypoint", "/usr/lib/postgresql/18/bin/psql", "ha-manager:lab-patroni",
                "-h", primary_alias, "-p", "5432", "-U", "app_orders_reader", "-d", "app_orders",
                "-X", "-At", "-c", "SELECT 1",
                check=False, env={**os.environ, "PGPASSWORD": before},
            )
            assert old_denied.returncode != 0, old_denied.stdout
            assert psql(primary_alias, "app_orders_reader", pending_secret, "app_orders", "SELECT 1") == "1"
            current = role_secret(reader["id"])
            assert "pending" not in current and current["current"]["password"] == pending_secret
            print("PostgreSQL staged rotation: old active until apply then revoked PASS", flush=True)

            # ---- PostgreSQL real S3/TLS backup + PITR restore ----
            pg_policy = call("/backup-policies", {
                "name": "pg-full", "clusterId": cluster_id, "kind": "pg_full",
                "schedule": "manual", "timeOfDay": "02:00", "timezone": "UTC",
                "retentionCount": 2, "destination": "s3", "enabled": True,
            }, expected=201)
            pg_backup_started = time.monotonic()
            queued = call("/backups/backup-now", {"policyId": pg_policy["id"]}, expected=202)
            backup = wait_backup(queued["id"])
            pg_backup_seconds = time.monotonic() - pg_backup_started
            assert backup["artifactRef"].startswith(f"pgbackrest:{cluster_id}:")
            assert backup["checksum"] and backup["manifest"]["verified"] is True
            assert backup["manifest"]["repository"] == "s3-tls"
            assert backup["manifest"]["pitr"] is True
            assert backup["manifest"]["backupStopTime"]
            backup_stop = datetime.datetime.fromisoformat(
                backup["manifest"]["backupStopTime"].replace("Z", "+00:00")
            )
            info = inner(
                primary_host, "exec", "--user", "postgres", f"{project}-patroni",
                "pgbackrest", f"--stanza={project}", "--config=/run/ha/config/pgbackrest.conf",
                "--output=json", "info",
            ).stdout
            assert project in info, info[:500]
            proxy_logs = docker("logs", S3_STATE["proxy"])
            assert "TLS_PROXY_CONNECTION" in (proxy_logs.stdout + proxy_logs.stderr)
            print(f"pgBackRest full backup through TLS S3-compatible repo with verify PASS (duration {pg_backup_seconds:.1f}s)", flush=True)

            psql(primary_alias, pg_role, pg_password, pg_db,
                 "INSERT INTO ledger(id,payload) VALUES (200,'before-target')")
            target_ms = int(float(psql(primary_alias, pg_role, pg_password, pg_db,
                                       "SELECT extract(epoch from clock_timestamp())*1000")) ) + 400
            time.sleep(1.2)
            psql(primary_alias, pg_role, pg_password, pg_db,
                 "INSERT INTO ledger(id,payload) VALUES (201,'after-target')")
            psql(primary_alias, "postgres", secrets_data["superuserPassword"], "postgres", "SELECT pg_switch_wal()")
            time.sleep(3)
            psql(primary_alias, "postgres", secrets_data["superuserPassword"], "postgres", "SELECT pg_switch_wal()")
            time.sleep(2)
            target_time = datetime.datetime.fromtimestamp(
                target_ms / 1000, datetime.timezone.utc
            ).isoformat().replace("+00:00", "Z")
            restore_plan = call(f"/backups/{backup['id']}/restore-plan", {
                "targetTime": target_time,
            })
            assert restore_plan["isolatedDestination"] is True and restore_plan["steps"]
            too_old = (backup_stop - datetime.timedelta(seconds=10)).isoformat().replace("+00:00", "Z")
            rejected_plan = call(f"/backups/{backup['id']}/restore-plan", {
                "targetTime": too_old,
            }, expected=422)
            assert rejected_plan["code"] == "E_PREFLIGHT_INVALID", rejected_plan
            pg_restore_started = time.monotonic()
            restore_job = call(f"/backups/{backup['id']}/restore", {
                "targetTime": target_time,
            }, expected=202)
            restored = wait_restore(restore_job["id"])
            pg_restore_seconds = time.monotonic() - pg_restore_started
            assert restored["result"]["isolated"] is True
            assert restored["result"]["container"].startswith("ha-restore-")
            assert datetime.datetime.fromisoformat(
                restored["result"]["targetTime"].replace("Z", "+00:00")
            ) == datetime.datetime.fromisoformat(target_time.replace("Z", "+00:00"))
            restore_container = restored["result"]["container"]
            restore_containers.append((primary_host, restore_container))
            isolated_sql = (
                "SELECT id||':'||payload FROM ledger WHERE id IN (200,201) ORDER BY id"
            )
            isolated_rows = inner(
                primary_host, "exec", restore_container,
                "/usr/lib/postgresql/18/bin/psql", "-h", "/var/run/postgresql",
                "-p", "55432", "-U", "postgres", "-d", "lab_jobs", "-X", "-At", "-c", isolated_sql,
            ).stdout.strip().splitlines()
            assert isolated_rows == ["200:before-target"], isolated_rows
            recovery = inner(
                primary_host, "exec", restore_container,
                "/usr/lib/postgresql/18/bin/psql", "-h", "/var/run/postgresql",
                "-p", "55432", "-U", "postgres", "-d", "postgres", "-X", "-At", "-c",
                "SELECT pg_is_in_recovery()",
            ).stdout.strip()
            assert recovery == "f", recovery
            source_rows = psql(primary_alias, pg_role, pg_password, pg_db,
                               "SELECT id FROM ledger WHERE id IN (200,201) ORDER BY id").splitlines()
            assert source_rows == ["200", "201"], source_rows
            print(f"PostgreSQL PITR isolated restore at target {target_time}: row 200 present, row 201 absent, source intact PASS (duration {pg_restore_seconds:.1f}s)", flush=True)

            # ---- Redis cluster, ACL typed policy, rotation, RDB restore ----
            for host in hosts[:3]:
                load_image(host, REDIS_DIGEST_REF, "redis:8.4.10")
            redis_id = str(uuid.uuid4())
            redis_desired = {
                "engine": "redis", "name": "redis-ops", "versionRef": "catalog:redis-8.4.10",
                "masterSet": "redis-ops-master",
                "placement": [
                    {"serverId": servers[i]["id"], "memberName": f"redis-ops-m{i + 1}", "dataPort": 6379}
                    for i in range(3)
                ],
                "consensus": [
                    {"serverId": servers[i]["id"], "name": f"redis-ops-s{i + 1}", "sentinelPort": 26379}
                    for i in range(3)
                ],
                "initialPrimaryHint": "redis-ops-m1",
                "failover": {"engine": "sentinel", "quorum": 2},
                "persistence": {"aof": True, "appendfsync": "everysec", "rdb": True},
                "writeSafety": {"minReplicasToWrite": 1, "minReplicasMaxLagSeconds": 10},
                "resources": {"maxmemoryMiB": 128, "containerMemoryMiB": 256},
                "evictionPolicy": "noeviction",
                "tls": {"enabled": True},
                "clientUser": "app_ops",
            }
            redis_plan = plan({
                "kind": "cluster.apply", "resourceId": redis_id, "baseGeneration": 1,
                "desired": redis_desired,
            })
            assert redis_plan["blockingChecks"] == [], redis_plan
            wait_operation(apply_plan(redis_plan)["operationId"], timeout=200)
            wait_redis_healthy(redis_id, timeout=80)
            redis_secret = read_cluster_secret(redis_id)
            redis_tls = write_tls("redis", redis_secret)
            redis_project = f"ha-rd-{redis_id.replace('-', '')[:12]}"
            redis_primary = primary_member(redis_id)
            redis_primary_alias = alias_for_server(redis_primary["serverId"])
            client_password = redis_secret["creds"]["clientPassword"]
            admin_password = redis_secret["creds"]["adminPassword"]
            redis_client = lambda args, **kw: redis_cli(
                redis_tls, redis_primary_alias, 6379, args,
                username=kw.get("username", "app_ops"),
                password=kw.get("password", client_password),
                expected_ok=kw.get("expected_ok", True),
            )
            assert redis_client(["SET", "ops:ttl", "value", "EX", "300"]) == "OK"
            assert redis_client(["SET", "ops:plain", "plain"]) == "OK"
            assert redis_client(["SET", "app:key", "app-value"]) == "OK"
            assert redis_client(["SET", "other:key", "secret-value"]) == "OK"
            assert redis_client(["GET", "ops:ttl"]) == "value"

            acl_task = call(f"/clusters/{redis_id}/redis-acls", {
                "username": "app_reader", "policy": "read_only", "keyPattern": "app:*",
            }, expected=202)
            acl_task = wait_task(redis_id, acl_task["id"])
            assert acl_task["result"]["verified"] is True
            acl_secret_id = acl_task["result"]["secretRef"]["id"]
            acl_password = read_secret(acl_secret_id).strip()
            acls = call(f"/clusters/{redis_id}/redis-acls")["items"]
            acl_row = next(item for item in acls if item["username"] == "app_reader")
            assert acl_row["id"] and acl_password not in json.dumps(acls)
            read_acl = lambda args, password=acl_password, expected_ok=True: redis_cli(
                redis_tls, redis_primary_alias, 6379, args,
                username="app_reader", password=password, expected_ok=expected_ok,
            )
            assert read_acl(["GET", "app:key"]) == "app-value"
            denied = read_acl(["GET", "other:key"], expected_ok=False)
            assert "NOPERM" in denied, denied
            denied_set = read_acl(["SET", "app:x", "y"], expected_ok=False)
            assert "NOPERM" in denied_set, denied_set
            denied_flush = read_acl(["FLUSHALL"], expected_ok=False)
            assert "NOPERM" in denied_flush, denied_flush
            rotate_acl = call(f"/clusters/{redis_id}/redis-acls/{acl_row['id']}/rotate", {}, expected=202)
            rotate_acl = wait_task(redis_id, rotate_acl["id"])
            new_acl_password = read_secret(rotate_acl["result"]["secretRef"]["id"]).strip()
            assert new_acl_password != acl_password
            old_acl = read_acl(["PING"], password=acl_password, expected_ok=False)
            assert "WRONGPASS" in old_acl or "NOAUTH" in old_acl, old_acl
            assert read_acl(["GET", "app:key"], password=new_acl_password) == "app-value"
            for host in hosts[:3]:
                acl_file = inner(host, "exec", f"{redis_project}-redis", "cat", "/data/users.acl").stdout
                assert "user app_reader on" in acl_file and "~app:*" in acl_file, (host, acl_file)
            print("Redis typed ACL policy (app isolation, denied writes/dangerous) and rotation persisted PASS", flush=True)

            redis_policy = call("/backup-policies", {
                "name": "redis-rdb", "clusterId": redis_id, "kind": "redis_rdb",
                "schedule": "manual", "timeOfDay": "02:00", "timezone": "UTC",
                "retentionCount": 2, "destination": "s3", "enabled": True,
            }, expected=201)
            redis_backup_started = time.monotonic()
            redis_backup_job = call("/backups/backup-now", {"policyId": redis_policy["id"]}, expected=202)
            redis_backup = wait_backup(redis_backup_job["id"])
            redis_backup_seconds = time.monotonic() - redis_backup_started
            assert redis_backup["manifest"]["kind"] == "redis_rdb"
            assert redis_backup["manifest"]["pitr"] is False
            assert redis_backup["manifest"]["rdbSha256"]
            assert redis_backup["artifactRef"].startswith("s3:")
            redis_restore_plan = call(f"/backups/{redis_backup['id']}/restore-plan", {})
            assert redis_restore_plan["isolatedDestination"] is True
            assert any("no PITR" in warning for warning in redis_restore_plan["warnings"])
            redis_restore_started = time.monotonic()
            redis_restore_job = call(f"/backups/{redis_backup['id']}/restore", {}, expected=202)
            redis_restored = wait_restore(redis_restore_job["id"])
            redis_restore_seconds = time.monotonic() - redis_restore_started
            assert redis_restored["result"]["isolated"] is True
            assert redis_restored["result"]["dbsize"] >= 4, redis_restored["result"]
            assert redis_restored["result"]["ttlCount"] >= 1, redis_restored["result"]
            restore_host = host_for_server(redis_restored["result"]["hostServerId"])
            rcontainer = redis_restored["result"]["container"]
            restore_containers.append((restore_host, rcontainer))
            assert inner(restore_host, "exec", rcontainer, "redis-cli", "-s", "/restore/redis.sock",
                         "GET", "ops:ttl").stdout.strip() == "value"
            assert int(inner(restore_host, "exec", rcontainer, "redis-cli", "-s", "/restore/redis.sock",
                             "TTL", "ops:ttl").stdout.strip()) > 0
            assert inner(restore_host, "exec", rcontainer, "redis-cli", "-s", "/restore/redis.sock",
                         "GET", "ops:plain").stdout.strip() == "plain"
            assert redis_client(["GET", "ops:ttl"]) == "value"
            print(f"Redis RDB encrypted backup and isolated restore verified: dbsize={redis_restored['result']['dbsize']}, ttl={redis_restored['result']['ttlCount']} PASS (backup {redis_backup_seconds:.1f}s, restore {redis_restore_seconds:.1f}s)", flush=True)

            # ---- Control Plane SQLite backup, restore and fresh key recovery ----
            cp_policy = call("/backup-policies", {
                "name": "cp-sqlite", "clusterId": None, "kind": "cp_sqlite",
                "schedule": "manual", "timeOfDay": "02:00", "timezone": "UTC",
                "retentionCount": 2, "destination": "both", "enabled": True,
            }, expected=201)
            cp_backup_started = time.monotonic()
            cp_job = call("/backups/backup-now", {"policyId": cp_policy["id"]}, expected=202)
            cp_backup = wait_backup(cp_job["id"])
            cp_backup_seconds = time.monotonic() - cp_backup_started
            assert cp_backup["artifactRef"].startswith("backup:") and cp_backup["checksum"]
            assert cp_backup["manifest"]["format"] == "ha-manager-backup-v1"
            cp_plan = call(f"/backups/{cp_backup['id']}/restore-plan", {})
            assert any("master key" in warning for warning in cp_plan["warnings"])
            cp_restore_started = time.monotonic()
            cp_restore_job = call(f"/backups/{cp_backup['id']}/restore", {}, expected=202)
            cp_restored = wait_restore(cp_restore_job["id"])
            cp_restore_seconds = time.monotonic() - cp_restore_started
            verification = cp_restored["result"]["verification"]
            assert verification["integrity"] is True
            assert verification["workspaces"] >= 1 and verification["users"] >= 1
            assert verification["servers"] >= 3 and verification["clusters"] >= 2
            restored_path = cp_restored["result"]["artifactPath"]
            local_restore = pathlib.Path(directory) / "restored-cp.sqlite"
            docker("cp", f"{panel}:{restored_path}", str(local_restore))
            assert local_restore.exists()

            cp2_volume = f"{PREFIX}-cp2-data"
            docker("volume", "create", cp2_volume)
            seed = f"{PREFIX}-cp2-seed"
            docker(
                "run", "--rm", "--name", seed, "-v", f"{cp2_volume}:/data", "-v", f"{directory}:/seed:ro",
                "--user", "0", "--entrypoint", "sh", PANEL_IMAGE, "-c",
                "cp /seed/restored-cp.sqlite /data/ha-manager.sqlite && chown -R 1000:1000 /data && chmod 600 /data/ha-manager.sqlite",
            )
            env_items = json.loads(
                docker("inspect", panel, "--format", "{{json .Config.Env}}").stdout
            )
            with socket.socket() as probe:
                probe.bind(("127.0.0.1", 0))
                port2 = probe.getsockname()[1]
            origin2 = f"http://127.0.0.1:{port2}"
            env_lines = []
            for item in env_items:
                key = item.split("=", 1)[0]
                if key == "BETTER_AUTH_URL":
                    env_lines.append(f"BETTER_AUTH_URL={origin2}")
                elif key in (
                    "HA_MASTER_KEY", "BETTER_AUTH_SECRET", "DATABASE_URL", "PORT",
                    "NODE_ENV", "HA_BOOTSTRAP_TOKEN",
                ):
                    env_lines.append(item)
            env2 = pathlib.Path(directory) / "panel2.env"
            env2.write_text("\n".join(env_lines) + "\n", encoding="utf8")
            panel2 = f"{PREFIX}-panel2"
            docker(
                "run", "-d", "--name", panel2, "--env-file", str(env2), "--network", front,
                "-p", f"127.0.0.1:{port2}:3000", "--mount", f"source={cp2_volume},target=/data",
                PANEL_IMAGE,
            )
            client2 = urllib.request.build_opener(
                urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
            )

            def ready2():
                try:
                    return http_json(origin2, client2, "/health/ready")["status"] == "ready"
                except Exception:
                    return False

            eventually(ready2, "restored CP readiness", timeout=80, interval=0.5)
            http_json(origin2, client2, "/auth/sign-in/email", credentials)
            restored_clusters = http_json(origin2, client2, "/clusters")["items"]
            assert {cluster_id, redis_id}.issubset({item["id"] for item in restored_clusters})
            job = http_json(
                origin2, client2, f"/servers/{servers[0]['id']}/test-connection", {}, expected=202
            )["id"]

            def diag_done():
                state = http_json(origin2, client2, f"/servers/{servers[0]['id']}/diagnostics/{job}")
                return state if state["state"] in ("finished", "interrupted") else None

            diag = eventually(diag_done, "restored CP SSH diagnostic", timeout=40, interval=0.4)
            assert diag["state"] == "finished" and diag["outcome"]["sftp"] == "verified", diag
            print(f"Control Plane SQLite coherent backup/restore and fresh instance key/SSH recovery PASS (backup {cp_backup_seconds:.1f}s, restore {cp_restore_seconds:.1f}s)", flush=True)

            # ---- Local autonomous pgBackRest timer through Control Plane downtime ----
            before_info = inner(
                primary_host, "exec", "--user", "postgres", f"{project}-patroni",
                "pgbackrest", f"--stanza={project}", "--config=/run/ha/config/pgbackrest.conf",
                "--output=json", "info",
            ).stdout
            before_count = len(json.loads(before_info)[0].get("backup") or [])
            inner(
                primary_host, "exec", "--user", "postgres", f"{project}-patroni",
                "sh", "-c", "echo 8 > /var/lib/pgbackrest/local-backup.interval",
            )
            docker("stop", panel)
            stopped_at = time.monotonic()

            def local_backup_done():
                status = inner(
                    primary_host, "exec", f"{project}-patroni",
                    "sh", "-c", "tail -n 5 /var/lib/pgbackrest/local-backup.status 2>/dev/null || true",
                    check=False,
                ).stdout
                if " ok" not in status:
                    return None
                info_raw = inner(
                    primary_host, "exec", "--user", "postgres", f"{project}-patroni",
                    "pgbackrest", f"--stanza={project}", "--config=/run/ha/config/pgbackrest.conf",
                    "--output=json", "info",
                ).stdout
                count = len(json.loads(info_raw)[0].get("backup") or [])
                return count if count > before_count else None

            after_count = eventually(local_backup_done, "local autonomous backup", timeout=150, interval=1)
            duration = time.monotonic() - stopped_at
            inner(
                primary_host, "exec", "--user", "postgres", f"{project}-patroni",
                "sh", "-c", "rm -f /var/lib/pgbackrest/local-backup.interval",
            )
            docker("start", panel)
            eventually(ready, "worker readiness after CP downtime", timeout=75)
            assert after_count > before_count
            print(f"Local pgBackRest timer completed backup while Control Plane was stopped ({duration:.1f}s) PASS", flush=True)

            # ---- Destructive database drop gate with recent verified backup ----
            wrong_drop = call(f"/clusters/{cluster_id}/databases/{app_db['id']}", {
                "confirmation": "wrong-name",
            }, expected=422, method="DELETE")
            assert wrong_drop["code"] == "E_PREFLIGHT_INVALID", wrong_drop
            drop_job = call(f"/clusters/{cluster_id}/databases/{app_db['id']}", {
                "confirmation": "app_orders",
            }, expected=202, method="DELETE")
            wait_task(cluster_id, drop_job["id"])
            remaining = psql(primary_alias, pg_role, pg_password, pg_db,
                             "SELECT count(*) FROM pg_database WHERE datname='app_orders'")
            assert remaining == "0", remaining
            databases_after = call(f"/clusters/{cluster_id}/databases")["items"]
            assert all(item["name"] != "app_orders" for item in databases_after)
            print("Database drop requires recent verified backup, typed confirmation, and removes database PASS", flush=True)

            # ---- Alerts diagnostics, ack/resolve, false healthy prevention, bounded retention ----
            # Real proxy point stopped to trigger proxy_unhealthy.
            load_image(hosts[0], HAPROXY_LOCAL, HAPROXY_TAG)
            access = call("/access-points", {
                "clusterId": cluster_id, "name": "pg-ops-proxy", "kind": "haproxy",
                "target": "write",
                "settings": {
                    "port": 15432, "healthPort": 18080,
                    "maxLagBytes": 0, "fallbackPrimary": False,
                },
            }, expected=201)
            current = call(f"/access-points/{access['id']}")
            access_plan = plan({
                "kind": "access.scale", "resourceId": access["id"],
                "baseGeneration": current["generation"],
                "desired": {"placement": [servers[0]["id"]]},
            })
            assert access_plan["blockingChecks"] == [], access_plan
            wait_operation(apply_plan(access_plan)["operationId"], timeout=120)
            ap_project = f"ha-ap-{access['id'].replace('-', '')}"
            proxy_id = inner(
                hosts[0], "ps", "-q",
                "--filter", f"label=com.docker.compose.project={ap_project}",
                "--filter", "label=com.docker.compose.service=proxy",
            ).stdout.strip()
            assert proxy_id
            inner(hosts[0], "stop", proxy_id)
            eventually(
                lambda: call(f"/access-points/{access['id']}")["endpoints"]
                and all(ep["health"] != "healthy" for ep in call(f"/access-points/{access['id']}")["endpoints"]),
                "proxy health degraded after stop",
                timeout=25,
                interval=0.5,
            )

            paused = worker_signal("SIGSTOP")
            try:
                scenario = observe_script(
                    """
const server = await db.server.findFirst({ where: { workspaceId }, orderBy: { name: 'asc' }, include: { observations: { orderBy: { checkedAt: 'desc' }, take: 1 } } });
if (server?.observations[0]) {
  const obs = server.observations[0];
  const outcome = structuredClone(obs.outcome ?? {});
  outcome.facts = { ...(outcome.facts ?? {}), availableDiskMiB: 512 };
  await db.hostObservation.update({ where: { id: obs.id }, data: { expiresAt: new Date(Date.now() - 60000), outcome } });
}
const cluster = await db.cluster.findFirst({ where: { workspaceId, engine: 'pg' }, include: { members: true } });
await db.clusterMember.updateMany({ where: { clusterId: cluster.id, actualRole: 'replica' }, data: { lagBytes: 20000 } });
const stalePolicy = await db.backupPolicy.create({ data: { workspaceId, name: 'stale-' + Date.now(), kind: 'redis_rdb', clusterId: cluster.id, schedule: 'daily', timeOfDay: '02:00', timezone: 'UTC', retentionCount: 2, enabled: true, lastRunAt: new Date(), createdAt: new Date(Date.now() - 3 * 86400000) } });
const failedBackup = await db.backupRun.findFirst({ where: { workspaceId, kind: 'pg_full' } });
await db.restoreRun.create({ data: { workspaceId, backupRunId: failedBackup.id, clusterId: cluster.id, status: 'failed', error: 'probe failure', finishedAt: new Date() } });
await db.metricSample.createMany({ data: Array.from({ length: 5100 }, () => ({ workspaceId, resourceKind: 'probe', resourceId: cluster.id, metric: 'bounded_probe', value: 1, unit: 'count', capturedAt: new Date() })) });
const observed = { ...(cluster.observed ?? {}), etcdQuorum: false, checkedAt: new Date().toISOString() };
const staleObserved = { ...observed, checkedAt: new Date(Date.now() - 300000).toISOString() };
await db.cluster.update({ where: { id: cluster.id }, data: { observed: staleObserved } });
"""
                )
            finally:
                if paused:
                    worker_signal("SIGCONT")
            rules = {alert["rule"]: alert for alert in scenario["alerts"]}
            for rule in ("ssh_stale", "disk_low", "no_quorum", "replication_lag", "health_stale", "backup_stale", "restore_failed", "proxy_unhealthy"):
                assert rule in rules, (rule, sorted(rules))
            health_metric = next((m for m in scenario["metrics"] if m["resourceKind"] == "cluster" and m["resourceId"] == cluster_id and m["metric"] == "health"), None)
            assert health_metric and health_metric["value"] == 0, health_metric
            # Query bounded retention count after observeOperations pruned.
            count = int(panel_js(
                "import { database } from '@ha-manager/db'; const db=await database(); const w=await db.workspace.findFirst(); console.log(await db.metricSample.count({ where: { workspaceId: w.id } }));"
            ))
            assert count <= 5000, count
            print("Alerts stale SSH/disk/no quorum/lag/health stale/backup stale/restore failed/proxy; false healthy health=0; bounded metrics PASS", flush=True)
            # Ack then resolve through API.
            listed = call("/alerts")["items"]
            target_alert = next(alert for alert in listed if alert["rule"] == "disk_low")
            acked = call(f"/alerts/{target_alert['id']}/ack", {}, expected=200)
            assert acked["status"] == "acknowledged" and acked["acknowledgedAt"]
            resolved = call(f"/alerts/{target_alert['id']}/resolve", {}, expected=200)
            assert resolved["status"] == "resolved" and resolved["resolvedAt"]
            print("Alert dedup, acknowledge and resolve timestamps PASS", flush=True)
            if os.getenv("HA_OPS_BROWSER") == "1":
                subprocess.run(
                    ["node", "tests/e2e/ops-browser.mjs"],
                    check=True,
                    env={
                        **os.environ,
                        "HA_OPS_TEST_ORIGIN": origin,
                        "HA_OPS_TEST_EMAIL": credentials["email"],
                        "HA_OPS_TEST_PASSWORD": credentials["password"],
                    },
                )
        finally:
            for host, container in restore_containers:
                docker("exec", host, "docker", "--host", "unix:///var/run/docker.sock", "rm", "-f", container, check=False)
            if panel2:
                docker("rm", "-f", panel2, check=False)
            if cp2_volume:
                docker("volume", "rm", "-f", cp2_volume, check=False)
            for key in ("moto", "proxy"):
                if S3_STATE.get(key):
                    docker("rm", "-f", S3_STATE[key], check=False)

    extra_env = {
        "HA_BACKUP_DIR": "/data/backups",
        "HA_RESTORE_DIR": "/data/restores",
        "HA_LAB_REDIS_IMAGE": "redis:8.4.10",
        "HA_LAB_HAPROXY_IMAGE": HAPROXY_TAG,
    }
    try:
        experiment(
            access_test=access_test,
            databases=[{"name": "lab_jobs", "ownerRole": "lab_jobs_owner"}],
            extra_env=extra_env,
            lab_setup=setup_s3,
        )
    finally:
        for key in ("moto", "proxy"):
            if S3_STATE.get(key):
                docker("rm", "-f", S3_STATE[key], check=False)
    print("operations operations center lab PASS", flush=True)
