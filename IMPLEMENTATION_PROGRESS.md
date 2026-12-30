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

### Commit conventions

Set by the project owner on 2026-12-31.

- Commit messages carry no AI attribution (see `AGENTS.md`).
- Neon drafts each commit message. Fable reviews it and commits.
- The history was rebuilt in logical groups on 2026-12-31 at the owner's request, keeping all code. Hashes from before that date no longer exist.
- An item's commit cannot contain its own hash, so the hash is recorded here with the next commit.
- `README.md` stays a few plain lines about the project's aim. Work items do not add to it; detail belongs in `docs/`.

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
| ADR-007 | Two ecosystems, one core. Applications built with Blood add `bloodyrich` as a Blood package and compile it in; desktop (macOS, Linux, Windows) comes first. JavaScript and TypeScript applications install an npm package that runs the core as WebAssembly; the web and React Native come first, and a JavaScript desktop app uses the same package. The split is by ecosystem, not by device. No native shared library is planned for Linux or Windows. | Clarified by the project owner on 2026-12-31: "desktop applications built using Blood can have a rich text editor inside"; "in the normal JavaScript ecosystem, we have wasm". | P1-03, Phase 4 |
| ADR-008 | The stored format contains no text offsets. Text is stored as runs that carry their own marks. | Offsets would need a unit, and hosts disagree (UTF-8 bytes in Blood, UTF-16 in JavaScript, Swift and Kotlin strings). A format without offsets cannot be misread across devices. | P1-02a |
| ADR-009 | Each document has exactly one schema-level representation. Optional members are omitted when empty and refused when present but empty; marks have one order. JSON-level presentation (whitespace, member order, escape spelling) stays free on input. | Byte-identical output for equal documents gives cheap change detection, idempotent saves and cross-platform parity fixtures. Extends the P1-01 ruling to refuse non-normalized input. | P1-02a |
| ADR-010 | The envelope carries `format` and an integer `version`. The reader resolves both before reading the shape, whatever the member order, and reports an unsupported version as its own error class. Version 1 is unreleased and may gain vocabulary until the MVP release. | P1-07 must tell an unsupported version from unknown nodes in a known version. A newer document must never be reported as an unknown member. | P1-02a |
| ADR-011 | Block IDs are opaque validated tokens (1 to 64 characters of `A-Z`, `a-z`, `0-9`, `_`, `-`), unique within a document and supplied by the caller of a model edit. Generating them belongs to the editor layer in Phase 2, seeded by the host. The stored format holds no document ID or revision. | The core is pure and has no entropy. Document identity and revisions are owned by the host database (P3-01, P3-02), and an embedded ID would go stale when a host copies a row. | P1-02a |
| ADR-012 | Blocks form a tree: a block may hold inline `content` and child blocks in `children`, and each kind says which it allows. Per-kind data lives in `attrs`. Names defined by the core have no dot; names owned by extensions contain one. `children` and attributed marks are reserved in the specification until a kind or mark needs them. An inline node with `text` is a text run; a future non-text inline node carries `kind` (and optional `attrs`) and no `text`. | Nested lists, quotes, tables and callouts all need nesting. The naming rule keeps future core vocabulary from colliding with extensions and lets a reader classify an unknown name. | P1-02a, P1-02b |
| ADR-013 | Attributes live in one optional `attrs` object on the document and on each block. A name without a dot is core vocabulary and is validated by the core; a name with a dot is an extension attribute and holds a generic value that the core keeps intact. The separate `ext` member reserved in P1-02a is dropped. | One mechanism serves typed attributes and extension data. The dot already tells a reader which kind a name is, so a second container would only add a second way to store the same thing. | P1-02b |
| ADR-014 | Extension values are null, booleans, integers from -(2^53 - 1) to 2^53 - 1, strings, lists and maps with unique keys, nested at most 32 containers deep. Fractions and exponents are refused. Map keys are written in ascending byte order. | A JavaScript host reads every JSON number as a double, so only this integer range survives every device exactly, and only an integer has a single spelling. Sorted keys keep equal documents byte-identical. The depth bound keeps every document the model can build readable by its own decoder. | P1-02b |
| ADR-015 | Text direction is a block attribute `dir` with the values `ltr` and `rtl`. An absent `dir` means the direction follows the block's text. The document has no direction attribute. | One level means one representation: a document default plus a block override would need a third value to say "automatic" and would give two spellings of the same state. A default for new blocks is editor configuration, not content. | P1-02b |
| ADR-016 | Language is `lang` on the document and on blocks, holding a BCP 47 tag in lowercase whose shape is checked (subtags of 1 to 8 letters or digits joined by hyphens, starting with a letter subtag, at most 64 bytes). A block without `lang` inherits the document's. The registry is not consulted. | Tags are case-insensitive, so lowercase is a valid tag and gives one spelling. Checking the registry would tie stored documents to a table that changes. | P1-02b |
| ADR-017 | The C ABI lives in its own workspace member, `bridge/` (package `bloodyrich_bridge`), the only package that declares `ffi`. Every exported symbol starts with `bloodyrich_`. A document is an opaque `u64` handle. Text and JSON cross the boundary as UTF-8 bytes with a length, in buffers the caller owns; saving is two calls (ask the length, then copy). Every call returns an `i32` status from a fixed numbered table in which success is non-zero and `0` is never returned: a native Blood library returns `0` when its entry wrapper refuses a call, so `0` can only mean the call did not complete. No Blood memory, pointer or enum layout is visible to the host. | The core stays pure (ADR-002). Caller-owned buffers work the same on native targets and in Wasm linear memory, and leave no question about who frees what. Numbered statuses survive the core adding or reordering error kinds. | P1-03a |
| ADR-018 | The P1-03 ABI is a proof surface: load, a text insertion, a mark edit, save, free and a version query. It reports `bloodyrich_abi_version()` and is not stable until Phase 4 designs the full bridge. Every target runs the same fixture (one input document, one fixed edit script, one expected output) and must produce identical bytes. | P1-03 has to show that one document survives every target, not design the final API. One fixture turns "works on each platform" into "byte-identical on all platforms", which is the product's core promise. | P1-03a, P1-03b |
| ADR-019 | A React Native app hosts the core as a native library behind a native module: a static library on iOS and a shared library on Android, both exporting the bridge ABI. The npm package uses WebAssembly on the web and in JavaScript desktop apps, and the native library on React Native. Running the Wasm build inside React Native's JavaScript engine is not relied on. | React Native's engine (Hermes) has long had no `WebAssembly` global. Reports from 2026 say newer versions are gaining it, but nothing here has measured it on a device, and an app cannot choose its users' engine version. The native route works on every version and is the one P1-03b proves on the iOS simulator and the Android emulator. Phase 4 may measure Wasm in the engine as an alternative. | P1-03b, Phase 4 |

The open question from ADR-007 (how a React Native app hosts the core) is settled by ADR-019. Whether the React Native JavaScript engine can run WebAssembly directly remains unmeasured and is not assumed.

## Work items

Status values: `Pending`, `In Progress`, `Under Review`, `Remediation`, `Verified`, `Completed`, `Blocked`.

Acceptance criteria for pending items are the requirement text. They are refined into testable criteria in the item's detail section when the item is prepared.

### Phase 1: Blood Core, Schema & Bridge Proof

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| P1-01 | Headless Blood core | — | Completed | `b10d7e8` |
| P1-02 | Versioned document schema (parent of P1-02a and P1-02b) | P1-01 | Completed | See P1-02a and P1-02b |
| P1-02a | Versioned envelope, stable block IDs and format specification | P1-01 | Completed | `1f51ac0` |
| P1-02b | Attributes, direction, language and extension data | P1-02a | Completed | `7a44706` |
| P1-03 | Platform bridge proof (parent of P1-03a and P1-03b) | P1-02 | Blocked (Windows) | |
| P1-03a | Bridge ABI, shared fixture, Blood desktop proof on macOS and Wasm proof in Node | P1-02 | Completed | `3170280` |
| P1-03b | Remaining targets (Linux, Windows, browser, iOS, Android), platform matrix and React Native hosting decision | P1-03a | Completed | recorded with the next commit |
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

### P1-02a — Versioned envelope, stable block IDs and format specification

**Requirement (parent P1-02).** Define a versioned format for blocks, text, marks, attributes, text direction, language, stable IDs, and extension data; exclude UI state (focus, selection, toolbar config).

**Split.** P1-02a covers the envelope, versioning, block IDs, the canonical-form rules and the written specification. P1-02b adds attributes, direction, language and extension data. The parent checkbox is ticked when both are complete.

**Acceptance criteria.**

1. `encode` writes `format`, `version` 1, then `blocks`; each block has `id`, `kind`, and `content` when it has runs; each run has `text`, and `marks` when it has any. Output is byte-identical for equal documents.
2. `decode` resolves `format` and `version` before the shape, whatever the member order. A wrong format and an unsupported version are distinct typed errors that win over every schema error. The P1-01 syntax contract still holds.
3. Every block has a validated ID. IDs are unique within a document, on decode and on every edit. Invalid and duplicate IDs are typed errors with exact offsets.
4. A caller can read a block's ID and find a block by ID. IDs survive edits to other blocks, text edits, mark edits and round trips.
5. Empty optional members are refused on decode with a typed error.
6. `docs/format.md` specifies version 1: envelope, blocks, runs, marks, IDs, canonical form, error classes, what is reserved, and that UI state is never stored. Every rule in it is exercised by a test.
7. A test proves the encoder emits only specified members for arbitrary documents.
8. Tests cover every new error kind with exact offsets, the precedence between error classes, property tests extended to IDs, and mutation checks.
9. `blood test`, `blood test --release`, fuzzing, `blood check`, `blood lint` and `git diff --check` pass; README and docs match.

**Implementation summary.** Astra implemented the item. Blocks carry a validated `BlockId` (`BlockId.from_str`, `as_str`, `Block.id`, `Document.block_index`), and `Document.insert_paragraph` takes the ID from the caller and refuses a duplicate. `encode` writes the envelope and omits empty optional members. `decode` runs three passes: whole-input syntax, an allocation-free scan of the root that resolves `format` and then `version`, then the schema in reading order with a B-tree set for ID uniqueness. `docs/format.md` is the written specification.

**Testing and verification.** Final verification by Fable on 2026-12-31, after the last change:

| Check | Result |
| --- | --- |
| `BLOOD_NO_VERDICT_CACHE=1 blood test` | exit 0, 51 of 51 passed |
| `BLOOD_NO_VERDICT_CACHE=1 blood test --release` | exit 0, 51 of 51 passed |
| `blood test --fuzz 45s` | exit 0; 11,514, 142 and 3,025 guided cases for the arbitrary-bytes, edit-sequence and schema-error properties |
| `blood check` | `ok: check` |
| `blood lint` | 0 findings |
| `git diff --check` | clean |
| Fable's injected bugs (scratch copy) | 6 of 6 caught by the default run: version 0 accepted; duplicate `version` ignored; any format string accepted; a duplicate ID reported as invalid; ID lookup failing in a one-block document; a wrong expectation planted in the new control-character test to show it is not vacuous |

Behavior to test mapping:

| Behavior | Tests |
| --- | --- |
| Canonical output, member order, omitted optional members | `a JSON round trip preserves Unicode and formatting boundaries`, `empty document encodes without placeholders`, `format example preserves marked and plain text and an empty paragraph`, wire-shape check inside `edit sequences match IDs, text, marks and canonical JSON after each step` |
| String escapes | `canonical string escapes preserve every scalar`, `every control character below U+0020 has one canonical escape`, `characters outside the escape list are written directly` |
| Envelope before shape | `format precedes version and both precede schema errors`, `every envelope error wins over schema errors on either side`, `only root members count as the envelope`, `version accepts only unsigned integer tokens and preserves unsupported values` |
| ID grammar, uniqueness, lookup, stability | `block IDs accept exactly one to 64 ASCII token characters`, `IDs are validated after unescaping and compared byte for byte`, `a duplicate ID fails at the second value even before a later error`, `ID lookup follows edits and removal frees the ID`, `duplicate IDs fail atomically after checking the insertion index` |
| One schema representation | `empty optional arrays must be omitted`, `noncanonical marks and empty runs are rejected on load`, `adjacent runs must differ in marks` |
| Reserved forms refused | `reserved forms and the old runs member are refused` |
| Syntax contract | `the first syntax error in reading order is reported`, `a number or literal must end where its token can end`, `schema errors are reported exactly and only for well-formed JSON`, `arbitrary bytes and mutated documents decode safely` |

Across the item, the three seats injected 18 (Astra), 26 and 25 (Neon, two rounds), 9 (Opus) and 6 (Fable) bugs. Every non-equivalent one is caught by the default run in the final tree.

**Review outcome.**

Round 1 (Neon): `CHANGES REQUIRED`. No production defect found. Seven of nine acceptance criteria passed; criteria 6 and 8 failed on test and specification gaps. Scores were 8 to 10, with test completeness at 8. Neon's own checks passed: 45 tests in dev and release, a 60-second fuzz run, a 2,000-seed release sweep of the three properties, `blood check`, `blood lint`, and cross-package probes confirming that an invalid ID or a document with duplicate IDs cannot be constructed from another package. Of 26 new mutants, 21 were caught, 2 were equivalent and 3 survived.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-01 | Low | No deterministic test that a duplicate `version` wins over an earlier schema error, or that nested `format` and `version` keys are ignored by the envelope pass. One mutant survived the default run. | Accepted. Opus. |
| F-02 | Low | The specification does not say which duplicate is reported when an envelope field appears three or more times. | Accepted. Opus. |
| F-03 | Suggestion | The property test's oracle routes any `format` or `version` key to the envelope buckets, which is sound only by accident for nested objects. | Accepted. Opus. |
| F-04 | Suggestion | ID tests miss two ASCII neighbors (`,` and `^`); escape tests do not assert that DEL and U+2028 are written directly. | Accepted. Opus. |
| F-05 | Suggestion | The specification does not reserve how a future non-text inline node is told apart from a text run. | Accepted. Opus. Recorded in ADR-012. |
| F-06 | Low | Raised by Fable: the `LenderKilled` note in `docs/learnings.md` is imprecise about when it occurs. | Accepted. Opus. |

Round 1 remediation (Opus): all six findings resolved with test and documentation changes only; no production code changed. The suite grew from 45 to 50 tests. New tests cross nine envelope faults with five sets of schema faults on either side, pin that only root members count as the envelope, check every byte from 0 to 127 as a one-character ID, and assert that characters outside the escape list are written directly. The property generator now routes faults by an explicit root or nested scope and draws `format` and `version` as nested extra members. The three mutants that survived round 1 are caught by the default run.

Fable ruling after remediation: Opus had written the JSON parser's rule for where a number or literal ends into `docs/format.md` as normative (a root `1]` is `MalformedJson` at 0, while `1"a"` is `TrailingContent` at 1). A standard-library quirk must not become part of the format contract. The specification now says that boundary follows the parser and that hosts should treat the three syntax kinds as one class. The test stays as a change detector for toolchain upgrades, and `docs/learnings.md` records the behavior.

Round 2 (fresh Neon): `APPROVED`. All nine acceptance criteria pass and all six round 1 findings are resolved. Scores: 10 in eleven dimensions, 9 in architecture and design and in edge case coverage. 25 of 25 mutants caught by the default run, including the three round 1 survivors. Neon agreed with the Fable ruling on the parser boundary.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-07 | Suggestion | "another character" in the specification's syntax paragraph does not cover a glued invalid byte such as `1\xff`. | Accepted. Fable reworded it and added the case to the parser change-detector test. |
| F-08 | Suggestion | Only 7 of the 32 control characters below U+0020 had their canonical escape asserted. | Accepted. Fable added `every control character below U+0020 has one canonical escape`. |

Fable applied F-07 and F-08 after approval as test-only and documentation-only changes. Neon did not re-review them; Fable confirmed the new test fails when its expectation is wrong.

**Outstanding issues.** None for this item. Carried forward: the boundary between a malformed token and trailing content follows the standard library's JSON parser and is pinned by a test, so a toolchain upgrade that moves it needs review. `BlockId` derives only `Eq`; ordering or hashing can be added without a breaking change if a later item needs IDs as map keys.

### P1-02b — Attributes, direction, language and extension data

**Requirement (parent P1-02).** Define a versioned format for blocks, text, marks, attributes, text direction, language, stable IDs, and extension data; exclude UI state (focus, selection, toolbar config).

**Scope.** The second half of P1-02. Adds the `attrs` object to the document and to blocks, the core attributes `dir` and `lang`, extension attributes, and the generic value model they hold (ADR-013 to ADR-016). Attributed marks, inline language spans, child blocks, new kinds and marks, preserving unknown core vocabulary (P1-06), registering and validating extensions (P1-08) and size limits (P1-05) stay out.

**Acceptance criteria.**

1. `encode` writes an optional `attrs` object after `version` on the document and after `kind` on a block, with names in ascending byte order, and omits it when empty. `decode` refuses an empty `attrs`.
2. A block's `dir` is `ltr` or `rtl`; absent means automatic. Any other value, and `dir` on the document, is a typed error.
3. `lang` is accepted on the document and on blocks when it matches the documented tag shape in lowercase. Anything else is a typed error.
4. A name with a dot is an extension attribute when it matches the documented grammar. Its value is kept intact through decode, encode and every edit. An unknown name without a dot is refused.
5. Values follow ADR-014. Every violation (fraction, exponent, out-of-range integer, duplicate key, too deep) is a typed error with an exact offset. No document the public API can build encodes to bytes that `decode` refuses.
6. The public API reads and changes every attribute through validated, sealed types. Another package cannot construct an invalid language, extension name or value. Failed edits leave the document unchanged, with a documented error order.
7. `docs/format.md` specifies all of the above with byte-exact examples, and every rule in it is exercised by a test.
8. The wire-shape test, the edit-sequence property and the decoder contract property cover attributes and values. Mutation checks are reported.
9. `blood test`, `blood test --release`, fuzzing, `blood check`, `blood lint` and `git diff --check` pass. `docs/` matches the code.

**Implementation summary.** Astra implemented the item; Opus reshaped part of the public API in remediation. Sealed types `Direction`, `Language`, `ExtensionName` and `Value` live in `core/model/attributes.blood` and `core/model/value.blood`. The document and blocks expose their language (`Option<view Language>`), direction (blocks only) and extension attributes, with setters where `.None` clears and `.Some(Value.null())` stores an explicit null. A value is inspected through `Value.view`, which lends a `Value.View` of borrowed strings and slices, and `Value.get_view` looks up a map key. Extension entries and map entries are kept as sorted vectors and each value caches its depth. `core/codec/attributes.blood` reads `attrs` with the name checked before uniqueness and the value last, and bounds recursion by the depth limit. The encoder merges the core names into the sorted extension names as it writes.

**Testing and verification.** Final verification by Fable on 2026-12-31, after the last change:

| Check | Result |
| --- | --- |
| `BLOOD_NO_VERDICT_CACHE=1 blood test` | exit 0, 75 of 75 passed |
| `BLOOD_NO_VERDICT_CACHE=1 blood test --release` | exit 0, 75 of 75 passed |
| `blood test --fuzz 45s` | exit 0; 13,420, 1,734, 195 and 4,517 guided cases across the four properties |
| `blood check` | `ok: check` |
| `blood lint` | 0 findings |
| `git diff --check` | clean |
| Fable's injected bugs (scratch copy) | 8 of 8 caught by the default run: a valid 64-byte language tag refused; the 3-byte name `a.b` refused; a duplicate `lang` accepted; decoded booleans inverted; `set_language` ignored; document attributes never written; the depth bound at 31; the depth bound at 33 |

Behavior to test mapping:

| Behavior | Tests |
| --- | --- |
| `attrs` position, order and omission | `format examples preserve a right-to-left paragraph and nested extension data`, `attribute and map order uses unescaped UTF-8 bytes across all names`, `long attribute names and map keys retain order across tree splits`, wire-shape check inside the edit-sequence property |
| Direction | `only a block accepts direction and only the two lowercase strings`, `attribute names and strings may be spelled with escapes` |
| Language | `language checks every ASCII byte and both subtag and whole tag lengths`, `effective language is the block's override, else the document's, else none`, `a block language equal to the document's stays explicit` |
| Extension names and lookup | `extension names check every ASCII byte and require nonempty segments`, `extension lookup replacement and removal follow canonical order` |
| Value model | `integer constructors include both safe endpoints only`, `extension numbers require plain safe integers and reject negative zero`, `depth counts containers on the longest path including empty leaves`, `both owners accept 32 containers and refuse the opening of the 33rd`, `values expose every payload and compare by ordered contents`, `map lookup finds every key and none of its neighbors`, `constructed extension values round trip with fixed canonical bytes` |
| Decode errors and precedence | `attribute errors point to values after unescaping at both levels`, `attribute members follow schema order including repeated attrs and unsupported kinds`, `schema errors are reported exactly and only for well-formed JSON` |
| Edits keep attributes and fail atomically | `attribute edits distinguish absent overrides and explicit null`, `attribute edits in a middle or last block change that block alone`, `nested extensions and overrides stay with their paragraph through every edit`, `bad block attribute indices leave all data unchanged`, `each stored override participates in equality even when it matches the default`, `edit sequences match IDs, text, marks and canonical JSON after each step` |

Across the item, the seats injected 22 (Astra), 28 and 26 (Neon, two rounds), 8 kinds re-created by Opus and 8 (Fable) bugs. Every one is caught by the default run in the final tree.

**Review outcome.**

Round 1 (Neon): `CHANGES REQUIRED`. No functional defect found. Eight of nine acceptance criteria passed; criterion 7 failed on two specification rules without a deterministic test. Scores were 8 to 10, with 8 in idiomatic Blood, ownership, unit test quality and test completeness. Neon's own checks passed: 71 tests in dev and release, a 60-second fuzz run, 2,000 release seeds for each of four properties, `blood check`, `blood lint`, cross-package sealing probes, and release timings of 7 to 8 ms to decode 10,000 adversarial attributes or map keys. Of 28 new mutants, 27 were caught (3 only by seeded properties) and 1 survived. Neon agreed with ADR-013 to ADR-016 and judged that P1-02a and P1-02b together satisfy the parent requirement.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-01 | Medium | `Document.language` and `Block.language` return `view Option<Language>`, so a caller cannot forward the tag as a borrowed string (`view_escapes`). | Accepted. Opus. |
| F-02 | Low | An escaped `ltr` is untested; a mutant comparing it by raw bytes survives. | Accepted. Opus. |
| F-03 | Low | No deterministic test that a block language equal to the document's is kept, or that block attribute edits reach a block other than the first. | Accepted. Opus. |
| F-04 | Suggestion | `Value.Data` exposes `Vec` in a public enum, tying the API to the storage. | Accepted. Opus. |
| F-05 | Suggestion | The decoder contract generator no longer reaches `MarkOrder`; document attribute edits never run on an empty document in the edit-sequence property. | Accepted. Opus. |
| F-06 | Suggestion | When child blocks arrive, block nesting plus the 32-container value bound must fit the 128-container syntax limit. | Accepted. No code now; carried forward to P1-05. |
| F-07 | Low | Raised by Fable: the error structs `InvalidLang` and `InvalidName` do not follow the `InvalidBlockId` pattern. | Accepted. Opus renames them to `InvalidLanguage` and `InvalidExtensionName`. |
| F-08 | Low | Raised by Fable: the specification does not say that future core attribute values come from the same value model, which P1-06 needs to preserve unknown ones. | Accepted. Opus. |

Round 1 remediation (Opus): all findings resolved. The suite grew from 71 to 75 tests. The language accessors now return `Option<view Language>`, so a caller in another package can forward the tag without copying. The value's storage is private; `Value.view` lends a `Value.View` of borrowed strings and slices in place of `Value.Data`. The error structs are `InvalidLanguage` and `InvalidExtensionName`. New deterministic tests cover an escaped `ltr`, a block language equal to the document's, attribute edits on the middle and last of three blocks, the lone names `.` and `..`, and a duplicate key at the depth limit. The decoder contract generator reaches every non-syntax error kind at least 23 times in 2,000 seeds. The specification states that future core attribute values use the same value model.

Fable change after remediation: Opus added a borrowing map lookup named `Value.get`. Blood's naming guide reserves `get` for a lookup that fails and clones and `get_view` for one that borrows and returns an option, so it is `Value.get_view`.

Round 2 (fresh Neon): `APPROVED`. All nine acceptance criteria pass, all round 1 findings are resolved, and Neon judged that P1-02a and P1-02b together satisfy the parent requirement. Scores: 10 in eleven dimensions, 9 in architecture and design and in performance. 26 of 26 mutants caught by deterministic tests, including the round 1 survivor. Neon re-measured the generator (every non-syntax error kind at least 23 times in 2,000 seeds), confirmed sealing with 19 negative cross-package probes, and agreed with the `Value.get_view` rename.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-09 | Suggestion | `docs/architecture.md` said the value's storage can change without breaking callers, but `Value.View` commits lists and maps to contiguous slices. | Accepted. Fable narrowed the sentence. |

Fable applied F-09 after approval as a documentation-only change.

**Outstanding issues.** Carried forward to P1-05: once blocks can nest, `4 + 2 × block depth + 32` JSON containers must stay within the 128-container syntax limit, or a document the model can build would be refused on load.

### P1-03a — Bridge ABI, shared fixture, Blood desktop proof on macOS and Wasm proof in Node

**Requirement (parent P1-03).** Prove loading, editing, and saving one document on every target: inside a Blood desktop application on macOS, Linux, and Windows, and through a minimal Blood bridge on web (Wasm), iOS, and Android; record supported architectures and build types.

**Split.** P1-03a designs the minimal C ABI, the shared fixture and the two host-side proofs that run on this machine without emulators: a Blood desktop program on macOS and the Wasm bridge in Node. P1-03b carries the same fixture to Linux, a browser, the iOS simulator, an Android emulator and Windows, records the platform matrix and settles how React Native hosts the core. The parent checkbox is ticked when both are complete; any target that cannot be executed is recorded as `Blocked` with the commands attempted, and the checkbox then stays open.

**Host tooling probed on 2026-12-31.** `blood build` supports `--emit exe|cdylib|staticlib`, `--emit-header` and `--target`. State between exported calls is held through `std.hot` boxes behind `u64` handles. Wasm scratch memory is `blood_alloc` and `blood_free`. Node v26.13.0 and Bun are installed. One iOS simulator device (iPhone 17 Pro Max), three Android virtual devices and Docker (linux/aarch64) are available for P1-03b.

**Acceptance criteria.**

1. A workspace member `bridge/` exports the proof ABI of ADR-017 and ADR-018, with a generated C header checked in or reproducibly generated, and the core package unchanged in purity (`caps: []`, no `ffi`).
2. Every exported function is total over argument values: unknown, stale or freed handles, zero-length and short buffers, invalid UTF-8, out-of-range indices and offsets all return a documented status and leave the document unchanged. Breaking the pointer contract (a null output pointer, a null pointer with a non-zero length, overlapping writable ranges, a length that wraps the address space) is refused by Blood's entry wrapper before the function runs; `docs/bridge.md` documents how each host detects that, and the host proofs exercise it. No status the bridge returns can be mistaken for a refused call.
3. Decode and edit failures map to a fixed, documented, numbered status table, with the decode error offset available to the host. A test fails if a core error kind is added without a number.
4. A shared fixture (input document, edit script, expected output) exercises text with multi-byte characters, marks, a block language and direction, and an extension attribute.
5. A Blood program that depends on the core package loads the fixture input from a file, applies the edit script, saves, and the saved bytes equal the expected output. It is built and run on macOS arm64.
6. The bridge built for `wasm32` loads, edits and saves the fixture from a Node script, and the saved bytes equal the same expected output. The same script checks the failure statuses a host is most likely to hit.
7. The bridge built as a native shared library on macOS arm64 passes the same fixture from a C program, including the trap-record check after every call.
8. One command per target reproduces each proof from a clean checkout and exits non-zero on any mismatch. Build artifacts are not committed.
9. Bridge unit tests cover every export and every status. `blood test`, `blood test --release`, `blood check` and `blood lint` pass for the whole workspace, and `docs/` describes the ABI.

**Implementation summary.** Astra implemented the item with no change to the core. `bridge/` (package `bloodyrich_bridge`, `caps: []`) exports eight functions: version query, load, insert text, add mark, remove mark, save length, save and free. Documents live in shared `std.hot` boxes behind `u64` handles. `bridge/status.blood` is the one source of the status table (1 for success and 2 to 6 for the bridge, with 0 reserved, 100 to 124 for decode kinds, 200 to 204 for edit errors), mapped through exhaustive matches. `proof/desktop/` is a Blood program that loads, edits and saves a file through the core. `proof/fixture/` holds the shared input, expected output and edit script. `proof/wasm.mjs` and `proof/native.c` are the host harnesses, and `proof/run.sh <target>` builds into the ignored `dist/` and runs each proof.

**Testing and verification.** Fable's final run on 2026-12-31 (macOS arm64, Blood 0.0.26, Xcode clang, Homebrew LLD 23.1.8, Node 26.13.0, Bun 1.4.4), every command with exit code 0:

| Check | Result |
| --- | --- |
| `BLOOD_NO_VERDICT_CACHE=1 blood test` from the root, from `bridge/` and from `proof/desktop/` | 91 of 91 passed each time |
| `BLOOD_NO_VERDICT_CACHE=1 blood test --release` | 91 of 91 passed |
| `blood test --fuzz 45s` | all five properties passed (11,080, 3,766, 1,917, 1,105 and 203 cases) |
| `blood check`, `blood lint` | ok, 0 findings |
| `git diff --check`, `git diff --exit-code -- core/` | clean; the core is unchanged |
| `proof/run.sh desktop` | `PASS desktop macOS/arm64 release` |
| `proof/run.sh node`, and again with `BLOOD_WASM_LD` unset | `PASS node wasm32-unknown-unknown on macOS/arm64 release` |
| `proof/run.sh bun` | `PASS bun wasm32-unknown-unknown on macOS/arm64 release` |
| `proof/run.sh native` | `PASS native macOS/arm64 release` |
| `proof/run.sh native-asan` | `PASS native-asan macOS/arm64 release+asan` |
| `proof/run.sh header-check` | `PASS header-check macOS/arm64 awk` |
| Fable's injected bugs (scratch copy) | 8 of 8 caught by the default run, and an unchanged copy passes: save length off by one; invalid UTF-8 accepted; the bold number mapped to italic; two statuses sharing a number; the decode offset not written; the result of free inverted; the desktop mark range one byte short; mark edit errors swallowed |

What these proofs show and do not show: the desktop program and the native library ran on macOS arm64 only, and the Wasm module ran in Node and Bun on the same machine. No Linux, Windows, browser, iOS or Android run exists yet; those belong to P1-03b.

Behavior to test mapping:

| Behavior | Tests and proofs |
| --- | --- |
| Status numbers are fixed, and success is never zero | `proof ABI 1 pins every status and mark number`, `no status shares the number reserved for a call that did not complete`; `proof/native.c` checks that a refused call returns the reserved zero with a trap code |
| Decode failures report a status and offset and publish nothing | `load returns every decode status and byte offset without publishing a handle`, `exported load preserves a live handle on decode failure`, `refused publication leaves the handle untouched` |
| Edits through handles match the core, and refused edits change nothing | `exports apply the fixture edits`, `exports validate even empty edits and reject errors atomically`, `each mark can be added and removed on a later block`, `bridge operations match the core after each step` (fuzzed), `bridge handles match the core after each step` |
| Handles: unknown, stale, freed, reused | `exports reject unknown and stale handles on every operation`, `many live handles retain independent edits across slot reuse` |
| Saving writes complete bytes or nothing | `save writes only complete canonical bytes and leaves spare capacity alone`, both step properties |
| The desktop program saves the exact fixture, exits 1 on every failure and never touches the output then | `the core derives the exact expected fixture from the input`, `the program saves exactly the expected fixture`, `every failure exits 1 and leaves the output alone`, `proof/run.sh desktop` |
| One fixture, identical bytes on every target | `proof/run.sh desktop`, `node`, `bun`, `native`, `native-asan` |
| Pointer-contract violations are detected by the host | `proof/native.c` (null output, null text with a length, a wrapping length, overlapping outputs), `proof/wasm.mjs` (the same as exceptions, plus a `Number` for a 64-bit argument) |
| The C header carries every constant | `proof/run.sh header-check` |

Across the item, the seats injected 15 (Astra), 20 and 20 (Neon, two rounds), 8 (Opus) and 8 (Fable) bugs. All bridge and desktop bugs are caught in the final tree. Two of Neon's round 2 script bugs were not: constants emitted after the header guard, now caught by `header-check`, and the runner overriding a caller's `BLOOD_WASM_LD`, which no target checks.

**Review outcome.**

Round 1 (Neon): `CHANGES REQUIRED`. Neon re-ran every check with exit code 0 (88 tests in dev and release, `blood check`, `blood lint`, a 30 second fuzz run, and all five proof targets), confirmed that corrupting the expected output fails all five targets, and found no memory-safety defect in a hostile C and JavaScript audit of the boundary under release and AddressSanitizer builds. 19 of Neon's 20 injected bugs were caught. Scores were 8 for requirements completeness, maintainability and test completeness, and 9 or 10 elsewhere.

| ID | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| F-01 | Low | `proof/run.sh` always defaults `BLOOD_WASM_LD` to an Apple Silicon Homebrew path, which breaks hosts where `wasm-ld` is only on `PATH`. | Accepted. Remediation. |
| F-02 | Low | `proof/header.awk` silently drops a constant declared `pub const` or bare `const`. | Accepted. Remediation. |
| F-03 | Low | Criterion 2 said no input reaches a trap, which is false for pointer-contract violations; the Wasm trap behaviour is thinly documented and untested. | Accepted. Fable reworded criterion 2 above; documentation and harness go to remediation. |
| F-04 | Low | Fixture tests use paths relative to the working directory and fail when `blood test` runs from a member directory. | Accepted. Remediation. |
| F-05 | Low | The desktop program's error exits and its promise not to overwrite output on failure are untested (the surviving injected bug). | Accepted. Remediation. |
| F-06 | Suggestion | Let the property test also draw invalid UTF-8, invalid marks and short save buffers. | Accepted. Remediation. |
| F-07 | Suggestion | Success is `0`, and a native Blood library also returns `0` when it refuses a call. Neon suggested deciding in Phase 4. | Accepted now, not deferred. This was Fable's own instruction to the implementer and it is cheaper to correct before any host is written against it. Success becomes non-zero and `0` is reserved (ADR-017 amended). |

Round 1 remediation (Opus): all seven findings resolved; the suite grew from 88 to 91 tests. Success is now status 1 and `0` is reserved as `CALL_NOT_COMPLETED`, with the bridge's own errors at 2 to 6. The runner no longer forces a linker path. `header.awk` accepts `priv`, `pub` or bare constants and refuses any other shape, with a `header-check` target. Fixture tests find the workspace root from any member directory. The desktop logic moved into `run(args)`, tested in memory across ten failure cases with and without an existing output file. The property tests also draw invalid UTF-8, invalid mark numbers and short buffers against literal statuses. Both hosts provoke pointer-contract violations.

Opus also measured two Wasm limits: every trap leaks stack space in the instance (one instance failed every later call after about 7,260 traps), and a trap while a document is borrowed (reachable with a text pointer past the end of memory) leaves that handle refusing every call, including free.

Fable change after remediation: `docs/bridge.md` first said the instance still works after a trap and then listed those limits. It now gives one rule: treat a Wasm trap as a host bug, replace the instance and reload from the last saved bytes.

Round 2 (fresh Neon): `APPROVED`. All nine criteria pass and F-01 to F-07 are closed. Scores: 10 in eight dimensions; 9 in architecture and design, maintainability, test completeness, performance and regression risk. Neon reproduced both Wasm limits (failure at trap 7,265 in Node and Bun), found no leak across 50,000 native traps under AddressSanitizer, and showed that a native trap inside a borrow would also leave the handle stuck, though no valid input reaches one today. Neon agreed that replacing the instance is the right rule and that hardening belongs to P4-01. 18 of 20 new mutants were caught, including every bridge and desktop one.

| ID | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| F-08 | Suggestion | `header-check` did not verify that constants land inside the include guard, or that a missing or repeated guard is refused. | Accepted. Fable fixed it after approval; the surviving mutant now fails `header-check`. |
| F-09 | Suggestion | A trap inside a `std.hot` borrow leaves the handle unusable on Wasm and native. | Accepted for P4-01, no code now. The host rule above covers it for the proof ABI. |

Neon's second surviving mutant (the runner overriding a caller's `BLOOD_WASM_LD`) has no automated check. Fable left it: Neon confirmed the behaviour by hand, and a test would need a fake linker for a three-line convenience.

**Outstanding issues.** None for this item. Carried forward:

- P1-03b: the Wasm build holds at most 1,023 live handles before `HANDLE_UNAVAILABLE`, where the native build held more than 20,000. `proof/wasm.mjs` uses Node-only APIs, so the browser proof needs its own loader around shared logic. `proof/run.sh` and `proof/native.c` assume macOS library naming and `pthread`. Native hosts that call from several threads must pair `blood_thread_enter()` with `blood_thread_leave()` on each.
- P4-01: decide whether the bridge reads and validates host bytes before borrowing a document, so a bad pointer cannot strand a handle; state what a native host does after an internal trap; decide whether the Wasm handle limit and the per-trap stack leak need a runtime change or a documented host rule; saving encodes the document twice (length, then copy).

### P1-03b — Remaining targets, platform matrix and React Native hosting decision

**Requirement (parent P1-03).** Prove loading, editing, and saving one document on every target: inside a Blood desktop application on macOS, Linux, and Windows, and through a minimal Blood bridge on web (Wasm), iOS, and Android; record supported architectures and build types.

**Scope.** Carry the P1-03a fixture, unchanged, to every remaining target this machine can execute, and record honestly what could not be executed. A target counts as proven only when the fixture ran on it and the saved bytes matched. A build that was never run is recorded as built only.

**Host tooling probed on 2026-12-31.** Docker 29.10.2 runs `linux/arm64` natively and `linux/amd64` under emulation. Blood publishes Linux arm64 and x86-64 toolchains (glibc 2.27+, Clang 16+). Chrome and Firefox are installed. Rosetta 2 is installed. One iOS simulator device (iPhone 17 Pro Max, iOS 26.5) and three arm64 Android virtual devices exist. There is no Windows machine, no Wine, and no physical iOS or Android device.

**Acceptance criteria.**

1. Linux arm64: inside a container with Blood 0.0.26 installed from the official release, the workspace tests pass and the desktop program saves the exact expected bytes. The native library proof also runs there.
2. Linux x86-64: the same is attempted under emulation. If the toolchain cannot run there, the row is `Blocked` with the exact command and output.
3. Browser: the Wasm bridge passes the fixture, including the failure statuses and trap checks, in headless Chrome and Firefox. The checks are the same code the Node and Bun proofs run.
4. iOS simulator arm64: the bridge built as a static library passes the fixture from the C host on a booted simulator.
5. Android arm64: the bridge built as a shared library passes the fixture from the C host on a running emulator.
6. macOS x86-64: the desktop program is built for `macos-x64` and run under Rosetta 2, or the row is `Blocked` with the output.
7. Windows: the build is attempted from this machine and the exact result recorded. With no Windows host the row is `Blocked`, and the parent checkbox stays open.
8. One command per target reproduces each proof and exits non-zero on any mismatch. The runner works on macOS and Linux. No build output is committed.
9. `docs/platforms.md` holds the platform matrix: target, architecture, build type, where it ran, the command, the result (`Passed`, `Built only`, `Blocked` or `Unsupported by toolchain`) and tool versions. Nothing is marked `Passed` that was not executed.
10. The React Native hosting decision is recorded (ADR-019) and reflected in `docs/architecture.md`.
11. The P1-03a proofs and all workspace checks still pass, and the core is unchanged.

**Implementation summary.** Astra implemented the item without changing the core, the bridge or the fixture. `proof/run.sh` gained the targets `desktop-x64`, `native-x64`, `chrome`, `firefox`, `ios-sim`, `android`, `linux-arm64` and `linux-x64`; native build logic moved to `proof/native.sh` and the header check to `proof/header-check.sh`. The Wasm checks in `proof/wasm.mjs` now use only Web-standard APIs and are shared by a command-line loader (`proof/cli.mjs`) and a browser page (`proof/browser.html`) driven by a dependency-free runner (`proof/browser.mjs`). `proof/linux/Dockerfile` pins the base image by digest and installs Blood 0.0.26 from the official release archive with a pinned SHA-256; `proof/linux/run.sh` sends only the proof sources into a container with no network and runs the tests, the check and the desktop, native and Node proofs there. `docs/platforms.md` holds the matrix.

**Testing and verification.** Fable's final run on 2026-12-31, every command with exit code 0. Tool versions are listed in `docs/platforms.md`.

| Check | Result |
| --- | --- |
| `BLOOD_NO_VERDICT_CACHE=1 blood test`, and with `--release` | 91 of 91 passed each |
| `blood check`, `blood lint`, `git diff --check` | ok, 0 findings, clean |
| `git diff --exit-code -- core/ bridge/ proof/fixture/input.json proof/fixture/expected.json` | clean; core, bridge and fixture unchanged |
| `/bin/bash -n` (bash 3.2) on the four shell scripts, `node --check` on the three modules | clean |
| `proof/run.sh desktop`, `native`, `native-asan` | `PASS` on macOS arm64 |
| `proof/run.sh desktop-x64`, `native-x64` | `PASS` on macOS x86-64 under Rosetta 2 |
| `proof/run.sh node`, `bun`, `chrome`, `firefox` | `PASS` for the Wasm module in each |
| `proof/run.sh header-check` | `PASS` |
| `proof/run.sh linux-arm64` | `PASS`: machine `aarch64`, Blood 0.0.26, 91 tests, check, desktop, native, native with AddressSanitizer, Node |
| `proof/run.sh linux-x64` | `PASS`: machine `x86_64` (emulated), the same steps |
| `proof/run.sh ios-sim` | `PASS` on the iPhone 17 Pro Max simulator, iOS 26.5 |
| `proof/run.sh android` | `PASS` on an arm64-v8a emulator, API 35 |
| One byte of the expected output changed (scratch copy) | `FAIL` and exit 1 for `desktop`, `desktop-x64`, `native`, `native-x64`, `native-asan`, `node`, `bun`, `chrome`, `firefox` and `android` |
| AddressSanitizer flag removed from the library build (scratch copy) | `native-asan` fails: the library is not linked with the sanitizer |
| `SIGINT` and `SIGTERM` to the browser runner with a hanging stand-in browser | exit 130 and 143, no process and no profile left |

Fable did not repeat the corrupted-output check for `ios-sim` and the two Linux targets; Neon ran it for all of them in both rounds.

Not proven by this item: Windows (no host), Safari (no headless mode), a physical iOS or Android device, Android x86-64 (no toolchain target), the browser and Android proofs started from a Linux host, and any React Native app.

Target to proof mapping:

| Requirement target | Evidence |
| --- | --- |
| Blood desktop application on macOS | `desktop` (arm64), `desktop-x64` (x86-64 under Rosetta 2) |
| Blood desktop application on Linux | `linux-arm64`, `linux-x64` (emulated): workspace tests and the desktop program inside a container |
| Blood desktop application on Windows | `Blocked`: no Windows host; the cross-link fails for lack of the Windows SDK libraries |
| Bridge on web (Wasm) | `chrome`, `firefox`, `node`, `bun`, and Node inside both Linux containers |
| Bridge on iOS | `ios-sim` (static library on the simulator); device library built only |
| Bridge on Android | `android` (shared library on the emulator) |
| Supported architectures and build types | `docs/platforms.md` |

**Review outcome.**

Round 1 (Neon): `CHANGES REQUIRED`. Neon re-ran every target from a clean build, booted both devices, and confirmed that every `Passed` row is real: each binary has the claimed architecture and platform, each browser ran the same check module as Node and Bun, the Linux archive hashes match the official release checksums, and every target fails when one byte of the expected output changes. Every non-passing row reproduced as recorded. Ten of eleven criteria passed; criterion 8 failed on F-02 and F-03. Scores were 8 in requirements completeness, error handling, edge case coverage and resource management, and 9 or 10 elsewhere.

| ID | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| F-01 | Low | Interrupting `proof/browser.mjs` leaves the headless browser running and its temporary profile on disk. | Accepted. Remediation. |
| F-02 | Low | `proof/native.sh` hardcodes the macOS directory of the Android NDK, so the `android` target cannot run from a Linux host. | Accepted. Remediation. |
| F-03 | Low | The Linux AddressSanitizer row is `Passed` but no command from the workspace root runs it. | Accepted. Remediation adds it to both Linux targets. |
| F-04 | Suggestion | Linux defaults for the browser binaries; a clearer message when `adb` is missing. | Accepted. Remediation. |
| F-05 | Low | Raised by Fable from Neon's surviving mutant: `desktop-x64` still printed `PASS … macOS/x86_64` after both the target flag and `arch -x86_64` were removed. A target must verify the architecture it names. | Accepted. Remediation adds an architecture or platform assertion to each cross target. |

Round 1 remediation (Opus): all five findings resolved, and all 14 targets passed again from a clean build. The browser runner now handles `SIGHUP`, `SIGINT` and `SIGTERM`: the browser runs in its own process group, the whole group is stopped, and the runner waits until no process in the group or naming the temporary profile remains before it removes the profile. `proof/run.sh` forwards a signal sent to it alone to the browser runner. The Android compiler path and SDK default follow the host. `native-asan` runs inside both Linux containers. Each cross target checks what it names before running: a thin x86-64 Mach-O for the Rosetta targets, the machine and Blood version inside the container, the simulator platform for iOS, and an AArch64 ELF for Android. Opus also found and fixed a defect the review missed: `proof/run.sh` printed `PASS` when a signal killed it during a build, because the exit trap saw status 0. It now prints `PASS` only after its last line.

Not exercised: the Linux branches for the browser defaults and the Android compiler path were checked with a stubbed `uname`, not on a Linux host. `docs/platforms.md` says so.

Round 2 (fresh Neon): `APPROVED`. All eleven criteria pass and F-01 to F-05 are closed. Scores: 10 in five dimensions and 9 in seven; type safety and ownership not applicable, since no Blood code changed. Neon re-ran all 14 targets, booted both devices, failed every fixture target with one changed byte, re-ran every non-passing row and matched its quoted output, and stressed the signal handling with real Chrome and Firefox, a stand-in that ignores `SIGTERM`, signals in quick succession and a process that cannot be killed (the runner gives up after 7 seconds and still removes the profile). 21 of 22 new mutants were caught.

| ID | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| F-06 | Suggestion | `native-asan` still printed `PASS … release+asan` with the sanitizer flags removed (the surviving mutant). | Accepted. Fable added a check that both the host and the library load the sanitizer runtime; the mutant now fails. |
| F-07 | Suggestion | A signal arriving before the browser is launched still launched it and then stopped it; a `SIGINT` sent to `proof/run.sh` alone during the first milliseconds of Node's startup is ignored, so the run ends at the timeout (still `FAIL`, nothing leaked). | Accepted in part. Fable added the check before launch. The startup window is left as it is: the outcome is already correct, and closing it means remapping signals in the shell. |
| F-08 | Suggestion | A browser helper that left the process group waits two seconds for `SIGKILL`; `ios-sim` does not check the architecture as well as the platform. | Accepted in part. Fable sends the first `SIGTERM` to every matching process. The architecture check is declined: the toolchain has only one simulator target, and the linker already rejects a mismatch. |

Fable applied F-06 to F-08 after approval and re-ran every target; these three edits were not re-reviewed.

Neon's opinion on the parent requirement: P1-03 cannot be ticked while Windows is `Blocked`. The cheapest honest way to close it is a GitHub Actions job on a Windows runner that installs the official Blood 0.0.26 Windows release, runs the tests and the desktop proof, and compares the bytes. That needs a push and a workflow, so it waits for the project owner's decision.

**Outstanding issues.** The parent requirement P1-03 stays open because Windows is `Blocked`. Closing it needs a Windows host: either the project owner approves a GitHub Actions job on a Windows runner (a push and a workflow file), or someone runs the tests and the desktop proof on a Windows machine. Carried forward to Phase 4: the browser and Android proofs have not been started from a Linux host, and Safari has not run the Wasm build.
