#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
target=${1:-}
os=$(uname -s)
if [[ "$os" == Darwin ]]; then os=macOS; fi
platform="$os/$(uname -m)"
build=release
case "$target" in
    desktop|native) ;;
    native-asan) build=release+asan ;;
    node|bun) platform="wasm32-unknown-unknown on $platform" ;;
    header-check) build=awk ;;
    *) echo "Usage: $0 desktop|native|native-asan|node|bun|header-check" >&2; exit 2 ;;
esac

report() {
    local rc=$?
    if ((rc == 0)); then
        echo "PASS $target $platform $build"
    else
        echo "FAIL $target $platform $build" >&2
    fi
}
trap report EXIT

guard_open='#ifndef BLOODYRICH_H'
guard_close='#endif /* BLOODYRICH_H */'

# Feed status.blood lines and a generated header (one line per further argument) to header.awk.
header() {
    local constants=$1
    shift
    printf '%s\n' "$@" > "$out/generated.h"
    printf '%s\n' "$constants" | awk -f proof/header.awk - "$out/generated.h"
}

# The define must sit inside the include guard, not just somewhere in the file.
accept_constant() {
    header "$1" "$guard_open" "$guard_close" > "$out/combined.h"
    if ! awk -v want="$2" -v guard="$guard_close" \
        '$0 == want { seen = 1 } $0 == guard { inside = seen } END { exit !inside }' "$out/combined.h"; then
        echo "header.awk did not emit '$2' inside the guard for: $1" >&2
        return 1
    fi
}

refuse() {
    if header "$@" > /dev/null 2> "$out/error.txt"; then
        echo "header.awk accepted: $*" >&2
        return 1
    fi
    if ! [[ -s "$out/error.txt" ]]; then
        echo "header.awk refused without a message: $*" >&2
        return 1
    fi
}

refuse_constant() {
    refuse "$1" "$guard_open" "$guard_close"
}

out="dist/proof/$target"
mkdir -p "$out"
input=proof/fixture/input.json
expected=proof/fixture/expected.json
case "$target" in
    desktop)
        blood build bloodyrich_desktop.main --offline --release -o "$out/desktop"
        rm -f "$out/saved.json"
        "$out/desktop" "$input" "$out/saved.json"
        cmp "$expected" "$out/saved.json"
        # A refused input must exit 1 and create nothing.
        printf '{"format":' > "$out/bad.json"
        rm -f "$out/refused.json"
        rc=0
        "$out/desktop" "$out/bad.json" "$out/refused.json" 2> "$out/refused.txt" || rc=$?
        if ((rc != 1)) || [[ -e "$out/refused.json" ]]; then
            echo "Bad input exited $rc or left an output file" >&2
            exit 1
        fi
        ;;
    node|bun)
        # Otherwise blood looks for wasm-ld on PATH.
        homebrew_ld=/opt/homebrew/opt/lld/bin/wasm-ld
        if [[ -z "${BLOOD_WASM_LD:-}" && -x "$homebrew_ld" ]]; then
            export BLOOD_WASM_LD="$homebrew_ld"
        fi
        blood build bloodyrich_bridge --offline --release --target wasm32-unknown-unknown \
            --emit cdylib -o "$out/bloodyrich.wasm"
        "$target" proof/wasm.mjs "$out/bloodyrich.wasm"
        ;;
    native|native-asan)
        blood_flags=(--offline --release)
        c_flags=(-std=c11 -O2 -Wall -Wextra -Werror)
        if [[ "$target" == native-asan ]]; then
            blood_flags+=(--asan)
            c_flags+=(-fsanitize=address -fno-omit-frame-pointer)
        fi
        blood build bloodyrich_bridge "${blood_flags[@]}" --emit cdylib \
            --emit-header "$out/bloodyrich.h" -o "$out/libbloodyrich.dylib"
        awk -f proof/header.awk bridge/status.blood "$out/bloodyrich.h" > "$out/combined.h"
        mv "$out/combined.h" "$out/bloodyrich.h"
        clang "${c_flags[@]}" proof/native.c -I"$out" -L"$out" -lbloodyrich \
            -Wl,-rpath,@loader_path -o "$out/native"
        "$out/native" "$input" "$expected"
        ;;
    header-check)
        accept_constant 'priv const OK: i32 = 1' '#define BLOODYRICH_OK 1'
        accept_constant 'pub const OK: i32 = 1' '#define BLOODYRICH_OK 1'
        accept_constant 'const MARK_BOLD: u32 = 0' '#define BLOODYRICH_MARK_BOLD 0'
        accept_constant $'// const OLD: str = "x"\npriv const OK: i32 = 1' '#define BLOODYRICH_OK 1'
        refuse_constant 'priv const OK: i32 = ERROR'
        refuse_constant 'priv const OK: i32 = 010'
        refuse_constant 'priv const OK: u64 = 1'
        refuse_constant 'const OK = 1'
        refuse_constant 'pub const OK: i32 = 1 + 1'
        refuse_constant $'priv const OK: i32 = 1\nconst\tBAD'
        refuse_constant '// no constants at all'
        refuse 'priv const OK: i32 = 1' "$guard_open"
        refuse 'priv const OK: i32 = 1' "$guard_open" "$guard_close" "$guard_close"
        ;;
esac
