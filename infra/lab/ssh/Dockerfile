FROM docker:29.10.2-cli@sha256:cc8dfc3346c62e18fef4a763004e6a4a09edbe23c2796b5a531bc416fea27439 AS docker_cli

FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979

# hadolint ignore=DL3008
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssh-server iproute2 python3-minimal \
    && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_*

COPY --from=docker_cli /usr/local/bin/docker /opt/lab-docker/docker
COPY --from=docker_cli /usr/local/libexec/docker/cli-plugins/docker-compose /opt/lab-docker/docker-compose
COPY --chmod=755 host.sh sftp.sh /usr/local/bin/
COPY sftp-relay.py /usr/local/libexec/sftp-relay.py
ENTRYPOINT ["/usr/local/bin/host.sh"]
