"""lifecycle isolated lab: Redis Sentinel internal credential rotation."""

import hashlib
import json
import os
import pathlib
import runpy
import subprocess
import time
import urllib.error
import urllib.request
import uuid

os.environ.setdefault(
    "HA_POSTGRES_IMAGE", os.getenv("HA_REDIS_CREDENTIALS_IMAGE", "ha-manager:dev-lifecycle")
)
lab = runpy.run_path(str(pathlib.Path(__file__).with_name("postgres-docker.py")))
docker = lab["docker"]
eventually = lab["eventually"]
experiment = lab["experiment"]

REDIS_DIGEST_REF = "redis:8.4.10@sha256:e27dca3017a2e3f5d4aae584ad19e44657ffcb9ec0d39baabba471ea3946a2e6"


def access_test(
    call, plan, apply_plan, wait_operation, ready, diagnostic, inner, docker,
    psql, panel, origin, credentials, directory, hosts, aliases, servers,
    cluster_id, secrets_data, primary_member,
):
    def anonymous(path, data=None, headers=None, method=None):
        merged = headers or {}
        payload = None
        if data is not None:
            merged = {"Content-Type": "application/json", **merged}
            payload = json.dumps(data).encode()
        request = urllib.request.Request(
            f"{origin}/api/v1{path}", payload, merged,
            method=method or ("POST" if data is not None else "GET"),
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.loads(response.read() or b"null")
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read() or b"null")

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

    def read_cluster(cid):
        code = (
            "import { database, resolveSecret } from '@ha-manager/db';"
            "const db=await database();"
            "const c=await db.cluster.findUnique({where:{id:process.argv[1]}});"
            "const creds=JSON.parse((await resolveSecret(c.workspaceId,c.credentialsSecretId)).toString('utf8'));"
            "const pki=JSON.parse((await resolveSecret(c.workspaceId,c.pkiSecretId)).toString('utf8'));"
            "console.log(JSON.stringify({creds,pki}));"
        )
        return json.loads(panel_js(code, cid))

    def wait_task(cid, task_id, timeout=240):
        def finished():
            task = call(f"/clusters/{cid}/tasks/{task_id}")
            if task["status"] == "failed":
                raise AssertionError(("task failed", task))
            return task if task["status"] == "succeeded" else None
        return eventually(finished, f"task {task_id}", timeout=timeout, interval=0.5)

    def wait_backup(backup_id, timeout=150):
        def finished():
            run = call(f"/backups/{backup_id}")
            if run["status"] == "failed":
                raise AssertionError(("backup failed", run))
            return run if run["status"] == "verified" else None
        return eventually(finished, "verified Redis backup", timeout=timeout, interval=0.5)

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

    def alias_for(server_id):
        return aliases[[s["id"] for s in servers].index(server_id)]

    def host_for(server_id):
        return hosts[[s["id"] for s in servers].index(server_id)]

    def container_id(host, service, project):
        return inner(
            host, "ps", "-q",
            "--filter", f"label=com.docker.compose.project={project}",
            "--filter", f"label=com.docker.compose.service={service}",
        ).stdout.strip()

    for host in hosts[:3]:
        load_image(host, REDIS_DIGEST_REF, "redis:8.4.10")

    redis_id = str(uuid.uuid4())
    master_set = "lifecycle-redis-master"
    desired = {
        "engine": "redis", "name": "redis-lifecycle", "versionRef": "catalog:redis-8.4.10",
        "masterSet": master_set,
        "placement": [
            {"serverId": servers[i]["id"], "memberName": f"redis-lifecycle-m{i + 1}", "dataPort": 6379}
            for i in range(3)
        ],
        "consensus": [
            {"serverId": servers[i]["id"], "name": f"redis-lifecycle-s{i + 1}", "sentinelPort": 26379}
            for i in range(3)
        ],
        "initialPrimaryHint": "redis-lifecycle-m1",
        "failover": {"engine": "sentinel", "quorum": 2},
        "persistence": {"aof": True, "appendfsync": "everysec", "rdb": True},
        "writeSafety": {"minReplicasToWrite": 1, "minReplicasMaxLagSeconds": 10},
        "resources": {"maxmemoryMiB": 128, "containerMemoryMiB": 256},
        "evictionPolicy": "noeviction",
        "tls": {"enabled": True},
        "clientUser": "app_lifecycle",
    }
    redis_plan = plan({
        "kind": "cluster.apply", "resourceId": redis_id, "baseGeneration": 1,
        "desired": desired,
    })
    assert redis_plan["blockingChecks"] == [], redis_plan
    wait_operation(apply_plan(redis_plan)["operationId"], timeout=240)
    wait_redis_healthy(redis_id, timeout=100)

    before_cluster = read_cluster(redis_id)
    initial = before_cluster["creds"]
    tls_dir = pathlib.Path(directory) / "lifecycle-redis-tls"
    tls_dir.mkdir(mode=0o755)
    tls_dir.joinpath("ca.crt").write_text(before_cluster["pki"]["caCert"], encoding="utf8")
    node = next(iter(before_cluster["pki"]["nodes"].values()))
    tls_dir.joinpath("node.crt").write_text(node["cert"], encoding="utf8")
    tls_dir.joinpath("node.key").write_text(node["key"], encoding="utf8")
    front = next(iter(json.loads(docker(
        "inspect", panel, "--format", "{{json .NetworkSettings.Networks}}"
    ).stdout)))

    def redis_cli(host_alias, port, args, username=None, password=None, expected_ok=True):
        command = [
            "docker", "run", "--rm", "--network", front, "-v", f"{tls_dir}:/tls:ro",
            "--entrypoint", "redis-cli", REDIS_DIGEST_REF,
            "--tls", "--cacert", "/tls/ca.crt", "--cert", "/tls/node.crt", "--key", "/tls/node.key",
            "--no-auth-warning", "-h", host_alias, "-p", str(port),
        ]
        if username:
            command += ["--user", username]
        if password:
            command += ["-a", password]
        command += list(args)
        result = subprocess.run(command, capture_output=True, text=True)
        combined = (result.stdout + result.stderr).strip()
        if expected_ok:
            assert result.returncode == 0 and not combined.startswith("(error)") and "NOPERM" not in combined and "NOAUTH" not in combined and "WRONGPASS" not in combined, (
                host_alias, port, args, result.returncode,
            )
        else:
            assert any(marker in combined for marker in ("WRONGPASS", "NOAUTH", "Authentication required")), (
                host_alias, port, args, result.returncode,
            )
        return combined

    data_aliases = [alias_for(servers[i]["id"]) for i in range(3)]
    sentinel_aliases = data_aliases
    project = f"ha-rd-{redis_id.replace('-', '')[:12]}"
    primary = primary_member(redis_id)
    primary_alias = alias_for(primary["serverId"])

    def authorize_data(host_alias, username, password, expected_ok=True):
        return redis_cli(host_alias, 6379, ["PING"], username=username, password=password, expected_ok=expected_ok)

    def authorize_sentinel(host_alias, password, expected_ok=True):
        return redis_cli(host_alias, 26379, ["PING"], password=password, expected_ok=expected_ok)

    assert authorize_data(primary_alias, "app_lifecycle", initial["clientPassword"]) == "PONG"
    assert redis_cli(
        primary_alias, 6379, ["SET", "lifecycle:key", "initial"],
        username="app_lifecycle", password=initial["clientPassword"],
    ) == "OK"

    policy = call("/backup-policies", {
        "name": "redis-lifecycle", "clusterId": redis_id, "kind": "redis_rdb",
        "schedule": "manual", "timeOfDay": "02:00", "timezone": "UTC",
        "retentionCount": 2, "enabled": True,
    }, expected=201)
    queued = call("/backups/backup-now", {"policyId": policy["id"]}, expected=202)
    backup = wait_backup(queued["id"])
    assert backup["manifest"]["kind"] == "redis_rdb"

    view = call(f"/clusters/{redis_id}/internal-credentials")
    assert view["pending"] is False and view["pendingTargets"] is None, view
    unauth_status, unauth_body = anonymous(f"/clusters/{redis_id}/internal-credentials")
    assert unauth_status == 401 and unauth_body["code"] == "E_UNAUTHORIZED", (unauth_status, unauth_body)
    csrf_status, csrf_body = anonymous(
        f"/clusters/{redis_id}/internal-credentials/rotate",
        {"mode": "stage", "confirmation": "redis-lifecycle"},
        headers={"Origin": "https://evil.example.invalid"},
        method="POST",
    )
    assert csrf_status == 403 and csrf_body["code"] == "E_FORBIDDEN", (csrf_status, csrf_body)

    wrong = call(f"/clusters/{redis_id}/internal-credentials/rotate", {
        "mode": "stage", "confirmation": "wrong-name",
    }, expected=422)
    assert wrong["code"] == "E_PREFLIGHT_INVALID", wrong
    wrong_engine = call(f"/clusters/{redis_id}/internal-credentials/rotate", {
        "mode": "stage", "confirmation": "redis-lifecycle", "targets": ["backup"],
    }, expected=422)
    assert wrong_engine["code"] == "E_PREFLIGHT_INVALID", wrong_engine
    mixed = call(f"/clusters/{redis_id}/internal-credentials/rotate", {
        "mode": "stage", "confirmation": "redis-lifecycle",
        "targets": ["admin", "backup"],
    }, expected=400)
    assert mixed["code"] == "E_INVALID_REQUEST", mixed
    duplicate = call(f"/clusters/{redis_id}/internal-credentials/rotate", {
        "mode": "stage", "confirmation": "redis-lifecycle",
        "targets": ["admin", "admin"],
    }, expected=400)
    assert duplicate["code"] == "E_INVALID_REQUEST", duplicate
    apply_without_stage = call(f"/clusters/{redis_id}/internal-credentials/rotate", {
        "mode": "apply", "confirmation": "redis-lifecycle",
    }, expected=422)
    assert apply_without_stage["code"] == "E_PREFLIGHT_INVALID", apply_without_stage

    staged = call(f"/clusters/{redis_id}/internal-credentials/rotate", {
        "mode": "stage",
        "confirmation": "redis-lifecycle",
        "reason": "fixture rotation interne Redis",
    }, expected=202)
    staged = wait_task(redis_id, staged["id"], timeout=120)
    expected_targets = ["admin", "client", "replica", "sentinel", "sentinel-node"]
    assert staged["result"]["staged"] is True and staged["result"]["engine"] == "redis", staged
    assert sorted(staged["result"]["targets"]) == expected_targets, staged
    view = call(f"/clusters/{redis_id}/internal-credentials")
    assert view["pending"] is True and sorted(view["pendingTargets"]) == expected_targets, view
    assert all("password" not in key.lower() for key in staged["result"]), staged["result"].keys()
    # Stage must keep all current credentials valid.
    assert authorize_data(primary_alias, "admin", initial["adminPassword"]) == "PONG"
    assert authorize_data(primary_alias, "replica", initial["replicaPassword"]) == "PONG"
    assert authorize_data(primary_alias, "sentinel", initial["sentinelPassword"]) == "PONG"
    assert authorize_data(primary_alias, "app_lifecycle", initial["clientPassword"]) == "PONG"
    assert authorize_sentinel(sentinel_aliases[0], initial["sentinelNodePassword"]) == "PONG"

    redis_containers_before = {
        host_for(servers[i]["id"]): container_id(host_for(servers[i]["id"]), "redis", project)
        for i in range(3)
    }
    sentinel_containers_before = {
        host_for(servers[i]["id"]): container_id(host_for(servers[i]["id"]), "sentinel", project)
        for i in range(3)
    }
    assert all(redis_containers_before.values()) and all(sentinel_containers_before.values())

    applied = call(f"/clusters/{redis_id}/internal-credentials/rotate", {
        "mode": "apply", "confirmation": "redis-lifecycle",
    }, expected=202)
    applied = wait_task(redis_id, applied["id"], timeout=360)
    result = applied["result"]
    assert result["rotated"] is True and result["engine"] == "redis", result
    assert sorted(result["targets"]) == expected_targets, result
    assert result["aclUsersRotated"] == 4 and result["restartedSentinelNodes"] == 3, result
    assert result["verified"] is True, result

    rotated = read_cluster(redis_id)["creds"]
    for key in ("adminPassword", "replicaPassword", "sentinelPassword", "sentinelNodePassword", "clientPassword"):
        assert rotated[key] != initial[key], key
        assert rotated[key] not in json.dumps(view), key
    wait_redis_healthy(redis_id, timeout=120)

    # Old credentials must be refused and new ones accepted on every node.
    for host_alias in data_aliases:
        authorize_data(host_alias, "admin", initial["adminPassword"], expected_ok=False)
        assert authorize_data(host_alias, "admin", rotated["adminPassword"]) == "PONG"
        authorize_data(host_alias, "replica", initial["replicaPassword"], expected_ok=False)
        assert authorize_data(host_alias, "replica", rotated["replicaPassword"]) == "PONG"
        authorize_data(host_alias, "sentinel", initial["sentinelPassword"], expected_ok=False)
        assert authorize_data(host_alias, "sentinel", rotated["sentinelPassword"]) == "PONG"
        authorize_data(host_alias, "app_lifecycle", initial["clientPassword"], expected_ok=False)
        assert authorize_data(host_alias, "app_lifecycle", rotated["clientPassword"]) == "PONG"
    for host_alias in sentinel_aliases:
        authorize_sentinel(host_alias, initial["sentinelNodePassword"], expected_ok=False)
        assert authorize_sentinel(host_alias, rotated["sentinelNodePassword"]) == "PONG"
    primary_alias = alias_for(primary_member(redis_id)["serverId"])
    assert redis_cli(
        primary_alias, 6379, ["GET", "lifecycle:key"],
        username="app_lifecycle", password=rotated["clientPassword"],
    ) == "initial"

    # Sentinel containers were rolling-recreated; data containers stayed untouched.
    for i in range(3):
        host = host_for(servers[i]["id"])
        assert container_id(host, "redis", project) == redis_containers_before[host], host
        assert container_id(host, "sentinel", project) != sentinel_containers_before[host], host

    # Persisted runtime files carry the rotated hashes and component passwords.
    old_hashes = {
        "admin": hashlib.sha256(initial["adminPassword"].encode()).hexdigest(),
        "replica": hashlib.sha256(initial["replicaPassword"].encode()).hexdigest(),
        "sentinel": hashlib.sha256(initial["sentinelPassword"].encode()).hexdigest(),
        "app_lifecycle": hashlib.sha256(initial["clientPassword"].encode()).hexdigest(),
    }
    new_hashes = {
        "admin": hashlib.sha256(rotated["adminPassword"].encode()).hexdigest(),
        "replica": hashlib.sha256(rotated["replicaPassword"].encode()).hexdigest(),
        "sentinel": hashlib.sha256(rotated["sentinelPassword"].encode()).hexdigest(),
        "app_lifecycle": hashlib.sha256(rotated["clientPassword"].encode()).hexdigest(),
    }
    for i in range(3):
        host = host_for(servers[i]["id"])
        acl_file = inner(host, "exec", f"{project}-redis", "cat", "/data/users.acl").stdout
        for username in old_hashes:
            assert old_hashes[username] not in acl_file, username
            assert new_hashes[username] in acl_file, username
        redis_conf = inner(host, "exec", f"{project}-redis", "cat", "/data/redis.conf").stdout
        assert rotated["replicaPassword"] in redis_conf
        assert initial["replicaPassword"] not in redis_conf
        sentinel_conf = inner(host, "exec", f"{project}-sentinel", "cat", "/data/sentinel.conf").stdout
        assert rotated["sentinelNodePassword"] in sentinel_conf
        assert initial["sentinelNodePassword"] not in sentinel_conf
        assert rotated["sentinelPassword"] in sentinel_conf
        assert initial["sentinelPassword"] not in sentinel_conf

    # Sentinel failover proves auth-pass/ACL rotation allows real failover.
    time.sleep(6)
    previous_primary = primary_member(redis_id)
    def failover_complete():
        try:
            current = call(f"/clusters/{redis_id}")
        except Exception:
            return None
        primaries = [m for m in current["members"] if m["actualRole"] == "primary"]
        return current if len(primaries) == 1 and primaries[0]["serverId"] != previous_primary["serverId"] else None
    switched = False
    for attempt in range(3):
        try:
            redis_cli(
                sentinel_aliases[attempt % 3], 26379,
                ["SENTINEL", "FAILOVER", master_set],
                password=rotated["sentinelNodePassword"],
                expected_ok=False,
            )
        except AssertionError:
            pass
        try:
            eventually(
                failover_complete,
                "Sentinel failover after Redis credential rotation",
                timeout=45,
                interval=0.5,
            )
            switched = True
            break
        except AssertionError:
            time.sleep(3)
    assert switched, "Sentinel failover did not complete after rotation"
    wait_redis_healthy(redis_id, timeout=90)
    new_primary_alias = alias_for(primary_member(redis_id)["serverId"])
    assert redis_cli(
        new_primary_alias, 6379, ["GET", "lifecycle:key"],
        username="app_lifecycle", password=rotated["clientPassword"],
    ) == "initial"

    # Re-applying the plan must preserve rotated credentials and data.
    cluster = call(f"/clusters/{redis_id}")
    reapply = plan({
        "kind": "cluster.apply", "resourceId": redis_id,
        "baseGeneration": cluster["generation"], "desired": cluster["desiredSpec"],
    })
    assert reapply["blockingChecks"] == [], reapply
    wait_operation(apply_plan(reapply)["operationId"], timeout=240)
    wait_redis_healthy(redis_id, timeout=120)
    after_reapply = read_cluster(redis_id)["creds"]
    for key in ("adminPassword", "replicaPassword", "sentinelPassword", "sentinelNodePassword", "clientPassword"):
        assert after_reapply[key] == rotated[key], key
    current_primary = alias_for(primary_member(redis_id)["serverId"])
    assert redis_cli(
        current_primary, 6379, ["GET", "lifecycle:key"],
        username="app_lifecycle", password=rotated["clientPassword"],
    ) == "initial"
    authorize_data(current_primary, "admin", initial["adminPassword"], expected_ok=False)
    authorize_data(current_primary, "admin", rotated["adminPassword"])
    view = call(f"/clusters/{redis_id}/internal-credentials")
    assert view["pending"] is False and view["pendingTargets"] is None, view
    print(
        "lifecycle Redis internal credentials: admin/replica/sentinel/sentinel-node/client rotated, "
        "old secrets refused, data and Sentinel containers preserved, rolling Sentinel restart, "
        "failover with rotated auth-pass, re-apply preserved PASS",
        flush=True,
    )


if __name__ == "__main__":
    experiment(
        access_test=access_test,
        databases=[{"name": "lab_jobs", "ownerRole": "lab_jobs_owner"}],
        extra_env={"HA_LAB_FAST_CHECKPOINT": "1"},
    )
    print("lifecycle Redis internal credential rotation lab PASS", flush=True)
