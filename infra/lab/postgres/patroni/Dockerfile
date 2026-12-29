FROM postgres:19.0@sha256:a3b48114862b375a73475637947e96ac529f8833eb805f85e9b3c7257e5f03e8

# Lab-only Patroni image built on the pinned PostgreSQL image.
# Debian resolves security updates at build time for this lab image.
# hadolint ignore=DL3008,DL4006
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-pip ca-certificates pgbackrest=2.60.2-1.pgdg13+1 \
    && rm -rf /var/lib/apt/lists/* \
    && PIP_BREAK_SYSTEM_PACKAGES=1 python3 -m pip download --no-deps patroni==5.0.0 -d /tmp/patroni \
    && echo "89a81cbf50b0d291b4ecbc29146ed4dc0ba45a2ccdc9a849ae2c4a5fb56d5fc9  /tmp/patroni/patroni-5.0.0-py3-none-any.whl" | sha256sum -c - \
    && PIP_BREAK_SYSTEM_PACKAGES=1 python3 -m pip install --no-cache-dir '/tmp/patroni/patroni-5.0.0-py3-none-any.whl[etcd3,psycopg2-binary]' \
    && rm -rf /tmp/patroni

LABEL org.opencontainers.image.title="ha-manager-lab-patroni"
