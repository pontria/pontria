"""Redis Sentinel lab with PostgreSQL coexistence. Disposable Docker resources only."""

import base64
import http.cookiejar
import json
import os
import pathlib
import secrets
import socket
import subprocess
import tempfile
import time
from datetime import datetime
import urllib.error
import urllib.request
import uuid

PREFIX = f"ha-redis-{uuid.uuid4().hex[:9]}"
PANEL_IMAGE = os.getenv("HA_REDIS_IMAGE", "ha-manager:dev-redis")
HOST_IMAGE = os.getenv("HA_REDIS_HOST_IMAGE", "ha-manager:orchestration-lab")
PATRONI_IMAGE = "ha-manager:lab-patroni"
ETCD_DIGEST_REF = "quay.io/coreos/etcd@sha256:6ae247c7666ceec554c51ba1f9bc8dd2212f975370dbd65710c9ca0e36ae1fff"
ETCD_LOCAL_TAG = "quay.io/coreos/etcd:v3.6.11"
REDIS_DIGEST_REF = "redis:8.4.10@sha256:e27dca3017a2e3f5d4aae584ad19e44657ffcb9ec0d39baabba471ea3946a2e6"
REDIS_LOCAL_TAG = "redis:8.4.10"


def docker(*args, check=True, stdin=None, binary=False):
    return subprocess.run(
        ["docker", *args],
        check=check,
        capture_output=True,
        **({"input": stdin} if binary else {"text": True, "input": stdin}),
    )


def eventually(function, label, timeout=60, interval=0.3):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            value = function()
            if value:
                return value
        except (OSError, urllib.error.URLError, subprocess.CalledProcessError):
            pass
        time.sleep(interval)
    raise AssertionError(f"Timed out waiting for {label}")


def experiment():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        panel_port = listener.getsockname()[1]
    origin = f"http://127.0.0.1:{panel_port}"
    front = f"{PREFIX}-front"
    volume = f"{PREFIX}-data"
    panel = f"{PREFIX}-panel"
    hosts = [f"{PREFIX}-one", f"{PREFIX}-two", f"{PREFIX}-three"]
    aliases = ["node-one", "node-two", "node-three"]
    token = secrets.token_urlsafe(32)
    auth_secret = secrets.token_urlsafe(40)
    master_key = base64.b64encode(secrets.token_bytes(32)).decode()
    credentials = {"email": "admin@example.invalid", "password": secrets.token_urlsafe(32)}
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(path, data=None, expected=200, headers=None, method=None):
        merged = {"Origin": origin, **(headers or {})}
        payload = None
        if data is not None:
            merged["Content-Type"] = "application/json"
            payload = json.dumps(data, ensure_ascii=False).encode()
        request = urllib.request.Request(
            f"{origin}/api/v1{path}", payload, merged, method=method or ("POST" if data is not None else "GET")
        )
        try:
            response = client.open(request, timeout=15)
        except urllib.error.HTTPError as error:
            body = json.load(error)
            allowed = expected if isinstance(expected, tuple) else (expected,)
            assert error.code in allowed, (path, expected, error.code, body)
            return body
        with response:
            assert response.status == expected, (path, expected, response.status)
            return json.load(response)

    def ready():
        try:
            return call("/health/ready")["status"] == "ready"
        except AssertionError:
            return False

    def inner(host, *args, check=True):
        return docker(
            "exec", host, "docker", "--host", "unix:///var/run/docker.sock", *args, check=check
        )

    def cidr(network):
        return docker(
            "network", "inspect", network, "--format", "{{(index .IPAM.Config 0).Subnet}}"
        ).stdout.strip()

    def front_ip(host):
        info = json.loads(docker("inspect", host, "--format", "{{json .NetworkSettings.Networks}}").stdout)
        return info[front]["IPAddress"]

    def authorize(host, key):
        docker(
            "exec", "-i", host, "/bin/sh", "-c",
            "cat > /home/labssh/.ssh/authorized_keys", stdin=f"{key}\n",
        )

    def host_identity(host):
        key = " ".join(docker("exec", host, "cat", "/run/sshd/orchestration_host.pub").stdout.split()[:2])
        fingerprint = docker("exec", host, "ssh-keygen", "-lf", "/run/sshd/orchestration_host.pub").stdout.split()[1]
        return {"hostKey": key, "fingerprint": fingerprint}

    def diagnostic(server_id):
        def idle():
            current = call(f"/servers/{server_id}")["diagnostic"]
            return not current or current["state"] not in ("queued", "running")
        eventually(idle, "previous diagnostic")
        job = call(f"/servers/{server_id}/test-connection", {}, expected=202)["id"]
        def finished():
            current = call(f"/servers/{server_id}/diagnostics/{job}")
            return current if current["state"] in ("finished", "interrupted") else None
        result = eventually(finished, "SSH diagnostic")
        assert result["state"] == "finished" and result["outcome"]["sftp"] == "verified", result
        return result["outcome"]

    def plan(intent, key=None, expected=201):
        return call("/plans", intent, expected=expected, headers={"Idempotency-Key": key or str(uuid.uuid4())})

    def apply_plan(prepared, key=None, expected=202, confirmed=True):
        return call(
            f"/plans/{prepared['planId']}/apply",
            {
                "specHash": prepared["specHash"],
                "baseGeneration": prepared["baseGeneration"],
                **({"approval": {"confirmed": True}} if confirmed else {}),
            },
            expected=expected,
            headers={"Idempotency-Key": key or str(uuid.uuid4()), "If-Match": f'"{prepared["baseGeneration"]}"'},
        )

    def wait_operation(operation_id, expected=("succeeded",), timeout=240):
        def finished():
            current = call(f"/operations/{operation_id}")
            if current["state"] in ("succeeded", "failed", "canceled", "blocked") and current["state"] not in expected:
                raise AssertionError(
                    f"Operation ended {current['state']}: {current.get('errorCode')} {current.get('errorMessage')} "
                    + json.dumps([(step["id"], step["state"], step.get("error")) for step in current["steps"]])
                )
            return current if current["state"] in expected else None
        return eventually(finished, f"operation {expected}", timeout=timeout, interval=0.4)

    def cluster_info(cluster_id):
        return call(f"/clusters/{cluster_id}")

    def wait_pg_healthy(cluster_id, timeout=120):
        return eventually(
            lambda: cluster_info(cluster_id)
            if cluster_info(cluster_id)["health"] == "healthy"
            and cluster_info(cluster_id)["status"] == "ready"
            else None,
            "healthy PostgreSQL", timeout=timeout, interval=0.5,
        )

    def wait_redis_healthy(cluster_id, timeout=120, after=None):
        def healthy():
            current = cluster_info(cluster_id)
            observed = current.get("observed") or {}
            if after is not None:
                checked = observed.get("checkedAt")
                if not checked or datetime.fromisoformat(checked.replace("Z", "+00:00")).timestamp() < after:
                    return None
            if (
                current["engine"] == "redis"
                and current["health"] == "healthy"
                and current["status"] == "ready"
                and observed.get("sentinelQuorum") is True
                and len(observed.get("sentinelHealthy") or []) == 3
                and observed.get("sentinelAgreement") == 3
                and observed.get("leaders")
                and len(observed["leaders"]) == 1
                and sorted(m["actualRole"] for m in current["members"]) == ["primary", "replica", "replica"]
                and all(m["state"] in ("running", "streaming") for m in current["members"])
            ):
                return current
            return None
        return eventually(healthy, "healthy Redis cluster", timeout=timeout, interval=0.5)

    def primary_member(cluster_id):
        current = cluster_info(cluster_id)
        primaries = [m for m in current["members"] if m["actualRole"] == "primary"]
        assert len(primaries) == 1, current["members"]
        return primaries[0]

    def member_alias(member):
        return aliases[[s["id"] for s in servers].index(member["serverId"])]

    def load_image(host, ref, tag):
        tar = docker("save", ref, binary=True).stdout
        output = docker(
            "exec", "-i", host, "docker", "--host", "unix:///var/run/docker.sock", "load",
            stdin=tar, binary=True,
        ).stdout
        if isinstance(output, bytes):
            output = output.decode()
        for line in output.splitlines():
            if "Loaded image ID:" in line:
                loaded = line.split("Loaded image ID:")[1].strip()
                if loaded.startswith("sha256:"):
                    inner(host, "tag", loaded, tag)
                return output
            if "Loaded image:" in line:
                return output
        return output

    def cluster_secrets(cluster_id):
        script = (
            "import { database, resolveSecret } from '@ha-manager/db';"
            "const db = await database();"
            "const c = await db.cluster.findUnique({ where: { id: process.argv[1] } });"
            "const creds = JSON.parse((await resolveSecret(c.workspaceId, c.credentialsSecretId)).toString('utf8'));"
            "const pki = JSON.parse((await resolveSecret(c.workspaceId, c.pkiSecretId)).toString('utf8'));"
            "console.log(JSON.stringify({ engine: c.engine, creds, ca: pki.caCert, nodes: pki.nodes }));"
        )
        output = docker(
            "exec", panel, "node", "--input-type=module", "--import", "tsx", "-e", script, cluster_id
        ).stdout
        return json.loads(output.strip().splitlines()[-1])

    def write_tls(directory, name, data):
        tls_dir = pathlib.Path(directory) / f"tls-{name}"
        tls_dir.mkdir(mode=0o755)
        tls_dir.joinpath("ca.crt").write_text(data["ca"], encoding="utf8")
        node = next(iter(data["nodes"].values()))
        tls_dir.joinpath("node.crt").write_text(node["cert"], encoding="utf8")
        tls_dir.joinpath("node.key").write_text(node["key"], encoding="utf8")
        return tls_dir

    def psql(ca_dir, host_alias, role, password, dbname, sql, port=5432):
        result = docker(
            "run", "--rm", "--network", front, "-v", f"{ca_dir}:/ca:ro",
            "-e", f"PGPASSWORD={password}", "-e", "PGSSLMODE=verify-full",
            "-e", "PGSSLROOTCERT=/ca/ca.crt",
            "--entrypoint", "/usr/lib/postgresql/18/bin/psql", PATRONI_IMAGE,
            "-h", host_alias, "-p", str(port), "-U", role, "-d", dbname,
            "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql, check=False,
        )
        assert result.returncode == 0, (host_alias, result.stderr, result.stdout)
        return result.stdout.strip()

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

    def redis_healthy_after_restart(cluster_id, timeout=100):
        return wait_redis_healthy(cluster_id, timeout=timeout)

    with tempfile.TemporaryDirectory(prefix=PREFIX) as directory:
        variables = pathlib.Path(directory) / "panel.env"
        variables.touch(mode=0o600)
        variables.write_text("\n".join((
            f"BETTER_AUTH_URL={origin}", f"BETTER_AUTH_SECRET={auth_secret}",
            f"HA_MASTER_KEY={master_key}", f"HA_BOOTSTRAP_TOKEN={token}", "",
        )), encoding="utf8")
        try:
            docker("network", "create", "--label", "com.ha-manager.lab=redis", front)
            docker("volume", "create", "--label", "com.ha-manager.lab=redis", volume)
            for host, alias in zip(hosts, aliases):
                docker("run", "-d", "--name", host, "--privileged", "--network", front,
                       "--network-alias", alias, "-e", "LAB_SSH_PORT=22", HOST_IMAGE)
            for host in hosts:
                eventually(
                    lambda host=host: inner(host, "version", "--format", "{{.Server.Version}}").stdout.strip(),
                    "Docker inside lab host", timeout=50,
                )
            etcd_id = docker("image", "inspect", ETCD_DIGEST_REF, "--format", "{{.Id}}").stdout.strip()
            for host in hosts:
                started = time.monotonic()
                load_image(host, PATRONI_IMAGE, PATRONI_IMAGE)
                load_image(host, ETCD_DIGEST_REF, ETCD_LOCAL_TAG)
                inner(host, "tag", etcd_id, ETCD_LOCAL_TAG)
                redis_id = docker("image", "inspect", REDIS_DIGEST_REF, "--format", "{{.Id}}").stdout.strip()
                load_image(host, REDIS_DIGEST_REF, REDIS_LOCAL_TAG)
                inner(host, "tag", redis_id, REDIS_LOCAL_TAG)
                print(f"Images loaded on {host} in {time.monotonic() - started:.1f}s", flush=True)
            docker("run", "-d", "--name", panel, "--env-file", str(variables), "--network", front,
                   "-p", f"127.0.0.1:{panel_port}:3000", "--mount", f"source={volume},target=/data", PANEL_IMAGE)
            eventually(ready, "worker readiness", timeout=75)
            call("/setup", {**credentials, "token": token, "name": "Test administrator", "workspaceName": "Lab Redis"}, expected=201)
            call("/auth/sign-in/email", credentials)
            settings = call("/settings")
            call("/settings", {"name": settings["name"], "locale": "en"}, method="PATCH")
            network_cidr = cidr(front)
            servers = []
            for host, alias, zone in zip(hosts, aliases, ["zone-a", "zone-b", "zone-c"]):
                server = call("/servers", {
                    "name": alias, "address": alias, "port": 22, "username": "labssh", "route": "direct",
                    "cidr": network_cidr, "failureDomain": zone, "bastionId": None,
                }, expected=201)
                authorize(host, server["connection"]["publicKey"])
                call(f"/servers/{server['id']}/verify-host-key", host_identity(host))
                facts = diagnostic(server["id"])
                assert facts["facts"]["docker"] == "available", facts
                servers.append(server)
            ip_by_alias = {alias: front_ip(host) for host, alias in zip(hosts, aliases)}
            alias_by_ip = {ip: alias for alias, ip in ip_by_alias.items()}

            # Coexistence baseline: PostgreSQL cluster on the same three servers.
            pg_id = str(uuid.uuid4())
            pg_desired = {
                "engine": "pg", "name": "pg-coexist", "versionRef": "catalog:postgres-18.7",
                "placement": [
                    {"serverId": servers[i]["id"], "memberName": f"pg-{i + 1}", "pgPort": 5432, "patroniPort": 8008}
                    for i in range(3)
                ],
                "consensus": [
                    {"serverId": servers[i]["id"], "name": f"etcd-{i + 1}", "clientPort": 2379, "peerPort": 2380}
                    for i in range(3)
                ],
                "replication": {"mode": "synchronous", "synchronousNodeCount": 1, "strict": True, "maximumLagOnFailoverBytes": 4096},
                "fencing": {"watchdogMode": "auto"},
                "resources": {"memoryLimitMiB": 768, "cpuLimit": 1.5, "diskGiB": 10},
                "tls": {"enabled": True},
                "databases": [{"name": "lab_jobs", "ownerRole": "lab_jobs_owner"}],
            }
            pg_plan = plan({"kind": "cluster.apply", "resourceId": pg_id, "baseGeneration": 1, "desired": pg_desired})
            assert pg_plan["blockingChecks"] == [], pg_plan
            wait_operation(apply_plan(pg_plan)["operationId"], timeout=240)
            pg_cluster = wait_pg_healthy(pg_id, timeout=60)
            pg_primary = primary_member(pg_id)
            pg_secret_data = cluster_secrets(pg_id)
            pg_tls = write_tls(directory, "pg", pg_secret_data)
            pg_alias = member_alias(pg_primary)
            psql(pg_tls, pg_alias, pg_secret_data["creds"]["databases"][0]["ownerRole"],
                 pg_secret_data["creds"]["databases"][0]["password"], "lab_jobs",
                 "CREATE TABLE IF NOT EXISTS pg_check (id int PRIMARY KEY, payload text); INSERT INTO pg_check VALUES (1,'ok') ON CONFLICT (id) DO NOTHING;")
            print("PostgreSQL strict cluster deployed on the same three hosts for coexistence", flush=True)

            def desired_redis(name, master_set, data_port, sentinel_port, primary_index, client_user, eviction, max_mem):
                return {
                    "engine": "redis", "name": name, "versionRef": "catalog:redis-8.4.10",
                    "masterSet": master_set,
                    "placement": [
                        {"serverId": servers[i]["id"], "memberName": f"{name}-m{i + 1}", "dataPort": data_port}
                        for i in range(3)
                    ],
                    "consensus": [
                        {"serverId": servers[i]["id"], "name": f"{name}-s{i + 1}", "sentinelPort": sentinel_port}
                        for i in range(3)
                    ],
                    "initialPrimaryHint": f"{name}-m{primary_index + 1}",
                    "failover": {"engine": "sentinel", "quorum": 2},
                    "persistence": {"aof": True, "appendfsync": "everysec", "rdb": True},
                    "writeSafety": {"minReplicasToWrite": 1, "minReplicasMaxLagSeconds": 10},
                    "resources": {"maxmemoryMiB": max_mem, "containerMemoryMiB": max_mem * 2},
                    "evictionPolicy": eviction,
                    "tls": {"enabled": True},
                    "clientUser": client_user,
                }

            redis_a = str(uuid.uuid4())
            redis_b = str(uuid.uuid4())
            desired_a = desired_redis("redis-a", "redis-a-master", 6379, 26379, 0, "app_a", "noeviction", 256)
            desired_b = desired_redis("redis-b", "redis-b-master", 6380, 26380, 1, "app_b", "allkeys-lru", 128)
            # Memory guardrail validation is enforced by the contract before plan creation.
            invalid = plan({
                "kind": "cluster.apply", "resourceId": str(uuid.uuid4()), "baseGeneration": 1,
                "desired": {**desired_a, "name": "redis-bad", "resources": {"maxmemoryMiB": 512, "containerMemoryMiB": 512}},
            }, expected=400)
            assert invalid["code"] == "E_INVALID_REQUEST", invalid
            plan_a = plan({"kind": "cluster.apply", "resourceId": redis_a, "baseGeneration": 1, "desired": desired_a})
            plan_b = plan({"kind": "cluster.apply", "resourceId": redis_b, "baseGeneration": 1, "desired": desired_b})
            assert plan_a["blockingChecks"] == [] and plan_b["blockingChecks"] == [], (plan_a, plan_b)
            wait_operation(apply_plan(plan_a)["operationId"], timeout=180)
            wait_operation(apply_plan(plan_b)["operationId"], timeout=180)
            cluster_a = wait_redis_healthy(redis_a, timeout=60)
            cluster_b = wait_redis_healthy(redis_b, timeout=60)
            if os.getenv("HA_ACCESS_NATIVE") == "1":
                native = call("/access-points", {
                    "clusterId": redis_a, "kind": "sentinel_native", "name": "sentinel-a", "target": "sentinel",
                }, expected=201)
                native_plan = plan({
                    "kind": "access.scale", "resourceId": native["id"],
                    "baseGeneration": native["generation"], "desired": {"placement": []},
                })
                assert not native_plan["blockingChecks"], native_plan
                wait_operation(apply_plan(native_plan)["operationId"])
                active = call(f"/access-points/{native['id']}")
                assert active["lifecycle"] == "ready" and active["masterSet"] == desired_a["masterSet"], active
                assert len(active["endpoints"]) == 3 and not active["placement"], active
                rejected = call("/access-points", {
                    "clusterId": redis_a, "kind": "haproxy", "name": "redis-proxy-blocked", "target": "write",
                    "settings": {"port": 15432, "healthPort": 18080, "maxLagBytes": 0, "fallbackPrimary": False},
                }, expected=422)
                assert rejected["code"] == "E_UNSUPPORTED", rejected
                print("access exposes three native TLS Sentinel endpoints and blocks Redis HAProxy PASS", flush=True)
                direct = call("/access-points", {
                    "clusterId": pg_id, "kind": "direct_admin", "name": "postgres-private-admin", "target": "admin",
                }, expected=201)
                admin_plan = plan({
                    "kind": "access.scale", "resourceId": direct["id"],
                    "baseGeneration": direct["generation"], "desired": {"placement": []},
                })
                wait_operation(apply_plan(admin_plan)["operationId"])
                admin = call(f"/access-points/{direct['id']}")
                assert admin["lifecycle"] == "ready" and len(admin["endpoints"]) == 3 and not admin["placement"], admin
                exit_point = str(uuid.uuid4())
                script = (
                    "import { database } from '@ha-manager/db'; const db = await database();"
                    "const [accessPointId,id,mode] = process.argv.slice(1);"
                    "if (mode === 'set') await db.exposure.create({data:{id,accessPointId,kind:'tcp_lb',status:'ready'}});"
                    "else await db.exposure.delete({where:{id}});"
                )
                docker("exec", panel, "node", "--import", "tsx", "--input-type=module", "-e",
                       script, admin["id"], exit_point, "set")
                try:
                    protected = plan({
                        "kind": "access.retire", "resourceId": admin["id"],
                        "baseGeneration": admin["generation"], "desired": {},
                    })
                    assert "E_CONFLICT" in protected["blockingChecks"], protected
                finally:
                    docker("exec", panel, "node", "--import", "tsx", "--input-type=module", "-e",
                           script, admin["id"], exit_point, "clear")
                print("access private admin exposes native endpoints and protects active exposure dependencies PASS", flush=True)


            # A duplicate master set name is refused by preflight.
            duplicate = plan({
                "kind": "cluster.apply", "resourceId": str(uuid.uuid4()), "baseGeneration": 1,
                "desired": {**desired_redis("redis-dup", "redis-a-master", 6399, 26399, 0, "app_dup", "noeviction", 64)},
            })
            assert "E_CONFLICT" in duplicate["blockingChecks"], duplicate
            primary_a = primary_member(redis_a)
            primary_b = primary_member(redis_b)
            assert member_alias(primary_a) == "node-one", primary_a
            assert member_alias(primary_b) == "node-two", primary_b
            project_a = f"ha-rd-{redis_a.replace('-', '')[:12]}"
            project_b = f"ha-rd-{redis_b.replace('-', '')[:12]}"
            project_pg = f"ha-pg-{pg_id.replace('-', '')[:12]}"
            secrets_a = cluster_secrets(redis_a)
            secrets_b = cluster_secrets(redis_b)
            tls_a = write_tls(directory, "redis-a", secrets_a)
            tls_b = write_tls(directory, "redis-b", secrets_b)
            assert secrets_a["creds"]["clientPassword"] != secrets_b["creds"]["clientPassword"]
            assert secrets_a["creds"]["adminPassword"] != secrets_b["creds"]["adminPassword"]
            assert project_a != project_b and project_a != project_pg
            all_volumes = set()
            for host in hosts:
                all_volumes.update(
                    inner(host, "volume", "ls", "--format", "{{.Name}}").stdout.split()
                )
            for expected_volume in (
                f"{project_a}-redis-a-m1-data",
                f"{project_a}-redis-a-s1-sentinel",
                f"{project_b}-redis-b-m2-data",
                f"{project_b}-redis-b-s2-sentinel",
                f"{project_pg}-pg-1-pgdata",
            ):
                assert expected_volume in all_volumes, (expected_volume, all_volumes)
            print("PG + two Redis Sentinel clusters coexist with isolated ports, namespaces, volumes and secrets", flush=True)

            # Native Sentinel + TLS + SCRUB ACL client validation.
            sentinel_addr = redis_cli(
                tls_a, "node-one", 26379, ["SENTINEL", "get-master-addr-by-name", "redis-a-master"],
                password=secrets_a["creds"]["sentinelNodePassword"],
            ).splitlines()
            assert sentinel_addr[0] == ip_by_alias["node-one"] and sentinel_addr[1] == "6379", sentinel_addr
            ck_a = redis_cli(tls_a, "node-two", 26379, ["SENTINEL", "CKQUORUM", "redis-a-master"],
                             password=secrets_a["creds"]["sentinelNodePassword"])
            assert ck_a.startswith("OK 3 usable Sentinels"), ck_a
            ck_b = redis_cli(tls_b, "node-three", 26380, ["SENTINEL", "CKQUORUM", "redis-b-master"],
                             password=secrets_b["creds"]["sentinelNodePassword"])
            assert ck_b.startswith("OK 3 usable Sentinels"), ck_b
            assert redis_cli(
                tls_a, "node-one", 6379, ["SET", "redis:key", "value-a"],
                username="app_a", password=secrets_a["creds"]["clientPassword"],
            ) == "OK"
            assert redis_cli(
                tls_a, "node-one", 6379, ["GET", "redis:key"],
                username="app_a", password=secrets_a["creds"]["clientPassword"],
            ) == "value-a"
            denied = redis_cli(
                tls_a, "node-one", 6379, ["FLUSHALL"],
                username="app_a", password=secrets_a["creds"]["clientPassword"], expected_ok=False,
            )
            assert "NOPERM" in denied, denied
            denied_config = redis_cli(
                tls_a, "node-one", 6379, ["CONFIG", "SET", "maxmemory-policy", "allkeys-lru"],
                username="app_a", password=secrets_a["creds"]["clientPassword"], expected_ok=False,
            )
            assert "NOPERM" in denied_config, denied_config
            bad_auth = redis_cli(tls_a, "node-one", 6379, ["GET", "redis:key"],
                                 username="app_a", password="wrong", expected_ok=False)
            assert "WRONGPASS" in bad_auth or "NOAUTH" in bad_auth, bad_auth
            for tls_dir, port, cred, policy, max_mem in (
                (tls_a, 6379, secrets_a["creds"], "noeviction", 256),
                (tls_b, 6380, secrets_b["creds"], "allkeys-lru", 128),
            ):
                config = redis_cli(tls_dir, "node-one", port, ["CONFIG", "GET", "maxmemory-policy"],
                                   username="admin", password=cred["adminPassword"]).splitlines()
                assert config[1] == policy, config
                maxmemory = redis_cli(tls_dir, "node-one", port, ["CONFIG", "GET", "maxmemory"],
                                      username="admin", password=cred["adminPassword"]).splitlines()
                assert maxmemory[1] == str(max_mem * 1024 * 1024), maxmemory
                replicas = redis_cli(tls_dir, "node-one", port, ["CONFIG", "GET", "min-replicas-to-write"],
                                     username="admin", password=cred["adminPassword"]).splitlines()
                assert replicas[1] == "1", replicas
            print("Sentinel native TLS auth, CKQUORUM, ACL client allow/deny, memory and write-safety config validated", flush=True)

            # Continuous Sentinel-aware native client for failover with Control Plane down.
            ledger_script = (
                "import os, socket, ssl, sys, time\n"
                "class RespError(Exception): pass\n"
                "def read_resp(f):\n"
                "    line = f.readline()\n"
                "    if not line: raise EOFError()\n"
                "    t = chr(line[0]); body = line[1:-2].decode()\n"
                "    if t == '+': return body\n"
                "    if t == '-': raise RespError(body)\n"
                "    if t == ':': return int(body)\n"
                "    if t == '$':\n"
                "        n = int(body)\n"
                "        if n < 0: return None\n"
                "        data = f.read(n + 2); return data[:-2].decode()\n"
                "    if t == '*':\n"
                "        n = int(body)\n"
                "        if n < 0: return None\n"
                "        return [read_resp(f) for _ in range(n)]\n"
                "    raise ValueError(t)\n"
                "def connect(host, port):\n"
                "    ctx = ssl.create_default_context(cafile='/tls/ca.crt')\n"
                "    ctx.load_cert_chain('/tls/node.crt', '/tls/node.key')\n"
                "    raw = socket.create_connection((host, port), timeout=2)\n"
                "    sock = ctx.wrap_socket(raw, server_hostname=host)\n"
                "    return sock, sock.makefile('rb')\n"
                "def cmd(sock, f, *args):\n"
                "    parts = [f'*{len(args)}\\r\\n'.encode()]\n"
                "    for a in args:\n"
                "        b = str(a).encode(); parts.append(f'${len(b)}\\r\\n'.encode() + b + b'\\r\\n')\n"
                "    sock.sendall(b''.join(parts)); return read_resp(f)\n"
                "master_set = os.environ['MASTER_SET']\n"
                "sentinel_port = int(os.environ['SENTINEL_PORT'])\n"
                "data_port = int(os.environ['DATA_PORT'])\n"
                "out = open('/out/' + os.environ['OUTPUT_NAME'], 'a', buffering=1)\n"
                "i = int(os.environ['START_ID'])\n"
                "end = time.time() + 240\n"
                "while time.time() < end:\n"
                "    master_ip = None; master_port = None\n"
                "    for sentinel in sys.argv[1:]:\n"
                "        sock = f = None\n"
                "        try:\n"
                "            sock, f = connect(sentinel, sentinel_port)\n"
                "            cmd(sock, f, 'AUTH', os.environ['SENTINEL_PASSWORD'])\n"
                "            addr = cmd(sock, f, 'SENTINEL', 'get-master-addr-by-name', master_set)\n"
                "            if isinstance(addr, list) and len(addr) >= 2:\n"
                "                master_ip, master_port = addr[0], int(addr[1]); sock.close(); break\n"
                "        except Exception:\n"
                "            pass\n"
                "        finally:\n"
                "            try:\n"
                "                if sock: sock.close()\n"
                "            except Exception: pass\n"
                "    if not master_ip:\n"
                "        time.sleep(0.1); continue\n"
                "    sock = None\n"
                "    try:\n"
                "        sock, f = connect(master_ip, master_port)\n"
                "        cmd(sock, f, 'AUTH', os.environ['CLIENT_USER'], os.environ['CLIENT_PASSWORD'])\n"
                "        i += 1\n"
                "        reply = cmd(sock, f, 'SET', f'ledger:{i}', f'tx-{i}')\n"
                "        if reply == 'OK':\n"
                "            out.write(f'{time.time():.3f} confirmed {i} {master_ip}\\n')\n"
                "        sock.close()\n"
                "    except Exception:\n"
                "        try:\n"
                "            if sock: sock.close()\n"
                "        except Exception: pass\n"
                "    time.sleep(0.08)\n"
            )

            def start_ledger(name, tls_dir, cred, data_port, sentinel_port, master_set, start_id):
                docker(
                    "run", "-d", "--name", name, "--network", front,
                    "-v", f"{tls_dir}:/tls:ro", "-v", f"{directory}:/out",
                    "-e", f"SENTINEL_PASSWORD={cred['sentinelNodePassword']}",
                    "-e", f"CLIENT_USER={cred['clientUser']}", "-e", f"CLIENT_PASSWORD={cred['clientPassword']}",
                    "-e", f"MASTER_SET={master_set}", "-e", f"DATA_PORT={data_port}",
                    "-e", f"SENTINEL_PORT={sentinel_port}", "-e", f"START_ID={start_id}",
                    "-e", f"OUTPUT_NAME={name}.log",
                    "--entrypoint", "python3", PATRONI_IMAGE, "-c", ledger_script,
                    aliases[0], aliases[1], aliases[2],
                )

            ledger_a = f"{PREFIX}-ledger-a"
            start_ledger(ledger_a, tls_a, secrets_a["creds"], 6379, 26379, "redis-a-master", 1000)
            log_a = pathlib.Path(directory) / f"{ledger_a}.log"

            def confirmed_lines(path):
                if not path.exists():
                    return []
                return [line.split() for line in path.read_text().splitlines() if " confirmed " in line]

            eventually(lambda: len(confirmed_lines(log_a)) >= 4, "Redis A ledger confirmations", timeout=30, interval=0.3)
            primary_a = primary_member(redis_a)
            primary_a_index = [s["id"] for s in servers].index(primary_a["serverId"])
            primary_a_host = hosts[primary_a_index]
            docker("stop", panel)
            inner(primary_a_host, "update", "--restart=no", f"{project_a}-redis")
            inner(primary_a_host, "kill", "--signal=KILL", f"{project_a}-redis")
            eventually(
                lambda: inner(primary_a_host, "inspect", "--format", "{{.State.Running}}", f"{project_a}-redis").stdout.strip() == "false",
                "killed Redis A primary stopped", timeout=10, interval=0.1,
            )
            kill_a_at = time.time()
            new_line = eventually(
                lambda: next((line for line in confirmed_lines(log_a) if float(line[0]) > kill_a_at), None),
                "Redis A failover confirmation without Control Plane", timeout=90, interval=0.3,
            )
            redis_a_rto = (float(new_line[0]) - kill_a_at) * 1000
            new_master_a_ip = new_line[3]
            confirmed_before = [int(line[2]) for line in confirmed_lines(log_a) if float(line[0]) < kill_a_at]
            missing = []
            for key_id in confirmed_before:
                value = redis_cli(
                    tls_a, new_master_a_ip, 6379, ["GET", f"ledger:{key_id}"],
                    username="app_a", password=secrets_a["creds"]["clientPassword"], expected_ok=False,
                )
                if value != f"tx-{key_id}":
                    missing.append(key_id)
            inner(primary_a_host, "start", f"{project_a}-redis")
            docker("start", panel)
            panel_failover_started = time.time()
            eventually(ready, "worker readiness after Redis failover", timeout=75)
            cluster_a = wait_redis_healthy(redis_a, timeout=120, after=panel_failover_started)
            old_member_a = next(m for m in cluster_a["members"] if member_alias(m) == aliases[primary_a_index])
            if not (old_member_a["actualRole"] == "replica" and old_member_a["state"] == "streaming"):
                print("REJOIN DEBUG", json.dumps({
                    "old_index": primary_a_index,
                    "members": [(m["memberName"], m["actualRole"], m["state"]) for m in cluster_a["members"]],
                    "observed": cluster_a["observed"],
                    "ledger_new_ip": new_master_a_ip,
                    "old_ip": ip_by_alias[aliases[primary_a_index]],
                }), flush=True)
                for index in range(3):
                    role = redis_cli(tls_a, aliases[index], 6379, ["ROLE"], username="admin",
                                     password=secrets_a["creds"]["adminPassword"], expected_ok=False)
                    sentinel_master = redis_cli(
                        tls_a, aliases[index], 26379, ["SENTINEL", "get-master-addr-by-name", "redis-a-master"],
                        password=secrets_a["creds"]["sentinelNodePassword"], expected_ok=False,
                    )
                    print("REJOIN", aliases[index], role.splitlines()[:3], sentinel_master.splitlines()[:3], flush=True)
            assert old_member_a["actualRole"] == "replica" and old_member_a["state"] == "streaming", old_member_a
            assert member_alias(primary_member(redis_a)) != aliases[primary_a_index]
            cluster_b_after = wait_redis_healthy(redis_b, timeout=30)
            assert primary_member(redis_b)["serverId"] == primary_b["serverId"], cluster_b_after
            pg_after = wait_pg_healthy(pg_id, timeout=30)
            assert psql(pg_tls, member_alias(primary_member(pg_id)), pg_secret_data["creds"]["databases"][0]["ownerRole"],
                        pg_secret_data["creds"]["databases"][0]["password"], "lab_jobs", "SELECT payload FROM pg_check WHERE id=1") == "ok"
            print(
                f"Redis A failover with Control Plane down: RTO {redis_a_rto:.0f} ms, RPO measured {len(missing)}/{len(confirmed_before)} "
                f"confirmed writes (async policy, no RPO 0 guarantee); old primary rejoined; Redis B and PostgreSQL unaffected",
                flush=True,
            )

            # Sentinel persistent config and old node restart role reconciliation.
            sentinel_a_host = hosts[0]
            inner(sentinel_a_host, "restart", f"{project_a}-sentinel")
            wait_redis_healthy(redis_a, timeout=90)
            persisted = inner(
                sentinel_a_host, "exec", f"{project_a}-sentinel", "sh", "-c",
                "grep -q 'sentinel monitor redis-a-master' /data/sentinel.conf && grep -q 'sentinel myid' /data/sentinel.conf",
                check=False,
            )
            assert persisted.returncode == 0, persisted.stderr
            old_primary_host = hosts[primary_a_index]
            inner(old_primary_host, "restart", f"{project_a}-redis")
            cluster_a = wait_redis_healthy(redis_a, timeout=120)
            restarted_old = next(m for m in cluster_a["members"] if member_alias(m) == aliases[primary_a_index])
            assert restarted_old["actualRole"] == "replica" and restarted_old["state"] == "streaming", restarted_old
            print("Sentinel config persisted across restart and old Redis node restarted as replica via Sentinel reconciliation", flush=True)

            # Partition of Redis B primary: majority Sentinel promotes; isolated old primary rejects writes.
            primary_b = primary_member(redis_b)
            primary_b_index = [s["id"] for s in servers].index(primary_b["serverId"])
            primary_b_host = hosts[primary_b_index]
            old_ip_b = ip_by_alias[aliases[primary_b_index]]
            docker("network", "disconnect", front, primary_b_host)
            promoted_b = eventually(
                lambda: next(
                    (
                        m for m in cluster_info(redis_b)["members"]
                        if m["actualRole"] == "primary" and m["serverId"] != primary_b["serverId"]
                    ),
                    None,
                )
                if cluster_info(redis_b)["observed"]
                and cluster_info(redis_b)["observed"].get("sentinelAgreement", 0) >= 2
                else None,
                "Redis B new primary during partition", timeout=70, interval=0.5,
            )
            assert cluster_info(redis_b)["health"] != "healthy"
            time.sleep(12)
            isolated = inner(
                primary_b_host, "exec", f"{project_b}-redis",
                "redis-cli", "--tls", "--cacert", "/pki/ca.crt", "--cert", "/pki/node.crt", "--key", "/pki/node.key",
                "--user", "admin", "--pass", secrets_b["creds"]["adminPassword"], "-p", "6380",
                "SET", "isolated-write", "must-fail", check=False,
            )
            assert "NOREPLICAS" in (isolated.stdout + isolated.stderr) or "READONLY" in (isolated.stdout + isolated.stderr), (
                isolated.stdout, isolated.stderr,
            )
            docker("network", "connect", "--ip", old_ip_b, "--alias", aliases[primary_b_index], front, primary_b_host)
            try:
                cluster_b = wait_redis_healthy(redis_b, timeout=45)
            except AssertionError:
                dbg_cluster = cluster_info(redis_b)
                print("PARTITION DEBUG", json.dumps({
                    "health": dbg_cluster["health"],
                    "status": dbg_cluster["status"],
                    "observed": dbg_cluster["observed"],
                    "members": [(m["memberName"], m["actualRole"], m["state"]) for m in dbg_cluster["members"]],
                    "consensus": [(m["name"], m["state"]) for m in dbg_cluster["consensus"]],
                }), flush=True)
                for index in range(3):
                    for user, password, label in (("admin", secrets_b["creds"]["adminPassword"], "admin"),):
                        role = redis_cli(
                            tls_b, aliases[index], 6380, ["ROLE"],
                            username=user, password=password, expected_ok=False,
                        )
                        print("PARTITION ROLE", aliases[index], role.splitlines()[:3], flush=True)
                    sentinel_master = redis_cli(
                        tls_b, aliases[index], 26380, ["SENTINEL", "get-master-addr-by-name", "redis-b-master"],
                        password=secrets_b["creds"]["sentinelNodePassword"], expected_ok=False,
                    )
                    print("PARTITION SENTINEL", aliases[index], sentinel_master.splitlines()[:3], flush=True)
                raise
            cluster_b = wait_redis_healthy(redis_b, timeout=120)
            old_member_b = next(m for m in cluster_b["members"] if m["serverId"] == primary_b["serverId"])
            assert old_member_b["actualRole"] == "replica" and old_member_b["state"] == "streaming", old_member_b
            assert wait_redis_healthy(redis_a, timeout=60)
            assert wait_pg_healthy(pg_id, timeout=60)
            print("Partitioned old primary rejected writes via min-replicas-to-write, then rejoined as replica after network recovery", flush=True)

            # Loss of Sentinel majority must not promote.
            primary_a = primary_member(redis_a)
            primary_a_index = [s["id"] for s in servers].index(primary_a["serverId"])
            sentinel_stop_hosts = [hosts[i] for i in range(3) if i != primary_a_index][:2]
            for host in sentinel_stop_hosts:
                inner(host, "stop", f"{project_a}-sentinel")
            lost_quorum = eventually(
                lambda: cluster_info(redis_a)
                if cluster_info(redis_a)["observed"]
                and cluster_info(redis_a)["observed"].get("sentinelQuorum") is False
                else None,
                "Redis A Sentinel quorum loss", timeout=35, interval=0.5,
            )
            assert lost_quorum["health"] != "healthy"
            time.sleep(8)
            remaining_sentinel_alias = aliases[primary_a_index]
            ck_lost = redis_cli(
                tls_a, remaining_sentinel_alias, 26379, ["SENTINEL", "CKQUORUM", "redis-a-master"],
                password=secrets_a["creds"]["sentinelNodePassword"], expected_ok=False,
            )
            assert "NOQUORUM" in ck_lost or "(error)" in ck_lost, ck_lost
            primary_a_host = hosts[primary_a_index]
            inner(primary_a_host, "update", "--restart=no", f"{project_a}-redis")
            inner(primary_a_host, "kill", "--signal=KILL", f"{project_a}-redis")
            eventually(
                lambda: inner(primary_a_host, "inspect", "--format", "{{.State.Running}}", f"{project_a}-redis").stdout.strip() == "false",
                "killed Redis A primary stopped", timeout=10, interval=0.1,
            )
            time.sleep(12)
            for index in range(3):
                if index == primary_a_index:
                    continue
                role = redis_cli(
                    tls_a, aliases[index], 6379, ["ROLE"],
                    username="admin", password=secrets_a["creds"]["adminPassword"], expected_ok=False,
                ).splitlines()
                assert role and role[0] == "slave", (aliases[index], role)
            for host in sentinel_stop_hosts:
                inner(host, "start", f"{project_a}-sentinel")
            eventually(
                lambda: cluster_info(redis_a)
                if cluster_info(redis_a)["observed"]
                and (cluster_info(redis_a)["observed"].get("sentinelQuorum") is True)
                and cluster_info(redis_a)["observed"].get("leaderName")
                and cluster_info(redis_a)["observed"].get("leaderName") != primary_a["memberName"]
                else None,
                "Redis A promotion after Sentinel majority restored", timeout=90, interval=0.5,
            )
            inner(primary_a_host, "start", f"{project_a}-redis")
            recovered_a = wait_redis_healthy(redis_a, timeout=120)
            assert sorted(m["actualRole"] for m in recovered_a["members"]) == ["primary", "replica", "replica"]
            final_master_a = member_alias(primary_member(redis_a))
            assert redis_cli(
                tls_a, final_master_a, 6379, ["SET", "redis:after-majority", "ok"],
                username="app_a", password=secrets_a["creds"]["clientPassword"],
            ) == "OK"
            print("Sentinel majority loss did not promote a replica; restoring majority recovered failover and writes", flush=True)

            if os.getenv("HA_REDIS_BROWSER") == "1":
                subprocess.run(
                    ["node", "tests/e2e/redis-browser.mjs"], check=True,
                    env={
                        **os.environ,
                        "HA_REDIS_TEST_ORIGIN": origin,
                        "HA_REDIS_TEST_EMAIL": credentials["email"],
                        "HA_REDIS_TEST_PASSWORD": credentials["password"],
                    },
                )
        except Exception:
            logs = docker("logs", panel, check=False)
            combined = logs.stdout + logs.stderr
            for secret in (token, auth_secret, master_key, credentials["password"]):
                combined = combined.replace(secret, "[redacted]")
            print(combined[-5000:], flush=True)
            raise
        finally:
            for name in (f"{PREFIX}-ledger-a", panel, *hosts):
                docker("rm", "-fv", name, check=False)
            docker("volume", "rm", volume, check=False)
            docker("network", "rm", front, check=False)


if __name__ == "__main__":
    experiment()
