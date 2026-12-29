FROM docker:29.10.2-dind@sha256:2e5afaf0dca61bfd7da2939d4d446772b9fdcd2f9da0d18a4613d4a454dfb30c

# Lab-only host with a private Docker daemon inside a disposable container.
# Alpine resolves security updates at build time for this disposable lab image.
# hadolint ignore=DL3018
RUN apk add --no-cache bash coreutils iproute2 openssh-server openssh-sftp-server util-linux

COPY --chmod=755 host.sh /usr/local/bin/host.sh
ENTRYPOINT ["/usr/local/bin/host.sh"]
