"""Verify release standalone Docker install, persistence, restart and N-1 upgrade."""

import base64
import http.cookiejar
import json
import os
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

PREFIX = f"ha-release-{uuid.uuid4().hex[:9]}"
N_MINUS_ONE = os.getenv("HA_RELEASE_N_MINUS_ONE_IMAGE", "ha-manager:dev-lifecycle")
RELEASE = os.getenv("HA_RELEASE_IMAGE", "ha-manager:release")


def docker(*args, check=True, input_text=None):
    return subprocess.run(
        ["docker", *args], check=check, capture_output=True, text=True, input=input_text
    )


def eventually(function, label, timeout=60, interval=0.4):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            value = function()
            if value:
                return value
        except (OSError, urllib.error.URLError, AssertionError):
            pass
        time.sleep(interval)
    raise AssertionError(f"Timed out waiting for {label}")


def http_call(origin, client, path, data=None, expected=200):
    headers = {"Origin": origin}
    payload = None
    if data is not None:
        headers["Content-Type"] = "application/json"
        payload = json.dumps(data).encode()
    request = urllib.request.Request(
        f"{origin}/api/v1{path}",
        payload,
        headers,
        method="POST" if data is not None else "GET",
    )
    try:
        response = client.open(request, timeout=15)
    except urllib.error.HTTPError as error:
        body = json.load(error)
        assert error.code == expected, (path, expected, error.code, body)
        return body
    with response:
        assert response.status == expected, (path, expected, response.status)
        return json.load(response)


with tempfile.TemporaryDirectory(prefix=PREFIX) as directory:
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    volume = f"{PREFIX}-data"
    name = f"{PREFIX}-cp"
    token = secrets.token_urlsafe(32)
    auth_secret = secrets.token_urlsafe(40)
    master_key = base64.b64encode(secrets.token_bytes(32)).decode()
    credentials = {"email": "admin@example.invalid", "password": secrets.token_urlsafe(32)}
    env_file = f"{directory}/release.env"
    with open(env_file, "w", encoding="utf8") as handle:
        handle.write(
            "\n".join(
                [
                    f"BETTER_AUTH_URL={origin}",
                    f"BETTER_AUTH_SECRET={auth_secret}",
                    f"HA_MASTER_KEY={master_key}",
                    f"HA_BOOTSTRAP_TOKEN={token}",
                    "",
                ]
            )
        )
    docker("volume", "create", volume)
    try:
        # N-1 install and setup (dev-lifecycle image, same volume contract).
        docker(
            "run", "-d", "--name", name, "--env-file", env_file,
            "-p", f"127.0.0.1:{port}:3000", "-v", f"{volume}:/data", N_MINUS_ONE,
        )
        client = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )

        def ready():
            try:
                return http_call(origin, client, "/health/ready")["status"] == "ready"
            except Exception:
                return False

        eventually(ready, "N-1 readiness", timeout=80)
        http_call(origin, client, "/setup", {
            **credentials, "token": token, "name": "Administrator", "workspaceName": "Pontria"
        }, expected=201)
        http_call(origin, client, "/auth/sign-in/email", credentials)
        assert http_call(origin, client, "/settings")["name"] == "release"
        docker("stop", "-t", "10", name)
        docker("rm", "-f", name)

        # Upgrade to release image on the same persistent volume.
        docker(
            "run", "-d", "--name", name, "--env-file", env_file,
            "-p", f"127.0.0.1:{port}:3000", "-v", f"{volume}:/data", RELEASE,
        )
        eventually(ready, "release readiness after N-1 upgrade", timeout=80)
        client2 = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        http_call(origin, client2, "/auth/sign-in/email", credentials)
        assert http_call(origin, client2, "/settings")["name"] == "release"
        assert http_call(origin, client2, "/health/live")["status"] == "live"
        inspect = json.loads(docker("inspect", name).stdout)[0]
        assert inspect["Config"]["User"].endswith("node") or inspect["Config"]["User"] == ""
        uid = docker("exec", name, "id", "-u").stdout.strip()
        assert uid == "1000", uid
        mounts = [entry["Destination"] for entry in inspect["Mounts"]]
        assert mounts == ["/data"], mounts
        assert docker("exec", name, "curl", "-fsS", "http://127.0.0.1:3000/api/v1/health/ready").returncode == 0
        assert docker(
            "exec", name, "sh", "-c",
            "command -v ssh >/dev/null && command -v sftp >/dev/null && command -v curl >/dev/null",
        ).returncode == 0

        # Restart/redeploy persistence.
        docker("restart", "-t", "10", name)
        eventually(ready, "release readiness after restart", timeout=80)
        client3 = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        http_call(origin, client3, "/auth/sign-in/email", credentials)
        assert http_call(origin, client3, "/settings")["name"] == "release"
        print(
            f"release standalone Docker: N-1 {N_MINUS_ONE} -> {RELEASE} upgrade, non-root, curl health, /data volume and restart persistence PASS",
            flush=True,
        )
    finally:
        docker("rm", "-fv", name, check=False)
        docker("volume", "rm", "-f", volume, check=False)
