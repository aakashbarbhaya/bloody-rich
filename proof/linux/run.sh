#!/usr/bin/env bash
set -euo pipefail
target=$1 out=$2
case "$target" in
    linux-arm64) platform=linux/arm64 machine=aarch64 ;;
    linux-x64) platform=linux/amd64 machine=x86_64 ;;
    *) exit 2 ;;
esac
image="bloodyrichtext-proof:$target"
docker build --platform "$platform" -t "$image" - < proof/linux/Dockerfile

# Send only proof sources, with no host owner names, Git data or previous builds.
if [[ $(uname -s) == Darwin ]]; then
    export COPYFILE_DISABLE=1
    owner=(--uid 0 --gid 0 --uname root --gname root)
else
    owner=(--owner=0 --group=0 --numeric-owner)
fi
tar --format=ustar "${owner[@]}" -cf - workspace.blood core bridge proof |
    docker run --rm -i --network none --platform "$platform" \
        -v "$PWD/$out:/work/dist/proof" "$image" bash -ec '
        tar -xf -
        machine=$(uname -m)
        blood=$(blood --version)
        echo "$machine"
        echo "$blood"
        [[ "$machine" == "$1" ]] || { echo "Expected machine $1" >&2; exit 1; }
        [[ "$blood" == "blood 0.0.26 "* ]] || { echo "Expected Blood 0.0.26" >&2; exit 1; }
        getconf GNU_LIBC_VERSION
        clang --version
        wasm-ld --version
        node --version
        blood test
        blood check
        proof/run.sh desktop
        proof/run.sh native
        proof/run.sh native-asan
        proof/run.sh node
    ' proof "$machine"
