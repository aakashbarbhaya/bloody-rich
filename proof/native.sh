#!/usr/bin/env bash
set -euo pipefail
target=$1 out=$2 input=$3 expected=$4 clusters=$5 table=$6
blood_flags=(--offline --release)
c_flags=(-std=c11 -O2 -Wall -Wextra -Werror -pthread)
emit=cdylib
library=libbloodyrichtext.dylib
cc=${CC:-clang}
link=(-lbloodyrichtext -Wl,-rpath,@loader_path)

case "$target" in
    ios-sim)
        device=${IOS_SIMULATOR_UDID:-booted}
        if ! xcrun simctl getenv "$device" HOME >/dev/null; then
            echo "Need a booted iOS simulator (select with IOS_SIMULATOR_UDID)" >&2
            exit 1
        fi
        emit=staticlib
        library=libbloodyrichtext.a
        blood_flags+=(--target ios-sim-arm64)
        cc=$(xcrun --sdk iphonesimulator --find clang)
        c_flags+=(-target arm64-apple-ios17.4-simulator -isysroot "$(xcrun --sdk iphonesimulator --show-sdk-path)")
        link=("$out/$library")
        ;;
    android)
        case "$(uname -s)" in
            Darwin) ndk_host=darwin-x86_64 default_sdk=$HOME/Library/Android/sdk ;;
            Linux) ndk_host=linux-x86_64 default_sdk=$HOME/Android/Sdk ;;
            *) echo "The Android proof needs a macOS or Linux host, not $(uname -s)" >&2; exit 1 ;;
        esac
        sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$default_sdk}}
        ndk=${ANDROID_NDK_HOME:-$sdk/ndk/27.1.12297006}
        ndk_bin="$ndk/toolchains/llvm/prebuilt/$ndk_host/bin"
        cc="$ndk_bin/aarch64-linux-android28-clang"
        if ! [[ -x "$cc" ]]; then
            echo "No NDK compiler at $cc (set ANDROID_NDK_HOME)" >&2
            exit 1
        fi
        adb=${ADB:-$sdk/platform-tools/adb}
        if ! command -v "$adb" >/dev/null; then
            echo "No adb at $adb (set ADB or ANDROID_HOME)" >&2
            exit 1
        fi
        serial=${ANDROID_SERIAL:-$("$adb" -e get-serialno || true)}
        if [[ "$serial" != emulator-* || $("$adb" -s "$serial" get-state) != device ]]; then
            echo "Need a booted Android emulator (select with ANDROID_SERIAL)" >&2
            exit 1
        fi
        emulator() { "$adb" -s "$serial" "$@"; }
        abi=$(emulator shell getprop ro.product.cpu.abi)
        api=$(emulator shell getprop ro.build.version.sdk)
        echo "Android $abi API $api"
        [[ "$abi" == arm64-v8a && "$api" -ge 28 ]] || { echo "Need arm64-v8a API 28+" >&2; exit 1; }
        export ANDROID_NDK_HOME="$ndk"
        library=libbloodyrichtext.so
        blood_flags+=(--target android-arm64)
        link=(-lbloodyrichtext)
        ;;
    native-x64)
        blood_flags+=(--target macos-x64)
        c_flags+=(-arch x86_64)
        ;;
    native|native-asan)
        if [[ $(uname -s) == Linux ]]; then
            if ! command -v "$cc" >/dev/null; then cc=${CC:-cc}; fi
            library=libbloodyrichtext.so
            link=(-lbloodyrichtext '-Wl,-rpath,$ORIGIN')
        fi
        if [[ "$target" == native-asan ]]; then
            blood_flags+=(--asan)
            c_flags+=(-fsanitize=address -fno-omit-frame-pointer)
            if [[ $(uname -s) == Linux ]]; then
                # Blood links the shared Clang ASan runtime. Load that same runtime first.
                runtime=$("$cc" --print-file-name="libclang_rt.asan-$(uname -m).so")
                if [[ -f "$runtime" ]]; then
                    runtime=$(dirname "$runtime")
                else
                    runtime=$("$cc" --print-runtime-dir)
                fi
                c_flags+=(-shared-libasan "-Wl,-rpath,$runtime")
            fi
        fi
        ;;
    *) exit 2 ;;
esac

blood build bloodyrichtext_bridge "${blood_flags[@]}" --emit "$emit" \
    --emit-header "$out/bloodyrichtext.h" -o "$out/$library"
awk -f proof/header.awk bridge/status.blood "$out/bloodyrichtext.h" > "$out/combined.h"
mv "$out/combined.h" "$out/bloodyrichtext.h"
"$cc" "${c_flags[@]}" proof/native.c -I"$out" -L"$out" "${link[@]}" -o "$out/native"

# The binary must be built for the platform that the PASS line names.
require_build() {
    local want=$1 info
    shift
    info=$("$@")
    if [[ "$info" != *"$want"* ]]; then
        printf 'Expected %s from: %s\n%s\n' "$want" "$*" "$info" >&2
        exit 1
    fi
}

case "$target" in
    ios-sim)
        require_build 'platform IOSSIMULATOR' xcrun vtool -show-build "$out/native"
        # Simulator processes can read absolute paths on the Mac.
        xcrun simctl spawn "$device" "$PWD/$out/native" "$PWD/$input" "$PWD/$expected" "$PWD/$clusters" "$PWD/$table"
        ;;
    android)
        require_build AArch64 "$ndk_bin/llvm-readelf" -h "$out/native"
        remote=$(emulator shell mktemp -d /data/local/tmp/bloodyrichtext.XXXXXXXX)
        [[ "$remote" =~ ^/data/local/tmp/bloodyrichtext\.[a-zA-Z0-9]+$ ]] || exit 1
        trap 'emulator shell rm -rf "$remote"' EXIT
        emulator push "$out/native" "$out/$library" "$input" "$expected" "$clusters" "$table" "$remote/"
        emulator shell "cd $remote && chmod 700 native && LD_LIBRARY_PATH=. ./native input.json expected.json clusters.json clusters-expected.json"
        ;;
    native-x64)
        for file in "$out/native" "$out/$library"; do
            require_build "Non-fat file: $file is architecture: x86_64" lipo -info "$file"
        done
        arch -x86_64 "$out/native" "$input" "$expected" "$clusters" "$table"
        ;;
    *)
        if [[ "$target" == native-asan ]]; then
            # Both sides must load the sanitizer runtime, or the PASS line overstates the build.
            for file in "$out/native" "$out/$library"; do
                if ! grep -q libclang_rt.asan "$file"; then
                    echo "$file is not linked with AddressSanitizer" >&2
                    exit 1
                fi
            done
        fi
        "$out/native" "$input" "$expected" "$clusters" "$table"
        ;;
esac
