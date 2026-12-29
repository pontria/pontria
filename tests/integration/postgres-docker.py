"""PostgreSQL HA PostgreSQL HA lab. It uses only disposable local Docker resources."""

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
import urllib.error
import urllib.request
import uuid

PREFIX = f"ha-postgres-{uuid.uuid4().hex[:9]}"
PANEL_IMAGE = os.getenv("HA_POSTGRES_IMAGE", "ha-manager:dev-postgres")
HOST_IMAGE = os.getenv("HA_POSTGRES_HOST_IMAGE", "ha-manager:orchestration-lab")
PATRONI_IMAGE = "ha-manager:lab-patroni"
ETCD_DIGEST_REF = "quay.io/coreos/etcd@sha256:6ae247c7666ceec554c51ba1f9bc8dd2212f975370dbd65710c9ca0e36ae1fff"
ETCD_LOCAL_TAG = "quay.io/coreos/etcd:v3.6.11"


def docker(*args, check=True, stdin=None, binary=False, env=None):
    return subprocess.run(
        ["docker", *args],
        check=check,
        capture_output=True,
        env=env,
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


def experiment(access_test=None, databases=None, extra_env=None, lab_setup=None):
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        panel_port = listener.getsockname()[1]
    origin = f"http://127.0.0.1:{panel_port}"
    front = f"{PREFIX}-front"
    volume = f"{PREFIX}-data"
    panel = f"{PREFIX}-panel"
    ledger_client = f"{PREFIX}-ledger"
    hosts = [f"{PREFIX}-one", f"{PREFIX}-two", f"{PREFIX}-three"]
    aliases = ["node-one", "node-two", "node-three"]
    token = secrets.token_urlsafe(32)
    auth_secret = secrets.token_urlsafe(40)
    master_key = base64.b64encode(secrets.token_bytes(32)).decode()
    credentials = {"email": "admin@example.invalid", "password": secrets.token_urlsafe(32)}
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(path, data=None, expected=200, headers=None, method=None, raw=False):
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
            return response.read().decode() if raw else json.load(response)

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

    def authorize(host, key):
        docker(
            "exec", "-i", host, "/bin/sh", "-c",
            "cat > /home/labssh/.ssh/authorized_keys",
            stdin=f"{key}\n",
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

    def wait_cluster_healthy(cluster_id, timeout=120):
        def healthy():
            current = cluster_info(cluster_id)
            return current if current["health"] == "healthy" and current["status"] == "ready" else None
        return eventually(healthy, "healthy cluster", timeout=timeout, interval=0.5)

    def primary_member(cluster_id):
        current = cluster_info(cluster_id)
        primaries = [m for m in current["members"] if m["actualRole"] == "primary"]
        assert len(primaries) == 1, current["members"]
        return primaries[0]

    def load_image(host, ref, tag):
        tar = docker("save", ref, binary=True).stdout
        output = docker(
            "exec", "-i", host, "docker", "--host", "unix:///var/run/docker.sock", "load",
            stdin=tar, binary=True,
        ).stdout
        if isinstance(output, bytes):
            output = output.decode()
        loaded_id = None
        for line in output.splitlines():
            if "Loaded image ID:" in line:
                loaded_id = line.split("Loaded image ID:")[1].strip()
            elif "Loaded image:" in line:
                loaded_id = tag
        if loaded_id and loaded_id.startswith("sha256:"):
            inner(host, "tag", loaded_id, tag)
        return output

    def read_cluster_secrets(cluster_id):
        script = (
            "import { database, resolveSecret } from '@ha-manager/db';"
            "const db = await database();"
            "const c = await db.cluster.findUnique({ where: { id: process.argv[1] } });"
            "const creds = JSON.parse((await resolveSecret(c.workspaceId, c.credentialsSecretId)).toString('utf8'));"
            "const pki = JSON.parse((await resolveSecret(c.workspaceId, c.pkiSecretId)).toString('utf8'));"
            "console.log(JSON.stringify({ password: creds.databases[0].password, role: creds.databases[0].ownerRole, db: creds.databases[0].name, superuserPassword: creds.superuserPassword, ca: pki.caCert }));"
        )
        output = docker(
            "exec", panel, "node", "--input-type=module", "--import", "tsx", "-e", script, cluster_id
        ).stdout
        return json.loads(output.strip().splitlines()[-1])

    with tempfile.TemporaryDirectory(prefix=PREFIX) as directory:
        ca_dir = pathlib.Path(directory) / "ca"
        ca_dir.mkdir(mode=0o755)
        variables = pathlib.Path(directory) / "panel.env"
        variables.touch(mode=0o600)
        variables.write_text("\n".join((
            f"BETTER_AUTH_URL={origin}", f"BETTER_AUTH_SECRET={auth_secret}",
            f"HA_MASTER_KEY={master_key}", f"HA_BOOTSTRAP_TOKEN={token}",
            *(f"{key}={value}" for key, value in (extra_env or {}).items()), "",
        )), encoding="utf8")

        def psql(host_alias, role, password, dbname, sql, port=5432, sslmode="verify-full", expected=0, ca_path=None, direct=False):
            result = docker(
                "run", "--rm", "--network", front,
                "-v", f"{ca_path or ca_dir}:/ca:ro",
                "-e", "PGPASSWORD",
                "-e", f"PGSSLMODE={sslmode}",
                "-e", "PGCONNECT_TIMEOUT=3",
                *(["-e", "PGSSLNEGOTIATION=direct", "-e", "PGCHANNELBINDING=disable"] if direct else []),
                *([] if sslmode == "disable" else ["-e", "PGSSLROOTCERT=/ca/ca.crt"]),
                "--entrypoint", "/usr/lib/postgresql/18/bin/psql",
                PATRONI_IMAGE,
                "-h", host_alias, "-p", str(port), "-U", role, "-d", dbname,
                "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql,
                check=False,
                env={**os.environ, "PGPASSWORD": password},
            )
            if expected == 0:
                assert result.returncode == 0, (host_alias, result.stderr, result.stdout)
            else:
                assert result.returncode != 0, (host_alias, result.stdout)
            return result.stdout.strip()

        try:
            docker("network", "create", "--label", "com.ha-manager.lab=postgres", front)
            docker("volume", "create", "--label", "com.ha-manager.lab=postgres", volume)
            for host, alias in zip(hosts, aliases):
                docker("run", "-d", "--name", host, "--privileged", "--network", front,
                       "--network-alias", alias, "-e", "LAB_SSH_PORT=22", HOST_IMAGE)
            for host in hosts:
                eventually(
                    lambda host=host: inner(host, "version", "--format", "{{.Server.Version}}").stdout.strip(),
                    "Docker inside lab host", timeout=50,
                )
            print("Three disposable hosts with Docker Engine are ready", flush=True)
            etcd_id = docker("image", "inspect", ETCD_DIGEST_REF, "--format", "{{.Id}}").stdout.strip()
            for host in hosts:
                started = time.monotonic()
                load_image(host, PATRONI_IMAGE, PATRONI_IMAGE)
                load_image(host, ETCD_DIGEST_REF, ETCD_LOCAL_TAG)
                inner(host, "tag", etcd_id, ETCD_LOCAL_TAG)
                print(f"Images loaded on {host} in {time.monotonic() - started:.1f}s", flush=True)
            docker("run", "-d", "--name", panel, "--env-file", str(variables), "--network", front,
                   "-p", f"127.0.0.1:{panel_port}:3000", "--mount", f"source={volume},target=/data", PANEL_IMAGE)
            eventually(ready, "worker readiness", timeout=75)
            call("/setup", {**credentials, "token": token, "name": "Test administrator", "workspaceName": "Lab PostgreSQL"}, expected=201)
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

            def desired_cluster(name, base_ports=None, mode="synchronous", strict=True, databases=None):
                pg_port, patroni_port, client_port, peer_port = base_ports or (5432, 8008, 2379, 2380)
                suffix = "" if base_ports is None else "-b"
                return {
                    "engine": "pg", "name": name, "versionRef": "catalog:postgres-18.7",
                    "placement": [
                        {"serverId": server["id"], "memberName": f"pg-{i + 1}{suffix}", "pgPort": pg_port, "patroniPort": patroni_port}
                        for i, server in enumerate(servers)
                    ],
                    "consensus": [
                        {"serverId": server["id"], "name": f"etcd-{i + 1}{suffix}", "clientPort": client_port, "peerPort": peer_port}
                        for i, server in enumerate(servers)
                    ],
                    "replication": (
                        {"mode": "asynchronous", "maximumLagOnFailoverBytes": 4096}
                        if mode == "asynchronous" else
                        {"mode": "synchronous", "synchronousNodeCount": 1, "strict": strict, "maximumLagOnFailoverBytes": 4096}
                    ),
                    "fencing": {"watchdogMode": "auto"},
                    "resources": {"memoryLimitMiB": 768, "cpuLimit": 1.5, "diskGiB": 10},
                    "tls": {"enabled": True},
                    "databases": databases if databases is not None else [{"name": "lab_jobs", "ownerRole": "lab_jobs_owner"}],
                }

            if lab_setup:
                lab_setup(
                    front=front, hosts=hosts, aliases=aliases, servers=servers,
                    panel=panel, directory=directory, inner=inner, docker=docker,
                    origin=origin, call=call,
                )

            # Plan validation and initial bootstrap.
            cluster_id = str(uuid.uuid4())
            desired = desired_cluster("pg-lab", databases=databases)
            blocked_watchdog = plan({
                "kind": "cluster.apply", "resourceId": str(uuid.uuid4()), "baseGeneration": 1,
                "desired": {**desired, "name": "pg-watchdog", "fencing": {"watchdogMode": "required"}},
            })
            assert "E_PREFLIGHT_INVALID" in blocked_watchdog["blockingChecks"], blocked_watchdog
            intent = {"kind": "cluster.apply", "resourceId": cluster_id, "baseGeneration": 1, "desired": desired}
            prepared = plan(intent, key="postgres-plan")
            assert prepared["blockingChecks"] == [], prepared
            assert plan(intent, key="postgres-plan")["planId"] == prepared["planId"]
            apply_plan(prepared, expected=422, confirmed=False)
            accepted = apply_plan(prepared, key="postgres-apply")
            assert apply_plan(prepared, key="postgres-apply")["operationId"] == accepted["operationId"]
            wait_operation(accepted["operationId"], timeout=240)
            cluster = wait_cluster_healthy(cluster_id, timeout=60)
            assert cluster["observedGeneration"] == 1, cluster
            assert len(cluster["members"]) == 3 and len(cluster["consensus"]) == 3
            roles = sorted(member["actualRole"] for member in cluster["members"])
            assert roles == ["primary", "replica", "replica"], roles
            assert all(member["state"] in ("streaming", "running") for member in cluster["members"])
            assert all(member["state"] == "healthy" for member in cluster["consensus"])
            initial_primary = primary_member(cluster_id)
            primary_alias = aliases[[s["id"] for s in servers].index(initial_primary["serverId"])]
            secrets_data = read_cluster_secrets(cluster_id)
            ca_dir.joinpath("ca.crt").write_text(secrets_data["ca"], encoding="utf8")
            print("Three-node etcd quorum, Patroni primary and two streaming replicas ready", flush=True)

            # TLS + SCRAM client SQL validation.
            sql_proof = psql(primary_alias, secrets_data["role"], secrets_data["password"], secrets_data["db"],
                             "SELECT current_user, ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()")
            assert sql_proof == f"{secrets_data['role']}|t", sql_proof
            psql(primary_alias, secrets_data["role"], "wrong-password", secrets_data["db"], "SELECT 1", expected=1)
            psql(primary_alias, secrets_data["role"], secrets_data["password"], secrets_data["db"], "SELECT 1", sslmode="disable", expected=1)
            psql(primary_alias, secrets_data["role"], secrets_data["password"], secrets_data["db"],
                 "CREATE TABLE IF NOT EXISTS ledger (id bigint PRIMARY KEY, payload text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()); "
                 "INSERT INTO ledger(id, payload) VALUES (1, 'initial') ON CONFLICT (id) DO NOTHING;")
            system_identifier = psql(primary_alias, secrets_data["role"], secrets_data["password"], secrets_data["db"],
                                     "SELECT system_identifier FROM pg_control_system()")
            print("Client SQL over TLS verify-full with SCRAM role validation and plaintext refusal passed", flush=True)

            if access_test:
                extra_host = f"{PREFIX}-proxy"
                hosts.append(extra_host)
                aliases.append("node-proxy")
                docker("run", "-d", "--name", extra_host, "--privileged", "--network", front,
                       "--network-alias", aliases[-1], "-e", "LAB_SSH_PORT=22", HOST_IMAGE)
                eventually(lambda: inner(extra_host, "version", "--format", "{{.Server.Version}}").stdout.strip(),
                           "Docker on the proxy-only lab host", timeout=50)
                eventually(lambda: docker("exec", extra_host, "test", "-f", "/run/sshd/orchestration_host.pub").returncode == 0,
                           "SSH host key on the proxy-only host", timeout=20)
                server = call("/servers", {
                    "name": aliases[-1], "address": aliases[-1], "port": 22, "username": "labssh", "route": "direct",
                    "cidr": network_cidr, "failureDomain": "zone-d", "bastionId": None,
                }, expected=201)
                authorize(extra_host, server["connection"]["publicKey"])
                call(f"/servers/{server['id']}/verify-host-key", host_identity(extra_host))
                diagnostic(server["id"])
                servers.append(server)
                access_test(
                    call=call, plan=plan, apply_plan=apply_plan, wait_operation=wait_operation,
                    ready=ready, diagnostic=diagnostic, inner=inner, docker=docker,
                    psql=psql, panel=panel, origin=origin, credentials=credentials,
                    directory=directory, hosts=hosts, aliases=aliases, servers=servers,
                    cluster_id=cluster_id, secrets_data=secrets_data, primary_member=primary_member,
                )
                return

            # Re-apply identical desired state: no initdb, same system identifier, volumes retained.
            project = f"ha-pg-{cluster_id.replace('-', '')[:12]}"
            container_before = inner(hosts[0], "inspect", "--format", "{{.Id}}", f"{project}-patroni").stdout.strip()
            reapply = plan({
                "kind": "cluster.apply", "resourceId": cluster_id,
                "baseGeneration": cluster["generation"], "desired": desired,
            })
            assert reapply["blockingChecks"] == [], reapply
            wait_operation(apply_plan(reapply)["operationId"], timeout=180)
            cluster = wait_cluster_healthy(cluster_id)
            assert cluster["generation"] == 2, cluster
            container_after = inner(hosts[0], "inspect", "--format", "{{.Id}}", f"{project}-patroni").stdout.strip()
            assert container_before == container_after, "Re-apply recreated the Patroni container"
            primary = primary_member(cluster_id)
            primary_alias = aliases[[s["id"] for s in servers].index(primary["serverId"])]
            assert psql(primary_alias, secrets_data["role"], secrets_data["password"], secrets_data["db"],
                        "SELECT system_identifier FROM pg_control_system()") == system_identifier
            assert psql(primary_alias, secrets_data["role"], secrets_data["password"], secrets_data["db"],
                        "SELECT payload FROM ledger WHERE id = 1") == "initial"
            print("Re-apply retained data, system identifier, container and volumes without initdb", flush=True)

            # Controlled switchover via Patroni API (candidate must be sync_standby in sync mode).
            def observed_roles(current):
                return {
                    member["name"]: member.get("patroniRole")
                    for member in ((current.get("observed") or {}).get("members") or [])
                    if isinstance(member, dict)
                }
            def sync_standby_target(current):
                roles = observed_roles(current)
                for member in current["members"]:
                    if member["actualRole"] == "replica" and roles.get(member["memberName"]) == "sync_standby":
                        return member
                return None
            switch_target = eventually(
                lambda: sync_standby_target(cluster_info(cluster_id)),
                "eligible sync standby candidate", timeout=30, interval=0.5,
            )
            non_eligible = next(m for m in cluster["members"] if m["actualRole"] == "replica" and m["memberName"] != switch_target["memberName"])
            blocked_switch = plan({
                "kind": "cluster.switchover", "resourceId": cluster_id,
                "baseGeneration": cluster["generation"], "desired": {"targetMember": non_eligible["memberName"]},
            })
            assert "E_PREFLIGHT_INVALID" in blocked_switch["blockingChecks"], blocked_switch
            switch_plan = plan({
                "kind": "cluster.switchover", "resourceId": cluster_id,
                "baseGeneration": cluster["generation"], "desired": {"targetMember": switch_target["memberName"]},
            })
            assert switch_plan["blockingChecks"] == [], switch_plan
            wait_operation(apply_plan(switch_plan)["operationId"], timeout=120)
            after_switch = wait_cluster_healthy(cluster_id, timeout=60)
            assert primary_member(cluster_id)["memberName"] == switch_target["memberName"], after_switch
            print("Patroni switchover moved the primary to the requested healthy replica", flush=True)

            # Restart a replica via Patroni API.
            after_switch = cluster_info(cluster_id)
            restart_target = next(m for m in after_switch["members"] if m["actualRole"] == "replica")
            restart_plan = plan({
                "kind": "cluster.restart", "resourceId": cluster_id,
                "baseGeneration": after_switch["generation"], "desired": {"targetMember": restart_target["memberName"]},
            })
            assert restart_plan["blockingChecks"] == [], restart_plan
            wait_operation(apply_plan(restart_plan)["operationId"], timeout=150)
            cluster = wait_cluster_healthy(cluster_id, timeout=90)
            assert any(m["memberName"] == restart_target["memberName"] and m["actualRole"] == "replica" for m in cluster["members"])
            print("Controlled restart of one replica preserved topology and streaming", flush=True)

            # Network partition of one replica host.
            current_primary = primary_member(cluster_id)
            partition_index = next(
                i for i, server in enumerate(servers)
                if server["id"] != current_primary["serverId"]
            )
            docker("network", "disconnect", front, hosts[partition_index])
            degraded = eventually(
                lambda: cluster_info(cluster_id) if cluster_info(cluster_id)["health"] != "healthy" else None,
                "degraded observation on partition", timeout=35, interval=0.5,
            )
            assert degraded["health"] in ("degraded", "unhealthy"), degraded
            assert primary_member(cluster_id)["serverId"] == current_primary["serverId"]
            docker("network", "connect", "--alias", aliases[partition_index], front, hosts[partition_index])
            wait_cluster_healthy(cluster_id, timeout=75)
            print("Replica network partition observed as degraded without promoting a second leader", flush=True)

            # etcd one member down, then quorum loss and safe recovery.
            current_primary = primary_member(cluster_id)
            primary_index = [s["id"] for s in servers].index(current_primary["serverId"])
            etcd_hosts = [i for i in range(3) if i != primary_index]
            inner(hosts[etcd_hosts[0]], "stop", f"{project}-etcd")
            degraded_etcd = eventually(
                lambda: cluster_info(cluster_id) if cluster_info(cluster_id)["observed"] and cluster_info(cluster_id)["observed"].get("etcdHealthy") == ["etcd-" + str(i + 1) for i in range(3) if i != etcd_hosts[0]] else None,
                "etcd one member down", timeout=30, interval=0.5,
            )
            assert degraded_etcd["observed"]["etcdQuorum"] is True, degraded_etcd["observed"]
            inner(hosts[etcd_hosts[1]], "stop", f"{project}-etcd")
            lost = eventually(
                lambda: cluster_info(cluster_id) if cluster_info(cluster_id)["observed"] and cluster_info(cluster_id)["observed"].get("etcdQuorum") is False else None,
                "etcd quorum loss", timeout=35, interval=0.5,
            )
            assert lost["health"] in ("unhealthy", "degraded", "unknown"), lost
            time.sleep(12)
            after_loss = cluster_info(cluster_id)
            assert after_loss["health"] != "healthy", after_loss
            leaders = (after_loss.get("observed") or {}).get("leaders") or []
            assert len(leaders) <= 1, leaders
            for host in [hosts[etcd_hosts[0]], hosts[etcd_hosts[1]]]:
                inner(host, "start", f"{project}-etcd")
            wait_cluster_healthy(cluster_id, timeout=120)
            recovered_primary = primary_member(cluster_id)
            recovered_alias = aliases[[s["id"] for s in servers].index(recovered_primary["serverId"])]
            assert psql(recovered_alias, secrets_data["role"], secrets_data["password"], secrets_data["db"],
                        "SELECT payload FROM ledger WHERE id = 1") == "initial"
            print("etcd one failure tolerated; quorum loss reported unsafe; recovery restored a single healthy primary", flush=True)

            # Failover with Control Plane and worker unavailable, using a continuous transaction ledger.
            cluster = wait_cluster_healthy(cluster_id)
            current_primary = primary_member(cluster_id)
            primary_index = [s["id"] for s in servers].index(current_primary["serverId"])
            ledger_script = (
                "import os, sys, time, psycopg2\n"
                "hosts = sys.argv[1:]\n"
                "out = open('/out/ledger.log', 'a', buffering=1)\n"
                "i = 1000\n"
                "end = time.time() + 240\n"
                "while time.time() < end:\n"
                "    for host in hosts:\n"
                "        conn = None\n"
                "        try:\n"
                "            conn = psycopg2.connect(host=host, port=5432, dbname='lab_jobs', user=os.environ['LEDGER_USER'], password=os.environ['LEDGER_PASSWORD'], sslmode='verify-full', sslrootcert='/ca/ca.crt', connect_timeout=1)\n"
                "            conn.autocommit = True\n"
                "            cur = conn.cursor()\n"
                "            cur.execute('SELECT pg_is_in_recovery()')\n"
                "            if cur.fetchone()[0]:\n"
                "                conn.close(); continue\n"
                "            i += 1\n"
                "            cur.execute('INSERT INTO ledger(id, payload) VALUES (%s, %s)', (i, 'live'))\n"
                "            out.write(f'{time.time():.3f} confirmed {i} {host}\\n')\n"
                "            conn.close()\n"
                "            break\n"
                "        except Exception:\n"
                "            try:\n"
                "                if conn: conn.close()\n"
                "            except Exception:\n"
                "                pass\n"
                "    time.sleep(0.08)\n"
            )
            docker(
                "run", "-d", "--name", ledger_client, "--network", front,
                "-v", f"{ca_dir}:/ca:ro", "-v", f"{directory}:/out",
                "-e", f"LEDGER_USER={secrets_data['role']}", "-e", f"LEDGER_PASSWORD={secrets_data['password']}",
                "--entrypoint", "python3", PATRONI_IMAGE, "-c", ledger_script,
                aliases[0], aliases[1], aliases[2],
            )
            ledger_path = pathlib.Path(directory) / "ledger.log"

            def confirmed_count():
                if not ledger_path.exists():
                    return 0
                return len([line for line in ledger_path.read_text().splitlines() if " confirmed " in line])

            eventually(lambda: confirmed_count() >= 3, "ledger confirmations before failover", timeout=25, interval=0.3)
            docker("stop", panel)
            primary_host = hosts[primary_index]
            inner(primary_host, "update", "--restart=no", f"{project}-patroni")
            inner(primary_host, "kill", "--signal=KILL", f"{project}-patroni")
            eventually(
                lambda: inner(primary_host, "inspect", "--format", "{{.State.Running}}", f"{project}-patroni").stdout.strip() == "false",
                "killed primary stopped", timeout=10, interval=0.1,
            )
            kill_at = time.time()
            def confirmed_after_kill():
                if not ledger_path.exists():
                    return None
                for line in ledger_path.read_text().splitlines():
                    parts = line.split()
                    if len(parts) == 4 and parts[1] == "confirmed" and float(parts[0]) > kill_at:
                        return line
                return None
            new_confirmation = eventually(confirmed_after_kill, "failover transaction confirmation without Control Plane", timeout=90, interval=0.3)
            rto_ms = (float(new_confirmation.split()[0]) - kill_at) * 1000
            new_primary_alias = new_confirmation.split()[3]
            inner(primary_host, "start", f"{project}-patroni")
            docker("start", panel)
            eventually(ready, "worker readiness after failover", timeout=75)
            cluster = wait_cluster_healthy(cluster_id, timeout=120)
            primary_after = primary_member(cluster_id)
            assert primary_after["serverName"] == new_primary_alias or aliases[[s["id"] for s in servers].index(primary_after["serverId"])] == new_primary_alias
            old_alias = aliases[primary_index]
            old_member = next(m for m in cluster["members"] if m["serverName"] == old_alias)
            assert old_member["actualRole"] == "replica", old_member
            assert old_member["state"] == "streaming", old_member
            confirmed_before = []
            for line in ledger_path.read_text().splitlines():
                parts = line.split()
                if len(parts) == 4 and parts[1] == "confirmed" and float(parts[0]) < kill_at:
                    confirmed_before.append(int(parts[2]))
            present = set(int(value) for value in psql(
                new_primary_alias, secrets_data["role"], secrets_data["password"], secrets_data["db"],
                "SELECT id FROM ledger WHERE id >= 1000 ORDER BY id",
            ).splitlines() if value.strip())
            missing = [value for value in confirmed_before if value not in present]
            assert not missing, f"Strict synchronous failover lost confirmed transactions: {missing}"
            print(
                f"Failover without Control Plane: RTO {rto_ms:.0f} ms, RPO 0/{len(confirmed_before)} confirmed transactions, "
                f"new primary {primary_after['memberName']}, old primary rejoined as streaming replica",
                flush=True,
            )
            docker("rm", "-f", ledger_client, check=False)

            # Cross-cluster isolation and asynchronous policy.
            async_id = str(uuid.uuid4())
            async_desired = desired_cluster(
                "pg-async", base_ports=(5433, 8009, 2381, 2382), mode="asynchronous",
                databases=[{"name": "async_jobs", "ownerRole": "async_owner"}],
            )
            async_plan = plan({
                "kind": "cluster.apply", "resourceId": async_id, "baseGeneration": 1, "desired": async_desired,
            })
            assert async_plan["blockingChecks"] == [], async_plan
            wait_operation(apply_plan(async_plan)["operationId"], timeout=240)
            async_cluster = wait_cluster_healthy(async_id, timeout=60)
            assert async_cluster["observed"]["replication"] == "asynchronous"
            assert sorted(m["actualRole"] for m in async_cluster["members"]) == ["primary", "replica", "replica"]
            async_project = f"ha-pg-{async_id.replace('-', '')[:12]}"
            assert async_project != project
            async_primary = primary_member(async_id)
            async_alias = aliases[[s["id"] for s in servers].index(async_primary["serverId"])]
            async_secret = read_cluster_secrets(async_id)
            async_ca_dir = pathlib.Path(directory) / "ca2"
            async_ca_dir.mkdir(mode=0o755)
            async_ca_dir.joinpath("ca.crt").write_text(async_secret["ca"], encoding="utf8")
            assert async_secret["password"] != secrets_data["password"]
            assert psql(async_alias, async_secret["role"], async_secret["password"], async_secret["db"],
                        "SELECT current_database() || '|' || current_user", port=5433, ca_path=async_ca_dir) == f"async_jobs|async_owner"
            assert psql(primary_after["serverName"], secrets_data["role"], secrets_data["password"], secrets_data["db"],
                        "SELECT payload FROM ledger WHERE id = 1") == "initial"
            print("Second cluster on distinct ports/namespaces/volumes/secrets: asynchronous policy and isolation passed", flush=True)

            # Failover of the asynchronous cluster: writes are subject to async policy, measured in lab.
            psql(async_alias, async_secret["role"], async_secret["password"], async_secret["db"],
                 "CREATE TABLE IF NOT EXISTS async_ledger (id bigint PRIMARY KEY, payload text NOT NULL)", port=5433, ca_path=async_ca_dir)
            async_client = f"{PREFIX}-async-ledger"
            async_script = (
                "import os, sys, time, psycopg2\n"
                "hosts = sys.argv[1:]\n"
                "out = open('/out/async-ledger.log', 'a', buffering=1)\n"
                "i = 2000\n"
                "end = time.time() + 180\n"
                "while time.time() < end:\n"
                "    for host in hosts:\n"
                "        conn = None\n"
                "        try:\n"
                "            conn = psycopg2.connect(host=host, port=5433, dbname='async_jobs', user=os.environ['LEDGER_USER'], password=os.environ['LEDGER_PASSWORD'], sslmode='verify-full', sslrootcert='/ca/ca.crt', connect_timeout=1)\n"
                "            conn.autocommit = True\n"
                "            cur = conn.cursor()\n"
                "            cur.execute('SELECT pg_is_in_recovery()')\n"
                "            if cur.fetchone()[0]:\n"
                "                conn.close(); continue\n"
                "            i += 1\n"
                "            cur.execute('INSERT INTO async_ledger(id, payload) VALUES (%s, %s)', (i, 'live'))\n"
                "            out.write(f'{time.time():.3f} confirmed {i} {host}\\n')\n"
                "            conn.close()\n"
                "            break\n"
                "        except Exception:\n"
                "            try:\n"
                "                if conn: conn.close()\n"
                "            except Exception:\n"
                "                pass\n"
                "    time.sleep(0.08)\n"
            )
            docker(
                "run", "-d", "--name", async_client, "--network", front,
                "-v", f"{async_ca_dir}:/ca:ro", "-v", f"{directory}:/out",
                "-e", f"LEDGER_USER={async_secret['role']}", "-e", f"LEDGER_PASSWORD={async_secret['password']}",
                "--entrypoint", "python3", PATRONI_IMAGE, "-c", async_script,
                aliases[0], aliases[1], aliases[2],
            )
            async_ledger_path = pathlib.Path(directory) / "async-ledger.log"
            def async_count():
                return len([line for line in async_ledger_path.read_text().splitlines() if " confirmed " in line]) if async_ledger_path.exists() else 0
            eventually(lambda: async_count() >= 3, "async ledger confirmations", timeout=25, interval=0.3)
            async_primary = primary_member(async_id)
            async_primary_index = [s["id"] for s in servers].index(async_primary["serverId"])
            async_host = hosts[async_primary_index]
            inner(async_host, "update", "--restart=no", f"{async_project}-patroni")
            inner(async_host, "kill", "--signal=KILL", f"{async_project}-patroni")
            eventually(
                lambda: inner(async_host, "inspect", "--format", "{{.State.Running}}", f"{async_project}-patroni").stdout.strip() == "false",
                "async primary stopped", timeout=10, interval=0.1,
            )
            async_kill_at = time.time()
            def async_confirmed_after():
                if not async_ledger_path.exists():
                    return None
                for line in async_ledger_path.read_text().splitlines():
                    parts = line.split()
                    if len(parts) == 4 and parts[1] == "confirmed" and float(parts[0]) > async_kill_at:
                        return line
                return None
            async_new = eventually(async_confirmed_after, "async failover confirmation", timeout=90, interval=0.3)
            async_rto = (float(async_new.split()[0]) - async_kill_at) * 1000
            async_new_alias = async_new.split()[3]
            inner(async_host, "start", f"{async_project}-patroni")
            wait_cluster_healthy(async_id, timeout=120)
            async_after = wait_cluster_healthy(async_id, timeout=60)
            async_old_member = next(m for m in async_after["members"] if m["serverName"] == aliases[async_primary_index])
            assert async_old_member["actualRole"] == "replica", async_old_member
            async_confirmed_before = [
                int(line.split()[2]) for line in async_ledger_path.read_text().splitlines()
                if len(line.split()) == 4 and line.split()[1] == "confirmed" and float(line.split()[0]) < async_kill_at
            ]
            async_present = set(int(value) for value in psql(
                async_new_alias, async_secret["role"], async_secret["password"], async_secret["db"],
                "SELECT id FROM async_ledger ORDER BY id", port=5433, ca_path=async_ca_dir,
            ).splitlines() if value.strip())
            async_missing = [value for value in async_confirmed_before if value not in async_present]
            print(
                f"Asynchronous failover: RTO {async_rto:.0f} ms, RPO measured {len(async_missing)}/{len(async_confirmed_before)} "
                f"(async policy does not guarantee zero loss), old primary rejoined",
                flush=True,
            )

            if os.getenv("HA_POSTGRES_BROWSER") == "1":
                subprocess.run(
                    ["node", "tests/e2e/postgres-browser.mjs"], check=True,
                    env={
                        **os.environ, "HA_POSTGRES_TEST_ORIGIN": origin,
                        "HA_POSTGRES_TEST_EMAIL": credentials["email"],
                        "HA_POSTGRES_TEST_PASSWORD": credentials["password"],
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
            for name in (f"{PREFIX}-async-ledger", ledger_client, panel, *hosts):
                docker("rm", "-fv", name, check=False)
            docker("volume", "rm", volume, check=False)
            docker("network", "rm", front, check=False)


if __name__ == "__main__":
    experiment()
