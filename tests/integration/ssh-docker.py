"""SSH inventory end-to-end lab. It operates only on its own ephemeral Docker resources."""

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

PREFIX = f"ha-ssh-{uuid.uuid4().hex[:9]}"
PANEL_IMAGE = os.getenv("HA_SSH_IMAGE", "ha-manager:dev-ssh")
HOST_IMAGE = os.getenv("HA_SSH_HOST_IMAGE", "ha-manager:ssh-lab")


def docker(*args, check=True, stdin=None):
    return subprocess.run(
        ["docker", *args], check=check, capture_output=True, text=True, input=stdin
    )


def eventually(function, label, timeout=35):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            value = function()
            if value:
                return value
        except (OSError, urllib.error.URLError):
            pass
        time.sleep(0.35)
    raise AssertionError(f"Timed out waiting for {label}")


def experiment():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        panel_port = listener.getsockname()[1]
    origin = f"http://127.0.0.1:{panel_port}"
    front = f"{PREFIX}-front"
    private = f"{PREFIX}-private"
    volume = f"{PREFIX}-data"
    panel = f"{PREFIX}-panel"
    edge = f"{PREFIX}-bastion"
    direct = f"{PREFIX}-direct"
    isolated = f"{PREFIX}-isolated"
    token = secrets.token_urlsafe(32)
    auth_secret = secrets.token_urlsafe(40)
    master_key = base64.b64encode(secrets.token_bytes(32)).decode()
    credentials = {"email": "admin@example.invalid", "password": secrets.token_urlsafe(32)}
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(path, data=None, expected=200, method=None):
        headers = {"Origin": origin}
        payload = None
        if data is not None:
            headers["Content-Type"] = "application/json"
            payload = json.dumps(data, ensure_ascii=False).encode()
        request = urllib.request.Request(
            f"{origin}/api/v1{path}", payload, headers,
            method=method or ("POST" if data is not None else "GET"),
        )
        try:
            response = client.open(request, timeout=5)
        except urllib.error.HTTPError as error:
            body = json.load(error)
            assert error.code == expected, f"{path}: expected {expected}, got {error.code} ({body.get('code')})"
            return body
        with response:
            assert response.status == expected, f"{path}: expected {expected}, got {response.status}"
            return json.load(response)

    def ready():
        try:
            return call("/health/ready")["status"] == "ready"
        except AssertionError:
            return False

    def exec_host(host, *args):
        return docker("exec", host, *args).stdout.strip()

    def cidr(network):
        return docker("network", "inspect", network, "--format", "{{(index .IPAM.Config 0).Subnet}}").stdout.strip()

    def address(host, network):
        info = docker("inspect", host, "--format", "{{json .NetworkSettings.Networks}}")
        return json.loads(info.stdout)[network]["IPAddress"]

    def authorize(host, *keys):
        assert host in (edge, direct, isolated), "Revocation is restricted to lab hosts"
        docker("exec", "-i", host, "/bin/sh", "-c",
               "cat > /home/labssh/.ssh/authorized_keys", stdin="".join(f"{key}\n" for key in keys))

    def host_identity(host):
        key = " ".join(exec_host(host, "cat", "/run/sshd/ssh_host.pub").split()[:2])
        fingerprint = exec_host(host, "ssh-keygen", "-lf", "/run/sshd/ssh_host.pub").split()[1]
        return {"hostKey": key, "fingerprint": fingerprint}

    def server_info(server):
        return call(f"/servers/{server['id']}")

    def active(server):
        current = server_info(server)["diagnostic"]
        return current and current["state"] in ("queued", "running")

    def wait_job(server, identifier):
        def finished():
            current = call(f"/servers/{server['id']}/diagnostics/{identifier}")
            return current if current["state"] in ("finished", "interrupted") else None
        job = eventually(finished, "SSH diagnostic")
        assert job["state"] == "finished", job
        return job["outcome"]

    def queue(server, endpoint="test-connection"):
        eventually(lambda: not active(server), "previous diagnostic to finish")
        job = call(f"/servers/{server['id']}/{endpoint}", {}, expected=202)
        return job["id"]

    def check(server, endpoint="test-connection"):
        return wait_job(server, queue(server, endpoint))

    def register(host, name, target, port, route, network, gateway=None):
        data = {
            "name": name, "address": target, "port": port, "username": "labssh", "route": route,
            "cidr": cidr(network), "failureDomain": f"zone-{name.lower()}", "bastionId": gateway,
        }
        server = call("/servers", data, expected=201)
        key = server["connection"]["publicKey"]
        assert "secretId" not in server["connection"] and key.startswith("ssh-ed25519 ")
        assert call(f"/servers/{server['id']}/test-connection", {}, expected=409)["code"] == "E_SSH_HOST_KEY_UNKNOWN"
        authorize(host, key)
        identity = host_identity(host)
        incorrect = {**identity, "fingerprint": "SHA256:" + "A" * 43}
        call(f"/servers/{server['id']}/verify-host-key", incorrect, expected=400)
        call(f"/servers/{server['id']}/verify-host-key", identity)
        return server

    with tempfile.TemporaryDirectory(prefix=PREFIX) as directory:
        variables = pathlib.Path(directory) / "panel.env"
        variables.touch(mode=0o600)
        variables.write_text("\n".join((
            f"BETTER_AUTH_URL={origin}", f"BETTER_AUTH_SECRET={auth_secret}",
            f"HA_MASTER_KEY={master_key}", f"HA_BOOTSTRAP_TOKEN={token}", "",
        )), encoding="utf8")
        try:
            docker("network", "create", "--label", "com.ha-manager.lab=ssh", front)
            docker("network", "create", "--internal", "--label", "com.ha-manager.lab=ssh", private)
            docker("volume", "create", "--label", "com.ha-manager.lab=ssh", volume)
            for name, network, port in ((edge, front, "22"), (direct, front, "22442"), (isolated, private, "22")):
                docker("run", "-d", "--name", name, "--network", network, "--network-alias", name,
                       "-e", f"LAB_SSH_PORT={port}", "-e", f"LAB_DOCKER_CLI={int(name == direct)}", HOST_IMAGE)
            docker("network", "connect", private, edge)
            def start_panel(image):
                docker("run", "-d", "--name", panel, "--env-file", str(variables), "--network", front,
                       "-p", f"127.0.0.1:{panel_port}:3000", "--mount", f"source={volume},target=/data", image)
                eventually(ready, "worker readiness", timeout=65)

            upgrade_image = os.getenv("HA_SSH_UPGRADE_FROM")
            start_panel(upgrade_image or PANEL_IMAGE)
            call("/setup", {**credentials, "token": token, "name": "Test administrator", "workspaceName": "Lab SSH"}, expected=201)
            call("/auth/sign-in/email", credentials)
            settings = call("/settings")
            call("/settings", {"name": settings["name"], "locale": "en"}, method="PATCH")
            if upgrade_image:
                old_workspace = call("/settings")
                old_admin = call("/users")[0]["userId"]
                legacy_id = str(uuid.uuid4())
                seed_legacy = """const { DatabaseSync } = require('node:sqlite');
                    const db = new DatabaseSync('/data/ha-manager.sqlite');
                    db.prepare('INSERT INTO Server (id, workspaceId, name) VALUES (?, ?, ?)').run(process.argv[1], process.argv[2], 'Inventory server');
                    db.close();"""
                docker("exec", panel, "node", "-e", seed_legacy, legacy_id, old_workspace["id"])
                docker("stop", panel)
                docker("rm", panel)
                start_panel(PANEL_IMAGE)
                call("/auth/sign-in/email", credentials)
                assert call("/users")[0]["userId"] == old_admin
                upgraded_settings = call("/settings")
                assert upgraded_settings["id"] == old_workspace["id"]
                assert upgraded_settings["name"] == old_workspace["name"]
                assert upgraded_settings["locale"] == "en"
                legacy = call(f"/servers/{legacy_id}")
                assert legacy["name"] == "Inventory server" and legacy["connection"] is None
                print("control plane to SSH inventory migration retained the same administrator, workspace and existing server", flush=True)
            assert docker("exec", panel, "ssh", "-V").returncode == 0
            denied = {"name": "Loopback", "address": "127.0.0.1", "port": 22,
                      "username": "labssh", "route": "direct", "cidr": "0.0.0.0/0",
                      "failureDomain": "loopback", "bastionId": None}
            call("/servers", denied, expected=422)
            call("/servers", {**denied, "address": "host\nProxyCommand ignored"}, expected=400)

            gateway = register(edge, "Bastion", edge, 22, "direct", front)
            first_result = check(gateway)
            assert first_result["ssh"] == "connected", first_result
            first = register(direct, "Custom port", direct, 22442, "direct", front)
            last = register(isolated, "Isolated host", address(isolated, private), 22,
                            "bastion", private, gateway["id"])
            for host, item, ssh_port in ((edge, gateway, 22), (direct, first, 22442), (isolated, last, 22)):
                outcome = check(item)
                assert outcome["ssh"] == "connected" and outcome["sftp"] == "verified", outcome
                facts = outcome["facts"]
                assert facts["architecture"] == exec_host(host, "uname", "-m"), facts
                assert facts["cpuCount"] == int(exec_host(host, "getconf", "_NPROCESSORS_ONLN")), facts
                assert facts["networkReported"] and facts["portsReported"] and ssh_port in facts["listeningPorts"], facts
                assert facts["docker"] == ("inaccessible" if host == direct else "missing"), facts
                if host == direct:
                    assert facts["composeVersion"] == exec_host(direct, "docker", "compose", "version", "--short"), facts
                assert not docker("port", host).stdout.strip(), "SSH published by lab"
                print(f"{item['name']}: worker SSH and SFTP verified, direct facts match, Docker={facts['docker']}", flush=True)

            probe = docker("exec", panel, "node", "-e",
                           "const s=require('node:net').connect(22,process.argv[1]); s.setTimeout(2000); s.on('connect',()=>process.exit(1)); s.on('timeout',()=>process.exit(0)); s.on('error',()=>process.exit(0));",
                           address(isolated, private), check=False)
            assert probe.returncode == 0, "Worker can unexpectedly reach the private target directly"
            print("Private host reachable only via the bastion from the worker", flush=True)

            # Advance the disposable bastion's diagnostic history to exercise the real scheduler.
            scheduled_before = server_info(gateway)["diagnostic"]["id"]
            mark_due = """const { DatabaseSync } = require('node:sqlite');
                const db = new DatabaseSync('/data/ha-manager.sqlite');
                db.prepare('UPDATE SSHDiagnostic SET queuedAt = ? WHERE serverId = ?')
                  .run(new Date(Date.now() - 3600000).toISOString(), process.argv[1]);
                db.close();"""
            docker("exec", panel, "node", "-e", mark_due, gateway["id"])
            def scheduled_after():
                job = server_info(gateway)["diagnostic"]
                return job["id"] if job["id"] != scheduled_before else None
            scheduled = eventually(scheduled_after, "scheduled SSH diagnostic")
            assert wait_job(gateway, scheduled)["sftp"] == "verified"
            print("Periodic worker diagnostic recorded a new observation", flush=True)

            docker("exec", direct, "touch", "/tmp/ssh-delay-transfer")
            transfer = queue(first)
            eventually(lambda: docker("exec", direct, "test", "-f", "/tmp/ssh-transfer-started", check=False).returncode == 0,
                       "partial native SFTP data frame")
            docker("network", "disconnect", front, direct)
            interrupted = wait_job(first, transfer)
            assert interrupted["sftp"] == "failed" and interrupted["facts"] is None, interrupted
            docker("exec", direct, "unlink", "/tmp/ssh-delay-transfer")
            docker("network", "connect", "--alias", direct, front, direct)
            assert check(first)["sftp"] == "verified"
            print("SFTP interrupted during a file-data response, uncertainty recorded, read-only reconnect passed", flush=True)

            preflight = call(f"/servers/{first['id']}/preflight")
            assert not preflight["ready"] and preflight["prerequisites"], preflight
            change_host_key = """set -e; ssh-keygen -q -t ed25519 -N '' -f /run/sshd/ssh_replacement
                mv /run/sshd/ssh_replacement /run/sshd/ssh_host
                mv /run/sshd/ssh_replacement.pub /run/sshd/ssh_host.pub
                kill -HUP 1"""
            docker("exec", direct, "/bin/sh", "-c", change_host_key)
            time.sleep(0.3)
            mismatch = check(first)
            assert mismatch["code"] == "E_SSH_HOST_KEY_CHANGED", mismatch
            call(f"/servers/{first['id']}/verify-host-key", host_identity(direct))

            old = server_info(first)["connection"]["publicKey"]
            authorize(direct, 'restrict,command="/bin/false" ' + old)
            denied_command = check(first)
            assert denied_command["code"] == "E_SSH_PERMISSION", denied_command
            authorize(direct, old)
            candidate = call(f"/servers/{first['id']}/rotate-key", {}, expected=201)["publicKey"]
            assert check(first, "rotate-key/verify")["code"] == "E_SSH_AUTH"
            authorize(direct, old, candidate)
            assert check(first, "rotate-key/verify")["code"] is None
            assert check(first, "rotate-key/complete")["code"] == "E_SSH_AUTH_STILL_VALID"
            authorize(direct, candidate)
            assert check(first, "rotate-key/complete")["revocationConfirmed"]
            assert server_info(first)["connection"]["publicKey"] == candidate
            assert check(first)["sftp"] == "verified"

            call(f"/servers/{first['id']}/disable-access", {})
            call(f"/servers/{first['id']}/test-connection", {}, expected=409)
            assert check(first, "disable-access/verify")["code"] == "E_SSH_AUTH_STILL_VALID"
            authorize(direct)
            revoked = check(first, "disable-access/verify")
            assert revoked["revocationConfirmed"] and server_info(first)["connection"]["revokedAt"], revoked
            print("Host-key mismatch, rotation in two steps and proven remote revocation passed", flush=True)

            for secret in (token, auth_secret, master_key, credentials["password"], "BEGIN OPENSSH PRIVATE KEY"):
                logs = docker("logs", panel)
                assert secret not in logs.stdout + logs.stderr
            if os.getenv("HA_SSH_BROWSER") == "1":
                browser_args = ["node", "tests/e2e/ssh-inventory-browser.mjs"]
                if upgrade_image:
                    browser_args += [direct, cidr(front)]
                subprocess.run(browser_args, check=True, env={
                    **os.environ, "HA_SSH_TEST_ORIGIN": origin, "HA_SSH_TEST_EMAIL": credentials["email"],
                    "HA_SSH_TEST_PASSWORD": credentials["password"],
                })
            if upgrade_image:
                legacy_path = f"/servers/{legacy_id}/ssh-connection"
                connection = {
                    "name": "Inventory server", "address": direct, "port": 22442,
                    "username": "labssh", "route": "direct", "cidr": cidr(front),
                    "failureDomain": "zone-ssh", "bastionId": None,
                }
                if os.getenv("HA_SSH_BROWSER") != "1":
                    call(legacy_path, connection, expected=201)
                migrated = server_info(legacy)
                assert migrated["id"] == legacy_id and migrated["name"] == legacy["name"]
                key = migrated["connection"]["publicKey"]
                assert call(legacy_path, connection, expected=409)["code"] == "E_CONFLICT"
                assert server_info(legacy)["connection"]["publicKey"] == key
                authorize(direct, key)
                call(f"/servers/{legacy_id}/verify-host-key", host_identity(direct))
                assert check(legacy)["sftp"] == "verified"
                print("Migrated server configured in place: same ID, duplicate refused, worker SSH and SFTP verified", flush=True)
        except Exception:
            logs = docker("logs", panel, check=False)
            combined = logs.stdout + logs.stderr
            for secret in (token, auth_secret, master_key, credentials["password"]):
                combined = combined.replace(secret, "[redacted]")
            print(combined[-4500:], flush=True)
            raise
        finally:
            for name in (panel, direct, isolated, edge):
                docker("rm", "-f", name, check=False)
            docker("volume", "rm", volume, check=False)
            for network in (private, front):
                docker("network", "rm", network, check=False)


if __name__ == "__main__":
    experiment()
