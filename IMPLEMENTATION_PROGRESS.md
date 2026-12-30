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

Open question for P1-03: how a React Native app hosts the core on iOS and Android. Candidates are a native library reached through the React Native native-module interface, or the web build inside a web view. Whether the React Native JavaScript engine can run WebAssembly directly must be checked, not assumed.

## Work items

Status values: `Pending`, `In Progress`, `Under Review`, `Remediation`, `Verified`, `Completed`, `Blocked`.

Acceptance criteria for pending items are the requirement text. They are refined into testable criteria in the item's detail section when the item is prepared.

### Phase 1: Blood Core, Schema & Bridge Proof

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| P1-01 | Headless Blood core | — | Completed | `b10d7e8` |
| P1-02 | Versioned document schema (parent of P1-02a and P1-02b) | P1-01 | In Progress | |
| P1-02a | Versioned envelope, stable block IDs and format specification | P1-01 | Completed | Recorded with the next commit |
| P1-02b | Attributes, direction, language and extension data | P1-02a | Pending | |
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
