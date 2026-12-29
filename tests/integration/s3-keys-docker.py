"""lifecycle isolated lab: pgBackRest S3/TLS backup-key rotation and historical restore."""

import json
import os
import pathlib
import runpy
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

os.environ.setdefault(
    "HA_POSTGRES_IMAGE", os.getenv("HA_S3_KEYS_IMAGE", "ha-manager:dev-lifecycle")
)
lab = runpy.run_path(str(pathlib.Path(__file__).with_name("postgres-docker.py")))
docker = lab["docker"]
eventually = lab["eventually"]
experiment = lab["experiment"]

PREFIX = f"ha-s3-{uuid.uuid4().hex[:9]}"
PANEL_IMAGE = os.getenv("HA_S3_KEYS_IMAGE", os.getenv("HA_POSTGRES_IMAGE", "ha-manager:dev-lifecycle"))
S3_STATE = {}


def generate_certs(directory):
    cert_dir = pathlib.Path(directory) / "s3-certs"
    cert_dir.mkdir(mode=0o755)
    subprocess.run(
        [
            "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
            "-keyout", str(cert_dir / "ca.key"), "-out", str(cert_dir / "ca.crt"),
            "-days", "2", "-subj", "/CN=ha-s3-lab-ca",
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


with tempfile.TemporaryDirectory(prefix=PREFIX) as outer:
    cert_dir, proxy_script = generate_certs(outer)
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        moto_port = probe.getsockname()[1]
    bucket = "ha-s3-lab"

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
                request = urllib.request.Request(f"http://127.0.0.1:{moto_port}/", method="GET")
                with urllib.request.urlopen(request, timeout=2) as response:
                    return response.status == 200
            except Exception:
                return False

        eventually(moto_ready, "moto ready", timeout=30, interval=0.5)
        request = urllib.request.Request(
            f"http://127.0.0.1:{moto_port}/{bucket}", method="PUT", data=b""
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
                "bucket": bucket,
                "region": "us-east-1",
                "port": 5443,
                "accessKey": "lab-access-key",
                "secretKey": "lab-secret-key-s3",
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
        def panel_js(code, *args):
            result = subprocess.run(
                ["docker", "exec", panel, "node", "--input-type=module", "--import", "tsx", "-e", code, *args],
                capture_output=True, text=True,
            )
            if result.returncode != 0:
                raise AssertionError(("panel script failed", result.stderr[-2000:]))
            return result.stdout.strip().splitlines()[-1]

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

        def wait_task(cid, task_id, timeout=240):
            def finished():
                task = call(f"/clusters/{cid}/tasks/{task_id}")
                if task["status"] == "failed":
                    raise AssertionError(("task failed", task))
                return task if task["status"] == "succeeded" else None
            return eventually(finished, f"task {task_id}", timeout=timeout, interval=0.5)

        def backup_verified(policy_id, timeout=180):
            job = call("/backups/backup-now", {"policyId": policy_id}, expected=202)
            def done():
                current = call(f"/backups/{job['id']}")
                if current["status"] == "failed":
                    raise AssertionError(("backup failed", current))
                return current if current["status"] == "verified" else None
            return eventually(done, "verified S3 backup", timeout=timeout, interval=0.5)

        def restore_backup(backup_id, timeout=180):
            run = call(f"/backups/{backup_id}/restore", {}, expected=202)
            def done():
                current = call(f"/restores/{run['id']}")
                if current["status"] == "failed":
                    raise AssertionError(("restore failed", current))
                return current if current["status"] == "succeeded" else None
            restored = eventually(done, f"restore {backup_id}", timeout=timeout, interval=0.5)
            container = restored["result"].get("container")
            if container:
                for host in hosts[:3]:
                    inner(host, "rm", "-f", container, check=False)
            return restored

        def wait_cluster_healthy(cid, timeout=120):
            def healthy():
                current = call(f"/clusters/{cid}")
                return current if current["health"] == "healthy" and current["status"] == "ready" else None
            return eventually(healthy, "healthy PostgreSQL cluster", timeout=timeout, interval=0.5)

        def list_s3_keys(prefix):
            url = f"http://127.0.0.1:{moto_port}/{bucket}?list-type=2&prefix={prefix}"
            with urllib.request.urlopen(url, timeout=5) as response:
                xml = response.read().decode("utf8")
            keys = []
            marker = "<Key>"
            while marker in xml:
                start = xml.index(marker) + len(marker)
                end = xml.index("</Key>", start)
                keys.append(xml[start:end])
                xml = xml[end + len("</Key>"):]
            return keys

        initial = read_credentials(cluster_id)
        policy = call("/backup-policies", {
            "name": "lifecycle-s3-pg", "clusterId": cluster_id, "kind": "pg_full",
            "schedule": "manual", "timeOfDay": "02:00", "timezone": "UTC",
            "retentionCount": 2, "destination": "s3", "enabled": True,
        }, expected=201)
        legacy_backup = backup_verified(policy["id"])
        assert legacy_backup["manifest"].get("backupKeyId") == "legacy", legacy_backup["manifest"]
        assert legacy_backup["manifest"].get("repository") == "s3-tls", legacy_backup["manifest"]
        legacy_keys = list_s3_keys(f"clusters/{cluster_id}/")
        assert legacy_keys, "legacy S3 repository has no objects"
        assert not any(f"/keys/" in key for key in legacy_keys), "new-key path unexpectedly present before rotation"

        view = call(f"/clusters/{cluster_id}/internal-credentials")
        assert view["pending"] is False and view["backupKeyId"] == "legacy", view
        assert view["backupKeyHistory"] == [], view
        wrong_engine = call(f"/clusters/{cluster_id}/internal-credentials/rotate", {
            "mode": "stage", "confirmation": "pg-lab", "targets": ["admin"],
        }, expected=422)
        assert wrong_engine["code"] == "E_PREFLIGHT_INVALID", wrong_engine
        mixed = call(f"/clusters/{cluster_id}/internal-credentials/rotate", {
            "mode": "stage", "confirmation": "pg-lab", "targets": ["backup", "admin"],
        }, expected=400)
        assert mixed["code"] == "E_INVALID_REQUEST", mixed
        wrong_confirmation = call(f"/clusters/{cluster_id}/internal-credentials/rotate", {
            "mode": "stage", "confirmation": "wrong-name", "targets": ["backup"],
        }, expected=422)
        assert wrong_confirmation["code"] == "E_PREFLIGHT_INVALID", wrong_confirmation

        staged = call(f"/clusters/{cluster_id}/internal-credentials/rotate", {
            "mode": "stage",
            "confirmation": "pg-lab",
            "reason": "fixture rotation cle S3",
            "targets": ["backup"],
        }, expected=202)
        staged = wait_task(cluster_id, staged["id"], timeout=120)
        assert staged["result"]["staged"] is True and staged["result"]["targets"] == ["backup"], staged
        new_key_id = staged["result"]["backupKeyId"]
        assert new_key_id.startswith("key-"), new_key_id
        view = call(f"/clusters/{cluster_id}/internal-credentials")
        assert view["pending"] is True and view["pendingTargets"] == ["backup"], view
        assert view["backupKeyId"] == "legacy", view

        applied = call(f"/clusters/{cluster_id}/internal-credentials/rotate", {
            "mode": "apply",
            "confirmation": "pg-lab",
        }, expected=202)
        applied = wait_task(cluster_id, applied["id"], timeout=360)
        result = applied["result"]
        assert result["rotated"] is True and result["targets"] == ["backup"], result
        assert result["backupKeyId"] == new_key_id, result
        assert result["backupKeyHistoryCount"] == 1, result
        assert result["restartedNodes"] == 3 and result["roleStatements"] == 0, result
        wait_cluster_healthy(cluster_id, timeout=120)

        rotated = read_credentials(cluster_id)
        assert rotated["backupKeyId"] == new_key_id
        assert rotated["backupCipherPass"] != initial["backupCipherPass"]
        history = rotated.get("backupKeyHistory") or []
        assert len(history) == 1 and history[0]["keyId"] == "legacy"
        assert history[0]["repoPath"] == f"/clusters/{cluster_id}"
        assert history[0]["cipherPass"] == initial["backupCipherPass"]

        new_backup = backup_verified(policy["id"])
        assert new_backup["manifest"].get("backupKeyId") == new_key_id, new_backup["manifest"]
        assert new_backup["manifest"].get("repository") == "s3-tls", new_backup["manifest"]
        new_keys = list_s3_keys(f"clusters/{cluster_id}/keys/{new_key_id}/")
        assert new_keys, "rotated S3 key repository has no objects"
        assert all(key.startswith(f"clusters/{cluster_id}/keys/{new_key_id}/") for key in new_keys[:20])
        legacy_keys_after = list_s3_keys(f"clusters/{cluster_id}/archive/")
        assert legacy_keys_after, "legacy S3 archive path disappeared"

        # Historical backup restores from its archived legacy key and repo path;
        # the new backup restores from the rotated key and dedicated repo path.
        old_restore = restore_backup(legacy_backup["id"])
        assert old_restore["result"]["isolated"] is True, old_restore
        new_restore = restore_backup(new_backup["id"])
        assert new_restore["result"]["isolated"] is True, new_restore

        cluster = call(f"/clusters/{cluster_id}")
        reapply = plan({
            "kind": "cluster.apply", "resourceId": cluster_id,
            "baseGeneration": cluster["generation"], "desired": cluster["desiredSpec"],
        })
        assert reapply["blockingChecks"] == [], reapply
        wait_operation(apply_plan(reapply)["operationId"], timeout=240)
        wait_cluster_healthy(cluster_id, timeout=120)
        view = call(f"/clusters/{cluster_id}/internal-credentials")
        assert view["pending"] is False and view["backupKeyId"] == new_key_id, view
        assert len(view["backupKeyHistory"]) == 1 and view["backupKeyHistory"][0]["keyId"] == "legacy", view
        after_reapply = read_credentials(cluster_id)
        assert after_reapply["backupKeyId"] == new_key_id
        assert after_reapply["backupCipherPass"] == rotated["backupCipherPass"]
        assert after_reapply.get("backupKeyHistory") == history
        print(
            "lifecycle pgBackRest S3/TLS keys: legacy backup under base S3 path, rotated key under dedicated path, "
            "old and new backups restored with their archived keys, re-apply preserved history PASS",
            flush=True,
        )

    extra_env = {
        "HA_LAB_FAST_CHECKPOINT": "1",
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
    print("lifecycle pgBackRest S3/TLS key rotation lab PASS", flush=True)
