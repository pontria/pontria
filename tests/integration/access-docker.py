"""Verify the access access layer against PostgreSQL on an isolated four-host lab."""

from concurrent.futures import ThreadPoolExecutor
import os
import pathlib
import runpy
import subprocess
import uuid

os.environ.setdefault("HA_POSTGRES_IMAGE", os.getenv("HA_ACCESS_IMAGE", "ha-manager:dev-access"))
lab = runpy.run_path(str(pathlib.Path(__file__).with_name("postgres-docker.py")))
eventually = lab["eventually"]
HAPROXY = "haproxy@sha256:b0277d2d1dd31051fc74fe5f81b3ed1c9df10046b43a5ec3cf7eb3ce1e7a7d62"
HAPROXY_LOCAL = os.getenv("HA_ACCESS_HAPROXY_LOCAL", "")
HAPROXY_SOURCE = os.getenv("HA_ACCESS_HAPROXY_SOURCE", "haproxy:3.2-alpine")


def access_test(call, plan, apply_plan, wait_operation, ready, diagnostic, inner, docker,
                psql, panel, origin, credentials, directory, hosts, aliases, servers,
                cluster_id, secrets_data, primary_member):
    project = f"ha-pg-{cluster_id.replace('-', '')[:12]}"
    server_ids = [server["id"] for server in servers]
    for host in hosts:
        if HAPROXY_LOCAL:
            tar = docker("save", HAPROXY_SOURCE, binary=True).stdout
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
                inner(host, "tag", loaded, HAPROXY_LOCAL)
            else:
                outer_id = docker("image", "inspect", HAPROXY_SOURCE, "--format", "{{.Id}}").stdout.strip()
                inner(host, "tag", outer_id, HAPROXY_LOCAL)
        else:
            inner(host, "pull", HAPROXY)

    def fingerprint():
        rows = []
        for host in hosts[:3]:
            rows.extend([
                inner(host, "inspect", "--format", "{{.Id}} {{json .Mounts}} {{.RestartCount}}", f"{project}-{kind}").stdout.strip()
                for kind in ("patroni", "etcd")
            ])
            for name in ("pki/ca.crt", "configs/patroni.yml", "compose.yml"):
                rows.append(docker("exec", host, "sha256sum",
                                   f"/home/labssh/.ha-manager/clusters/{cluster_id}/final/{name}").stdout.strip())
        return rows

    before = fingerprint()
    def crash_during_configure(point):
        host = hosts[2]
        base = f"/home/labssh/.ha-manager/access/{point['id']}"
        docker("exec", "--user", "labssh", host, "mkdir", "-p", base)
        docker("exec", "--user", "labssh", host, "touch", f"{base}/lock")
        docker("exec", "-d", host, "flock", f"{base}/lock", "sleep", "8")
        diagnostic(server_ids[2])
        prepared = plan({"kind": "access.scale", "resourceId": point["id"],
                         "baseGeneration": point["generation"], "desired": {"placement": [server_ids[2]]}})
        assert not prepared["blockingChecks"], prepared
        job = apply_plan(prepared)["operationId"]
        def in_flight():
            current = call(f"/operations/{job}")
            return any(step["actionKind"] == "configureAccessReplica" and step["state"] == "running"
                       and step["remoteActionId"] for step in current["steps"])
        eventually(in_flight, "durable proxy step running", interval=0.05)
        docker("kill", "--signal=KILL", panel)
        docker("start", panel)
        eventually(ready, "restarted panel", timeout=75)
        succeeded = wait_operation(job, expected=("succeeded", "blocked"), timeout=75)
        if succeeded["state"] == "blocked":
            succeeded = eventually(lambda: (op if (op := call(f"/operations/{job}"))["state"] == "succeeded" else None),
                                   "proxy operation resumed after inspection", timeout=75)
        assert succeeded["state"] == "succeeded"
        assert container(point, 2)
        print("Worker crash recovered the access operation after inspecting the remote effect PASS", flush=True)



    def get(point):
        return call(f"/access-points/{point['id']}")

    def change(point, placement, settings=None, blocked=False, expected=("succeeded",)):
        current = get(point)
        for index in placement:
            diagnostic(server_ids[index])
        desired = {"placement": [server_ids[index] for index in placement]}
        if settings:
            desired["settings"] = settings
        prepared = plan({"kind": "access.scale", "resourceId": point["id"],
                         "baseGeneration": current["generation"], "desired": desired})
        if blocked:
            return prepared
        assert not prepared["blockingChecks"], prepared
        key = str(uuid.uuid4())
        job = apply_plan(prepared, key=key)["operationId"]
        assert apply_plan(prepared, key=key)["operationId"] == job
        try:
            return wait_operation(job, expected)
        except AssertionError:
            for host in hosts:
                service = proxy_project(point)
                status = inner(host, "ps", "-a", "--filter", f"label=com.docker.compose.project={service}", check=False)
                print(status.stdout.strip(), flush=True)
                cid = container(point, hosts.index(host), running=False)
                if cid:
                    print(inner(host, "logs", "--tail", "15", cid, check=False).stderr, flush=True)
            raise

    def proxy_project(point):
        return f"ha-ap-{point['id'].replace('-', '')}"

    def container(point, index, running=True):
        return inner(hosts[index], "ps", "-q" if running else "-aq",
                     "--filter", f"label=com.docker.compose.project={proxy_project(point)}").stdout.strip()

    def create(name, target, port, health_port):
        return call("/access-points", {
            "clusterId": cluster_id, "kind": "haproxy", "name": name, "target": target,
            "settings": {"port": port, "healthPort": health_port, "maxLagBytes": 1048576, "fallbackPrimary": False},
        }, expected=201)

    def ca_for(point):
        ca = pathlib.Path(directory) / point["spec"]["name"]
        ca.mkdir(exist_ok=True)
        certificate = call(f"/access-points/{point['id']}/ca", raw=True)
        assert "PRIVATE KEY" not in certificate
        ca.joinpath("ca.crt").write_text(certificate)
        return ca

    def sql(point, index, query, ca, expected=0, password=None):
        return psql(aliases[index], secrets_data["role"], password or secrets_data["password"],
                    secrets_data["db"], query, port=point["spec"]["settings"]["port"], ca_path=ca,
                    expected=expected, direct=True)

    call("/access-points", {"clusterId": cluster_id, "kind": "haproxy", "name": "blocked-redis",
                           "target": "sentinel"}, expected=422)
    direct = call("/access-points", {
        "clusterId": cluster_id, "kind": "direct_admin", "target": "admin", "name": "pg-private-admin",
    }, expected=201)
    change(direct, [])
    assert get(direct)["lifecycle"] == "ready" and len(get(direct)["endpoints"]) == 3
    assert not any(container(direct, index, running=False) for index in range(len(hosts)))
    print("Private PostgreSQL admin exposure resolved native endpoints without a container PASS", flush=True)
    writer = create("pg-write", "write", 15432, 18080)
    # A reserved engine port cannot be assigned to another project on the same host.
    collision = create("pg-port-block", "write", 5432, 18091)
    assert "E_PORT_CONFLICT" in change(collision, [0], blocked=True)["blockingChecks"]
    change(writer, [0])
    assert "The entry point depends on a single proxy." in get(writer)["warnings"]
    initial_proxy = container(writer, 0)
    assert initial_proxy

    ca = ca_for(writer)
    write_status = sql(writer, 0, "SELECT pg_is_in_recovery(), ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()", ca)
    assert write_status == "f|t", repr(write_status)
    sql(writer, 0, "SELECT 1", ca, expected=1, password="invalid-lab-role-password")
    change(writer, [0, 3])
    assert container(writer, 0) == initial_proxy
    assert container(writer, 3)
    ca = ca_for(writer)
    assert sql(writer, 3, "SELECT pg_is_in_recovery()", ca) == "f"
    change(writer, [0, 1, 3])
    ca = ca_for(writer)
    for index in (0, 1, 3):
        assert sql(writer, index, "SELECT pg_is_in_recovery()", ca) == "f"
    change(writer, [1, 3])
    exposure_script = (
        "import { database } from '@ha-manager/db'; const db = await database();"
        "const [id, action, exposureId] = process.argv.slice(1);"
        "if (action === 'seed') await db.exposure.create({data:{id:exposureId,accessPointId:id,kind:'tcp_lb',status:'ready'}});"
        "else await db.exposure.delete({where:{id:exposureId}});"
    )
    exposure_id = str(uuid.uuid4())
    docker("exec", panel, "node", "--import", "tsx", "--input-type=module", "-e",
           exposure_script, writer["id"], "seed", exposure_id)
    try:
        blocked = change(writer, [3], blocked=True)
        assert "E_CONFLICT" in blocked["blockingChecks"], blocked
        assert container(writer, 1)
    finally:
        docker("exec", panel, "node", "--import", "tsx", "--input-type=module", "-e",
               exposure_script, writer["id"], "cleanup", exposure_id)
    print("An active exposure record prevented removing a proxy before migration PASS", flush=True)
    assert not container(writer, 0, running=False)
    assert len(get(writer)["endpoints"]) == 2
    print("PostgreSQL write-only TLS, 1/2/3 distinct placements, proxy-only host and add-before-remove PASS", flush=True)

    recovery = create("pg-recovery", "write", 15434, 18082)
    crash_during_configure(recovery)

    reader = create("pg-read", "read", 15433, 18081)
    change(reader, [3])
    read_ca = ca_for(reader)
    assert sql(reader, 3, "SELECT pg_is_in_recovery()", read_ca) == "t"
    primary_index = server_ids.index(primary_member(cluster_id)["serverId"])
    standbys = [index for index in range(3) if index != primary_index]
    def admin_sql(index, query):
        return psql(aliases[index], "postgres", secrets_data["superuserPassword"],
                    secrets_data["db"], query)

    try:
        for index in standbys:
            admin_sql(index, "SELECT pg_wal_replay_pause()")
        for index in standbys:
            eventually(lambda: admin_sql(index, "SELECT pg_get_wal_replay_pause_state()") == "paused",
                       f"{aliases[index]} to pause WAL replay")
        psql(aliases[primary_index], secrets_data["role"], secrets_data["password"], secrets_data["db"],
             "INSERT INTO ledger(id, payload) SELECT n, (SELECT string_agg(md5(n::text || k::text), '') "
             "FROM generate_series(1, 64) AS k) FROM generate_series(10000, 13000) AS n")
        target_lsn = admin_sql(primary_index, "SELECT pg_current_wal_flush_lsn()")
        max_lag = reader["spec"]["settings"]["maxLagBytes"]
        for index in standbys:
            lag = int(admin_sql(
                index, f"SELECT pg_wal_lsn_diff('{target_lsn}', pg_last_wal_replay_lsn())",
            ))
            assert lag > max_lag, (aliases[index], lag, max_lag)
        def lag_closes_reader():
            try:
                sql(reader, 3, "SELECT 1", read_ca, expected=1)
                return True
            except AssertionError:
                return False
        eventually(lag_closes_reader, "no replica under the configured lag budget", timeout=45)
    finally:
        for index in standbys:
            admin_sql(index, "SELECT pg_wal_replay_resume()")
    def replicas_caught_up():
        try:
            return sql(reader, 3, "SELECT pg_is_in_recovery()", read_ca) == "t"
        except AssertionError:
            return False
    eventually(replicas_caught_up, "reader reopened once replay caught up", timeout=45)
    print("Actual WAL replay lag closed the replica-only endpoint until catch-up PASS", flush=True)
    read_proxy = container(reader, 3)
    settings = {**reader["spec"]["settings"], "maxLagBytes": 131072, "fallbackPrimary": True}
    change(reader, [3], settings)
    assert container(reader, 3) == read_proxy
    assert sql(reader, 3, "SELECT pg_is_in_recovery()", read_ca) == "t"
    assert fingerprint() == before
    print("Replica read profile, hot reload with verified SQL and unchanged PostgreSQL/etcd containers/config/volumes PASS", flush=True)
    observed_primary = server_ids.index(primary_member(cluster_id)["serverId"])
    standby_indices = [index for index in range(3) if index != observed_primary]
    try:
        for index in standby_indices:
            inner(hosts[index], "stop", "--timeout", "3", f"{project}-patroni")
        def reads_from_primary():
            try:
                return sql(reader, 3, "SELECT pg_is_in_recovery()", read_ca) == "f"
            except AssertionError:
                return False
        eventually(reads_from_primary, "opt-in primary fallback", timeout=20)
        rejected = change(reader, [3], {**settings, "fallbackPrimary": False}, expected=("failed",))
        assert "restored" in rejected.get("errorMessage", ""), rejected
        assert container(reader, 3) == read_proxy
        assert sql(reader, 3, "SELECT pg_is_in_recovery()", read_ca) == "f"
    finally:
        for index in standby_indices:
            inner(hosts[index], "start", f"{project}-patroni", check=False)
    def reads_from_standby():
        try:
            return sql(reader, 3, "SELECT pg_is_in_recovery()", read_ca) == "t"
        except AssertionError:
            return False
    eventually(reads_from_standby, "streaming after standby restart", timeout=60)
    change(reader, [3], settings)
    print("Read fallback requires opt-in; failed revision rolled back to the previous live config PASS", flush=True)


    inner(hosts[1], "stop", "--timeout", "2", container(writer, 1))
    sql(writer, 1, "SELECT 1", ca, expected=1)
    assert sql(writer, 3, "SELECT pg_is_in_recovery()", ca) == "f"
    inner(hosts[1], "start", container(writer, 1, running=False))

    primary = primary_member(cluster_id)
    old_index = server_ids.index(primary["serverId"])
    old_identity = sql(writer, 3, "SELECT inet_server_addr()", ca)
    docker("stop", panel)
    try:
        assert sql(writer, 3, "SELECT pg_is_in_recovery()", ca) == "f"
        inner(hosts[old_index], "update", "--restart=no", f"{project}-patroni")
        inner(hosts[old_index], "kill", "--signal=KILL", f"{project}-patroni")
        def is_new_primary():
            try:
                value = sql(writer, 3, "SELECT inet_server_addr(), pg_is_in_recovery()", ca)
                return value if value != f"{old_identity}|f" and value.endswith("|f") else None
            except AssertionError:
                return None
        eventually(is_new_primary, "new primary through HAProxy while panel is stopped", timeout=85)
    finally:
        inner(hosts[old_index], "start", f"{project}-patroni", check=False)
        docker("start", panel)
    eventually(ready, "control plane after failover", timeout=75)
    print("Independent HAProxy routing with a proxy stopped and primary failover while Control Plane was down PASS", flush=True)

    if os.getenv("HA_ACCESS_BROWSER") == "1":
        subprocess.run(
            ["node", "tests/e2e/access-browser.mjs"], check=True,
            env={**os.environ, "HA_ACCESS_TEST_ORIGIN": origin,
                 "HA_ACCESS_TEST_EMAIL": credentials["email"], "HA_ACCESS_TEST_PASSWORD": credentials["password"]},
        )

    eventually(
        lambda: call(f"/clusters/{cluster_id}")
        if call(f"/clusters/{cluster_id}")["status"] == "ready"
        and call(f"/clusters/{cluster_id}")["health"] == "healthy" else None,
        "cluster healthy before access retire", timeout=120,
    )
    current = get(writer)
    prepared = plan({"kind": "access.retire", "resourceId": writer["id"],
                     "baseGeneration": current["generation"], "desired": {}})
    assert not prepared["blockingChecks"], prepared
    key = str(uuid.uuid4())
    with ThreadPoolExecutor(max_workers=2) as executor:
        submissions = [executor.submit(apply_plan, prepared, key=key) for _ in range(2)]
        first, replay = [submission.result() for submission in submissions]
    assert first["operationId"] == replay["operationId"]
    assert apply_plan(prepared, expected=412)["code"] == "E_STALE_PLAN"
    wait_operation(first["operationId"])
    assert get(writer)["lifecycle"] == "retired"
    assert not any(container(writer, index, running=False) for index in range(len(hosts)))
    assert sql(reader, 3, "SELECT 1", read_ca) == "1"
    print("Concurrent retirement submissions shared one operation and drained only the selected access point PASS", flush=True)


if __name__ == "__main__":
    lab["experiment"](
        access_test=access_test,
        extra_env=({"HA_LAB_HAPROXY_IMAGE": HAPROXY_LOCAL} if HAPROXY_LOCAL else None),
    )
