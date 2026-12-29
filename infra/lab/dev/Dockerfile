FROM docker:29.10.2-dind@sha256:2e5afaf0dca61bfd7da2939d4d446772b9fdcd2f9da0d18a4613d4a454dfb30c

# Persistent lab host: OpenSSH, SFTP and an inner Docker daemon.
# Alpine resolves security updates at build time for this local lab image.
# hadolint ignore=DL3018
RUN apk add --no-cache bash coreutils iproute2 openssh-server openssh-sftp-server util-linux

COPY --chmod=755 host.sh /usr/local/bin/host.sh
ENTRYPOINT ["/usr/local/bin/host.sh"]
