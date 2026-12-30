FROM ubuntu:26.04@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd AS tools
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates curl clang-21 libclang-rt-21-dev lld-21 nodejs && rm -rf /var/lib/apt/lists/*

# Ubuntu tar fails on nested paths under Docker Desktop x86-64 emulation.
FROM tools AS tools-amd64
COPY --from=busybox:1.37.0-musl@sha256:ab3c17bffe320906cb217e1ef8d840a2c188a4a133b53216f6f10acb6360981d /bin/busybox /usr/local/bin/tar
FROM tools AS tools-arm64

FROM tools-${TARGETARCH}
# SHA256SUMS.txt from the official v0.0.26 release. Keep std-store beside blood.
ARG TARGETARCH
RUN set -eu; case "$TARGETARCH" in \
    arm64) arch=arm64; sha=5dfb7513c951b806aa32caf6c2bfedefd07e509571634624f5f27062ad219870 ;; \
    amd64) arch=x86_64; sha=48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6 ;; \
    *) exit 1 ;; esac; \
    curl --proto '=https' -fsSL --max-time 600 --retry 2 -o blood.tar.gz \
      "https://github.com/anomalyco/blood/releases/download/v0.0.26/blood-0.0.26-linux-$arch.tar.gz"; \
    echo "$sha  blood.tar.gz" | sha256sum -c -; \
    mkdir /opt/blood; tar -xzf blood.tar.gz -C /opt/blood; rm blood.tar.gz
ENV PATH=/opt/blood:/usr/lib/llvm-21/bin:$PATH BLOOD_OFFLINE=1
WORKDIR /work
