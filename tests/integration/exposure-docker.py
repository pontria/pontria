"""Verify exposures manual external LB, declarative Cloudflare LB and conditional VIP guide."""

import json
import os
import pathlib
import runpy
import subprocess
import time

os.environ.setdefault("HA_POSTGRES_IMAGE", os.getenv("HA_EXPOSURE_IMAGE", "ha-manager:dev-exposure"))
lab = runpy.run_path(str(pathlib.Path(__file__).with_name("postgres-docker.py")))
eventually = lab["eventually"]
HAPROXY_LOCAL = "haproxy:3.2-alpine"
HAPROXY_TAG = "haproxy:lab-exposure"


def access_test(call, plan, apply_plan, wait_operation, ready, diagnostic, inner, docker,
                psql, panel, origin, credentials, directory, hosts, aliases, servers,
                cluster_id, secrets_data, primary_member):
    server_ids = [server["id"] for server in servers]
    project = f"ha-pg-{cluster_id.replace('-', '')[:12]}"

    def load_image(host, ref, tag):
        tar = docker("save", ref, binary=True).stdout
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
            inner(host, "tag", loaded, tag)
        else:
            outer_id = docker("image", "inspect", ref, "--format", "{{.Id}}").stdout.strip()
            inner(host, "tag", outer_id, tag)

    for host in hosts[:4]:
        load_image(host, HAPROXY_LOCAL, HAPROXY_TAG)

    def get_exposure(exposure_id):
        return call(f"/exposures/{exposure_id}")

    def ca_dir_for(point, name):
        directory_path = pathlib.Path(directory) / f"ca-{name}"
        directory_path.mkdir(exist_ok=True)
        certificate = call(f"/access-points/{point['id']}/ca", raw=True)
        assert "PRIVATE KEY" not in certificate
        directory_path.joinpath("ca.crt").write_text(certificate)
        return directory_path

    def psql_client(alias, role, password, dbname, sql, port, ca_path, expected=0,
                    sslmode="verify-full", direct=False):
        result = docker(
            "run", "--rm", "--network", next(iter(json.loads(
                docker("inspect", hosts[0], "--format", "{{json .NetworkSettings.Networks}}").stdout
            ))),
            "-v", f"{ca_path}:/ca:ro",
            "-e", "PGPASSWORD",
            "-e", f"PGSSLMODE={sslmode}",
            "-e", "PGCONNECT_TIMEOUT=3",
            "-e", "PGCHANNELBINDING=disable",
            *(["-e", "PGSSLNEGOTIATION=direct"] if direct else []),
            *([] if sslmode == "disable" else ["-e", "PGSSLROOTCERT=/ca/ca.crt"]),
            "--entrypoint", "/usr/lib/postgresql/18/bin/psql",
            "ha-manager:lab-patroni",
            "-h", alias, "-p", str(port), "-U", role, "-d", dbname,
            "-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql,
            check=False,
            env={**os.environ, "PGPASSWORD": password},
        )
        if expected == 0:
            assert result.returncode == 0, (alias, result.stderr, result.stdout, sql)
        else:
            assert result.returncode != 0, (alias, result.stdout, result.stderr, sql)
        return result.stdout.strip()

    def fingerprint():
        rows = []
        for host in hosts[:3]:
            for kind in ("patroni", "etcd"):
                rows.append(inner(
                    host, "inspect", "--format", "{{.Id}} {{json .Mounts}} {{.RestartCount}}",
                    f"{project}-{kind}",
                ).stdout.strip())
            for name in ("pki/ca.crt", "configs/patroni.yml", "compose.yml"):
                rows.append(docker(
                    "exec", host, "sha256sum",
                    f"/home/labssh/.ha-manager/clusters/{cluster_id}/final/{name}",
                ).stdout.strip())
        return rows

    def proxy_project(point):
        return f"ha-ap-{point['id'].replace('-', '')}"

    def proxy_container(point, index, running=True):
        return inner(
            hosts[index], "ps", "-q" if running else "-aq",
            "--filter", f"label=com.docker.compose.project={proxy_project(point)}",
            "--filter", "label=com.docker.compose.service=proxy",
        ).stdout.strip()

    def scale(point, placement, blocked=False, expected=("succeeded",), configured=True):
        current = call(f"/access-points/{point['id']}")
        for index in placement:
            diagnostic(server_ids[index])
        prepared = plan({
            "kind": "access.scale",
            "resourceId": point["id"],
            "baseGeneration": current["generation"],
            "desired": {"placement": [server_ids[index] for index in placement]},
        })
        if blocked:
            return prepared
        assert not prepared["blockingChecks"], prepared
        job = apply_plan(prepared)["operationId"]
        return wait_operation(job, expected)

    before = fingerprint()

    writer = call("/access-points", {
        "clusterId": cluster_id,
        "name": "pg-write",
        "kind": "haproxy",
        "target": "write",
        "settings": {
            "port": 15432, "healthPort": 18080,
            "maxLagBytes": 0, "fallbackPrimary": False,
        },
    }, expected=201)
    scale(writer, [0, 1])
    writer = call(f"/access-points/{writer['id']}")
    assert writer["lifecycle"] == "ready" and len(writer["endpoints"]) == 2
    writer_ca = ca_dir_for(writer, "writer")

    # Actual external TCP LB on the dedicated proxy host, forwarding to both proxies.
    lb_config = """global
  maxconn 256
defaults
  mode tcp
  timeout connect 2s
  timeout client 5m
  timeout server 5m
frontend pglb
  bind 0.0.0.0:25432
  mode tcp
  default_backend proxies
backend proxies
  mode tcp
  balance roundrobin
  option httpchk
  http-check send meth GET uri /ready ver HTTP/1.1 hdr Host localhost
  http-check expect status 200
  default-server inter 1s fall 1 rise 2 init-state fully-down on-marked-down shutdown-sessions
  server p0 node-one:15432 check port 18080
  server p1 node-two:15432 check port 18080
  server p2 node-three:15432 check port 18080
"""
    docker("exec", "-i", hosts[3], "/bin/sh", "-c",
           "mkdir -p /tmp/exposure-lb && cat > /tmp/exposure-lb/haproxy.cfg", stdin=lb_config)
    inner(hosts[3], "run", "-d", "--name", "exposure-external-lb", "--network", "host",
          "-v", "/tmp/exposure-lb:/usr/local/etc/haproxy:ro", HAPROXY_TAG)
    role = secrets_data["role"]
    db_name = secrets_data["db"]
    password = secrets_data["password"]

    def lb_sql(sql, expected=0, sslmode="verify-ca"):
        return psql_client(
            "node-proxy", role, password, db_name, sql, 25432, writer_ca,
            expected=expected, sslmode=sslmode, direct=True,
        )

    time.sleep(4)
    eventually(
        lambda: lb_sql("SELECT pg_is_in_recovery()") == "f",
        "external TCP LB routes to primary", timeout=35,
    )

    # Manual TCP LB exposure, guide, verified probe.
    tcp_exposure = call("/exposures", {
        "accessPointId": writer["id"],
        "kind": "tcp_lb",
        "hostname": "node-proxy",
        "port": 25432,
        "tlsMode": "passthrough",
        "health": {"kind": "http-functional", "path": "/ready", "intervalSeconds": 10},
    }, expected=201)
    assert tcp_exposure["status"] == "configured" and not tcp_exposure["verifiedAt"]
    assert tcp_exposure["loadBalancer"]["mode"] == "manual"
    assert len(tcp_exposure["backends"]) == 2
    guide = call(f"/exposures/{tcp_exposure['id']}/export-guide")
    assert guide["endpoint"] == "node-proxy:25432"
    assert {b["host"] for b in guide["backends"]} == {"node-one", "node-two"}
    assert any("LB TCP" in step or "proxy" in step for step in guide["checklist"])
    assert any("DOCKER-USER" in line for line in guide["firewall"])
    verified = call(f"/exposures/{tcp_exposure['id']}/verify", {}, expected=200)
    assert verified["probe"]["reachable"] is True
    assert verified["exposure"]["status"] == "verified"
    assert verified["exposure"]["verifiedAt"]
    print("Manual TCP LB exposure guide, backend list, TCP probe and TLS SQL path PASS", flush=True)

    # Declarative Cloudflare LB guide; legacy DNS provider fields are rejected; conditional VIP guide.
    legacy_dns = call("/exposures", {
        "accessPointId": writer["id"],
        "kind": "dns_lb",
        "hostname": "db-dns.example.invalid",
        "port": 25432,
        "tlsMode": "passthrough",
        "provider": "cloudflare_manual",
        "proxied": False,
        "ttlSeconds": 60,
        "health": {"kind": "http-functional", "path": "/ready", "intervalSeconds": 10},
    }, expected=422)
    assert legacy_dns["code"] == "E_PREFLIGHT_INVALID"
    dns_exposure = call("/exposures", {
        "accessPointId": writer["id"],
        "kind": "dns_lb",
        "hostname": "db-dns.example.invalid",
        "port": 25432,
        "tlsMode": "passthrough",
        "health": {"kind": "http-functional", "path": "/ready", "intervalSeconds": 10},
    }, expected=201)
    dns_guide = call(f"/exposures/{dns_exposure['id']}/export-guide")
    dns_text = json.dumps(dns_guide)
    assert "Cloudflare LB" in dns_text
    assert "health checks" in dns_text
    vip_exposure = call("/exposures", {
        "accessPointId": writer["id"],
        "kind": "vip",
        "hostname": None,
        "port": 15433,
        "tlsMode": "passthrough",
        "notes": "L2/ARP or provider API required",
        "health": {"kind": "http-functional", "path": "/ready", "intervalSeconds": 10},
    }, expected=201)
    vip_guide = call(f"/exposures/{vip_exposure['id']}/export-guide")
    assert "Floating IP" in vip_guide["title"]
    assert "L2/ARP" in json.dumps(vip_guide)
    print("Declarative Cloudflare LB guide, DNS field refusal and conditional VIP guide PASS", flush=True)

    # Scaling with active manual LB must wait for explicit backend-removal confirmation.
    current_writer = call(f"/access-points/{writer['id']}")
    for index in (0, 2):
        diagnostic(server_ids[index])
    prepared = plan({
        "kind": "access.scale", "resourceId": writer["id"],
        "baseGeneration": current_writer["generation"],
        "desired": {"placement": [server_ids[0], server_ids[2]]},
    })
    assert not prepared["blockingChecks"], prepared
    assert any(step["actionKind"] == "confirmManualLb" for step in prepared["steps"]), prepared
    assert "Existing TCP load balancer" in " ".join(prepared["risks"])
    job = apply_plan(prepared)["operationId"]
    waiting = wait_operation(job, expected=("waiting_operator",), timeout=90)
    assert waiting["state"] == "waiting_operator"
    assert "confirm" in waiting["errorMessage"]
    assert proxy_container(writer, 1), "old backend must stay until confirmation"
    assert proxy_container(writer, 2), "new backend must be ready before drain"
    for exposure in (tcp_exposure, dns_exposure, vip_exposure):
        confirmed = call(f"/exposures/{exposure['id']}/verify", {
            "confirmBackendRemoval": True,
            "operationId": job,
        }, expected=200)
        assert confirmed["probe"] is None and confirmed["exposure"]["status"] == "configured"
    resumed = call(f"/operations/{job}/resume", {}, expected=202)
    assert resumed["state"] in ("queued", "running")
    done = wait_operation(job, timeout=90)
    assert done["state"] == "succeeded"
    assert not proxy_container(writer, 1, running=False), "old backend drained after confirmation"
    assert proxy_container(writer, 2)
    writer = call(f"/access-points/{writer['id']}")
    assert set(writer["placement"]) == {server_ids[0], server_ids[2]}
    assert fingerprint() == before
    writer_ca = ca_dir_for(writer, "writer")
    verified_after = call(f"/exposures/{tcp_exposure['id']}/verify", {}, expected=200)
    assert verified_after["probe"]["reachable"] is True
    print("Manual LB backend confirmation gates waiting_operator resume and drain; data unchanged PASS", flush=True)

    # External LB health check removes a dead proxy and routes to the surviving proxy.
    old_proxy = proxy_container(writer, 0)
    assert old_proxy

    def lb_ok():
        try:
            return lb_sql("SELECT 1") == "1"
        except AssertionError:
            return False

    inner(hosts[0], "stop", "--timeout", "2", old_proxy)
    try:
        eventually(lb_ok, "external LB routes to surviving proxy", timeout=30)
    finally:
        inner(hosts[0], "start", old_proxy)
    eventually(lambda: proxy_container(writer, 0), "proxy restarted", timeout=20)
    eventually(lb_ok, "external LB uses restored proxy", timeout=30)
    print("External LB health check failover and recovery across two proxy backends PASS", flush=True)

    # Cloudflare DNS provider routes are removed; tunnel routes are not exposed.
    assert call("/providers", expected=404)["code"] == "E_NOT_FOUND"
    assert call("/providers/capabilities", expected=404)["code"] == "E_NOT_FOUND"
    assert call("/tunnels", expected=404)["code"] == "E_NOT_FOUND"
    print("Cloudflare DNS provider routes removed and tunnel routes absent PASS", flush=True)

    if os.getenv("HA_EXPOSURE_BROWSER") == "1":
        subprocess.run(
            ["node", "tests/e2e/exposure-browser.mjs"], check=True,
            env={**os.environ, "HA_EXPOSURE_TEST_ORIGIN": origin,
                 "HA_EXPOSURE_TEST_EMAIL": credentials["email"], "HA_EXPOSURE_TEST_PASSWORD": credentials["password"]},
        )


if __name__ == "__main__":
    lab["experiment"](
        access_test=access_test,
        extra_env={"HA_LAB_HAPROXY_IMAGE": HAPROXY_TAG},
    )
