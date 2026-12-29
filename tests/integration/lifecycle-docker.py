"""Verify lifecycle safe PostgreSQL data placement add/remove with retained volumes."""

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

os.environ.setdefault("HA_POSTGRES_IMAGE", os.getenv("HA_LIFECYCLE_IMAGE", "ha-manager:dev-lifecycle"))
lab = runpy.run_path(str(pathlib.Path(__file__).with_name("postgres-docker.py")))
docker = lab["docker"]
eventually = lab["eventually"]
experiment = lab["experiment"]

PREFIX = f"ha-lifecycle-{uuid.uuid4().hex[:9]}"
HOST_IMAGE = os.getenv("HA_POSTGRES_HOST_IMAGE", "ha-manager:orchestration-lab")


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

    def raw_http(path, data=None, headers=None, method=None, opener=None):
        merged = {"Origin": origin, **(headers or {})}
        payload = None
        if data is not None:
            merged["Content-Type"] = "application/json"
            payload = json.dumps(data).encode()
        request = urllib.request.Request(
            f"{origin}/api/v1{path}", payload, merged,
            method=method or ("POST" if data is not None else "GET"),
        )
        client = opener or urllib.request.build_opener()
        try:
            response = client.open(request, timeout=10)
            with response:
                return response.status, json.loads(response.read() or b"null"), dict(response.headers)
        except urllib.error.HTTPError as error:
            body = error.read()
            try:
                parsed = json.loads(body)
            except Exception:
                parsed = None
            return error.code, parsed, dict(error.headers)

    def wait_cluster_task(cid, task_id, timeout=300):
        def finished():
            task = call(f"/clusters/{cid}/tasks/{task_id}")
            if task["status"] == "failed":
                raise AssertionError(("task failed", task))
            return task if task["status"] == "succeeded" else None
        return eventually(finished, f"cluster task {task_id}", timeout=timeout, interval=0.5)

    extra_host = f"{PREFIX}-four"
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
        facts = diagnostic(fourth["id"])
        assert facts["facts"]["docker"] == "available", facts
        patrini_image = "ha-manager:lab-patroni"
        tar = docker("save", patrini_image, binary=True).stdout
        output = docker(
            "exec", "-i", extra_host, "docker", "--host", "unix:///var/run/docker.sock",
            "load", stdin=tar, binary=True,
        ).stdout
        if isinstance(output, bytes):
            output = output.decode()
        loaded = None
        for line in output.splitlines():
            if "Loaded image ID:" in line:
                loaded = line.split("Loaded image ID:", 1)[1].strip()
        if loaded and loaded.startswith("sha256:"):
            inner(extra_host, "tag", loaded, patrini_image)
        hosts.append(extra_host)
        aliases.append("node-four")
        servers.append(fourth)

        # Defensive HTTP checks: CSRF/origin, auth, IDOR, sign-in rate limiting.
        wrong_origin = call(
            "/servers", {}, expected=403,
            headers={"Origin": "https://evil.example.invalid"}, method="POST",
        )
        assert wrong_origin["code"] == "E_FORBIDDEN", wrong_origin
        status, body, _ = raw_http("/overview")
        assert status == 401 and body["code"] == "E_UNAUTHORIZED", (status, body)
        idor = call(f"/servers/{uuid.uuid4()}", expected=404)
        assert idor["code"] == "E_NOT_FOUND", idor
        rate_opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        statuses = []
        last_headers = {}
        body = None
        for attempt in range(3):
            status, body, response_headers = raw_http(
                "/auth/sign-in/email",
                {"email": "ratelimit-probe@example.invalid", "password": "wrong-password"},
                opener=rate_opener,
            )
            statuses.append(status)
            last_headers = response_headers
        assert statuses[-1] == 429 and body["code"] == "E_RATE_LIMITED", (statuses, body)
        assert all(status in (400, 401) for status in statuses[:2]), statuses
        assert any(key.lower() == "retry-after" for key in last_headers), last_headers
        print("lifecycle defensive security: CSRF/origin, auth, IDOR and sign-in rate-limit PASS", flush=True)

        # Genuine read-only import discovery of a foreign container and volume.
        import_host = hosts[0]
        inner(
            import_host, "run", "-d", "--name", "legacy-db",
            "--label", "com.acme.import=legacy",
            "--entrypoint", "sleep", "ha-manager:lab-patroni", "600",
        )
        inner(import_host, "volume", "create", "legacy-data")
        inner(
            import_host, "exec", "legacy-db", "sh", "-c",
            "printf legacy > /tmp/state && mkdir -p /data && printf data > /data/file",
        )
        before_import = inner(
            import_host, "inspect", "--format",
            "{{.Id}} {{.Image}} {{.Created}} {{json .Mounts}}", "legacy-db",
        ).stdout.strip()
        before_volume = inner(
            import_host, "volume", "inspect", "--format", "{{.Name}} {{.Mountpoint}} {{.CreatedAt}}",
            "legacy-data",
        ).stdout.strip()
        report = call(
            f"/servers/{servers[0]['id']}/imports/observe", {}, expected=200
        )
        assert report["readOnly"] is True and report["lifecycle"] == "unmanaged"
        assert report["applySupported"] is False
        legacy = next(item for item in report["resources"] if item["name"] == "legacy-db")
        assert legacy["ownership"] == "external" and legacy["lifecycle"] == "unmanaged"
        assert legacy["state"].startswith("running")
        assert any(item["name"] == "legacy-data" for item in report["volumes"])
        assert report["observationHealth"]["fresh"] is True
        after_import = inner(
            import_host, "inspect", "--format",
            "{{.Id}} {{.Image}} {{.Created}} {{json .Mounts}}", "legacy-db",
        ).stdout.strip()
        after_volume = inner(
            import_host, "volume", "inspect", "--format", "{{.Name}} {{.Mountpoint}} {{.CreatedAt}}",
            "legacy-data",
        ).stdout.strip()
        assert before_import == after_import and before_volume == after_volume
        assert inner(import_host, "exec", "legacy-db", "cat", "/tmp/state").stdout.strip() == "legacy"
        inner(import_host, "rm", "-f", "legacy-db", check=False)
        inner(import_host, "volume", "rm", "-f", "legacy-data", check=False)
        print("lifecycle read-only import: foreign container/volume observed unmanaged, fingerprints and data unchanged PASS", flush=True)

        cluster = call(f"/clusters/{cluster_id}")
        desired = copy.deepcopy(cluster["desiredSpec"])
        assert len(desired["placement"]) == 3
        project = f"ha-pg-{cluster_id.replace('-', '')[:12]}"
        primary = primary_member(cluster_id)
        primary_alias = aliases[[s["id"] for s in servers].index(primary["serverId"])]
        system_identifier = psql(
            primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT system_identifier FROM pg_control_system()",
        )
        print(f"lifecycle initial primary is {primary_alias}", flush=True)

        # Rotate PKI of a legacy fixture cluster whose secret has no CA key.
        strip_script = (
            "import { database, resolveSecret, secretRecord } from '@ha-manager/db';"
            "const db=await database();"
            "const c=await db.cluster.findUnique({where:{id:process.argv[1]}});"
            "const raw=await resolveSecret(c.workspaceId,c.pkiSecretId);"
            "const pki=JSON.parse(raw.toString('utf8')); raw.fill(0);"
            "const oldCa=pki.caCert; delete pki.caKey;"
            "const secret=secretRecord(c.workspaceId,'cluster-pki',Buffer.from(JSON.stringify(pki)));"
            "await db.$transaction(async (tx)=>{await tx.secret.create({data:secret}); await tx.cluster.update({where:{id:c.id},data:{pkiSecretId:secret.id}});});"
            "console.log(JSON.stringify({oldCa}));"
        )
        old_pki = json.loads(panel_js(strip_script, cluster_id))
        rotation_started = time.monotonic()
        rotate_task = call(f"/clusters/{cluster_id}/rotate-pki", {
            "reason": "fixture cluster legacy sans cle CA",
        }, expected=202)
        rotate_task = wait_cluster_task(cluster_id, rotate_task["id"], timeout=300)
        rotation_seconds = time.monotonic() - rotation_started
        assert rotate_task["result"]["rotated"] is True
        assert rotate_task["result"]["phases"] == 3
        assert rotate_task["result"]["previousCaKeyPresent"] is False
        new_pki_script = (
            "import { database, resolveSecret } from '@ha-manager/db';"
            "const db=await database();"
            "const c=await db.cluster.findUnique({where:{id:process.argv[1]}});"
            "const raw=await resolveSecret(c.workspaceId,c.pkiSecretId);"
            "const pki=JSON.parse(raw.toString('utf8')); raw.fill(0);"
            "console.log(JSON.stringify({caCert:pki.caCert,hasCaKey:Boolean(pki.caKey),nodes:Object.keys(pki.nodes).length}));"
        )
        rotated_pki = json.loads(panel_js(new_pki_script, cluster_id))
        assert rotated_pki["hasCaKey"] is True and rotated_pki["nodes"] == 3
        assert rotated_pki["caCert"] != old_pki["oldCa"]
        new_ca_dir = pathlib.Path(directory) / "lifecycle-new-ca"
        new_ca_dir.mkdir(exist_ok=True)
        new_ca_dir.joinpath("ca.crt").write_text(rotated_pki["caCert"], encoding="utf8")
        rotated_cluster = eventually(
            lambda: call(f"/clusters/{cluster_id}")
            if call(f"/clusters/{cluster_id}")["health"] == "healthy"
            and (call(f"/clusters/{cluster_id}").get("observed") or {}).get("etcdQuorum") is True
            and sorted(m["actualRole"] for m in call(f"/clusters/{cluster_id}")["members"]) == ["primary", "replica", "replica"]
            else None,
            "cluster healthy after PKI rotation", timeout=120, interval=0.5,
        )
        assert len(rotated_cluster["consensus"]) == 3
        rotated_primary = primary_member(cluster_id)
        rotated_primary_alias = aliases[[s["id"] for s in servers].index(rotated_primary["serverId"])]
        assert psql(
            rotated_primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT system_identifier FROM pg_control_system()",
            ca_path=new_ca_dir,
        ) == system_identifier
        assert psql(
            rotated_primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT payload FROM ledger WHERE id = 1",
            ca_path=new_ca_dir,
        ) == "initial"
        print(f"lifecycle PKI rotation legacy fixture: 3 overlapping steps, quorum/data preserved, new CA key enabled ({rotation_seconds:.1f}s) PASS", flush=True)
        primary = primary_member(cluster_id)
        primary_alias = aliases[[s["id"] for s in servers].index(primary["serverId"])]

        def fingerprint_data_containers():
            rows = {}
            for index in range(3):
                rows[servers[index]["id"]] = inner(
                    hosts[index], "inspect", "--format", "{{.Id}} {{.State.StartedAt}}",
                    f"{project}-patroni",
                ).stdout.strip()
            return rows

        before_containers = fingerprint_data_containers()
        before_volumes = {}
        for index in range(3):
            before_volumes[servers[index]["id"]] = inner(
                hosts[index], "volume", "ls", "--format", "{{.Name}}"
            ).stdout.split()

        add_desired = copy.deepcopy(desired)
        add_desired["placement"].append({
            "serverId": fourth["id"],
            "memberName": "pg-4",
            "pgPort": 5432,
            "patroniPort": 8008,
        })
        add_plan = plan({
            "kind": "cluster.apply",
            "resourceId": cluster_id,
            "baseGeneration": cluster["generation"],
            "desired": add_desired,
        })
        assert add_plan["blockingChecks"] == [], add_plan
        try:
            wait_operation(apply_plan(add_plan)["operationId"], timeout=300)
        except Exception:
            try:
                print(
                    "lifecycle PRIMARY ACTIVITY",
                    psql(
                        primary_alias, "postgres", secrets_data["superuserPassword"], "postgres",
                        "SELECT pid||'|'||coalesce(usename,'')||'|'||backend_type||'|'||coalesce(state,'')||'|'||coalesce(wait_event_type,'')||'|'||coalesce(wait_event,'')||'|'||left(coalesce(query,''),80) FROM pg_stat_activity WHERE pid <> pg_backend_pid()",
                        ca_path=new_ca_dir,
                    ),
                    flush=True,
                )
                print(
                    "lifecycle REPLICATION",
                    psql(
                        primary_alias, "postgres", secrets_data["superuserPassword"], "postgres",
                        "SELECT application_name||'|'||coalesce(state,'')||'|'||coalesce(sync_state,'')||'|'||coalesce(sync_priority::text,'')||'|'||sent_lsn||'|'||write_lsn||'|'||flush_lsn||'|'||replay_lsn FROM pg_stat_replication",
                        ca_path=new_ca_dir,
                    ),
                    flush=True,
                )
                print(
                    "lifecycle ARCHIVER",
                    psql(primary_alias, "postgres", secrets_data["superuserPassword"], "postgres",
                         "SELECT last_archived_wal||'|'||failed_count||'|'||last_failed_wal FROM pg_stat_archiver",
                         ca_path=new_ca_dir),
                    flush=True,
                )
            except Exception as debug_error:
                print("lifecycle ACTIVITY DEBUG FAILED", debug_error, flush=True)
            for label, host in (("four", extra_host), ("one", hosts[0]), ("two", hosts[1]), ("three", hosts[2])):
                info = docker(
                    "exec", host, "docker", "--host", "unix:///var/run/docker.sock",
                    "exec", "--user", "postgres", f"{project}-patroni",
                    "pgbackrest", f"--stanza={project}", "--config=/run/ha/config/pgbackrest.conf",
                    "--output=json", "info", check=False,
                )
                print("lifecycle PGBAK INFO", label, info.returncode, info.stdout[:400], info.stderr[:400], flush=True)
            for label, host in (("four", extra_host), ("one", hosts[0]), ("two", hosts[1]), ("three", hosts[2])):
                logs = docker(
                    "exec", host, "docker", "--host", "unix:///var/run/docker.sock",
                    "logs", "--tail", "80", f"{project}-patroni", check=False,
                )
                print("lifecycle PATRONI LOGS", label, logs.stdout[-3000:], logs.stderr[-3000:], flush=True)
            raise
        cluster = eventually(
            lambda: call(f"/clusters/{cluster_id}")
            if call(f"/clusters/{cluster_id}")["health"] == "healthy"
            and len(call(f"/clusters/{cluster_id}")["members"]) == 4
            and all(m["state"] == "streaming" for m in call(f"/clusters/{cluster_id}")["members"] if m["actualRole"] == "replica")
            else None,
            "four-member PostgreSQL cluster healthy",
            timeout=150,
            interval=0.5,
        )
        roles = sorted(member["actualRole"] for member in cluster["members"])
        assert roles == ["primary", "replica", "replica", "replica"], roles
        new_member = next(member for member in cluster["members"] if member["serverId"] == fourth["id"])
        assert new_member["actualRole"] == "replica" and new_member["state"] == "streaming", new_member
        assert psql(
            "node-four", secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT pg_is_in_recovery()",
            ca_path=new_ca_dir,
        ) == "t"
        assert psql(
            "node-four", secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT payload FROM ledger WHERE id = 1",
            ca_path=new_ca_dir,
        ) == "initial"
        after_containers = fingerprint_data_containers()
        assert before_containers == after_containers, (
            "Adding a replica must not restart existing data containers",
            before_containers,
            after_containers,
        )
        print(
            "lifecycle add replica: PKI extended, new member streaming, existing data containers untouched PASS",
            flush=True,
        )

        removed = next(
            member for member in cluster["members"]
            if member["actualRole"] == "replica" and member["serverId"] != fourth["id"]
        )
        removed_index = [s["id"] for s in servers[:3]].index(removed["serverId"])
        removed_alias = aliases[removed_index]
        removed_member_name = removed["memberName"]
        remove_desired = copy.deepcopy(add_desired)
        remove_desired["placement"] = [
            entry for entry in remove_desired["placement"]
            if entry["memberName"] != removed_member_name
        ]
        assert len(remove_desired["placement"]) == 3
        rejected = plan({
            "kind": "cluster.apply",
            "resourceId": cluster_id,
            "baseGeneration": cluster["generation"],
            "desired": remove_desired,
        })
        assert "E_PREFLIGHT_INVALID" in rejected["blockingChecks"], rejected
        print("lifecycle removal without recent verified backup rejected by planner PASS", flush=True)

        policy = call("/backup-policies", {
            "name": "lifecycle-placement", "clusterId": cluster_id, "kind": "pg_full",
            "schedule": "manual", "timeOfDay": "02:00", "timezone": "UTC",
            "retentionCount": 2, "enabled": True,
        }, expected=201)
        started = time.monotonic()
        job = call("/backups/backup-now", {"policyId": policy["id"]}, expected=202)

        def backup_done():
            current = call(f"/backups/{job['id']}")
            if current["status"] == "failed":
                raise AssertionError(("lifecycle backup failed", current))
            return current if current["status"] == "verified" else None

        backup = eventually(backup_done, "lifecycle verified backup", timeout=180, interval=0.5)
        backup_seconds = time.monotonic() - started
        assert backup["manifest"]["verified"] is True

        remove_plan = plan({
            "kind": "cluster.apply",
            "resourceId": cluster_id,
            "baseGeneration": cluster["generation"],
            "desired": remove_desired,
        })
        assert remove_plan["blockingChecks"] == [], remove_plan
        wait_operation(apply_plan(remove_plan)["operationId"], timeout=300)
        cluster = eventually(
            lambda: call(f"/clusters/{cluster_id}")
            if call(f"/clusters/{cluster_id}")["health"] == "healthy"
            and len(call(f"/clusters/{cluster_id}")["members"]) == 3
            and all(m["state"] == "streaming" for m in call(f"/clusters/{cluster_id}")["members"] if m["actualRole"] == "replica")
            and (call(f"/clusters/{cluster_id}").get("observed") or {}).get("etcdQuorum") is True
            else None,
            "three-member cluster after removal",
            timeout=150,
            interval=0.5,
        )
        roles = sorted(member["actualRole"] for member in cluster["members"])
        assert roles == ["primary", "replica", "replica"], roles
        assert all(member["memberName"] != removed_member_name for member in cluster["members"])
        assert any(member["serverId"] == fourth["id"] for member in cluster["members"])
        assert (cluster.get("observed") or {}).get("etcdQuorum") is True, cluster.get("observed")
        assert len(cluster["consensus"]) == 3
        assert inner(
            hosts[removed_index], "ps", "-q",
            "--filter", f"label=com.docker.compose.project={project}",
            "--filter", "label=com.docker.compose.service=etcd",
        ).stdout.strip(), "etcd must remain on the server after data member removal"
        removed_patroni = inner(
            hosts[removed_index], "ps", "-aq",
            "--filter", f"label=com.docker.compose.project={project}",
            "--filter", "label=com.docker.compose.service=patroni",
        ).stdout.strip()
        assert not removed_patroni, "removed data container must be gone"
        removed_volume = f"{project}-{removed_member_name}-pgdata"
        assert removed_volume in inner(
            hosts[removed_index], "volume", "ls", "--format", "{{.Name}}"
        ).stdout.split(), "data volume must be retained"
        # Unaffected member volumes/containers kept and data identity preserved.
        assert before_volumes[servers[0]["id"]], before_volumes
        for index in range(3):
            if index == removed_index:
                continue
            assert inner(
                hosts[index], "inspect", "--format", "{{.Id}}", f"{project}-patroni"
            ).stdout.strip() == before_containers[servers[index]["id"]].split()[0]
        primary = primary_member(cluster_id)
        primary_alias = aliases[[s["id"] for s in servers].index(primary["serverId"])]
        assert psql(
            primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT system_identifier FROM pg_control_system()",
            ca_path=new_ca_dir,
        ) == system_identifier
        assert psql(
            primary_alias, secrets_data["role"], secrets_data["password"],
            secrets_data["db"], "SELECT payload FROM ledger WHERE id = 1",
            ca_path=new_ca_dir,
        ) == "initial"
        print(
            f"lifecycle replace replica: old data container removed, etcd/volume retained, quorum and data identity preserved PASS (backup {backup_seconds:.1f}s)",
            flush=True,
        )

        unsafe_desired = copy.deepcopy(remove_desired)
        unsafe_desired["consensus"] = copy.deepcopy(unsafe_desired["consensus"])
        unsafe_desired["consensus"][0] = {
            **unsafe_desired["consensus"][0],
            "serverId": fourth["id"],
        }
        unsafe = plan({
            "kind": "cluster.apply",
            "resourceId": cluster_id,
            "baseGeneration": cluster["generation"],
            "desired": unsafe_desired,
        })
        assert "E_UNSUPPORTED" in unsafe["blockingChecks"], unsafe
        print("lifecycle consensus membership rewrite rejected by planner; no blind quorum mutation PASS", flush=True)

        if os.getenv("HA_LIFECYCLE_BROWSER") == "1":
            inner(
                hosts[0], "run", "-d", "--name", "lifecycle-ui-legacy",
                "--entrypoint", "sleep", "ha-manager:lab-patroni", "300",
            )
            inner(hosts[0], "volume", "create", "lifecycle-ui-legacy-volume")
            try:
                subprocess.run(
                    ["node", "tests/e2e/lifecycle-browser.mjs"],
                    check=True,
                    env={
                        **os.environ,
                        "HA_LIFECYCLE_TEST_ORIGIN": origin,
                        "HA_LIFECYCLE_TEST_EMAIL": credentials["email"],
                        "HA_LIFECYCLE_TEST_PASSWORD": credentials["password"],
                    },
                )
            finally:
                inner(hosts[0], "rm", "-f", "lifecycle-ui-legacy", check=False)
                inner(hosts[0], "volume", "rm", "-f", "lifecycle-ui-legacy-volume", check=False)

        # Retire retains volumes and blocks on active access dependencies/typed confirmation.
        access = call("/access-points", {
            "clusterId": cluster_id, "name": "lifecycle-retire-dep", "kind": "haproxy",
            "target": "write",
            "settings": {
                "port": 15433, "healthPort": 18033,
                "maxLagBytes": 0, "fallbackPrimary": False,
            },
        }, expected=201)
        blocked = call(f"/clusters/{cluster_id}/retire", {
            "confirmation": "pg-lab",
        }, expected=409)
        assert blocked["code"] == "E_CONFLICT", blocked
        current_access = call(f"/access-points/{access['id']}")
        retire_access = plan({
            "kind": "access.retire", "resourceId": access["id"],
            "baseGeneration": current_access["generation"], "desired": {},
        })
        wait_operation(apply_plan(retire_access)["operationId"], timeout=120)
        assert call(f"/access-points/{access['id']}")["lifecycle"] == "retired"

        wrong_retire = call(f"/clusters/{cluster_id}/retire", {
            "confirmation": "mauvais-nom",
        }, expected=422)
        assert wrong_retire["code"] == "E_PREFLIGHT_INVALID", wrong_retire
        volumes_before_retire = {
            index: inner(hosts[index], "volume", "ls", "--format", "{{.Name}}").stdout.split()
            for index in range(3)
        }
        retire_task = call(f"/clusters/{cluster_id}/retire", {
            "confirmation": "pg-lab",
        }, expected=202)
        def retire_done():
            task = call(f"/clusters/{cluster_id}/tasks/{retire_task['id']}")
            if task["status"] == "failed":
                raise AssertionError(("retire failed", task))
            return task if task["status"] == "succeeded" else None
        retire_done = eventually(retire_done, "cluster retire task", timeout=90, interval=0.5)
        assert retire_done["result"]["retired"] is True
        assert retire_done["result"]["volumesRetained"] is True
        retired_cluster = call(f"/clusters/{cluster_id}")
        assert retired_cluster["status"] == "retired"
        for index in range(3):
            remaining = inner(
                hosts[index], "ps", "-aq",
                "--filter", f"label=com.docker.compose.project={project}",
            ).stdout.strip()
            assert not remaining, f"cluster containers should be stopped on host {index}"
            volumes_after = inner(hosts[index], "volume", "ls", "--format", "{{.Name}}").stdout.split()
            for volume in volumes_before_retire[index]:
                assert volume in volumes_after, f"volume {volume} must be retained"
        print("lifecycle cluster retire: dependency block, typed confirmation, containers stopped, volumes retained PASS", flush=True)
        if os.getenv("HA_LIFECYCLE_BROWSER") == "1":
            subprocess.run(
                ["node", "tests/e2e/lifecycle-purge-browser.mjs"],
                check=True,
                env={
                    **os.environ,
                    "HA_LIFECYCLE_TEST_ORIGIN": origin,
                    "HA_LIFECYCLE_TEST_EMAIL": credentials["email"],
                    "HA_LIFECYCLE_TEST_PASSWORD": credentials["password"],
                },
            )
    finally:
        docker("rm", "-fv", extra_host, check=False)


if __name__ == "__main__":
    experiment(
        access_test=access_test,
        databases=[{"name": "lab_jobs", "ownerRole": "lab_jobs_owner"}],
        extra_env={
            "HA_LAB_FAST_CHECKPOINT": "1",
            "HA_AUTH_RATE_LIMIT_MAX": "2",
        },
    )
    print("lifecycle placement lifecycle lab PASS", flush=True)
