# Platform proofs

Run from the workspace root. Create the output directory first for standalone `blood build` commands. **Passed** means this host loaded the [fixture](../proof/fixture/README.md), applied its edits and saved exactly the expected bytes. A cross-build alone cannot prove that. Cross-built macOS, iOS and Android binaries are checked for the named platform before they run, and the Linux containers for the machine and Blood version. Windows is still open.

This table is a record of the last full run, at commit `a847856` on 2026-12-31. Under [ADR-031](decisions.md) a work item now runs only `desktop`, `node`, `chrome`, `header-check` and `reads-check`, plus `native` and `native-asan` when the bridge, the C host or the fixture changes. Every other row is not rerun until its platform is taken up, one at a time, after the editor is complete on macOS and WebAssembly. A row's result says nothing about commits after `a847856` unless its target is in that list.

| Target | Architecture | Artifact | Where run | Command | Result | Note |
| --- | --- | --- | --- | --- | --- | --- |
| macOS desktop | arm64 | executable | Mac | `proof/run.sh desktop` | Passed | Direct core calls |
| macOS C | arm64 | shared library | Mac | `proof/run.sh native` | Passed | Thread handoff and traps |
| macOS C with ASan | arm64 | shared library | Mac | `proof/run.sh native-asan` | Passed | Both host and library instrumented |
| macOS desktop | x86-64 | executable | Rosetta 2 | `proof/run.sh desktop-x64` | Passed | `arch -x86_64` |
| macOS C | x86-64 | shared library | Rosetta 2 | `proof/run.sh native-x64` | Passed | Same C checks |
| Node | wasm32 | Wasm module | Mac arm64 | `proof/run.sh node` | Passed | V8 |
| Bun | wasm32 | Wasm module | Mac arm64 | `proof/run.sh bun` | Passed | JavaScriptCore |
| Chrome | wasm32 | Wasm module | Mac arm64 | `proof/run.sh chrome` | Passed | Headless |
| Firefox | wasm32 | Wasm module | Mac arm64 | `proof/run.sh firefox` | Passed | Headless |
| Safari | wasm32 | Wasm module | No run | `safaridriver --headless` | Blocked | Needs a graphical run. Bun shares the engine family only |
| Linux | arm64 | executable, shared library, Wasm module | Docker, native | `proof/run.sh linux-arm64` | Passed | 91 tests, check, desktop, C and Node |
| Linux C with ASan | arm64 | shared library | Docker, native | `proof/run.sh linux-arm64` | Passed | Runs `native-asan`. Clang shared runtime |
| Linux | x86-64 | executable, shared library, Wasm module | Docker, emulated | `proof/run.sh linux-x64` | Passed | 91 tests, check, desktop, C and Node |
| Linux C with ASan | x86-64 | shared library | Docker, emulated | `proof/run.sh linux-x64` | Passed | Runs `native-asan`. Clang shared runtime |
| Linux cross-link | x86-64 | executable attempted | No run | [Cross-build](#linux-cross-build) | Blocked | No glibc sysroot on Mac |
| iOS Simulator | arm64 | static library | iPhone 17 Pro Max, iOS 26.5 | `proof/run.sh ios-sim` | Passed | C host |
| Android | arm64-v8a | shared library | Android 15 emulator, API 35 | `proof/run.sh android` | Passed | C host |
| iOS device | arm64 | static library | No run | `blood build bloodyrichtext_bridge --target ios-arm64 --emit staticlib -o dist/proof/ios-arm64/libbloodyrichtext.a` | Built only | No physical device |
| Android static | arm64 | static library attempted | No run | [Probe](#android-limits) | Unsupported by toolchain | Use the shared library |
| Android C | x86-64 | shared library attempted | No run | [Probe](#android-limits) | Unsupported by toolchain | No such target |
| Windows desktop | x86-64 | executable attempted | No run | [Cross-build](#windows) | Blocked | Missing SDK and CRT libraries |
| Windows desktop | arm64 | executable attempted | No run | [Cross-build](#windows) | Blocked | Same link failure |

Under ADR-019 a React Native module will host the iOS static library and Android shared library. The mobile C runs test that boundary. No React Native app was built or run.

## Reproduction

Use Blood 0.0.26 (#26b18274), macOS 26.7.4 arm64, Xcode 27.3, Apple Clang 21.0.0, ld 27200 and Homebrew LLD 23.1.8. Node 26.13.0, Bun 1.4.4, Chrome 159.0.8154.113 and Firefox 162.0.2 ran the same [Wasm checks](../proof/wasm.mjs). The runner uses the browsers in `/Applications` on macOS and `google-chrome` or `firefox` from `PATH` on Linux, where the browser proofs have not run. Override either with `CHROME_BIN` or `FIREFOX_BIN`. Each browser gets a fresh profile and 20 seconds to report to a loopback server. On `SIGHUP`, `SIGINT` or `SIGTERM` the runner stops the browser and its helpers, removes the profile and exits with 128 plus the signal number. `SIGKILL` allows no cleanup.

Docker 29.9.2 (engine 29.10.2) builds [Ubuntu 26.04](../proof/linux/Dockerfile) at index `sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd`. The image verifies the Blood archive against the [release checksums](https://github.com/anomalyco/blood/releases/download/v0.0.26/SHA256SUMS.txt). Tests run without network access on a source copy. Only `dist/proof/<target>` is mounted for output. On x86-64 the image uses BusyBox 1.37.0 musl for archive extraction. Both Linux runs used Blood 0.0.26 (arm64 #be87d287, x86-64 #9278c48e), glibc 2.43, Clang and LLD 21.1.8, GNU ld 2.46 and Node 22.22.1.

Start one simulator or emulator before running a mobile proof. Select a specific one with `IOS_SIMULATOR_UDID` or `ANDROID_SERIAL`.

- iOS uses Xcode's 27.3 simulator SDK and a 17.4 deployment target. `simctl spawn` runs the linked binary with absolute paths to both fixture files on the Mac.
- Android uses NDK 27.1.12297006 (Clang 18.0.2, API 28) under `ANDROID_HOME`, or by default `~/Library/Android/sdk` on macOS and `~/Android/Sdk` on Linux. Override with `ANDROID_NDK_HOME` and `ADB`. Only the macOS host has run it. The runner copies the executable, library and both JSON files into a temporary directory under `/data/local/tmp`, runs there and removes it. Emulator 37.1.11.0 ran image `sdk_gphone64_arm64` AE3A.240806.043/12960925.

## Safari

Safari 27.2 did not run. Its driver rejected the headless flag.

```text
$ set -o pipefail
$ safaridriver --headless 2>&1 | sed -n '1p'
safaridriver: unrecognized option `--headless'
```

## Linux cross-build

Use a Linux host or supply a matching sysroot.

```text
$ blood build bloodyrichtext_desktop.main --target linux-x64 -o dist/proof/linux-x64/desktop
error: native link failed for bloodyrichtext_desktop.main -> dist/proof/linux-x64/desktop
link dist/proof/linux-x64/desktop: exited 1
ld.lld: error: cannot open Scrt1.o: No such file or directory
ld.lld: error: cannot open crti.o: No such file or directory
ld.lld: error: cannot open crtbeginS.o: No such file or directory
ld.lld: error: unable to find library -lm
ld.lld: error: unable to find library -ldl
ld.lld: error: unable to find library -lpthread
ld.lld: error: unable to find library -lgcc
ld.lld: error: unable to find library -lgcc_s
ld.lld: error: unable to find library -lc
ld.lld: error: unable to find library -lgcc
ld.lld: error: unable to find library -lgcc_s
ld.lld: error: cannot open crtendS.o: No such file or directory
ld.lld: error: cannot open crtn.o: No such file or directory
clang: error: linker command failed with exit code 1 (use -v to see invocation)

hint: linking for `x86_64-unknown-linux-gnu` hit a mismatched or missing Linux glibc sysroot (Clang may have picked host CRT or libc files). Install a target sysroot and set `BLOOD_CC` to a wrapper named `clang` or `x86_64-unknown-linux-gnu-clang` (no `.sh` suffix) passing `--target=x86_64-unknown-linux-gnu --sysroot=<dir>` (and `-B<gcc-dir>` if needed) to Clang.
```

## Android limits

The `x86_64-linux-android` triple also failed with `error: unrecognized target 'x86_64-linux-android'`. Both variants need toolchain support.

```text
$ blood build bloodyrichtext_bridge --target android-arm64 --emit staticlib -o dist/proof/android-arm64/libbloodyrichtext.staticlib
error: --staticlib is supported for arm64 Apple and Linux ELF targets only; 'aarch64-unknown-linux-android28' is not supported
$ blood build bloodyrichtext_bridge --target android-x64 --emit cdylib -o dist/proof/android-x64/libbloodyrichtext.cdylib
error: unrecognized target 'android-x64'
supported: macos-arm64, macos-x64, linux-x64, linux-arm64, windows-x64, windows-arm64, wasm32-unknown, wasm32-wasi, ios-arm64, ios-sim-arm64, maccatalyst-arm64, tvos-arm64, tvos-sim-arm64, visionos-arm64, visionos-sim-arm64, watchos-arm64, watchos-sim-arm64, android-arm64 (or an LLVM triple such as x86_64-unknown-linux-musl)
```

## Windows

Use a Windows host with a matching Blood toolchain, Clang, MSVC build tools and Windows SDK. Run `blood test`, build the desktop program, run it on `proof/fixture/input.json` and compare its output with `proof/fixture/expected.json` byte for byte.

```text
$ blood build bloodyrichtext_desktop.main --target windows-x64 -o dist/proof/windows-x64/desktop
error: native link failed for bloodyrichtext_desktop.main -> dist/proof/windows-x64/desktop.exe
link dist/proof/windows-x64/desktop.exe: exited 1
$ blood build bloodyrichtext_desktop.main --target windows-arm64 -o dist/proof/windows-arm64/desktop
error: native link failed for bloodyrichtext_desktop.main -> dist/proof/windows-arm64/desktop.exe
link dist/proof/windows-arm64/desktop.exe: exited 1
```

Both commands ended with the same diagnostics.

```text
lld-link: error: could not open 'kernel32.lib': No such file or directory
lld-link: error: could not open 'synchronization.lib': No such file or directory
lld-link: error: could not open 'bcrypt.lib': No such file or directory
lld-link: error: could not open 'ws2_32.lib': No such file or directory
lld-link: error: could not open 'legacy_stdio_definitions.lib': No such file or directory
lld-link: error: could not open 'msvcrt.lib': No such file or directory
lld-link: error: could not open 'ucrt.lib': No such file or directory
lld-link: error: could not open 'vcruntime.lib': No such file or directory
clang: error: linker command failed with exit code 1 (use -v to see invocation)
```
