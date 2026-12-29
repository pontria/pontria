"""orchestration end-to-end lab. It operates only on its own ephemeral Docker resources."""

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

PREFIX = f"ha-deploy-{uuid.uuid4().hex[:9]}"
PANEL_IMAGE = os.getenv("HA_DEPLOY_IMAGE", "ha-manager:dev-deploy")
HOST_IMAGE = os.getenv("HA_DEPLOY_HOST_IMAGE", "ha-manager:orchestration-lab")
STATELESS_IMAGE = "ha-manager-lab-stateless:1"


def docker(*args, check=True, stdin=None, binary=False):
    return subprocess.run(
        ["docker", *args],
        check=check,
        capture_output=True,
        **({"input": stdin} if binary else {"text": True, "input": stdin}),
    )


def eventually(function, label, timeout=40, interval=0.25):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            value = function()
            if value:
                return value
        except (OSError, urllib.error.URLError, subprocess.CalledProcessError):
            pass
        time.sleep(interval)
    raise AssertionError(f"Timed out waiting for {label}")


def experiment():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        panel_port = listener.getsockname()[1]
    origin = f"http://127.0.0.1:{panel_port}"
    front = f"{PREFIX}-front"
    volume = f"{PREFIX}-data"
    panel = f"{PREFIX}-panel"
    host = f"{PREFIX}-host"
    token = secrets.token_urlsafe(32)
    auth_secret = secrets.token_urlsafe(40)
    master_key = base64.b64encode(secrets.token_bytes(32)).decode()
    credentials = {"email": "admin@example.invalid", "password": secrets.token_urlsafe(32)}
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(path, data=None, expected=200, headers=None, method=None):
        merged = {"Origin": origin, **(headers or {})}
        payload = None
        if data is not None:
            merged["Content-Type"] = "application/json"
            payload = json.dumps(data, ensure_ascii=False).encode()
        request = urllib.request.Request(
            f"{origin}/api/v1{path}", payload, merged, method=method or ("POST" if data is not None else "GET")
        )
        try:
            response = client.open(request, timeout=10)
        except urllib.error.HTTPError as error:
            body = json.load(error)
            allowed = expected if isinstance(expected, tuple) else (expected,)
            assert error.code in allowed, (
                f"{path}: expected {expected}, got {error.code} ({body.get('code')} {body.get('message')})"
            )
            return body
        with response:
            assert response.status == expected, f"{path}: expected {expected}, got {response.status}"
            return json.load(response)

    def ready():
        try:
            return call("/health/ready")["status"] == "ready"
        except AssertionError:
            return False

    def exec_host(*args):
        return docker("exec", host, *args).stdout.strip()

    def inner(*args):
        return docker(
            "exec", host, "docker", "--host", "unix:///var/run/docker.sock", *args
        ).stdout.strip()

    def cidr(network):
        return docker(
            "network", "inspect", network, "--format", "{{(index .IPAM.Config 0).Subnet}}"
        ).stdout.strip()

    def authorize(*keys):
        docker(
            "exec", "-i", host, "/bin/sh", "-c",
            "cat > /home/labssh/.ssh/authorized_keys",
            stdin="".join(f"{key}\n" for key in keys),
        )

    def host_identity():
        key = " ".join(exec_host("cat", "/run/sshd/orchestration_host.pub").split()[:2])
        fingerprint = exec_host("ssh-keygen", "-lf", "/run/sshd/orchestration_host.pub").split()[1]
        return {"hostKey": key, "fingerprint": fingerprint}

    def register_server():
        data = {
            "name": "Docker host",
            "address": host,
            "port": 22,
            "username": "labssh",
            "route": "direct",
            "cidr": cidr(front),
            "failureDomain": "zone-deploy",
            "bastionId": None,
        }
        server = call("/servers", data, expected=201)
        authorize(server["connection"]["publicKey"])
        call(f"/servers/{server['id']}/verify-host-key", host_identity())
        return server

    def wait_diagnostic(server_id, job_id):
        def finished():
            job = call(f"/servers/{server_id}/diagnostics/{job_id}")
            return job if job["state"] in ("finished", "interrupted") else None
        job = eventually(finished, "SSH diagnostic")
        assert job["state"] == "finished", job
        return job["outcome"]

    def diagnostic(server_id):
        def idle():
            current = call(f"/servers/{server_id}")["diagnostic"]
            if current is None:
                return True
            return current["state"] not in ("queued", "running")
        eventually(idle, "previous diagnostic")
        job = call(f"/servers/{server_id}/test-connection", {}, expected=202)
        return wait_diagnostic(server_id, job["id"])

    def wait_operation(operation_id, expected=("succeeded",), timeout=60):
        def finished():
            current = call(f"/operations/{operation_id}")
            if current["state"] in ("succeeded", "failed", "canceled") and current["state"] not in expected:
                raise AssertionError(f"Operation ended {current['state']}: {current}")
            return current if current["state"] in expected else None
        return eventually(finished, f"operation {expected}", timeout=timeout)

    def plan(intent, key=None, expected=201):
        return call(
            "/plans",
            intent,
            expected=expected,
            headers={"Idempotency-Key": key or str(uuid.uuid4())},
        )

    def apply_plan(prepared, key=None, expected=202, confirmed=True):
        return call(
            f"/plans/{prepared['planId']}/apply",
            {
                "specHash": prepared["specHash"],
                "baseGeneration": prepared["baseGeneration"],
                **({"approval": {"confirmed": True}} if confirmed else {}),
            },
            expected=expected,
            headers={
                "Idempotency-Key": key or str(uuid.uuid4()),
                "If-Match": f'"{prepared["baseGeneration"]}"',
            },
        )

    def service_intent(resource_id, name, port, bind="127.0.0.1", volume=False, generation=1, server_id=None):
        return {
            "kind": "service.apply",
            "resourceId": resource_id,
            "baseGeneration": generation,
            "desired": {
                "kind": "stateless",
                "name": name,
                "serverId": server_id,
                "image": STATELESS_IMAGE,
                "containerPort": 8080,
                "publishPort": port,
                "bindIp": bind,
                "volume": {"name": "data", "mountPath": "/data"} if volume else None,
            },
        }

    def events(operation_id, last_event_id=None, cookie_client=None, expected=200):
        headers = {"Origin": origin}
        if last_event_id is not None:
            headers["Last-Event-ID"] = str(last_event_id)
        opener = cookie_client or client
        request = urllib.request.Request(
            f"{origin}/api/v1/operations/{operation_id}/events", headers=headers
        )
        try:
            response = opener.open(request, timeout=15)
        except urllib.error.HTTPError as error:
            body = json.load(error)
            assert error.code == expected, (error.code, body)
            return body
        with response:
            raw = response.read().decode()
        parsed = []
        block = {}
        for line in raw.splitlines():
            if not line:
                if block:
                    parsed.append(block)
                    block = {}
                continue
            if line.startswith(":"):
                continue
            key, _, value = line.partition(": ")
            block[key] = value
        if block:
            parsed.append(block)
        return parsed

    def remove_service(service, name):
        assert diagnostic(service["serverId"])["sftp"] == "verified"
        current = call(f"/deployments/{service['id']}")
        prepared = plan({
            "kind": "service.remove",
            "resourceId": service["id"],
            "baseGeneration": current["generation"],
        })
        assert not prepared["blockingChecks"], prepared
        operation = apply_plan(prepared)
        wait_operation(operation["operationId"])
        removed = call(f"/deployments/{service['id']}")
        assert removed["status"] == "deleted", removed
        assert len(inner("ps", "-aq", "--filter", f"label=com.docker.compose.project=ha-svc-{service['id'].replace('-', '')[:12]}").split()) == 0
        print(f"{name}: service removed and containers drained", flush=True)

    with tempfile.TemporaryDirectory(prefix=PREFIX) as directory:
        variables = pathlib.Path(directory) / "panel.env"
        variables.touch(mode=0o600)
        variables.write_text("\n".join((
            f"BETTER_AUTH_URL={origin}",
            f"BETTER_AUTH_SECRET={auth_secret}",
            f"HA_MASTER_KEY={master_key}",
            f"HA_BOOTSTRAP_TOKEN={token}",
            "",
        )), encoding="utf8")
        try:
            docker("network", "create", "--label", "com.ha-manager.lab=deploy", front)
            docker("volume", "create", "--label", "com.ha-manager.lab=deploy", volume)
            docker("run", "-d", "--name", host, "--privileged", "--network", front,
                   "--network-alias", host, "-e", "LAB_SSH_PORT=22", HOST_IMAGE)
            eventually(
                lambda: inner("version", "--format", "{{.Server.Version}}"),
                "Docker inside lab host",
                timeout=50,
            )
            saved = docker("save", STATELESS_IMAGE, binary=True).stdout
            docker("exec", "-i", host, "docker", "--host", "unix:///var/run/docker.sock", "load", stdin=saved, binary=True)
            docker("run", "-d", "--name", panel, "--env-file", str(variables), "--network", front,
                   "-p", f"127.0.0.1:{panel_port}:3000", "--mount", f"source={volume},target=/data", PANEL_IMAGE)
            eventually(ready, "worker readiness", timeout=70)
            call("/setup", {**credentials, "token": token, "name": "Test administrator", "workspaceName": "Lab orchestration"}, expected=201)
            call("/auth/sign-in/email", credentials)
            settings = call("/settings")
            call("/settings", {"name": settings["name"], "locale": "en"}, method="PATCH")
            server = register_server()
            outcome = diagnostic(server["id"])
            assert outcome["ssh"] == "connected" and outcome["sftp"] == "verified", outcome
            assert outcome["facts"]["docker"] == "available", outcome
            compose_version = exec_host("docker", "compose", "version", "--short")
            assert outcome["facts"]["composeVersion"] == compose_version, outcome
            print("Worker reaches Docker Engine and Compose inside the disposable Linux host", flush=True)

            # Networks CRUD and diagnostics.
            network = call("/networks", {
                "name": "lab-private", "type": "overlay", "cidr": "10.99.0.0/24",
                "allowedEndpoints": ["10.99.0.1:443"],
            }, expected=201)
            assert network["type"] == "overlay" and network["cidr"] == "10.99.0.0/24", network
            call("/networks", {"name": "lab-private", "type": "existing", "cidr": "10.98.0.0/24"}, expected=409)
            patched = call(f"/networks/{network['id']}", {
                "name": "lab-private-renamed", "type": "existing", "allowedEndpoints": ["10.99.0.1:443", "10.99.0.2:443"],
            }, expected=200, method="PATCH")
            assert patched["allowedEndpoints"] == ["10.99.0.1:443", "10.99.0.2:443"], patched
            overlay = call("/networks", {"name": "lab-overlap", "type": "existing", "cidr": "10.99.0.0/25"}, expected=201)
            overlap_diag = call(f"/networks/{network['id']}/diagnostics")
            assert "CIDR overlaps network lab-overlap (10.99.0.0/25)." in overlap_diag["warnings"], overlap_diag
            assert len(call("/networks")) >= 2 and overlay["id"]
            print("Networks CRUD and overlap diagnostics passed", flush=True)

            # Plans, apply, idempotency, SSE replay and unauthenticated refusal.
            web_id = str(uuid.uuid4())
            intent = service_intent(web_id, "web-lab", 18080, volume=True, server_id=server["id"])
            prepared = plan(intent, key="plan-web-1")
            assert prepared["blockingChecks"] == [] and prepared["steps"], prepared
            assert [step["actionKind"] for step in prepared["steps"]] == [
                "stageConfig", "validateConfig", "applyService", "inspectService"
            ], prepared
            replay_plan = plan(intent, key="plan-web-1")
            assert replay_plan["planId"] == prepared["planId"]
            call("/plans", {**intent, "desired": {**intent["desired"], "publishPort": 18089}},
                 expected=409, headers={"Idempotency-Key": "plan-web-1"})
            assert call(f"/plans/{prepared['planId']}")["planId"] == prepared["planId"]
            apply_plan(prepared, expected=422, confirmed=False)
            call(f"/plans/{prepared['planId']}/apply",
                 {"specHash": prepared["specHash"], "baseGeneration": 1, "approval": {"confirmed": True}},
                 expected=412, headers={"Idempotency-Key": "bad-etag", "If-Match": '"2"'})
            accepted = apply_plan(prepared, key="apply-web-1")
            replay_apply = apply_plan(prepared, key="apply-web-1")
            assert replay_apply["operationId"] == accepted["operationId"]
            call(f"/plans/{prepared['planId']}/apply",
                 {"specHash": prepared["specHash"], "baseGeneration": 2, "approval": {"confirmed": True}},
                 expected=409, headers={"Idempotency-Key": "apply-web-1", "If-Match": '"1"'})
            operation = wait_operation(accepted["operationId"])
            assert operation["state"] == "succeeded", operation
            deployment = call(f"/deployments/{web_id}")
            assert deployment["status"] == "ready" and deployment["observedGeneration"] == 1, deployment
            assert len(deployment["instances"]) == 1, deployment
            project = f"ha-svc-{web_id.replace('-', '')[:12]}"
            containers = inner("ps", "-q", "--filter", f"label=com.docker.compose.project={project}").split()
            assert len(containers) == 1, containers
            assert inner("volume", "ls", "-q", "--filter", f"name=ha-{web_id.replace('-', '')[:12]}-data"), "volume missing"
            replay_events = events(accepted["operationId"])
            assert replay_events and all("id" in entry and "data" in entry for entry in replay_events), replay_events
            ids = [int(entry["id"]) for entry in replay_events]
            assert ids == sorted(ids) and len(set(ids)) == len(ids), ids
            assert any(entry.get("event") == "operation.state" for entry in replay_events), replay_events
            tail = events(accepted["operationId"], last_event_id=ids[1])
            assert [int(entry["id"]) for entry in tail] == ids[2:], (tail, ids)
            anonymous = urllib.request.build_opener()
            denied = events(accepted["operationId"], cookie_client=anonymous, expected=401)
            assert denied["code"] == "E_UNAUTHORIZED", denied
            print("Plan created, approved, applied with idempotency; SSE replay and auth refusal passed", flush=True)

            # Repeat identical config: no duplicate container.
            same = plan(service_intent(web_id, "web-lab", 18080, volume=True, generation=1, server_id=server["id"]))
            repeat = wait_operation(apply_plan(same)["operationId"])
            assert repeat["state"] == "succeeded", repeat
            assert len(inner("ps", "-q", "--filter", f"label=com.docker.compose.project={project}").split()) == 1
            assert call(f"/deployments/{web_id}")["generation"] == 2
            print("Repeated apply reused the single stateless container without duplicate", flush=True)

            # Two applies on the same resource serialize: one is accepted or stale.
            serial_a = plan(service_intent(web_id, "web-lab", 18080, volume=True, generation=2, server_id=server["id"]))
            serial_b = plan(service_intent(web_id, "web-lab", 18080, volume=True, generation=2, server_id=server["id"]))
            serial_accept = apply_plan(serial_a)
            serial_reject = apply_plan(serial_b, expected=(409, 412))
            assert serial_reject["code"] in ("E_CONFLICT", "E_STALE_PLAN"), serial_reject
            wait_operation(serial_accept["operationId"])
            serialized = call(f"/deployments/{web_id}")
            assert serialized["generation"] == 3 and serialized["status"] == "ready", serialized
            assert len(inner("ps", "-q", "--filter", f"label=com.docker.compose.project={project}").split()) == 1
            print("Concurrent applies on the same resource serialized with one accepted and one rejected", flush=True)

            # Port collision across wildcard, plus concurrent reservation check.
            collision = plan(service_intent(str(uuid.uuid4()), "collision", 18080, bind="0.0.0.0", server_id=server["id"]))
            assert "E_PORT_CONFLICT" in collision["blockingChecks"], collision
            apply_plan(collision, expected=422, confirmed=True)
            first_id, second_id = str(uuid.uuid4()), str(uuid.uuid4())
            first_plan = plan(service_intent(first_id, "reserve-a", 18082, server_id=server["id"]))
            second_plan = plan(service_intent(second_id, "reserve-b", 18082, bind="0.0.0.0", server_id=server["id"]))
            assert first_plan["blockingChecks"] == [] and second_plan["blockingChecks"] == []
            first_accept = apply_plan(first_plan)
            conflict = apply_plan(second_plan, expected=409)
            assert conflict["code"] == "E_PORT_CONFLICT", conflict
            wait_operation(first_accept["operationId"])
            removed_a = call(f"/deployments/{first_id}")
            remove_service(removed_a, "reserve-a")
            print("Wildcard port collision, concurrent reservation and port release passed", flush=True)

            # Stale observation blocks apply and preflight; expired plan refused.
            fresh = call(f"/deployments/{web_id}/preflight")
            assert fresh["ready"], fresh
            stale_plan = plan(service_intent(web_id, "web-lab", 18080, volume=True, generation=3, server_id=server["id"]))
            seed = """const { DatabaseSync } = require('node:sqlite');
                const db = new DatabaseSync('/data/ha-manager.sqlite');
                db.prepare('UPDATE HostObservation SET expiresAt = ? WHERE serverId = ?')
                  .run(new Date(Date.now() - 60000).toISOString(), process.argv[1]);
                db.close();"""
            docker("exec", panel, "node", "-e", seed, server["id"])
            stale_preflight = call(f"/deployments/{web_id}/preflight")
            assert not stale_preflight["ready"], stale_preflight
            assert any(issue["code"] == "E_STALE_PLAN" for issue in stale_preflight["issues"]), stale_preflight
            stale_apply = apply_plan(stale_plan, expected=422)
            assert stale_apply["code"] == "E_PREFLIGHT_INVALID", stale_apply
            assert diagnostic(server["id"])["sftp"] == "verified"
            assert call(f"/deployments/{web_id}/preflight")["ready"]
            expired = plan(service_intent(web_id, "web-lab", 18080, volume=True, generation=3, server_id=server["id"]))
            expire_plan = """const { DatabaseSync } = require('node:sqlite');
                const db = new DatabaseSync('/data/ha-manager.sqlite');
                db.prepare('UPDATE Plan SET expiresAt = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), process.argv[1]);
                db.close();"""
            docker("exec", panel, "node", "-e", expire_plan, expired["planId"])
            expired_result = apply_plan(expired, expected=412)
            assert expired_result["code"] == "E_STALE_PLAN", expired_result
            print("Stale observation blocks apply/preflight; expired plan refused with E_STALE_PLAN", flush=True)

            # TOCTOU: facts become stale after apply acceptance, before the worker acts.
            worker_lookup = """const fs = require('node:fs');
                for (const name of fs.readdirSync('/proc')) {
                  if (!/^[0-9]+$/.test(name) || name === String(process.pid)) continue;
                  try {
                    const cmd = fs.readFileSync('/proc/' + name + '/cmdline', 'utf8');
                    if (cmd.includes('apps/worker/main.ts')) { console.log(name); break; }
                  } catch {}
                }"""
            worker_pid = docker("exec", panel, "node", "-e", worker_lookup).stdout.strip()
            assert worker_pid, "worker pid not found"
            toctou_id = str(uuid.uuid4())
            toctou_plan = plan(service_intent(toctou_id, "toctou-lab", 18086, server_id=server["id"]))
            docker("exec", panel, "node", "-e", "process.kill(Number(process.argv[1]), 'SIGSTOP')", worker_pid)
            toctou_op = apply_plan(toctou_plan)["operationId"]
            docker("exec", panel, "node", "-e", seed, server["id"])
            docker("exec", panel, "node", "-e", "process.kill(Number(process.argv[1]), 'SIGCONT')", worker_pid)
            toctou_result = wait_operation(toctou_op, expected=("failed",))
            assert toctou_result["errorCode"] == "E_STALE_PLAN", toctou_result
            assert not inner("ps", "-aq", "--filter", f"label=com.docker.compose.project=ha-svc-{toctou_id.replace('-', '')[:12]}").split()
            remove_service(call(f"/deployments/{toctou_id}"), "toctou-lab")
            assert diagnostic(server["id"])["sftp"] == "verified"
            print("TOCTOU recheck blocked a stale-fact operation before any remote mutation", flush=True)

            # Reversible port reassignment on the existing service.
            moved = plan(service_intent(web_id, "web-lab", 18081, volume=True, generation=3, server_id=server["id"]))
            wait_operation(apply_plan(moved)["operationId"])
            moved_deployment = call(f"/deployments/{web_id}")
            assert moved_deployment["generation"] == 4 and moved_deployment["status"] == "ready", moved_deployment
            assert inner("ps", "-q", "--filter", f"label=com.docker.compose.project={project}").split()
            bind = inner("port", next(iter(inner("ps", "-q", "--filter", f"label=com.docker.compose.project={project}").split())))
            assert ":18081" in bind, bind
            prepared_again = plan(service_intent(web_id, "web-lab", 18080, volume=True, generation=4, server_id=server["id"]))
            assert "E_PORT_CONFLICT" not in prepared_again["blockingChecks"], prepared_again
            print("Config change moved the published port without touching the retained volume", flush=True)

            # Cancel queued operation safely.
            cancel_id = str(uuid.uuid4())
            cancel_plan = plan(service_intent(cancel_id, "cancel-me", 18085, server_id=server["id"]))
            cancel_op = apply_plan(cancel_plan)["operationId"]
            call(f"/operations/{cancel_op}/cancel", {}, expected=202)
            canceled = wait_operation(cancel_op, expected=("canceled", "succeeded"))
            assert canceled["state"] == "canceled", canceled
            assert not inner("ps", "-q", "--filter", f"label=com.docker.compose.project=ha-svc-{cancel_id.replace('-', '')[:12]}").split()
            print("Queued operation cancellation left no remote container", flush=True)

            # Chaos: kill the worker mid-action, restart the container, recover safely.
            chaos_id = str(uuid.uuid4())
            chaos_plan = plan(service_intent(chaos_id, "chaos-lab", 18083, server_id=server["id"]))
            chaos_op = apply_plan(chaos_plan)["operationId"]
            def running_step():
                current = call(f"/operations/{chaos_op}")
                if current["state"] in ("succeeded", "failed", "canceled"):
                    return {"terminal": current}
                for step in current["steps"]:
                    if step["state"] == "running":
                        return {"step": step, "operation": current}
                return None
            caught = eventually(running_step, "running step before worker kill", timeout=15, interval=0.01)
            if "terminal" not in caught:
                docker("kill", "--signal=SIGKILL", panel)
                eventually(lambda: docker("inspect", "-f", "{{.State.Running}}", panel).stdout.strip() == "false", "panel stopped")
                assert docker("start", panel).returncode == 0
                eventually(ready, "worker readiness after restart", timeout=70)
            recovered = wait_operation(chaos_op, timeout=70)
            assert recovered["state"] == "succeeded", recovered
            chaos_project = f"ha-svc-{chaos_id.replace('-', '')[:12]}"
            assert len(inner("ps", "-q", "--filter", f"label=com.docker.compose.project={chaos_project}").split()) == 1
            chaos_events = events(chaos_op)
            chaos_types = [entry.get("event") for entry in chaos_events]
            if "terminal" not in caught:
                assert any(kind in chaos_types for kind in ("step.recovered", "step.retry_after_inspection")), chaos_types
                print("Worker killed mid-action: lease expired, remote outcome inspected and operation resumed safely", flush=True)
            else:
                print("Operation completed before worker kill window", flush=True)

            # SSH timeout during mutation: disconnect network, then reconnect and recover.
            timeout_id = str(uuid.uuid4())
            timeout_plan = plan(service_intent(timeout_id, "timeout-lab", 18084, server_id=server["id"]))
            timeout_op = apply_plan(timeout_plan)["operationId"]
            def timeout_running():
                current = call(f"/operations/{timeout_op}")
                if current["state"] in ("succeeded", "failed", "canceled"):
                    return {"terminal": current}
                for step in current["steps"]:
                    if step["state"] == "running" and step["actionKind"] == "applyService":
                        return {"step": step}
                return None
            timeout_caught = eventually(timeout_running, "applyService before network cut", timeout=15, interval=0.01)
            if "terminal" not in timeout_caught:
                docker("network", "disconnect", front, host)
                blocked = eventually(
                    lambda: call(f"/operations/{timeout_op}") if call(f"/operations/{timeout_op}")["state"] in ("blocked", "failed", "succeeded") else None,
                    "operation blocked on SSH cut",
                    timeout=30,
                )
                assert blocked["state"] in ("blocked", "failed"), blocked
                docker("network", "connect", "--alias", host, front, host)
                timeout_op_result = wait_operation(timeout_op, timeout=70)
                assert timeout_op_result["state"] == "succeeded", timeout_op_result
                timeout_events = [entry.get("event") for entry in events(timeout_op)]
                assert any(kind in timeout_events for kind in ("step.recovered", "step.retry_after_inspection")), timeout_events
                print("SSH cut during mutation recorded uncertainty, then reconnect inspected and resumed safely", flush=True)
            else:
                print("Timeout operation completed before network cut window", flush=True)

            if os.getenv("HA_DEPLOY_BROWSER") == "1":
                subprocess.run(
                    ["node", "tests/e2e/orchestration-browser.mjs"],
                    check=True,
                    env={
                        **os.environ,
                        "HA_DEPLOY_TEST_ORIGIN": origin,
                        "HA_DEPLOY_TEST_EMAIL": credentials["email"],
                        "HA_DEPLOY_TEST_PASSWORD": credentials["password"],
                    },
                )

            # Removal retains volumes and releases port reservations; no purge.
            fresh_remove = call(f"/deployments/{web_id}")
            remove_service(fresh_remove, "web-lab")
            assert inner("volume", "ls", "-q", "--filter", f"name=ha-{web_id.replace('-', '')[:12]}-data"), "volume was purged"
            assert diagnostic(server["id"])["sftp"] == "verified"
            freed = plan(service_intent(str(uuid.uuid4()), "port-freed", 18081, server_id=server["id"]))
            assert freed["blockingChecks"] == [], freed
            print("Removal retained the data volume and freed the host port reservation", flush=True)
        except Exception:
            logs = docker("logs", panel, check=False)
            combined = logs.stdout + logs.stderr
            for secret in (token, auth_secret, master_key, credentials["password"]):
                combined = combined.replace(secret, "[redacted]")
            print(combined[-6000:], flush=True)
            host_logs = docker("logs", host, check=False)
            print(host_logs.stdout[-2000:] + host_logs.stderr[-2000:], flush=True)
            raise
        finally:
            for name in (panel, host):
                docker("rm", "-fv", name, check=False)
            docker("volume", "rm", volume, check=False)
            docker("network", "rm", front, check=False)


if __name__ == "__main__":
    experiment()
