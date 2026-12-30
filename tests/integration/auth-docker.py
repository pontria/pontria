"""Run the Control Plane persistence scenario against a prebuilt local image."""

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

IMAGE = os.getenv("HA_AUTH_IMAGE", "ha-manager:dev-auth")
PREFIX = f"ha-auth-{uuid.uuid4().hex[:10]}"
VOLUME = f"{PREFIX}-data"


def docker(*args, check=True):
    return subprocess.run(
        ["docker", *args], check=check, capture_output=True, text=True
    )


def run_scenario():
    with socket.socket() as local:
        local.bind(("127.0.0.1", 0))
        port = local.getsockname()[1]

    origin = f"http://127.0.0.1:{port}"
    credentials = {
        "email": f"{PREFIX}@example.invalid",
        "password": secrets.token_urlsafe(32),
    }
    master_key = base64.b64encode(secrets.token_bytes(32)).decode()
    auth_secret = secrets.token_urlsafe(40)
    token = secrets.token_urlsafe(32)

    def opener():
        return urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )

    def call(client, path, method="GET", data=None, expected=200, origin_header=origin):
        headers = {"Origin": origin_header}
        payload = None
        if data is not None:
            headers["Content-Type"] = "application/json"
            payload = json.dumps(data).encode()
        request = urllib.request.Request(
            f"{origin}/api/v1{path}", payload, headers, method=method
        )
        try:
            response = client.open(request, timeout=3)
        except urllib.error.HTTPError as error:
            body = json.load(error)
            assert error.code == expected, f"{method} {path}: {error.code}, expected {expected}, {body}"
            return body
        with response:
            assert response.status == expected, f"{method} {path}: {response.status}"
            return json.load(response)

    def wait_ready(client):
        deadline = time.monotonic() + 70
        while time.monotonic() < deadline:
            try:
                assert call(client, "/health/ready") == {"status": "ready"}
                return
            except (AssertionError, OSError):
                time.sleep(0.5)
        raise RuntimeError("Control Plane never became ready")

    with tempfile.TemporaryDirectory(prefix=PREFIX) as scratch:
        environment = pathlib.Path(scratch) / "container.env"

        def start(name, install_token=False, key=True):
            values = {"BETTER_AUTH_URL": origin, "BETTER_AUTH_SECRET": auth_secret}
            if key:
                values["HA_MASTER_KEY"] = master_key
            if install_token:
                values["HA_BOOTSTRAP_TOKEN"] = token
            environment.write_text("".join(f"{k}={v}\n" for k, v in values.items()))
            environment.chmod(0o600)
            docker("run", "-d", "--name", name, "--env-file", str(environment),
                   "--mount", f"type=volume,src={VOLUME},dst=/data",
                   "-p", f"127.0.0.1:{port}:3000", IMAGE)

        diagnostic_name = PREFIX
        try:
            docker("volume", "create", "--label", "com.ha-manager.lab=auth", VOLUME)
            start(PREFIX, install_token=True)
            admin = opener()
            guest = opener()
            wait_ready(guest)
            assert docker("exec", PREFIX, "id", "-u").stdout.strip() != "0", "Container runs as root"
            assert call(guest, "/setup") == {"initialized": False}
            call(guest, "/settings", expected=401)
            data = {**credentials, "token": token, "name": "Test administrator", "workspaceName": "Initial workspace"}
            assert call(guest, "/setup", "POST", data, expected=403, origin_header="https://foreign.example.invalid")["message"] == "Request origin rejected."
            assert call(guest, "/setup", "POST", {**data, "token": secrets.token_urlsafe(33)}, expected=403)["message"] == "Invalid setup token."
            assert call(guest, "/setup", "POST", {**data, "token": f"  {token}\n"}, expected=201) == {"initialized": True}
            call(guest, "/setup", "POST", data, expected=409)
            call(guest, "/auth/sign-up/email", "POST", data, expected=404)
            call(admin, "/auth/sign-in/email", "POST", credentials)
            users = call(admin, "/users")
            assert len(users) == 1 and users[0]["role"] == "admin"
            initial_admin = users[0]["userId"]
            assert call(admin, "/settings")["locale"] == "en"
            settings = call(admin, "/settings", "PATCH", {"name": "Persistent settings", "locale": "en"})
            assert settings["name"] == "Persistent settings" and settings["locale"] == "en"
            foreign_user, foreign_workspace = str(uuid.uuid4()), str(uuid.uuid4())
            insert_foreign = """const { DatabaseSync } = require('node:sqlite');
                const db = new DatabaseSync('/data/ha-manager.sqlite');
                const [user, workspace] = process.argv.slice(1);
                const now = new Date().toISOString();
                db.prepare('INSERT INTO User (id,name,email,createdAt,updatedAt) VALUES (?,?,?,?,?)')
                  .run(user, 'Foreign fixture', user + '@example.invalid', now, now);
                db.prepare('INSERT INTO Workspace (id,instance,name,createdAt,updatedAt) VALUES (?,2,?,?,?)')
                  .run(workspace, 'Foreign fixture', now, now);
                db.prepare("INSERT INTO Membership (userId,workspaceId,role) VALUES (?,?,'viewer')").run(user, workspace);
                db.close();"""
            docker("exec", PREFIX, "node", "-e", insert_foreign, foreign_user, foreign_workspace)
            call(admin, f"/users/{foreign_user}", expected=404)
            assert len(call(admin, "/users")) == 1
            change_role = """const { DatabaseSync } = require('node:sqlite');
                const db = new DatabaseSync('/data/ha-manager.sqlite');
                db.prepare('UPDATE Membership SET role = ? WHERE userId = ?').run(process.argv[1], process.argv[2]);
                db.close();"""
            docker("exec", PREFIX, "node", "-e", change_role, "viewer", initial_admin)
            assert call(admin, "/settings") == settings
            call(admin, "/settings", "PATCH", {"name": "Forbidden", "locale": "fr"}, expected=403)
            call(admin, "/users", expected=403)
            docker("exec", PREFIX, "node", "-e", change_role, "admin", initial_admin)
            docker("exec", PREFIX, "node", "infra/control-plane/backup.mjs", "/data/test-backup.sqlite")
            backup = docker("exec", PREFIX, "node", "-e",
                            "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('/data/test-backup.sqlite', {readOnly:true}); process.stdout.write(String(db.prepare('SELECT count(*) AS count FROM Membership WHERE role=?').get(\"admin\").count));")
            assert backup.stdout == "1"
            print("SQLite online backup contains the installed administrator PASS", flush=True)
            print("Fresh Docker install: administrator, settings, duplicate setup and API guards PASS", flush=True)

            before = docker("inspect", "--format", "{{.Id}}", PREFIX).stdout.strip()
            docker("restart", PREFIX)
            wait_ready(guest)
            assert docker("inspect", "--format", "{{.Id}}", PREFIX).stdout.strip() == before
            fresh_session = opener()
            call(fresh_session, "/auth/sign-in/email", "POST", credentials)
            assert call(fresh_session, "/users")[0]["userId"] == initial_admin
            assert call(fresh_session, "/settings") == settings
            assert call(guest, "/setup") == {"initialized": True}
            print("Docker restart: fresh sign-in, same administrator ID and settings PASS", flush=True)
            signal_worker = r"""const fs = require('node:fs');
                for (const entry of fs.readdirSync('/proc')) {
                  if (!/^\d+$/.test(entry)) continue;
                  let argv;
                  try { argv = fs.readFileSync('/proc/' + entry + '/cmdline', 'utf8').split('\0'); }
                  catch { continue; }
                  if (argv.includes('apps/worker/main.ts') || argv[1] === 'apps/worker/heartbeat.mjs') {
                    process.kill(Number(entry), process.argv[1]);
                    process.exit(0);
                  }
                }
                process.exit(1);"""
            docker("exec", PREFIX, "node", "-e", signal_worker, "SIGSTOP")
            try:
                time.sleep(16)
                assert call(guest, "/health/live") == {"status": "live"}
                call(guest, "/health/ready", expected=503)
            finally:
                docker("exec", PREFIX, "node", "-e", signal_worker, "SIGCONT")
            wait_ready(guest)
            print("Stale worker heartbeat: readiness failed and recovered PASS", flush=True)

            docker("stop", PREFIX)
            missing = f"{PREFIX}-no-key"
            diagnostic_name = missing
            start(missing, key=False)
            assert docker("wait", missing).stdout.strip() == "1"
            assert "HA_MASTER_KEY" in docker("logs", missing).stderr
            print("Missing key: startup rejected before migration PASS", flush=True)

            replacement = f"{PREFIX}-replacement"
            diagnostic_name = replacement
            start(replacement, key=True)
            wait_ready(guest)
            after = docker("inspect", "--format", "{{.Id}}", replacement).stdout.strip()
            assert after != before
            persisted = opener()
            call(persisted, "/auth/sign-in/email", "POST", credentials)
            assert call(persisted, "/users")[0]["userId"] == initial_admin
            assert call(persisted, "/settings") == settings
            call(guest, "/setup", "POST", data, expected=409)
            call(persisted, "/auth/sign-out", "POST", {})
            call(persisted, "/settings", expected=401)
            print("Container replacement without bootstrap token: same volume, account and settings PASS", flush=True)
            for name in (PREFIX, missing, replacement):
                output = docker("logs", name)
                logs = output.stdout + output.stderr
                for sensitive in (token, master_key, auth_secret, credentials["password"]):
                    assert sensitive not in logs, "Secret canary appeared in container logs"
            print("Container logs keep bootstrap and authentication secrets out PASS", flush=True)
            if os.getenv("HA_AUTH_BROWSER") == "1":
                subprocess.run(["node", "tests/e2e/control-plane-browser.mjs"], check=True, env={
                    **os.environ, "HA_AUTH_TEST_ORIGIN": origin, "HA_AUTH_TEST_EMAIL": credentials["email"],
                    "HA_AUTH_TEST_PASSWORD": credentials["password"],
                })
        except Exception:
            output = docker("logs", diagnostic_name, check=False)
            combined = output.stdout + output.stderr
            for sensitive in (auth_secret, master_key, token, credentials["password"]):
                combined = combined.replace(sensitive, "[redacted]")
            print(combined[-6000:], flush=True)
            raise
        finally:
            for name in (PREFIX, f"{PREFIX}-no-key", f"{PREFIX}-replacement"):
                docker("rm", "-f", name, check=False)
            docker("volume", "rm", VOLUME, check=False)


if __name__ == "__main__":
    run_scenario()
