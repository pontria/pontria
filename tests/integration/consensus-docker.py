"""lifecycle consensus voter replacement and single-admin volume purge lab."""

import copy
import http.cookiejar
import json
import os
import pathlib
import runpy
import secrets
import subprocess
import time
import urllib.error
import urllib.request
import uuid

os.environ.setdefault(
    "HA_POSTGRES_IMAGE", os.getenv("HA_CONSENSUS_IMAGE", "ha-manager:dev-lifecycle")
)
lab = runpy.run_path(str(pathlib.Path(__file__).with_name("postgres-docker.py")))
docker = lab["docker"]
eventually = lab["eventually"]
experiment = lab["experiment"]

PREFIX = f"ha-consensus-{uuid.uuid4().hex[:9]}"
HOST_IMAGE = os.getenv("HA_POSTGRES_HOST_IMAGE", "ha-manager:orchestration-lab")
PATRONI_IMAGE = "ha-manager:lab-patroni"
ETCD_DIGEST_REF = "quay.io/coreos/etcd@sha256:6ae247c7666ceec554c51ba1f9bc8dd2212f975370dbd65710c9ca0e36ae1fff"
ETCD_LOCAL_TAG = "quay.io/coreos/etcd:v3.6.11"
REDIS_DIGEST_REF = "redis:8.4.10@sha256:e27dca3017a2e3f5d4aae584ad19e44657ffcb9ec0d39baabba471ea3946a2e6"
REDIS_LOCAL_TAG = "redis:8.4.10"

REDIS_HELPER = r"""
import socket, ssl, sys

def resp(reader):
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

host, port, username, password, key, value, mode = sys.argv[1:8]
ctx = ssl.create_default_context(cafile="/tls/ca.crt")
ctx.load_cert_chain("/tls/node.crt", "/tls/node.key")
raw = socket.create_connection((host, int(port)), timeout=4)
sock = ctx.wrap_socket(raw, server_hostname=host)
sock.settimeout(4)
reader = sock.makefile("rb")

def command(*args):
    payload = f"*{len(args)}\r\n".encode()
    for arg in args:
        data = str(arg).encode()
        payload += f"${len(data)}\r\n".encode() + data + b"\r\n"
    sock.sendall(payload)
    return resp(reader)

command("AUTH", username, password)
if mode == "set":
    print(command("SET", key, value))
else:
    print(command("GET", key))
sock.close()
"""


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

    def raw_call(opener, path, data=None, expected=200):
        headers = {"Origin": origin}
        payload = None
        if data is not None:
            headers["Content-Type"] = "application/json"
            payload = json.dumps(data).encode()
        request = urllib.request.Request(
            f"{origin}/api/v1{path}", payload, headers,
            method="POST" if data is not None else "GET",
        )
        try:
            response = opener.open(request, timeout=15)
        except urllib.error.HTTPError as error:
            body = json.load(error)
            allowed = expected if isinstance(expected, tuple) else (expected,)
            assert error.code in allowed, (path, expected, error.code, body)
            return body
        with response:
            assert response.status == expected, (path, expected, response.status)
            return json.load(response)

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

    def read_cluster_json(cid):
        code = (
            "import { database, resolveSecret } from '@ha-manager/db';"
            "const db=await database();"
            "const c=await db.cluster.findUnique({where:{id:process.argv[1]}});"
            "const creds=JSON.parse((await resolveSecret(c.workspaceId,c.credentialsSecretId)).toString('utf8'));"
            "const pki=JSON.parse((await resolveSecret(c.workspaceId,c.pkiSecretId)).toString('utf8'));"
            "console.log(JSON.stringify({creds,pki}));"
        )
        return json.loads(panel_js(code, cid))

    def wait_cluster_task(cid, task_id, timeout=360):
        def finished():
            task = call(f"/clusters/{cid}/tasks/{task_id}")
            if task["status"] == "failed":
                raise AssertionError(("task failed", task))
            return task if task["status"] == "succeeded" else None
        return eventually(finished, f"cluster task {task_id}", timeout=timeout, interval=0.5)

    def backup_verified(policy_id, timeout=180):
        job = call("/backups/backup-now", {"policyId": policy_id}, expected=202)
        def done():
            current = call(f"/backups/{job['id']}")
            if current["status"] == "failed":
                raise AssertionError(("backup failed", current))
            return current if current["status"] == "verified" else None
        return eventually(done, "verified backup", timeout=timeout, interval=0.5)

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
                and all(m["state"] in ("running", "streaming") for m in current["members"])
            ):
                return current
            return None
        return eventually(healthy, "healthy Redis cluster", timeout=timeout, interval=0.5)

    def redis_primary_alias(cid):
        current = call(f"/clusters/{cid}")
        primaries = [m for m in current["members"] if m["actualRole"] == "primary"]
        assert len(primaries) == 1, current["members"]
        return aliases[[s["id"] for s in servers].index(primaries[0]["serverId"])]

    def redis_cli_script(tls_dir, host, port, username, password, key, value, mode):
        script_path = pathlib.Path(directory) / "redis-helper.py"
        script_path.write_text(REDIS_HELPER, encoding="utf8")
        result = docker(
            "run", "--rm", "--network", next(
                iter(json.loads(docker(
                    "inspect", panel, "--format", "{{json .NetworkSettings.Networks}}"
                ).stdout))
            ),
            "-v", f"{tls_dir}:/tls:ro", "-v", f"{directory}:/out:ro",
            "--entrypoint", "python3", PATRONI_IMAGE, "/out/redis-helper.py",
            host, str(port), username, password, key, value, mode,
        )
        return result.stdout.strip()

    extra_host = None
    try:
        front = next(
            iter(
                json.loads(
                    docker(
                        "inspect", panel,
                        "--format", "{{json .NetworkSettings.Networks}}",
                    ).stdout
                )
            )
        )
        extra_host = f"{PREFIX}-four"
        docker(
            "run", "-d", "--name", extra_host, "--privileged", "--network", front,
            "--network-alias", "node-four", "-e", "LAB_SSH_PORT=22", HOST_IMAGE,
        )
        eventually(
            lambda: inner(extra_host, "version", "--format", "{{.Server.Version}}").stdout.strip(),
            "Docker inside fourth lab host", timeout=50,
        )
        eventually(
            lambda: docker("exec", extra_host, "test", "-f", "/run/sshd/orchestration_host.pub").returncode == 0,
            "SSH host key on fourth host", timeout=20,
        )
        network_cidr = docker(
            "network", "inspect", front, "--format", "{{(index .IPAM.Config 0).Subnet}}"
        ).stdout.strip()
        host_key = " ".join(
            docker("exec", extra_host, "cat", "/run/sshd/orchestration_host.pub").stdout.split()[:2]
        )
        fingerprint = docker(
            "exec", extra_host, "ssh-keygen", "-lf", "/run/sshd/orchestration_host.pub"
        ).stdout.split()[1]
        fourth = call(
            "/servers",
            {
                "name": "node-four", "address": "node-four", "port": 22,
                "username": "labssh", "route": "direct", "cidr": network_cidr,
                "failureDomain": "zone-d", "bastionId": None,
            },
            expected=201,
        )
        docker(
            "exec", "-i", extra_host, "/bin/sh", "-c",
            "cat > /home/labssh/.ssh/authorized_keys",
            stdin=f"{fourth['connection']['publicKey']}\n",
        )
        call(
            f"/servers/{fourth['id']}/verify-host-key",
            {"hostKey": host_key, "fingerprint": fingerprint},
        )
        diagnostic(fourth["id"])
        load_image(extra_host, ETCD_DIGEST_REF, ETCD_LOCAL_TAG)
        load_image(extra_host, REDIS_DIGEST_REF, REDIS_LOCAL_TAG)
        hosts.append(extra_host)
        aliases.append("node-four")
        servers.append(fourth)
        for i in range(3):
            load_image(hosts[i], REDIS_DIGEST_REF, REDIS_LOCAL_TAG)

        cluster = call(f"/clusters/{cluster_id}")
        desired = copy.deepcopy(cluster["desiredSpec"])
        target_entry = next(
            entry for entry in desired["consensus"]
            if entry["serverId"] == servers[1]["id"]
        )
        target_name = target_entry["name"]
        target_port = target_entry["clientPort"]
        project = f"ha-pg-{cluster_id.replace('-', '')[:12]}"
        initial_primary = primary_member(cluster_id)
        primary_alias = aliases[[s["id"] for s in servers].index(initial_primary["serverId"])]
        system_identifier = psql(
            primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT system_identifier FROM pg_control_system()",
        )
        assert psql(
            primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT payload FROM ledger WHERE id = 1",
        ) == "initial"

        # Backup gate and hard error on missing quorum are enforced; no volume is removed here.
        missing_backup = call(f"/clusters/{cluster_id}/replace-consensus", {
            "memberName": target_name,
            "replacementServerId": fourth["id"],
            "confirmation": "pg-lab",
        }, expected=422)
        assert missing_backup["code"] == "E_PREFLIGHT_INVALID", missing_backup

        pg_policy = call("/backup-policies", {
            "name": "consensus-pg", "clusterId": cluster_id, "kind": "pg_full",
            "schedule": "manual", "timeOfDay": "02:00", "timezone": "UTC",
            "retentionCount": 2, "enabled": True,
        }, expected=201)
        pg_backup = backup_verified(pg_policy["id"])
        assert pg_backup["manifest"]["verified"] is True

        # Simulate a failed etcd voter by stopping its container on node-two.
        inner(hosts[1], "stop", f"{project}-etcd")
        eventually(
            lambda: call(f"/clusters/{cluster_id}")
            if (call(f"/clusters/{cluster_id}").get("observed") or {}).get("etcdQuorum") is True
            and target_name not in ((call(f"/clusters/{cluster_id}").get("observed") or {}).get("etcdHealthy") or [])
            else None,
            "etcd voter failure observed with healthy quorum", timeout=40, interval=0.5,
        )
        volumes_before = {
            i: inner(hosts[i], "volume", "ls", "--format", "{{.Name}}").stdout.split()
            for i in range(3)
        }
        replace_started = time.monotonic()
        replace_task = call(f"/clusters/{cluster_id}/replace-consensus", {
            "memberName": target_name,
            "replacementServerId": fourth["id"],
            "confirmation": "pg-lab",
            "reason": "lab fixture etcd voter failure",
        }, expected=202)
        replace_task = wait_cluster_task(cluster_id, replace_task["id"], timeout=360)
        replace_seconds = time.monotonic() - replace_started
        result = replace_task["result"]
        assert result["replaced"] is True and result["kind"] == "etcd", result
        assert result["learnerPromoted"] is True and result["oldVolumeRetained"] is True, result
        assert result["generation"] == cluster["generation"] + 1, result
        cluster = eventually(
            lambda: call(f"/clusters/{cluster_id}")
            if call(f"/clusters/{cluster_id}")["health"] == "healthy"
            and (call(f"/clusters/{cluster_id}").get("observed") or {}).get("etcdQuorum") is True
            and len((call(f"/clusters/{cluster_id}").get("observed") or {}).get("etcdHealthy") or []) == 3
            and len(call(f"/clusters/{cluster_id}")["consensus"]) == 3
            and any(
                c["name"] == target_name and c["serverId"] == fourth["id"]
                for c in call(f"/clusters/{cluster_id}")["consensus"]
            )
            and sorted(m["actualRole"] for m in call(f"/clusters/{cluster_id}")["members"]) == ["primary", "replica", "replica"]
            and all(m["state"] == "streaming" for m in call(f"/clusters/{cluster_id}")["members"] if m["actualRole"] == "replica")
            else None,
            "healthy PostgreSQL cluster after etcd replacement", timeout=120, interval=0.5,
        )
        assert target_name in (cluster.get("observed") or {}).get("etcdHealthy", []), cluster.get("observed")
        assert len(cluster["consensus"]) == 3
        final_primary = primary_member(cluster_id)
        final_primary_alias = aliases[[s["id"] for s in servers].index(final_primary["serverId"])]
        assert psql(
            final_primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT system_identifier FROM pg_control_system()",
        ) == system_identifier
        assert psql(
            final_primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT payload FROM ledger WHERE id = 1",
        ) == "initial"
        old_etcd_volume = f"{project}-{target_name}-etcd"
        assert old_etcd_volume in inner(hosts[1], "volume", "ls", "--format", "{{.Name}}").stdout.split(), "old etcd volume must be retained"
        assert old_etcd_volume in volumes_before[1]
        assert inner(extra_host, "ps", "-q", "--filter", f"label=com.docker.compose.project={project}", "--filter", "label=com.docker.compose.service=etcd").stdout.strip(), "new etcd must run on replacement host"
        for i in range(3):
            remaining = inner(hosts[i], "volume", "ls", "--format", "{{.Name}}").stdout.split()
            for volume in volumes_before[i]:
                assert volume in remaining, f"volume {volume} must be retained on host {i}"
        assert not inner(hosts[1], "ps", "-q", "--filter", f"label=com.docker.compose.project={project}", "--filter", "label=com.docker.compose.service=etcd").stdout.strip(), "removed etcd container must be gone from old data host"
        print(f"lifecycle consensus etcd: failed voter replaced via remove + learner + promote, rolling PG config, quorum/data preserved ({replace_seconds:.1f}s) PASS", flush=True)

        # Staged rotation of a plan-created initial database owner credential.
        principals = call(f"/clusters/{cluster_id}/roles")["items"]
        owner = next(entry for entry in principals if entry["username"] == secrets_data["role"])
        assert owner["secretRef"]["kind"] == "cluster-credentials", owner
        stage_task = call(f"/clusters/{cluster_id}/roles/{owner['id']}/rotate", {
            "mode": "stage",
        }, expected=202)
        stage_task = wait_cluster_task(cluster_id, stage_task["id"], timeout=120)
        assert stage_task["result"]["staged"] is True, stage_task
        principals = call(f"/clusters/{cluster_id}/roles")["items"]
        owner = next(entry for entry in principals if entry["username"] == secrets_data["role"])
        assert owner["pendingSecretRef"] is not None, owner
        read_pending = (
            "import { database, resolveSecret } from '@ha-manager/db';"
            "const db=await database();"
            "const p=await db.clusterRole.findUnique({where:{id:process.argv[1]}});"
            "const c=await db.cluster.findUnique({where:{id:process.argv[2]}});"
            "const raw=await resolveSecret(c.workspaceId,p.pendingSecretId);"
            "const data=JSON.parse(raw.toString('utf8')); raw.fill(0);"
            "console.log(JSON.stringify({password:data.password,username:data.username}));"
        )
        pending_credential = json.loads(panel_js(read_pending, owner["id"], cluster_id))
        assert pending_credential["username"] == secrets_data["role"]
        new_owner_password = pending_credential["password"]
        assert new_owner_password != secrets_data["password"]
        assert psql(
            final_primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT payload FROM ledger WHERE id = 1",
        ) == "initial"
        apply_task = call(f"/clusters/{cluster_id}/roles/{owner['id']}/rotate", {
            "mode": "apply",
        }, expected=202)
        apply_task = wait_cluster_task(cluster_id, apply_task["id"], timeout=120)
        assert apply_task["result"]["applied"] is True, apply_task
        assert apply_task["result"]["credentialsUpdated"] is True, apply_task
        assert psql(
            final_primary_alias, secrets_data["role"], new_owner_password,
            secrets_data["db"], "SELECT payload FROM ledger WHERE id = 1",
        ) == "initial"
        psql(
            final_primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT 1", expected=1,
        )
        # Re-apply identical desired state: provision SQL must use rotated credentials.
        cluster = call(f"/clusters/{cluster_id}")
        reapply = plan({
            "kind": "cluster.apply", "resourceId": cluster_id,
            "baseGeneration": cluster["generation"], "desired": cluster["desiredSpec"],
        })
        assert reapply["blockingChecks"] == [], reapply
        wait_operation(apply_plan(reapply)["operationId"], timeout=240)
        cluster = eventually(
            lambda: call(f"/clusters/{cluster_id}")
            if call(f"/clusters/{cluster_id}")["health"] == "healthy" else None,
            "healthy cluster after credential rotation re-apply", timeout=120, interval=0.5,
        )
        final_primary = primary_member(cluster_id)
        final_primary_alias = aliases[[s["id"] for s in servers].index(final_primary["serverId"])]
        assert psql(
            final_primary_alias, secrets_data["role"], new_owner_password,
            secrets_data["db"], "SELECT payload FROM ledger WHERE id = 1",
        ) == "initial"
        psql(
            final_primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT 1", expected=1,
        )
        secrets_data = {**secrets_data, "password": new_owner_password}
        print("lifecycle initial credential rotation: staged secret, ALTER ROLE apply, old password refused, cluster re-apply keeps rotated credential PASS", flush=True)

        # Redis/Sentinel cluster on the three original hosts; replace a failed Sentinel on node-four.
        redis_id = str(uuid.uuid4())
        redis_desired = {
            "engine": "redis", "name": "consensus-redis", "versionRef": "catalog:redis-8.4.10",
            "masterSet": "consensus-master",
            "placement": [
                {"serverId": servers[i]["id"], "memberName": f"redis-m{i + 1}", "dataPort": 6379}
                for i in range(3)
            ],
            "consensus": [
                {"serverId": servers[i]["id"], "name": f"redis-s{i + 1}", "sentinelPort": 26379}
                for i in range(3)
            ],
            "initialPrimaryHint": "redis-m1",
            "failover": {"engine": "sentinel", "quorum": 2},
            "persistence": {"aof": True, "appendfsync": "everysec", "rdb": True},
            "writeSafety": {"minReplicasToWrite": 1, "minReplicasMaxLagSeconds": 10},
            "resources": {"maxmemoryMiB": 48, "containerMemoryMiB": 96},
            "evictionPolicy": "noeviction",
            "tls": {"enabled": True},
            "clientUser": "app_lifecyclec",
        }
        prepared = plan({
            "kind": "cluster.apply", "resourceId": redis_id, "baseGeneration": 1,
            "desired": redis_desired,
        })
        assert prepared["blockingChecks"] == [], prepared
        wait_operation(apply_plan(prepared)["operationId"], timeout=300)
        redis_cluster = wait_redis_healthy(redis_id, timeout=120)
        redis_project = f"ha-rd-{redis_id.replace('-', '')[:12]}"
        redis_secret = read_cluster_json(redis_id)
        tls_dir = pathlib.Path(directory) / "redis-tls"
        tls_dir.mkdir(mode=0o755)
        tls_dir.joinpath("ca.crt").write_text(redis_secret["pki"]["caCert"], encoding="utf8")
        node_cert = next(iter(redis_secret["pki"]["nodes"].values()))
        tls_dir.joinpath("node.crt").write_text(node_cert["cert"], encoding="utf8")
        tls_dir.joinpath("node.key").write_text(node_cert["key"], encoding="utf8")
        redis_user = redis_secret["creds"]["clientUser"]
        redis_pass = redis_secret["creds"]["clientPassword"]
        redis_key = "consensus:key"
        assert redis_cli_script(
            tls_dir, redis_primary_alias(redis_id), 6379, redis_user, redis_pass,
            redis_key, "kept", "set",
        ) == "OK"
        assert redis_cli_script(
            tls_dir, redis_primary_alias(redis_id), 6379, redis_user, redis_pass,
            redis_key, "", "get",
        ) == "kept"

        redis_target = next(
            entry for entry in redis_desired["consensus"]
            if entry["serverId"] == servers[1]["id"]
        )
        redis_target_name = redis_target["name"]
        assert call(f"/clusters/{redis_id}/replace-consensus", {
            "memberName": redis_target_name,
            "replacementServerId": fourth["id"],
            "confirmation": "consensus-redis",
        }, expected=422)["code"] == "E_PREFLIGHT_INVALID"
        redis_policy = call("/backup-policies", {
            "name": "consensus-redis", "clusterId": redis_id, "kind": "redis_rdb",
            "schedule": "manual", "timeOfDay": "02:00", "timezone": "UTC",
            "retentionCount": 2, "enabled": True,
        }, expected=201)
        redis_backup = backup_verified(redis_policy["id"])
        assert redis_backup["status"] == "verified" and redis_backup["manifest"]["kind"] == "redis_rdb"
        inner(hosts[1], "stop", f"{redis_project}-sentinel")
        eventually(
            lambda: call(f"/clusters/{redis_id}")
            if (call(f"/clusters/{redis_id}").get("observed") or {}).get("sentinelQuorum") is True
            and redis_target_name not in ((call(f"/clusters/{redis_id}").get("observed") or {}).get("sentinelHealthy") or [])
            else None,
            "Sentinel failure observed with quorum", timeout=40, interval=0.5,
        )
        data_ids_before = {
            i: inner(hosts[i], "inspect", "--format", "{{.Id}}", f"{redis_project}-redis").stdout.strip()
            for i in range(3)
        }
        sentinel_replace = call(f"/clusters/{redis_id}/replace-consensus", {
            "memberName": redis_target_name,
            "replacementServerId": fourth["id"],
            "confirmation": "consensus-redis",
            "reason": "lab fixture sentinel failure",
        }, expected=202)
        sentinel_task = wait_cluster_task(redis_id, sentinel_replace["id"], timeout=240)
        s_result = sentinel_task["result"]
        assert s_result["replaced"] is True and s_result["kind"] == "sentinel", s_result
        assert s_result["peersVerified"] is True and s_result["oldVolumeRetained"] is True, s_result
        assert s_result["generation"] == redis_cluster["generation"] + 1, s_result
        redis_cluster = eventually(
            lambda: call(f"/clusters/{redis_id}")
            if call(f"/clusters/{redis_id}")["health"] == "healthy"
            and any(
                c["name"] == redis_target_name and c["serverId"] == fourth["id"]
                for c in call(f"/clusters/{redis_id}")["consensus"]
            )
            and len(call(f"/clusters/{redis_id}")["consensus"]) == 3
            else None,
            "healthy Redis cluster after Sentinel replacement", timeout=120, interval=0.5,
        )
        assert redis_cli_script(
            tls_dir, redis_primary_alias(redis_id), 6379, redis_user, redis_pass,
            redis_key, "", "get",
        ) == "kept"
        for i in range(3):
            assert inner(
                hosts[i], "inspect", "--format", "{{.Id}}", f"{redis_project}-redis"
            ).stdout.strip() == data_ids_before[i], "Sentinel replacement must not restart Redis data containers"
        old_sentinel_volume = f"{redis_project}-{redis_target_name}-sentinel"
        assert old_sentinel_volume in inner(hosts[1], "volume", "ls", "--format", "{{.Name}}").stdout.split()
        assert inner(extra_host, "ps", "-q", "--filter", f"label=com.docker.compose.project={redis_project}", "--filter", "label=com.docker.compose.service=sentinel").stdout.strip()
        print("lifecycle consensus Sentinel: failed voter replaced with peer convergence, quorum/data preserved, data containers untouched, old volume retained PASS", flush=True)

        # Double-approved purge workflow on disposable lab volumes only.
        active_purge = call(f"/clusters/{redis_id}/purge-requests", {
            "confirmation": "consensus-redis",
            "password": credentials["password"],
            "reason": "must be rejected before retire",
        }, expected=409)
        assert active_purge["code"] == "E_CONFLICT", active_purge
        retire_task = call(f"/clusters/{redis_id}/retire", {
            "confirmation": "consensus-redis",
        }, expected=202)
        assert wait_cluster_task(redis_id, retire_task["id"], timeout=120)["result"]["volumesRetained"] is True
        volumes_after_retire = {
            i: inner(hosts[i], "volume", "ls", "--format", "{{.Name}}").stdout.split()
            for i in range(len(hosts))
        }
        expected_redis_volumes = []
        for i in range(len(hosts)):
            for name in volumes_after_retire[i]:
                if name.startswith(f"{redis_project}-"):
                    expected_redis_volumes.append((i, name))
        assert len(expected_redis_volumes) >= 7, expected_redis_volumes
        foreign_volume = f"consensus-foreign-{uuid.uuid4().hex[:6]}"
        inner(hosts[0], "volume", "create", foreign_volume)
        pg_volumes_before_purge = {
            i: [name for name in volumes_after_retire[i] if name.startswith(f"{project}-")]
            for i in range(3)
        }
        wrong_password = call(f"/clusters/{redis_id}/purge-requests", {
            "confirmation": "consensus-redis",
            "password": "definitely-wrong-password",
            "reason": "lab disposable double approval",
        }, expected=403)
        assert wrong_password["code"] == "E_FORBIDDEN", wrong_password
        purge = call(f"/clusters/{redis_id}/purge-requests", {
            "confirmation": "consensus-redis",
            "password": credentials["password"],
            "reason": "lab disposable single-admin purge",
        }, expected=201)
        assert purge["status"] == "queued" and purge["approvalCount"] == 1 and purge["taskId"], purge
        assert len(purge["volumes"]) == len(expected_redis_volumes), (purge["volumes"], expected_redis_volumes)
        purge_task = wait_cluster_task(redis_id, purge["taskId"], timeout=120)
        assert purge_task["result"]["purged"] is True, purge_task
        assert purge_task["result"]["removed"] == len(expected_redis_volumes), purge_task["result"]
        purge_list = call(f"/clusters/{redis_id}/purge-requests")
        final_request = next(item for item in purge_list["items"] if item["id"] == purge["id"])
        assert final_request["status"] == "succeeded" and final_request["approvalCount"] == 1, final_request
        assert all(volume["lifecycle"] == "deleted" for volume in final_request["volumes"]), final_request["volumes"]
        for host_index, name in expected_redis_volumes:
            assert name not in inner(hosts[host_index], "volume", "ls", "--format", "{{.Name}}").stdout.split(), f"purged volume {name} must be gone"
        assert foreign_volume in inner(hosts[0], "volume", "ls", "--format", "{{.Name}}").stdout.split(), "foreign volume must be preserved"
        for i in range(3):
            remaining = inner(hosts[i], "volume", "ls", "--format", "{{.Name}}").stdout.split()
            for volume in pg_volumes_before_purge[i]:
                assert volume in remaining, f"unrelated PG volume {volume} must be preserved"
        inner(hosts[0], "volume", "rm", "-f", foreign_volume, check=False)
        print("lifecycle volume purge: retired-only, re-auth, single admin approval, disposable volumes deleted, foreign/PG volumes preserved PASS", flush=True)
    finally:
        if extra_host:
            docker("rm", "-fv", extra_host, check=False)


if __name__ == "__main__":
    experiment(
        access_test=access_test,
        databases=[{"name": "lab_jobs", "ownerRole": "lab_jobs_owner"}],
        extra_env={"HA_LAB_FAST_CHECKPOINT": "1"},
    )
    print("lifecycle consensus replacement and single-admin purge lab PASS", flush=True)
