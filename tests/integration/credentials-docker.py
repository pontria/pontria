"""lifecycle isolated lab: internal credential rotation and historical backup keys."""

import copy
import http.cookiejar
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
    "HA_POSTGRES_IMAGE", os.getenv("HA_CREDENTIALS_IMAGE", "ha-manager:dev-lifecycle")
)
lab = runpy.run_path(str(pathlib.Path(__file__).with_name("postgres-docker.py")))
docker = lab["docker"]
eventually = lab["eventually"]
experiment = lab["experiment"]

PATRONI_IMAGE = "ha-manager:lab-patroni"

PATRONI_API = r"""
import base64, http.client, ssl, sys, json
method, host, port, user, password, cert, key, ca, path, body = sys.argv[1:11]
ctx = ssl.create_default_context(cafile=ca)
ctx.load_cert_chain(cert, key)
conn = http.client.HTTPSConnection(host, int(port), context=ctx, timeout=8)
auth = base64.b64encode(f"{user}:{password}".encode()).decode()
payload = body.encode() if body else None
conn.request(method, path, body=payload or "", headers={
    "Authorization": f"Basic {auth}",
    "Content-Type": "application/json",
    "Content-Length": str(len(payload or b"")),
})
response = conn.getresponse()
print(response.status)
print(response.read().decode()[:500])
conn.close()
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

    def restore_backup(backup_id, timeout=180):
        run = call(f"/backups/{backup_id}/restore", {}, expected=202)
        def done():
            current = call(f"/restores/{run['id']}")
            if current["status"] == "failed":
                for index, host in enumerate(hosts[:3]):
                    result = docker(
                        "exec", host, "sh", "-c",
                        f"ls -la /home/labssh/.ha-manager/restores/{run['id']}/ 2>&1; echo ---ERR; cat /home/labssh/.ha-manager/restores/{run['id']}/restore.err 2>&1 || true; echo ---CONF; sed 's/^repo1-cipher-pass=.*/repo1-cipher-pass=<redacted>/' /home/labssh/.ha-manager/restores/{run['id']}/pgbackrest.conf 2>&1 || true",
                        check=False,
                    )
                    print(f"RESTORE_ERR_HOST{index}", result.stdout[-3000:], result.stderr[-1000:], flush=True)
                    restore_logs = inner(
                        host, "logs", "--tail", "80", f"ha-restore-{run['id']}", check=False
                    )
                    print(
                        f"RESTORE_LOGS_HOST{index}",
                        restore_logs.stdout[-3000:],
                        restore_logs.stderr[-2000:],
                        flush=True,
                    )
                raise AssertionError(("restore failed", current))
            return current if current["status"] == "succeeded" else None
        restored = eventually(done, f"restore {backup_id}", timeout=timeout, interval=0.5)
        container = restored["result"].get("container")
        if container:
            for host in hosts[:3]:
                inner(host, "rm", "-f", container, check=False)
        return restored

    def read_credentials(cid):
        code = (
            "import { database, resolveSecret } from '@ha-manager/db';"
            "const db=await database();"
            "const c=await db.cluster.findUnique({where:{id:process.argv[1]}});"
            "const raw=await resolveSecret(c.workspaceId,c.credentialsSecretId);"
            "const creds=JSON.parse(raw.toString('utf8')); raw.fill(0);"
            "console.log(JSON.stringify(creds));"
        )
        return json.loads(panel_js(code, cid))

    def read_pki(cid):
        code = (
            "import { database, resolveSecret } from '@ha-manager/db';"
            "const db=await database();"
            "const c=await db.cluster.findUnique({where:{id:process.argv[1]}});"
            "const raw=await resolveSecret(c.workspaceId,c.pkiSecretId);"
            "const pki=JSON.parse(raw.toString('utf8')); raw.fill(0);"
            "console.log(JSON.stringify(pki));"
        )
        return json.loads(panel_js(code, cid))

    def wait_cluster_healthy(cid, timeout=120):
        return eventually(
            lambda: call(f"/clusters/{cid}")
            if call(f"/clusters/{cid}")["health"] == "healthy"
            and call(f"/clusters/{cid}")["status"] == "ready"
            else None,
            "healthy PostgreSQL cluster", timeout=timeout, interval=0.5,
        )

    front = next(
        iter(
            json.loads(
                docker(
                    "inspect", panel, "--format", "{{json .NetworkSettings.Networks}}"
                ).stdout
            )
        )
    )
    pki = read_pki(cluster_id)
    initial = read_credentials(cluster_id)
    ca_dir = pathlib.Path(directory) / "internal-ca"
    ca_dir.mkdir(mode=0o755,
                 exist_ok=True)
    ca_dir.joinpath("ca.crt").write_text(pki["caCert"], encoding="utf8")
    first_node = next(iter(pki["nodes"].values()))
    ca_dir.joinpath("node.crt").write_text(first_node["cert"], encoding="utf8")
    ca_dir.joinpath("node.key").write_text(first_node["key"], encoding="utf8")
    api_script = pathlib.Path(directory) / "patroni-api.py"
    api_script.write_text(PATRONI_API, encoding="utf8")

    def patroni_request(method, host_alias, path, body, rest_password):
        result = docker(
            "run", "--rm", "--network", front,
            "-v", f"{directory}:/work:ro",
            "--entrypoint", "python3", PATRONI_IMAGE,
            "/work/patroni-api.py", method, host_alias, "8008", "patroni", rest_password,
            "/work/internal-ca/node.crt", "/work/internal-ca/node.key",
            "/work/internal-ca/ca.crt", path,
            json.dumps(body) if body is not None else "",
        )
        lines = result.stdout.strip().splitlines()
        return int(lines[0]), (lines[1] if len(lines) > 1 else "")

    def patroni_api_status(host_alias, rest_password):
        return patroni_request("POST", host_alias, "/reload", None, rest_password)[0]

    def patroni_switchover(host_alias, leader, candidate, rest_password):
        return patroni_request(
            "POST", host_alias, "/switchover",
            {"leader": leader, "candidate": candidate}, rest_password,
        )

    project = f"ha-pg-{cluster_id.replace('-', '')[:12]}"
    # Switch the fixture to asynchronous mode so the post-rotation local-volume
    # backup restore can safely switch back to the original primary host.
    cluster = call(f"/clusters/{cluster_id}")
    async_desired = copy.deepcopy(cluster["desiredSpec"])
    async_desired["replication"] = {
        "mode": "asynchronous",
        "maximumLagOnFailoverBytes": 4096,
    }
    async_plan = plan({
        "kind": "cluster.apply", "resourceId": cluster_id,
        "baseGeneration": cluster["generation"], "desired": async_desired,
    })
    assert async_plan["blockingChecks"] == [], async_plan
    wait_operation(apply_plan(async_plan)["operationId"], timeout=240)
    wait_cluster_healthy(cluster_id, timeout=120)
    primary = primary_member(cluster_id)
    original_primary_member = primary["memberName"]
    primary_alias = aliases[[s["id"] for s in servers].index(primary["serverId"])]

    # A legacy backup before rotating the backup key.
    policy = call("/backup-policies", {
        "name": "lifecycle-creds-pg", "clusterId": cluster_id, "kind": "pg_full",
        "schedule": "manual", "timeOfDay": "02:00", "timezone": "UTC",
        "retentionCount": 2, "enabled": True,
    }, expected=201)
    old_backup = backup_verified(policy["id"])
    assert old_backup["manifest"].get("backupKeyId") == "legacy", old_backup["manifest"]

    view = call(f"/clusters/{cluster_id}/internal-credentials")
    assert view["pending"] is False and view["backupKeyId"] == "legacy", view
    assert view["backupKeyHistory"] == [], view

    wrong = call(f"/clusters/{cluster_id}/internal-credentials/rotate", {
        "mode": "stage",
        "confirmation": "wrong-name",
    }, expected=422)
    assert wrong["code"] == "E_PREFLIGHT_INVALID", wrong

    staged = call(f"/clusters/{cluster_id}/internal-credentials/rotate", {
        "mode": "stage",
        "confirmation": "pg-lab",
        "reason": "fixture rotation interne",
    }, expected=202)
    staged = wait_cluster_task(cluster_id, staged["id"], timeout=120)
    assert staged["result"]["staged"] is True, staged
    assert sorted(staged["result"]["targets"]) == [
        "backup", "health", "replication", "restapi", "superuser",
    ], staged
    new_key_id = staged["result"]["backupKeyId"]
    assert new_key_id.startswith("key-"), new_key_id
    view = call(f"/clusters/{cluster_id}/internal-credentials")
    assert view["pending"] is True and view["backupKeyId"] == "legacy", view
    assert sorted(view["pendingTargets"]) == [
        "backup", "health", "replication", "restapi", "superuser",
    ], view
    # Stage does not change live passwords or repository.
    assert psql(
        primary_alias, "postgres", initial["superuserPassword"], "postgres", "SELECT 1"
    ) == "1"
    before_accounts = psql(
        primary_alias, "postgres", initial["superuserPassword"], "postgres",
        "SELECT rolname FROM pg_roles WHERE rolname IN ('postgres','replicator','ha_health') ORDER BY 1",
    )
    assert before_accounts == "ha_health\npostgres\nreplicator"

    applied = call(f"/clusters/{cluster_id}/internal-credentials/rotate", {
        "mode": "apply",
        "confirmation": "pg-lab",
    }, expected=202)
    applied = wait_cluster_task(cluster_id, applied["id"], timeout=360)
    result = applied["result"]
    assert result["rotated"] is True, result
    assert sorted(result["targets"]) == [
        "backup", "health", "replication", "restapi", "superuser",
    ], result
    assert result["backupKeyId"] == new_key_id, result
    assert result["backupKeyHistoryCount"] == 1, result
    assert result["restartedNodes"] == 3 and result["roleStatements"] == 3, result
    cluster = wait_cluster_healthy(cluster_id, timeout=120)
    rotated_early = read_credentials(cluster_id)
    primary = primary_member(cluster_id)
    if primary["memberName"] != original_primary_member:
        leader_alias = aliases[[s["id"] for s in servers].index(primary["serverId"])]
        patch_status, patch_body = patroni_request(
            "PATCH", leader_alias, "/config",
            {"synchronous_mode": False, "synchronous_mode_strict": False},
            rotated_early["restApiPassword"],
        )
        assert patch_status == 200, (patch_status, patch_body)
        switch_status, switch_body = patroni_switchover(
            leader_alias,
            primary["memberName"],
            original_primary_member,
            rotated_early["restApiPassword"],
        )
        print("SWITCHBACK_STATUS", switch_status, switch_body[:200], flush=True)
        assert switch_status in (200, 202), (switch_status, switch_body)
        eventually(
            lambda: call(f"/clusters/{cluster_id}")
            if call(f"/clusters/{cluster_id}")["health"] == "healthy"
            and primary_member(cluster_id)["memberName"] == original_primary_member
            else None,
            "switchback to original primary for local backup volume",
            timeout=90,
            interval=0.5,
        )
        primary = primary_member(cluster_id)
    primary_alias = aliases[[s["id"] for s in servers].index(primary["serverId"])]

    rotated = read_credentials(cluster_id)
    assert rotated["backupKeyId"] == new_key_id, rotated.keys()
    assert rotated.get("backupKeyHistory") and rotated["backupKeyHistory"][0]["keyId"] == "legacy"
    assert rotated["backupKeyHistory"][0]["retiredAt"]
    assert rotated["superuserPassword"] != initial["superuserPassword"]
    assert rotated["replicationPassword"] != initial["replicationPassword"]
    assert rotated["restApiPassword"] != initial["restApiPassword"]
    assert rotated["backupCipherPass"] != initial["backupCipherPass"]
    assert rotated["health"]["password"] != initial["health"]["password"]

    # Old credentials are refused, new credentials work without exposing secrets via API.
    psql(primary_alias, "postgres", initial["superuserPassword"], "postgres", "SELECT 1", expected=1)
    assert psql(primary_alias, "postgres", rotated["superuserPassword"], "postgres", "SELECT 1") == "1"
    psql(primary_alias, "replicator", initial["replicationPassword"], "postgres", "SELECT 1", expected=1)
    assert psql(primary_alias, "replicator", rotated["replicationPassword"], "postgres", "SELECT 1") == "1"
    assert psql(
        primary_alias, "ha_health", rotated["health"]["password"], "ha_health", "SELECT 1"
    ) == "1"
    psql(primary_alias, "ha_health", initial["health"]["password"], "ha_health", "SELECT 1", expected=1)
    statuses = {
        alias: (
            patroni_api_status(alias, rotated["restApiPassword"]),
            patroni_api_status(alias, initial["restApiPassword"]),
        )
        for alias in aliases[:3]
    }
    assert statuses[primary_alias][0] in (200, 202), (primary_alias, statuses)
    assert all(value[1] == 401 for value in statuses.values()), statuses
    ledger_db = rotated["databases"][0]["name"]
    system_identifier = psql(
        primary_alias, "postgres", rotated["superuserPassword"], "postgres",
        "SELECT system_identifier FROM pg_control_system()",
    )
    assert psql(
        primary_alias, "postgres", rotated["superuserPassword"], ledger_db,
        "SELECT payload FROM ledger WHERE id = 1",
    ) == "initial"

    # New backup uses the rotated key; the historical legacy key stays on disk.
    new_backup = backup_verified(policy["id"])
    assert new_backup["manifest"].get("backupKeyId") == new_key_id, new_backup["manifest"]
    tree = inner(
        hosts[:3][[s["id"] for s in servers[:3]].index(primary["serverId"])],
        "exec", "--user", "postgres", f"{project}-patroni", "sh", "-c",
        "find /var/lib/pgbackrest -maxdepth 4 -type d | sort",
    ).stdout
    assert "/var/lib/pgbackrest/archive/" in tree, tree
    assert f"/var/lib/pgbackrest/keys/{new_key_id}" in tree, tree

    # Historical backup restores with its archived key, and the new backup restores too.
    old_restore = restore_backup(old_backup["id"])
    assert old_restore["result"]["isolated"] is True, old_restore
    new_restore = restore_backup(new_backup["id"])
    assert new_restore["result"]["isolated"] is True, new_restore

    # Re-applying identical desired state must keep rotated credentials and key history.
    cluster = call(f"/clusters/{cluster_id}")
    reapply = plan({
        "kind": "cluster.apply", "resourceId": cluster_id,
        "baseGeneration": cluster["generation"], "desired": cluster["desiredSpec"],
    })
    assert reapply["blockingChecks"] == [], reapply
    wait_operation(apply_plan(reapply)["operationId"], timeout=240)
    wait_cluster_healthy(cluster_id, timeout=120)
    primary = primary_member(cluster_id)
    primary_alias = aliases[[s["id"] for s in servers].index(primary["serverId"])]
    assert psql(
        primary_alias, "postgres", rotated["superuserPassword"], ledger_db,
        "SELECT payload FROM ledger WHERE id = 1",
    ) == "initial"
    psql(primary_alias, "postgres", initial["superuserPassword"], "postgres", "SELECT 1", expected=1)
    assert psql(
        primary_alias, "postgres", rotated["superuserPassword"], "postgres",
        "SELECT system_identifier FROM pg_control_system()",
    ) == system_identifier
    view = call(f"/clusters/{cluster_id}/internal-credentials")
    assert view["pending"] is False and view["backupKeyId"] == new_key_id, view
    assert len(view["backupKeyHistory"]) == 1 and view["backupKeyHistory"][0]["keyId"] == "legacy", view
    print(
        "lifecycle internal credentials rotation: superuser/replication/REST/health/pgBackRest key rotated, "
        "old secrets refused, legacy backup restored with archived key, new backup key active, re-apply preserved PASS",
        flush=True,
    )


if __name__ == "__main__":
    experiment(
        access_test=access_test,
        databases=[{"name": "lab_jobs", "ownerRole": "lab_jobs_owner"}],
        extra_env={"HA_LAB_FAST_CHECKPOINT": "1"},
    )
    print("lifecycle internal credential and backup-key rotation lab PASS", flush=True)
