# Implementation Progress

Source of truth for the sequential implementation of [requirements.md](requirements.md). Reconcile this file against `git log` and the source tree before resuming work.

## Baseline

| Fact | Value |
| --- | --- |
| Toolchain | Blood `0.0.26` (`#26b18274`, store vintage `#33f2e756`) |
| Host | macOS 26.7.4, arm64 (Apple clang 21.0.0), 8 cores, 16 GB |
| Baseline | The requirements checklist, before any implementation |
| `blood test` at baseline | 1 picked, 1 passed, 0 failed |
| `blood check` at baseline | `ok: check` |
| `blood lint` at baseline | 0 findings |

### Host tooling available for platform work

Recorded on 2026-12-30. Re-probe before each platform item.

| Tool | State |
| --- | --- |
| Xcode iOS SDK | iPhoneOS 27.3 and iPhoneSimulator 27.3; one iOS 26.5 simulator installed |
| Android | SDK with NDK `27.1.12297006` (bundles `wasm-ld`, `ld.lld`); three AVDs |
| Docker | Engine 29.10.2, `linux/arm64` server |
| Node | v26.13.0 with npm, pnpm, bun |
| LLVM tools | Homebrew `llvm` and `lld` 23.1.8: `wasm-ld`, `ld.lld`, `lld-link` on `PATH`; `llvm-ar` in `/opt/homebrew/opt/llvm/bin` |
| Windows | No Windows machine or cross-link libraries here. A Blood desktop app can only be verified on Windows by building there |

### Cross-target build probe

Run on 2026-12-30 in a scratch package with one `@export` function (`ffi: Ffi { symbols: ["probe_*"] }`). These are inputs for P1-03, which must repeat the relevant ones on the real bridge. Under ADR-007 the desktop route needs no shared or static library for Linux or Windows: it needs the Blood package to build and pass its tests on each desktop OS. Those library rows are kept as a record only. The Wasm row serves the JavaScript route, and the iOS and Android rows are candidates for React Native. The user approved installing Homebrew `llvm` and `lld` (both 23.1.8), which put `wasm-ld`, `ld.lld`, `lld-link` on `PATH` and `llvm-ar` under `/opt/homebrew/opt/llvm/bin` (pass it with `BLOOD_LLVM_BIN`).

| Target | Command shape | Result |
| --- | --- | --- |
| macOS arm64 | `blood build --emit cdylib --emit-header` and `--emit staticlib` | Built |
| iOS arm64 | `--emit staticlib --target ios-arm64` | Built |
| iOS simulator arm64 | `--emit staticlib --target ios-sim-arm64` | Built |
| Wasm | `--emit cdylib --target wasm32-unknown-unknown` | Built with Homebrew `wasm-ld` 23. The NDK's `wasm-ld` 18 cannot read LLVM 21 bitcode |
| Linux x64 and arm64, static | `--emit staticlib --target linux-x64` or `linux-arm64` with `BLOOD_LLVM_BIN` set | Built |
| Linux x64 and arm64, shared | `--emit cdylib --target linux-x64` or `linux-arm64` | Link failed: no glibc sysroot (`crtendS.o`, `crtn.o`). Build inside a Linux container, or give `BLOOD_CC` a sysroot wrapper |
| Android arm64, shared | `--emit cdylib --target android-arm64` | Built (ELF aarch64 shared object) |
| Android arm64, static | `--emit staticlib --target android-arm64` | Refused: staticlib is not supported for Android |
| Windows x64, shared | `--emit cdylib --target windows-x64` | Link failed: `msvcrt.lib`, `ucrt.lib`, `vcruntime.lib` missing. Needs the MSVC CRT and Windows SDK libraries |
| Windows x64, static | `--emit staticlib --target x86_64-pc-windows-msvc` | Refused: staticlib is not supported for Windows |
| macOS x64, static | `--emit staticlib --target x86_64-apple-darwin` | Refused: staticlib supports arm64 Apple slices only |

Nothing above was executed on its target yet. Building is not the same as loading and running a document through the bridge.

Target names accepted by `--target`: `macos-arm64`, `macos-x64`, `linux-x64`, `linux-arm64`, `windows-x64`, `windows-arm64`, `wasm32-unknown`, `wasm32-wasi`, `ios-arm64`, `ios-sim-arm64`, `maccatalyst-arm64`, `android-arm64`, plus tvOS, visionOS and watchOS slices, or an LLVM triple.

## Council

| Seat | Provider and model | Options |
| --- | --- | --- |
| Fable (orchestrator, commits) | `claudeAgent` / `claude-fable-5-2` | `effort: high` |
| Astra (implementation) | `codex` / `gpt-6.3-astra` | `reasoningEffort: high` |
| Neon (read-only review) | `antigravity` / `gemini-4-neon` | `thought_level: high` |
| Opus (remediation) | `claudeAgent` / `claude-opus-5-6` | `effort: high` |

All four were reported available by `orchestrator_capabilities` on 2026-12-30.

## Requirement IDs

IDs are `P<phase>-<nn>` in checkbox order. Titles are copied from `requirements.md`. Sub-items (`P1-03a`) appear only when an item is split.

## Architectural decision log

Decisions are mirrored in [docs/architecture.md](docs/architecture.md). Toolchain lessons go in [docs/learnings.md](docs/learnings.md).

| ID | Decision | Evidence or rationale | Item |
| --- | --- | --- | --- |
| ADR-001 | The repository root is a Blood workspace. `workspace.blood` pins the toolchain. The pure core is package `bloodyrich` in `core/`. Bridges and platform packages become separate members later. | A scratch workspace with member folder `core` and package name `bloodyrich` passes `blood test`, `check` and `lint`. FFI needs manifest `ffi`, which must stay out of the core. | P1-01 |
| ADR-002 | The core declares `caps: []` and `test_caps: []`, with no `deps` and no `ffi`. Headlessness is enforced by the compiler. | In a scratch package with empty caps, a test that reads `std.sys.Fs` under `provide { std.sys.Host }` is refused by `blood test` and `blood check`. | P1-01 |
| ADR-003 | Domain types do not derive `std.Json`. A hand-written codec maps the model to the stored format, so the format can be versioned and unknown data preserved without changing the model. | `@derive(std.Json)` ties field names to storage. `std.json.Value` keeps member order and exact number text, which later unknown-data preservation needs. | P1-01 |
| ADR-004 | Decoding never drops data silently. Input the current reader cannot represent is refused with a typed error until unknown-content preservation (P1-06) can keep it. | Core invariant: lossless round trips. | P1-01 |
| ADR-005 | Core text offsets are UTF-8 byte offsets that must lie on scalar boundaries. Edits return typed errors and leave the document untouched when they fail. Grapheme and UTF-16 mapping arrive in P2-01. | `str` slicing traps off a boundary, so offsets are validated before use. | P1-01 |
| ADR-006 | `decode` checks JSON syntax over the whole input before reading the document shape. `MalformedJson`, `LoneSurrogate` and `TrailingContent` are reported exactly when the input is not one well-formed JSON value; every other error kind implies well-formed JSON. | Hosts must tell corrupt bytes from schema or version problems (P1-04, P1-07). A single fail-fast pass reported `UnknownMember` for truncated input. | P1-01 |
| ADR-007 | Two delivery routes. Desktop applications built with Blood (macOS, Linux, Windows) add `bloodyrich` as a Blood package and compile it into the app. JavaScript applications use an npm package that runs the core as WebAssembly. No native shared library or npm package is planned for desktop. | Clarified by the project owner on 2026-12-31: "desktop applications built using Blood can have a rich text editor inside"; "in the normal JavaScript ecosystem, we have wasm". | P1-03, Phase 4 |

Open question for P1-03: how a React Native app hosts the core on iOS and Android. Candidates are a native library reached through the React Native native-module interface, or the web build inside a web view. Whether the React Native JavaScript engine can run WebAssembly directly must be checked, not assumed.

## Work items

Status values: `Pending`, `In Progress`, `Under Review`, `Remediation`, `Verified`, `Completed`, `Blocked`.

Acceptance criteria for pending items are the requirement text. They are refined into testable criteria in the item's detail section when the item is prepared.

### Phase 1: Blood Core, Schema & Bridge Proof

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| P1-01 | Headless Blood core | — | Completed | Recorded with the next commit |
| P1-02 | Versioned document schema | P1-01 | Pending | |
| P1-03 | Platform bridge proof | P1-02 | Pending | |
| P1-04 | Safe load validation | P1-02 | Pending | |
| P1-05 | Schema bounds and load fuzzing | P1-04 | Pending | |
| P1-06 | Unknown content preservation | P1-04 | Pending | |
| P1-07 | Version and migration handling | P1-06 | Pending | |
| P1-08 | Extension registry | P1-06, P1-07 | Pending | |

### Phase 2: Core Editing Engine & Commands

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| P2-01 | UTF-8 and grapheme safety | Phase 1 | Pending | |
| P2-02 | Transactions, commands, and state queries | P2-01 | Pending | |
| P2-03 | Selection and navigation | P2-02 | Pending | |
| P2-04 | Basic text editing | P2-03 | Pending | |
| P2-05 | Provisional composition state | P2-04 | Pending | |
| P2-06 | Core inline marks | P2-04 | Pending | |
| P2-07 | Links | P2-06 | Pending | |
| P2-08 | Core blocks | P2-04 | Pending | |
| P2-09 | Lists and tasks | P2-08 | Pending | |
| P2-10 | Undo and redo | P2-02, P2-05 | Pending | |
| P2-11 | Instance lifecycle and isolation | P2-10 | Pending | |
| P2-12 | Decoupled feature policies | P2-06, P2-08, P2-11 | Pending | |

### Phase 3: Persistence, Safety & Core I/O

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| P3-01 | Lossless persistence contract | Phase 2 | Pending | |
| P3-02 | Committed change events | P3-01 | Pending | |
| P3-03 | Save lifecycle states | P3-02 | Pending | |
| P3-04 | Failure and suspension safety | P3-03 | Pending | |
| P3-05 | Local draft recovery | P3-04 | Pending | |
| P3-06 | Conflict detection | P3-03 | Pending | |
| P3-07 | Read-only enforcement | P2-12, P3-03 | Pending | |
| P3-08 | Sanitization | P2-07 | Pending | |
| P3-09 | HTML and plain text | P3-08 | Pending | |
| P3-10 | Clipboard | P3-09 | Pending | |
| P3-11 | End-to-end core fuzzing | P3-10 | Pending | |

### Phase 4: Platform Bridges, UI & MVP Verification

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| P4-01 | FFI and memory safety | P1-03, Phase 3 | Pending | |
| P4-02 | Headless JS/TS host controller | P4-01 | Pending | |
| P4-03 | Editable platform views | P4-02 | Pending | |
| P4-04 | IME and mobile input | P4-03, P2-05 | Pending | |
| P4-05 | Bidirectional text | P4-03 | Pending | |
| P4-06 | Default UI, themes, and shortcuts | P4-03 | Pending | |
| P4-07 | Accessibility | P4-06 | Pending | |
| P4-08 | Offline and privacy by default | P4-02 | Pending | |
| P4-09 | Package and install test | P4-06 | Pending | |
| P4-10 | Cross-platform parity | P4-03 | Pending | |
| P4-11 | Performance targets | P4-09 | Pending | |
| P4-12 | Cross-device round-trip acceptance | P4-10 | Pending | |
| P4-13 | Cross-device fidelity verification | P4-12 | Pending | |
| P4-14 | Backward compatibility and release docs | P4-13 | Pending | |
| P4-15 | Publish MVP npm release | P4-07, P4-10 to P4-14 | Pending | |

### Phase 5: Rich Authoring & Media

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| P5-01 | Extended text styles | Phase 4 | Pending | |
| P5-02 | Smart typing helpers | P5-01 | Pending | |
| P5-03 | Find, replace, and stats | Phase 4 | Pending | |
| P5-04 | Enhanced code blocks | Phase 4 | Pending | |
| P5-05 | Tables | Phase 4 | Pending | |
| P5-06 | Block actions and outline | Phase 4 | Pending | |
| P5-07 | Interactive menus | Phase 4 | Pending | |
| P5-08 | Markdown and rich paste | P5-04, P5-05 | Pending | |
| P5-09 | Host-managed uploads | Phase 4 | Pending | |
| P5-10 | Durable media references | P5-09 | Pending | |
| P5-11 | Portable save guard | P5-10 | Pending | |
| P5-12 | Host integration hooks | Phase 4 | Pending | |
| P5-13 | Advanced UI layouts | Phase 4 | Pending | |

### Phase 6: Publishing, Review & Collaboration

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| P6-01 | Rich embed extensions | Phase 5 | Pending | |
| P6-02 | Long-form layout | Phase 5 | Pending | |
| P6-03 | Table and asset utilities | P5-05, P5-10 | Pending | |
| P6-04 | Publishing exports | Phase 5 | Pending | |
| P6-05 | Version history | Phase 5 | Pending | |
| P6-06 | Comments and threads | Phase 5 | Pending | |
| P6-07 | Tracked changes | P6-06 | Pending | |
| P6-08 | Live collaboration | P6-05 | Pending | |
| P6-09 | Opt-in writing and AI helpers | Phase 5 | Pending | |

## Architectural reviews

A joint Fable and Neon review runs after every five completed items, at the end of every phase, and immediately after P1-03.

| When | Outcome | Follow-up items |
| --- | --- | --- |
| | | |

## Item details

### P1-01 — Headless Blood core

**Requirement.** Create, inspect, edit, and serialize documents in pure Blood `0.0.26` with no UI, browser, JS runtime, network, or DB, passing `blood test`, `blood check`, and `blood lint`.

**Scope.** A walking skeleton of the pure core: paragraphs of text runs with a small combinable mark set, addressed by block index and UTF-8 byte offset. The versioned envelope, stable IDs, attributes, direction, language and extension data belong to P1-02.

**Acceptance criteria.**

1. The root is a workspace that pins `0.0.26`. The core package `bloodyrich` lives in `core/` with `caps: []`, `test_caps: []`, no `deps` and no `ffi`.
2. A caller can create an empty document and build content through the public API alone.
3. A caller can inspect block count, each block's runs and marks, each block's text, and the document's plain text without mutating anything.
4. Edits cover inserting and removing paragraphs, inserting text, deleting a text range, and adding or removing a mark over a range. Every edit validates first, returns a typed error on invalid input, and leaves the document unchanged when it fails.
5. Run normalization holds after every edit and every decode: no empty runs, no adjacent runs with equal marks, and one canonical mark order.
6. `encode` is deterministic. `decode(encode(d)) == d` for every reachable document. `decode` returns typed errors for malformed, mistyped, duplicate-key, unknown-member, lone-surrogate and non-normalized input, and never traps.
7. An empty document serializes with no placeholder text.
8. Tests cover the behaviors above, including multi-byte UTF-8 boundaries, plus tape-driven properties for edit invariants, round trips and decoder robustness. One injected bug per critical area is shown to be caught.
9. `blood test`, `blood check`, `blood lint` and `git diff --check` pass. `README.md`, `AGENTS.md` and `docs/` match the new layout.

**Implementation summary.** The package moved into `core/` under a root workspace that pins `0.0.26`. The core has four source files: the model (`core/model/document.blood`), edits (`core/model/edit.blood`), and the JSON codec (`core/codec/encode.blood`, `core/codec/decode.blood`). Fields that carry invariants are private, so a caller in another package cannot build a non-normalized document. `decode` checks syntax over the whole input and then reads the document shape (ADR-006).

**Testing and verification.** Run by Fable on 2026-12-31 after review round 2 and the suggestion follow-ups.

| Command | Result |
| --- | --- |
| `BLOOD_NO_VERDICT_CACHE=1 blood test` | exit 0, 34 picked, 34 passed |
| `BLOOD_NO_VERDICT_CACHE=1 blood test --release` | exit 0, 34 picked, 34 passed |
| `blood test --fuzz 45s` | exit 0, three properties: 712 and 6,066 guided cases reported for the edit and decode-contract properties |
| `blood check` | exit 0, `ok: check` |
| `blood lint` | exit 0, 0 findings |
| `git diff --check` | exit 0 |

Checks in a scratch copy: the usage example then in the README compiled and produced the documented JSON (the README has since been reduced to a few lines). A test that reads `std.sys.Fs` under `provide { std.sys.Host }` is refused (`cannot provide std.sys.SystemFs: package does not declare capability .Fs`). Four mutants were each caught by a named unit test: type check before the duplicate-key check for `kind` and for `text`, an insertion boundary resolving to the right-hand run, and a block accepted with only one of `kind` or `runs`.

Behavior to test mapping, by file: `document_tests` (empty document, paragraph order, plain text), `edit_tests` (each edit, boundaries, error precedence, atomic failure, multi-byte offsets, edits in a middle block), `sequence_tests` (random edit sequences against a per-byte model of text and marks, normalization, round trip after every step), `encode_tests` (golden JSON, escapes, Unicode), `decode_tests` (every error kind with its exact offset, escaped spellings, duplicates, adjacency over all mark-set pairs, nesting limit, reading order), `robustness_tests` (arbitrary and mutated bytes, and the syntax-versus-schema contract against `std.json.Doc` as an independent oracle).

**Review outcome.**

| Round | Reviewer result | Score range | Findings |
| --- | --- | --- | --- |
| 1 | `CHANGES REQUIRED` | 7 to 10 | F-01 Medium: malformed values under unknown or duplicate keys were classified as schema errors. F-02 Medium: marks untested outside block 0 and absent from the property model. F-03 Low: decode error offsets mostly unasserted. F-04 Low: non-empty adjacent equal marks and escaped non-root keys untested. F-05 Suggestion: avoid allocating vocabulary strings. F-06 Low (from the mutation table): edit error precedence unspecified |
| 2 | `APPROVED` | 9 to 10 | F-01 to F-06 resolved. F-07 Suggestion: mistyped duplicate values tested only for `blocks`. F-08 Suggestion: README cited a stale ADR range. F-09 Suggestion: whitespace after a closing brace untested for `MissingMember` |

Fable's ruling on F-01: `decode` must report a syntactic error if and only if the input is not one well-formed JSON value, so hosts can tell corrupt bytes from schema problems. Opus implemented it as a syntax pass before the shape is read and reported 36 of 36 mutants caught.

Disposition of round 2 suggestions: all three accepted. Fable applied them after approval as test-only and documentation-only changes (four duplicate-key cases, four whitespace cases, the README wording, and an ADR-006 citation in `docs/architecture.md`), then confirmed the two mutants Neon reported as surviving the default run are now caught.

**Outstanding issues.** None for this item. Carried forward: input nested deeper than 128 containers reports `MalformedJson`, and P1-05 should decide whether limits get their own error. The decode property test's oracle and the decoder are separate parsers from the same standard library.
