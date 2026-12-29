# syntax=docker/dockerfile:1.7
ARG NODE_IMAGE=node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214
FROM ${NODE_IMAGE} AS base

ARG VERSION=dev
ARG VCS_REF=unknown
LABEL org.opencontainers.image.title="Pontria" \
      org.opencontainers.image.description="Pontria Control Plane and worker" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.licenses="Apache-2.0"

# Resolve packages from Bookworm repositories to pick up security updates.
# hadolint ignore=DL3008
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl python3 make g++ \
    && npm install --global pnpm@12.29.0 \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node -m 0750 /data /opt/ha-manager

WORKDIR /opt/ha-manager

FROM base AS deps
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:node apps/web/package.json apps/web/
COPY --chown=node:node packages/auth/package.json packages/auth/
COPY --chown=node:node packages/contracts/package.json packages/contracts/
COPY --chown=node:node packages/db/package.json packages/db/
COPY --chown=node:node packages/orchestration/package.json packages/orchestration/
COPY --chown=node:node packages/ssh-executor/package.json packages/ssh-executor/
COPY --chown=node:node packages/ui/package.json packages/ui/
USER node
ENV NEXT_TELEMETRY_DISABLED=1
RUN --mount=type=cache,target=/home/node/.local/share/pnpm/store,uid=1000,gid=1000 \
    pnpm install --frozen-lockfile --network-concurrency=4 --child-concurrency=1 \
      --store-dir /home/node/.local/share/pnpm/store --package-import-method copy

FROM deps AS builder
COPY --chown=node:node . .
RUN pnpm --filter @ha-manager/db db:generate \
    && pnpm --filter @ha-manager/web build

FROM base AS runtime
# Resolve packages from Bookworm repositories to pick up security updates.
# hadolint ignore=DL3008
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssh-client openssl tini util-linux curl \
    && apt-get purge -y --auto-remove python3 make g++ \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node -m 0750 /data /opt/ha-manager
COPY --from=builder --chown=node:node /opt/ha-manager /opt/ha-manager
USER node
ENV DATABASE_URL=file:/data/ha-manager.sqlite \
    PORT=3000 \
    NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=5s --timeout=3s --start-period=25s CMD ["node", "infra/control-plane/healthcheck.mjs"]
ENTRYPOINT ["/usr/bin/tini", "--", "bash", "infra/control-plane/entrypoint.sh"]
