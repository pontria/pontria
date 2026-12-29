"""campaign integrated local reversible campaign: multi-app, load p95/p99, PG failover."""

import hashlib
import io
import json
import os
import pathlib
import runpy
import subprocess
import tarfile
import time
import uuid

os.environ.setdefault("HA_POSTGRES_IMAGE", os.getenv("HA_CAMPAIGN_IMAGE", "ha-manager:dev-lifecycle"))
lab = runpy.run_path(str(pathlib.Path(__file__).with_name("postgres-docker.py")))
docker = lab["docker"]
eventually = lab["eventually"]
experiment = lab["experiment"]

PREFIX = f"ha-campaign-{uuid.uuid4().hex[:9]}"
PATRONI_IMAGE = "ha-manager:lab-patroni"
REDIS_DIGEST_REF = "redis:8.4.10@sha256:e27dca3017a2e3f5d4aae584ad19e44657ffcb9ec0d39baabba471ea3946a2e6"


def access_test(
    call, plan, apply_plan, wait_operation, ready, diagnostic, inner, docker,
    psql, panel, origin, credentials, directory, hosts, aliases, servers,
    cluster_id, secrets_data, primary_member,
):
    def panel_js(code, *args):
        result = subprocess.run(
            ["docker", "exec", panel, "node", "--input-type=module", "--import", "tsx", "-e", code, *args],
            capture_output=True, text=True,
        )
        if result.returncode != 0:
            raise AssertionError(("panel script failed", result.stderr[-2000:]))
        return result.stdout.strip().splitlines()[-1]

    def load_image(host, ref, tag):
        tar = docker("save", ref, binary=True).stdout
        output = docker(
            "exec", "-i", host, "docker", "--host", "unix:///var/run/docker.sock",
            "load", stdin=tar, binary=True,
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

    def read_cluster(cluster_id):
        code = (
            "import { database, resolveSecret } from '@ha-manager/db';"
            "const db=await database();"
            "const c=await db.cluster.findUnique({where:{id:process.argv[1]}});"
            "const creds=JSON.parse((await resolveSecret(c.workspaceId,c.credentialsSecretId)).toString('utf8'));"
            "const pki=JSON.parse((await resolveSecret(c.workspaceId,c.pkiSecretId)).toString('utf8'));"
            "console.log(JSON.stringify({creds,pki}));"
        )
        return json.loads(panel_js(code, cluster_id))

    resource_samples: dict[str, object] = {}

    def sample_resources(label: str):
        hosts_sample: dict[str, object] = {}
        host_totals: dict[str, object] = {}
        totals = docker(
            "stats", "--no-stream",
            "--format", "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.BlockIO}}|{{.NetIO}}|{{.PIDs}}",
            *hosts[:3],
        ).stdout
        for line in totals.splitlines():
            parts = line.split("|")
            if len(parts) >= 6:
                host_totals[parts[0]] = {
                    "cpu_percent": parts[1],
                    "mem_usage": parts[2],
                    "block_io": parts[3],
                    "net_io": parts[4],
                    "pids": parts[5],
                }
        def cgroup_probe(host, name):
            result = inner(
                host, "exec", name, "sh", "-c",
                "cat /sys/fs/cgroup/memory.current 2>/dev/null; echo __SPLIT__; "
                "grep '^usage_usec' /sys/fs/cgroup/cpu.stat 2>/dev/null; echo __SPLIT__; "
                "cat /sys/fs/cgroup/io.stat 2>/dev/null; echo __SPLIT__; "
                "cat /sys/fs/cgroup/pids.current 2>/dev/null",
                check=False,
            )
            if result.returncode != 0:
                return {}
            parts = result.stdout.split("__SPLIT__")
            if len(parts) < 4:
                return {}
            memory = parts[0].strip()
            cpu_line = parts[1].strip().split()
            usage = cpu_line[1] if len(cpu_line) >= 2 and cpu_line[0] == "usage_usec" else None
            read_bytes = 0
            write_bytes = 0
            seen_io = False
            for line in parts[2].splitlines():
                for entry in line.split()[1:]:
                    if "=" not in entry:
                        continue
                    key, value = entry.split("=", 1)
                    if not value.isdigit():
                        continue
                    if key == "rbytes":
                        read_bytes += int(value)
                        seen_io = True
                    elif key == "wbytes":
                        write_bytes += int(value)
                        seen_io = True
            pids = parts[3].strip()
            return {
                "cgroup_memory_bytes": int(memory) if memory.isdigit() else None,
                "cgroup_cpu_usage_usec": int(usage) if usage and usage.isdigit() else None,
                "cgroup_io_read_bytes": read_bytes if seen_io else None,
                "cgroup_io_write_bytes": write_bytes if seen_io else None,
                "cgroup_pids_current": int(pids) if pids.isdigit() else None,
            }

        for index, host in enumerate(hosts[:3]):
            stats = inner(
                host, "stats", "--no-stream",
                "--format", "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.BlockIO}}|{{.NetIO}}",
                check=False,
            )
            containers = []
            for line in stats.stdout.splitlines():
                parts = line.split("|")
                if len(parts) < 5:
                    continue
                name = parts[0]
                containers.append({
                    "name": name,
                    "cpu_percent": parts[1],
                    "mem_usage": None if parts[2] == "0B / 0B" else parts[2],
                    "block_io": None if parts[3] == "0B / 0B" else parts[3],
                    "net_io": None if parts[4] == "0B / 0B" else parts[4],
                    **cgroup_probe(host, name),
                })
            disk = docker(
                "exec", host, "sh", "-c",
                "df -Pm /var/lib/docker 2>/dev/null | tail -n 1 || df -Pm / | tail -n 1",
                check=False,
            ).stdout.split()
            hosts_sample[f"host{index + 1}"] = {
                "containers": containers,
                "host_total": host_totals.get(host),
                "disk_mib": disk[1:4] if len(disk) >= 4 else [],
            }
        resource_samples[label] = hosts_sample

    def wait_redis_healthy(cid, timeout=100):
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

    for host in hosts[:3]:
        load_image(host, REDIS_DIGEST_REF, "redis:8.4.10")

    redis_ids = []
    for index in range(3):
        redis_id = str(uuid.uuid4())
        name = f"campaign-redis-{index + 1}"
        desired = {
            "engine": "redis", "name": name, "versionRef": "catalog:redis-8.4.10",
            "masterSet": f"campaign-master-{index + 1}",
            "placement": [
                {"serverId": servers[i]["id"], "memberName": f"{name}-m{i + 1}", "dataPort": 6379 + index}
                for i in range(3)
            ],
            "consensus": [
                {"serverId": servers[i]["id"], "name": f"{name}-s{i + 1}", "sentinelPort": 26379 + index}
                for i in range(3)
            ],
            "initialPrimaryHint": f"{name}-m{index + 1}",
            "failover": {"engine": "sentinel", "quorum": 2},
            "persistence": {"aof": True, "appendfsync": "everysec", "rdb": True},
            "writeSafety": {"minReplicasToWrite": 1, "minReplicasMaxLagSeconds": 10},
            "resources": {"maxmemoryMiB": 48, "containerMemoryMiB": 96},
            "evictionPolicy": "noeviction",
            "tls": {"enabled": True},
            "clientUser": f"app_{index + 1}",
        }
        prepared = plan({
            "kind": "cluster.apply", "resourceId": redis_id, "baseGeneration": 1,
            "desired": desired,
        })
        assert prepared["blockingChecks"] == [], prepared
        wait_operation(apply_plan(prepared)["operationId"], timeout=240)
        wait_redis_healthy(redis_id, timeout=90)
        redis_ids.append(redis_id)
    print("campaign 3 PostgreSQL apps and 3 Redis Sentinel clusters coexist and are healthy", flush=True)

    pg = read_cluster(cluster_id)
    output = pathlib.Path(directory)
    pg_ca = output / "campaign-pg-ca.crt"
    pg_ca.write_text(pg["pki"]["caCert"], encoding="utf8")
    pg_apps = []
    pg_hosts = aliases[:3]
    for db in pg["creds"]["databases"]:
        pg_apps.append({
            "name": db["name"],
            "database": db["name"],
            "username": db["ownerRole"],
            "password": db["password"],
        })
    redis_apps = []
    for index, redis_id in enumerate(redis_ids):
        data = read_cluster(redis_id)
        primary = primary_member(redis_id)
        primary_alias = aliases[[s["id"] for s in servers].index(primary["serverId"])]
        ca_file = output / f"campaign-redis-{index}.ca"
        cert_file = output / f"campaign-redis-{index}.crt"
        key_file = output / f"campaign-redis-{index}.key"
        ca_file.write_text(data["pki"]["caCert"], encoding="utf8")
        node = next(iter(data["pki"]["nodes"].values()))
        cert_file.write_text(node["cert"], encoding="utf8")
        key_file.write_text(node["key"], encoding="utf8")
        redis_apps.append({
            "name": f"app_{index + 1}",
            "host": primary_alias,
            "port": 6379 + index,
            "username": data["creds"]["clientUser"],
            "password": data["creds"]["clientPassword"],
            "ca": f"/run/campaign/{ca_file.name}",
            "cert": f"/run/campaign/{cert_file.name}",
            "key": f"/run/campaign/{key_file.name}",
        })

    for app in pg_apps:
        psql(
            pg_hosts[0] if False else aliases[[s["id"] for s in servers].index(primary_member(cluster_id)["serverId"])],
            app["username"], app["password"], app["database"],
            "CREATE TABLE IF NOT EXISTS campaign_load (worker text not null, seq bigint not null, payload text not null, created_at timestamptz default now(), PRIMARY KEY (worker, seq))",
        )

    config = {
        "duration": 75,
        "pg_ca": f"/run/campaign/{pg_ca.name}",
        "pg_hosts": pg_hosts,
        "pg_apps": pg_apps,
        "redis_apps": redis_apps,
    }
    config_path = output / "campaign-config.json"
    config_path.write_text(json.dumps(config), encoding="utf8")
    workload = output / "campaign-workload.py"
    workload.write_text(WORKLOAD, encoding="utf8")
    marker = output / "campaign-started"
    if marker.exists():
        marker.unlink()
    metrics_path = output / "campaign-metrics.json"
    load_name = f"{PREFIX}-load"
    front = next(
        iter(
            json.loads(
                docker(
                    "inspect", hosts[0],
                    "--format", "{{json .NetworkSettings.Networks}}",
                ).stdout
            )
        )
    )
    docker(
        "run", "-d", "--name", load_name, "--network", front,
        "-v", f"{directory}:/run/campaign", "--entrypoint", "python3", PATRONI_IMAGE,
        "/run/campaign/campaign-workload.py",
    )
    try:
        eventually(lambda: marker.exists(), "campaign workload started", timeout=30, interval=0.2)
        time.sleep(3)
        sample_resources("before_failover")
        primary = primary_member(cluster_id)
        primary_alias = aliases[[s["id"] for s in servers].index(primary["serverId"])]
        primary_host = hosts[[s["id"] for s in servers].index(primary["serverId"])]
        project = f"ha-pg-{cluster_id.replace('-', '')[:12]}"
        before_primary = psql(
            primary_alias, pg_apps[0]["username"], pg_apps[0]["password"],
            pg_apps[0]["database"], "SELECT system_identifier FROM pg_control_system()",
        )
        inner(primary_host, "update", "--restart=no", f"{project}-patroni")
        inner(primary_host, "kill", "--signal=KILL", f"{project}-patroni")
        kill_at = time.time()
        def new_primary_observed():
            try:
                current = call(f"/clusters/{cluster_id}")
            except Exception:
                return None
            primaries = [m for m in current["members"] if m["actualRole"] == "primary"]
            if len(primaries) == 1 and primaries[0]["serverId"] != primary["serverId"]:
                return current
            return None

        new_primary = eventually(
            new_primary_observed,
            "PostgreSQL failover with Control Plane online during load",
            timeout=90,
            interval=0.4,
        )
        failover_seconds = time.time() - kill_at
        sample_resources("after_failover_observed")
        inner(primary_host, "start", f"{project}-patroni")
        eventually(
            lambda: call(f"/clusters/{cluster_id}")["health"] == "healthy"
            and len([m for m in call(f"/clusters/{cluster_id}")["members"] if m["actualRole"] == "primary"]) == 1
            and all(m["state"] == "streaming" for m in call(f"/clusters/{cluster_id}")["members"] if m["actualRole"] == "replica"),
            "old PostgreSQL primary rejoined as streaming replica",
            timeout=120,
            interval=0.5,
        )
        sample_resources("after_primary_rejoined")
        # Wait for workload completion.
        deadline = time.monotonic() + 120
        while time.monotonic() < deadline:
            state = docker("inspect", "-f", "{{.State.Running}}", load_name, check=False).stdout.strip()
            if state == "false":
                break
            time.sleep(0.5)
        assert metrics_path.exists(), "workload metrics missing"
        metrics = json.loads(metrics_path.read_text(encoding="utf8"))

        def percentile(values, p):
            ordered = sorted(values)
            if not ordered:
                return None
            k = min(len(ordered) - 1, max(0, int(round((p / 100.0) * (len(ordered) - 1)))))
            return ordered[k]

        summary = {"pg": {}, "redis": {}, "rto_ms": None}
        rto_candidates = []
        for app in pg_apps:
            data = metrics["pg"][app["name"]]
            events = data["events"]
            latencies = [entry[2] for entry in events]
            assert len(events) > 20, (app["name"], len(events))
            confirmed_before = [entry[1] for entry in events if entry[0] < kill_at]
            assert confirmed_before, (app["name"], "no confirmed transactions before kill")
            after = [entry[0] for entry in events if entry[0] >= kill_at]
            if after:
                rto_candidates.append((min(after) - kill_at) * 1000)
            new_primary = primary_member(cluster_id)
            alias = aliases[[s["id"] for s in servers].index(new_primary["serverId"])]
            rows = psql(
                alias, app["username"], app["password"], app["database"],
                f"SELECT seq FROM campaign_load WHERE worker = '{app['name']}' ORDER BY seq",
            ).splitlines()
            present = {int(value) for value in rows if value.strip()}
            missing = [seq for seq in confirmed_before if seq not in present]
            assert not missing, (app["name"], "acknowledged IDs lost", missing[:10])
            summary["pg"][app["name"]] = {
                "ops": len(events),
                "p50_ms": round(percentile(latencies, 50), 2),
                "p95_ms": round(percentile(latencies, 95), 2),
                "p99_ms": round(percentile(latencies, 99), 2),
                "errors": data["errors"],
                "acknowledged_before_kill": len(confirmed_before),
                "missing_acknowledged": len(missing),
            }
        summary["rto_ms"] = round(max(rto_candidates), 1) if rto_candidates else None
        assert summary["rto_ms"] is not None and summary["rto_ms"] > 0
        for app in redis_apps:
            data = metrics["redis"][app["name"]]
            latencies = [entry[2] for entry in data["events"]]
            assert len(latencies) > 20, (app["name"], len(latencies))
            summary["redis"][app["name"]] = {
                "ops": len(latencies),
                "p50_ms": round(percentile(latencies, 50), 2),
                "p95_ms": round(percentile(latencies, 95), 2),
                "p99_ms": round(percentile(latencies, 99), 2),
                "errors": data["errors"],
            }
        for redis_id in redis_ids:
            wait_redis_healthy(redis_id, timeout=60)
        new_primary = primary_member(cluster_id)
        alias = aliases[[s["id"] for s in servers].index(new_primary["serverId"])]
        after_identity = psql(
            alias, pg_apps[0]["username"], pg_apps[0]["password"],
            pg_apps[0]["database"], "SELECT system_identifier FROM pg_control_system()",
        )
        assert after_identity == before_primary
        print(
            "campaign integrated local campaign PASS "
            + json.dumps({
                "rto_ms": summary["rto_ms"],
                "pg": summary["pg"],
                "redis": summary["redis"],
                "resources": resource_samples,
            }),
            flush=True,
        )
    finally:
        docker("rm", "-f", load_name, check=False)


WORKLOAD = r'''
import json, os, socket, ssl, threading, time, psycopg2

CONFIG = json.load(open("/run/campaign/campaign-config.json", encoding="utf8"))
DURATION = CONFIG["duration"]
OUT = "/run/campaign/campaign-metrics.json"
MARKER = "/run/campaign/campaign-started"
results = {"pg": {}, "redis": {}}
lock = threading.Lock()

def percentile(values, p):
    ordered = sorted(values)
    if not ordered:
        return None
    idx = min(len(ordered) - 1, max(0, int(round((p / 100.0) * (len(ordered) - 1)))))
    return ordered[idx]

def pg_worker(app):
    conn = None
    events = []
    errors = 0
    seq = 0
    end = time.time() + DURATION
    while time.time() < end:
        started = time.perf_counter()
        try:
            if conn is None or conn.closed:
                for host in CONFIG["pg_hosts"]:
                    try:
                        candidate = psycopg2.connect(
                            host=host, port=5432, dbname=app["database"],
                            user=app["username"], password=app["password"],
                            sslmode="verify-full", sslrootcert=CONFIG["pg_ca"],
                            connect_timeout=1,
                        )
                        candidate.autocommit = True
                        cur = candidate.cursor()
                        cur.execute("SELECT pg_is_in_recovery()")
                        if cur.fetchone()[0]:
                            candidate.close()
                            continue
                        conn = candidate
                        break
                    except Exception:
                        try:
                            if "candidate" in locals() and candidate:
                                candidate.close()
                        except Exception:
                            pass
                        conn = None
                if conn is None:
                    raise RuntimeError("no primary")
            seq += 1
            cur = conn.cursor()
            cur.execute(
                "INSERT INTO campaign_load(worker, seq, payload) VALUES (%s,%s,%s)",
                (app["name"], seq, f"payload-{app['name']}-{seq}"),
            )
            events.append([time.time(), seq, (time.perf_counter() - started) * 1000])
        except Exception:
            errors += 1
            try:
                if conn:
                    conn.close()
            except Exception:
                pass
            conn = None
            time.sleep(0.05)
        time.sleep(0.015)
    try:
        if conn:
            conn.close()
    except Exception:
        pass
    with lock:
        results["pg"][app["name"]] = {"events": events, "errors": errors}

def read_resp(reader):
    line = reader.readline()
    if not line:
        raise ConnectionError("closed")
    line = line.rstrip(b"\r\n")
    if line.startswith(b"+"):
        return line[1:].decode()
    if line.startswith(b"-"):
        raise RuntimeError(line[1:].decode())
    if line.startswith(b":"):
        return int(line[1:])
    if line.startswith(b"$"):
        length = int(line[1:])
        if length < 0:
            return None
        data = reader.read(length)
        reader.read(2)
        return data.decode()
    raise RuntimeError("unsupported RESP")

def redis_worker(app):
    events = []
    errors = 0
    seq = 0
    sock = None
    reader = None
    end = time.time() + DURATION
    def connect():
        context = ssl.create_default_context(cafile=app["ca"])
        context.load_cert_chain(app["cert"], app["key"])
        raw = socket.create_connection((app["host"], app["port"]), timeout=2)
        tls = context.wrap_socket(raw, server_hostname=app["host"])
        tls.settimeout(2)
        return tls, tls.makefile("rb")
    def command(s, rd, args):
        payload = f"*{len(args)}\r\n".encode()
        for arg in args:
            data = str(arg).encode()
            payload += f"${len(data)}\r\n".encode() + data + b"\r\n"
        s.sendall(payload)
        return read_resp(rd)
    while time.time() < end:
        started = time.perf_counter()
        try:
            if sock is None:
                sock, reader = connect()
                command(sock, reader, ["AUTH", app["username"], app["password"]])
            seq += 1
            key = f"{app['name']}:k:{seq}"
            command(sock, reader, ["SET", key, f"v-{seq}", "EX", "300"])
            command(sock, reader, ["GET", key])
            events.append([time.time(), seq, (time.perf_counter() - started) * 1000])
        except Exception:
            errors += 1
            try:
                if sock:
                    sock.close()
                if reader:
                    reader.close()
            except Exception:
                pass
            sock = None
            reader = None
            time.sleep(0.05)
        time.sleep(0.015)
    try:
        if sock:
            sock.close()
        if reader:
            reader.close()
    except Exception:
        pass
    with lock:
        results["redis"][app["name"]] = {"events": events, "errors": errors}

threads = []
for app in CONFIG["pg_apps"]:
    threads.append(threading.Thread(target=pg_worker, args=(app,)))
for app in CONFIG["redis_apps"]:
    threads.append(threading.Thread(target=redis_worker, args=(app,)))
for thread in threads:
    thread.start()
time.sleep(0.5)
open(MARKER, "w", encoding="utf8").write(str(time.time()))
for thread in threads:
    thread.join()
with open(OUT, "w", encoding="utf8") as handle:
    json.dump(results, handle)
'''


if __name__ == "__main__":
    experiment(
        access_test=access_test,
        databases=[
            {"name": "app_alpha", "ownerRole": "app_alpha_owner"},
            {"name": "app_beta", "ownerRole": "app_beta_owner"},
            {"name": "app_gamma", "ownerRole": "app_gamma_owner"},
        ],
        extra_env={"HA_LAB_FAST_CHECKPOINT": "1"},
    )
    print("campaign integrated local reversible campaign PASS", flush=True)
