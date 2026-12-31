# Implementation Progress

Source of truth for the sequential implementation of [requirements.md](requirements.md). Reconcile this file against `git log` and the source tree before resuming work.

This file holds the current state: the work item table, the item in progress, review outcomes and notes carried forward. Decisions are in the [decision log](docs/decisions.md). Completed items are archived per phase, starting with [Phase 1](docs/history/phase-1.md).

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
| Astra (implementation) | `codex` / `gpt-6.3-astra` | `reasoningEffort: high`; from the delegate after P1-06a's first implementation run, also `serviceTier: priority` (the fast tier), at the owner's request on 2026-12-31 |
| Neon (read-only review) | `antigravity` / `gemini-4-neon` | `thought_level: high` |
| Opus (remediation) | `claudeAgent` / `claude-opus-5-6` | `effort: high` |

All four were reported available by `orchestrator_capabilities` on 2026-12-30 and again on 2026-12-31, before P1-06a and before P1-06b.

### Working rules that keep an item short

P1-06a took five review rounds and most of a day. Nothing was found in the core after round 1; the time went into the playground's tests, repeated full reviews, repeated long runs and one avoidable regression. These rules come from that item and apply to every later one. P1-06b followed them and took an hour and fifty minutes with one review round (implementation about 15 minutes, review 13, the fuzz campaign 55); rules 11 and 12 and the additions to rules 3 and 6 come from it.

1. **The implementer sweeps its own work with injected bugs before handing off.** Every condition, early return, guard and fallback in the non-test code it changed, Blood and JavaScript alike, is broken once in a scratch copy. Each survivor gets a test or a one-line reason why nothing changes. The table is part of the handoff. Three reviews in a row each found one more untested line in `playground/selection.mjs` until this was done.
2. **Round 1 is the only full review.** A later round goes to a fresh Neon with the earlier findings and the diff since the previous round (Fable saves `git diff HEAD` as a patch before each round). It checks that each finding is closed, reviews what changed, reruns the suites the change can affect, and carries forward the scores of dimensions the change cannot affect. It reviews the whole item again only if the change reaches past the files of the findings.
3. **One long fuzz campaign per item.** The implementer runs `blood test --fuzz 30s`. Fable runs the single `--fuzz 300s` campaign (about 55 minutes for 11 properties) in a scratch copy as soon as the Blood sources stop changing, usually while round 1 is under review, and records a hash of the Blood sources with it. The result stands for as long as the hash matches; it is repeated only if a Blood file changes. The hash covers test files, so a test added after the campaign starts costs another 55 minutes: a suggestion that only adds a Blood test is deferred to the first Blood change of the next item, unless something else forces a rerun anyway.
4. **Two targets only, and nothing twice** (ADR-031, the owner's decision of 2026-12-31). An item is verified on Blood on macOS and on WebAssembly: `blood test` and `--release` once from the root (a run from any directory covers the whole workspace, so the runs in `bridge/` and `proof/desktop/` were repeats), `blood check`, `blood lint`, `proof/run.sh` for `desktop`, `node`, `chrome`, `header-check` and `reads-check`, and the playground build and both checks. `native` and `native-asan` run only when `bridge/`, `proof/native.c` or `proof/fixture/` changed. `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64` and `linux-x64` are not run, and Docker, the simulator and the emulator are not started; reports list them as not run. A check that passed is not repeated while a hash of its inputs is unchanged: the implementer's runs stand for the reviewer and for final verification, which rerun only what changed since.
5. **Fable does not write source in remediation.** It may add a test of up to about 30 lines for a finding. Anything larger, and any change, removal or simplification of non-test code, goes to Opus. Fable's own six "simplifications" in round 3 of P1-06a cost a round and one was a regression.
6. **A script that injects bugs makes its own scratch copy every time it starts** (`rsync` from the repository at the top of the script). A stale copy cost a full run. The script keeps each run's output, so that a bug the compiler refused can be told from one a test caught, and it runs after the fuzz campaign or with `-k` on the tests that could notice: a whole-suite run per bug beside the campaign took about three minutes each in P1-06b.
7. **A background job dies with the session.** Give it a log file with a start line and an exit line, and on resuming read the log before assuming it finished. A 55-minute fuzz run was lost this way.
8. **Nothing else changes the checkout while an item is open.** The project rename landed in the middle of P1-06a and every check had to be repeated. Repository-wide changes wait for the gap between items.
9. **Keep the playground part of an item small**: the samples, the notice and the least rendering that keeps the page honest. Anything that needs new selection or offset logic is its own `PG-nn` item right after, with its own review, so that a gap in a page test cannot hold up the core.
10. **Suggestions on approval do not reopen the item.** Each is applied as a small test, deferred to a named later item, or declined with a reason.
11. **Probe the design before writing the brief.** Fable builds the riskiest shapes in a scratch workspace with a second package that uses them, runs `blood check` and `blood bench`, and writes the decisions and the brief from what it measured. In P1-06b a twenty-minute probe showed that the drafted public enum could not lend across packages and what the alternative costs; the brief named the working shape, and the first review approved.
12. **The brief gives the exact public names, error precedence, fixture script and documents to update**, and says which files the implementer must not touch. What the brief leaves open comes back as a review finding.
13. **Implement a chunk, then test it once** (the owner's decision of 2026-12-31, after P1-06b). Verification has a fixed cost per cycle that dwarfs implementation: in P1-06b about 15 minutes of implementation were followed by 95 of fuzzing, injected bugs and review. From the next thread on, a thread takes a chunk of related items. Design comes first for all of them (probes, decisions, criteria, one brief per item). They are then implemented one after another with only the fast checks between them (`blood test`, `blood check`, `blood lint`). The expensive steps run once for the chunk: the implementer's injected-bug sweep, the full review, the 300-second fuzz campaign, the proof targets, the playground update and Fable's final verification. Findings are fixed and re-reviewed by delta as before. Each item still gets its own acceptance criteria, its own history entry and, where its files allow, its own commit; nothing is pushed until the whole chunk has passed.

### Commit conventions

Set by the project owner on 2026-12-31.

- Commit messages carry no AI attribution (see `AGENTS.md`).
- Neon drafts each commit message. Fable reviews it and commits.
- The history was rebuilt in logical groups on 2026-12-31 at the owner's request, keeping all code. Hashes from before that date no longer exist.
- An item's commit cannot contain its own hash, so the hash is recorded here with the next commit.
- `README.md` stays a few plain lines about the project's aim. Work items do not add to it; detail belongs in `docs/`.
- From 2026-12-31 the owner wants `main` pushed after every completed work item, so that the live playground keeps up. After the push, confirm the GitHub run succeeded and the live page loads the new build.

## Requirement IDs

IDs are `P<phase>-<nn>` in checkbox order. Titles are copied from `requirements.md`. Sub-items (`P1-03a`) appear only when an item is split.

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
| P1-03b | Remaining targets (Linux, Windows, browser, iOS, Android), platform matrix and React Native hosting decision | P1-03a | Completed | `81f895f` |
| P1-04 | Safe load validation | P1-02 | Completed (checkbox open until P2-03 and Phase 4) | `7e1c9a7` |
| P1-05 | Schema bounds and load fuzzing | P1-04 | Completed | `0702a89` |
| P1-06 | Unknown content preservation (parent of P1-06a and P1-06b) | P1-04 | Completed | See P1-06a and P1-06b |
| P1-06a | Unrecognized block kinds and attributes, child blocks and the block depth limit | P1-05 | Completed | `a847856` |
| P1-06b | Inline nodes, marks that carry values and unrecognized inline content | P1-06a | Completed | `39cee5f` |
| P1-07 | Version and migration handling | P1-06 | In Progress (implemented, verification pending) | `6785c9a` |
| P1-08 | Extension registry | P1-06, P1-07 | In Progress (implemented, verification pending; command hooks and creation with P2-02) | |

### Playground

Requested by the project owner on 2026-12-31 and not a line in `requirements.md`: an HTML page in the repository that shows the editor's current state in a browser, updated after every work item. It starts with what the core can do through the proof bridge (a rendered read-only preview, controls to insert text and to set bold or italic on a range, a live view of the saved document, and a box that loads any document and shows the exact refusal) and becomes a typing playground when Phase 2 and Phase 4 land. It is published with GitHub Pages from `dist/playground/` by `.github/workflows/playground.yml`, at `https://aakashbarbhaya.github.io/bloody-rich-text/`, and is brought up to date after every work item.

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| PG-01 | Playground page for the current state of the core | P1-05 | Completed | `6ad028e`, `9bd4ee1` |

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

The second review ran on 2026-12-31 before P1-07. **The next is due at the end of Phase 1, after P1-08 and before Phase 2 starts.**

| When | Outcome | Follow-up items |
| --- | --- | --- |
| 2026-12-31, after P1-03b (five items complete) | No structural rewrite needed before P1-04. The core's purity, the offset-free format, the three-pass decoder, ordered duplicate detection, the reserved zero status and the single cross-platform fixture are sound and stay. The model's closed block kinds, text-only runs, copied mark sets and flat block-index edits will not survive unknown content and Phase 2, and are scheduled below. Measured in release mode: typing into a 100,000-character paragraph costs 5 to 8 microseconds per key, so flat run storage stays; building 10,000 blocks one at a time is quadratic (100 ms appended, 400 ms prepended) because each insertion scans for a duplicate ID, and an insertion that is not at the end also shifts the block vector; a whole-document JSON round trip through Wasm costs about 9 ms for 10,000 blocks, too slow to repeat per keystroke on a phone. | AR1-01 to AR1-08 below |
| 2026-12-31, before P1-07 (P1-04, P1-05, PG-01, P1-06a and P1-06b complete) | Nothing in the model, the codec or the bridge blocks versions, migrations or a registry. Three private cleanups are folded into the chunk, where they ride its one verification pass: the language moves out of `Attributes` to sit beside `dir`, so a node or a mark cannot hold one, and an inline node stores its label as a block does (ADR-045); the size preflight of a range edit no longer compares a run's marks with themselves. Declined: replacing the flat list of inline elements (0.6 ms for an edit among 100,000 nodes is far inside the Phase 4 budget; revisit at P4-11 only if a reference device shows it), and a namespace of its own for the registry (Blood's layout keeps a package's folders in one namespace, and the reads inventory reads one). The designs of P1-07 and P1-08 were reviewed before any code: `decode` stays strict and `load` migrates (ADR-037 to ADR-040); the registry is declarative, never touches the codec, and creation of registered content waits for commands (ADR-041 to ADR-044). The P1-07 checkbox may be ticked with an empty production chain if tests drive the production runner itself, cover every way a step can fail with the input and the held document intact, and pin the public entries at the real table. | AR1-05 to AR1-08 updated below; AR2-01 |

### Follow-ups from the reviews of 2026-12-31

| ID | Follow-up | Where it lands | Status |
| --- | --- | --- | --- |
| AR1-01 | A reusable invariant checker for documents (unique valid IDs, normalized runs, sorted unique attributes, value range, key order and depth, total JSON depth), run after every step of every property and after every decode in tests. Spell out the abbreviated decode error kinds (`UnknownAttr`, `InvalidDir`, `InvalidLang`). | P1-04 | Completed |
| AR1-02 | Split this tracker: decisions to `docs/decisions.md`, completed items to `docs/history/`. Correct ADR-003's rationale and ADR-007's React Native clause, and record three decisions the code had already made (ADR-020 to ADR-022). | Done with the review | Completed |
| AR1-03 | Block nesting limit of at most 32, so that the deepest document the model can build still fits the JSON parser's 128-container limit (3 + 2 x block depth + 5 + 32 value containers). Limits get their own typed errors. Boundary tests at every limit, and a scale test that would catch quadratic work. | P1-05, P1-06 | Done: limits, typed errors, boundary and scale tests in P1-05; block depth 32 with `BlockTooDeep` in P1-06a |
| AR1-04 | One breaking model and format change, made once: stored block kinds, inline content that is not only text, child blocks, a plain-text fallback label for unknown blocks and inline nodes, and marks that can carry values (a bit set for plain marks plus a sorted list for the rest, no longer copied). The decoder validates a block after its `kind` is known, whatever the member order. The format says how attributed marks are written and ordered. New properties: member-order and escape invariance, and unknown content surviving edits elsewhere. | P1-06a (names, stored kinds, labels, child blocks, kind-aware validation, the three properties), P1-06b (inline nodes, marks with values, the properties extended to them) | Completed in P1-06a and P1-06b |
| AR1-05 | The extension registry's "command hooks" cannot exist before commands do. P1-08 covers registration, validation, serialization and fallbacks; command hooks are delivered with P2-02, and the P1-08 checkbox is ticked only then. From the second review: P2-02 also delivers creating and editing registered blocks, inline nodes and marks (ADR-044), and a hook is declarative data, a function that captures nothing or a service, because a stored closure cannot capture. | P1-08, P2-02 | Pending |
| AR1-06 | Positions anchored by block ID (text offset, inline slot, before or after an atomic block) replace block-index addressing before transactions are built. The document keeps an index from block ID to location, which removes the duplicate-ID scan; insertion away from the end stays linear while blocks are a flat vector, and block storage is reconsidered with the tree. Transactions produce inverse changes so undo never stores whole documents. The editing engine depends on the model and never the reverse. From the second review: blocks already nest (P1-06a), so the index must address nested blocks while a block's inline elements stay a flat list; and "its own namespace inside the core" does not fit Blood's layout or the reads inventory, so the engine is either a workspace package of its own or folders of the core's one namespace, decided when P2-02 is designed. | P2-01, P2-02, P2-10 | Pending |
| AR1-07 | Decide one spelling for a line break inside a paragraph before hard breaks are added (an inline break node, with a raw newline kept for code blocks), so a document has one representation. From the second review: build on the inline node shape of P1-06b (`{"kind":…}`), and decide with it what marks a break carries and what `Block.to_text` and plain text write for it. | Before P2-04 | Pending |
| AR1-08 | The real bridge is an incremental command and change channel, not whole-document JSON per call. It reads and validates host bytes before borrowing a document, and decides how handles are stored given the Wasm limit of 1,023. From the second review: it opens documents with `load` and carries the migration failure (step and cause), and it decides how a registry crosses the boundary. | P4-01, P4-02 | Pending |
| AR2-01 | The first change of the format's version ships with its migration step and a stored document of the old version that is loaded through public `load` in the tests and by every host of the fixture. Until then the chain is verified through test-only steps (ADR-040). | The first format change, P4-14 at the latest | Pending |

Declined from the first review, with reasons: renaming `Document.extension` and `Block.extension` to `extension_view` (Blood's naming guide reserves the `get`, `get_view`, `get_cloned` family for `get`; these are noun accessors like `language` and `direction`); moving `PARAGRAPH` and `MAX_VALUE_DEPTH` now (both change shape in P1-06 and P1-05 anyway); deriving `Ord` on `BlockId` and `Language` before anything needs it.

### Questions for the Blood toolchain (kept local)

The project owner decided on 2026-12-31 not to raise these with the Blood project for now. Keep the list here and add to it; it will be taken up later.

- `std.hot` on `wasm32` refuses the 1,024th live handle; native held more than 20,000. Is the limit intended, and can it be raised?
- A Wasm trap leaks stack space, and a trap inside a `std.hot` borrow leaves the handle borrowed for good. Is there a supported way to reset an instance after a trap?
- There is no `android-x64` target, so the library cannot run on x86-64 Android emulators.
- The fuzz VM refuses `std.hot` ("host effects require native execution"), so handle code is fuzzed only through its inner functions.
- `std.json.Pull.skip_value` allocates when it reports nesting beyond 128 containers (it formats the expected text), so a reader that otherwise allocates nothing cannot promise it on that one error. Could the diagnostic be static?
- A test that reuses a `str` buffer with `clear()` across calls through a stored function is refused by the fuzz VM as host-effectful; a fresh empty string per call runs. Is that intended?
- `std.json.Bad` gives no structured reason for a refusal, so nesting beyond 128 containers is recognized by the text of its `expected` field ("at most 128 levels of nesting"). Could it carry a kind?

## Carried forward

Notes from completed items that a later item must pick up. Remove a note when its item is done.

- Platforms (ADR-031): the owner decided on 2026-12-31 to finish the editor on Blood on macOS and on WebAssembly first, then add Linux, Windows, iOS, Android and the remaining browsers and runtimes one at a time, each as its own item. Until then no item runs them, their last results are those of commit `a847856` in `docs/platforms.md`, and a checkbox whose text names them stays open. When Phase 4 is planned, split each item whose text names several platforms into a macOS and WebAssembly part and one later part per platform.
- P1-03: Windows is `Blocked` (no Windows host; cross-linking fails for lack of the Windows SDK libraries). The checkbox stays open until the tests and the desktop proof run on Windows. The project owner decided on 2026-12-31 to build with the devices at hand and take Windows up once everything else is done, so no Windows job is added for now and every Windows row stays `Blocked` until then.
- P1-04: the checkbox stays open until P2-03 shows that changing a selection changes no document and Phase 4 shows that rendering does not. Both read a document through the read-only access that `proof/run.sh reads-check` inventories.
- Format versions (AR2-01): the first change of `FORMAT_VERSION` adds its migration step and comes with a stored document of the old version loaded through public `load`. P4-14's backward-compatibility tests build on it.
- P1-08: the checkbox stays open until P2-02 delivers command hooks and the creation and editing of registered content (ADR-044, AR1-05).
- Phase 4: the browser and Android proofs have not been started from a Linux host; Safari has not run the Wasm build; saving through the proof ABI encodes the document twice; the memory a load uses relative to its input has not been measured on Wasm or on a phone.

## Item details

The item in progress is described here. When it is completed, its section moves to the phase history, or to the [playground history](docs/history/playground.md).

The chunk in progress is P1-07 and P1-08, worked under rule 13: both are designed, then implemented one after the other with the fast checks only, then tested once together. Decisions: ADR-037 to ADR-045. Briefs: `.agent/briefs/P1-07-astra.md`, `.agent/briefs/P1-08-astra.md`. Logs and scratch work: `/tmp/br/c78/`.

| Stage | State |
| --- | --- |
| A. Design: baseline, architectural review, probes, decisions, criteria, briefs | Done on 2026-12-31 |
| B. Implementation: P1-07, then P1-08, fast checks only, one local commit each | Done: P1-07 committed locally as `6785c9a` (160 tests), P1-08 on top (177 tests); `blood test`, `check` and `lint` clean after each |
| C. Testing, once: playground part, release tests, proofs, implementer's sweep, 300-second fuzz campaign, full review | Pending |
| D. Remediation and re-review by delta | Pending |
| E. Record, commit, push | Pending |

### P1-07 — Version and migration handling

**Requirement.** "Separate unknown nodes in a known schema from unsupported format versions; run migrations on a copy so failures leave the original recoverable."

**Probed before the brief** (Blood 0.0.26, scratch copy with a second package): a stored function cannot declare `fails`, and a string it returns cannot be moved out of the call, so a step writes into a buffer the runner owns and returns its refusal as a value; `Loaded` with public fields lets another package move the document out and still read the version; decoding a 16 MiB document takes 78.7 ms in release mode, of which the syntax pass is 10.5 ms and the envelope pass 10.4 ms.

**Acceptance criteria.**

1. `docs/format.md` gains a section on versions: the version a reader writes and the oldest it reads, the four classes, what a reader does with each, that a migration never changes the bytes it was given, `NewerVersion` and `OlderVersion` with their offset and precedence, and the retired `UnsupportedVersion`. The limits table, the error precedence and the examples follow.
2. `FORMAT_VERSION` and `OLDEST_READABLE_VERSION` are public and both 1. The encoder writes `FORMAT_VERSION` and the size of an empty document derives from it. A test pins that the oldest readable version is the current one minus the number of production steps.
3. `decode` refuses every unsigned version but 1 at the first byte of the number, a higher one as `NewerVersion(n)` and a lower one as `OlderVersion(n)`, whatever else the document holds: unknown members, a broken shape, a repeated `version`. `DecodeError.Kind.UnsupportedVersion` no longer exists. One test sets the two cases of the requirement side by side: a version 1 document full of unrecognized kinds, marks and attributes loads and keeps them, and the same content under another version is refused as a version.
4. `compatibility(bytes)` returns `Current`, `Migratable(n)`, `TooOld(n)` or `TooNew(n)`, or the same error `decode` gives for a fault of size, syntax or envelope. It builds no document, never reports a schema error, and allocates nothing, except inside Blood's parser when it reports nesting beyond 128 containers. For a version the reader can read, a repeated `version` member is `DuplicateKey`; for one it cannot, the class wins.
5. `load(bytes)` returns the document and the version the bytes came from. At the real table it agrees with `decode` on every input: an equal document, or the same error as `LoadError.Decode`. `Document.replace_from_bytes` goes through it, returns the source version and replaces the document only on success.
6. The chain runner is one private function that takes the steps, the current version and the byte limit; the public entries pass the real ones and nothing else implements the chain. With test steps, a document of each version in a chain of several loads as what the steps describe, reports its own version as the source, and is classed `Migratable`; a version below the chain is `TooOld` and one above is `TooNew`.
7. Every failure is typed and names its step. A refusal by a step is `Input` with the step's error unchanged. A result one byte over the limit is `ResultTooLarge`, and one exactly at the limit passes. A result that is malformed JSON, of another format, of a version other than the next (unchanged, or two ahead), or with a repeated `version`, is `Result` with the decode error and offset. A last result that is not a valid document is `Result` from the step before the current version. A step after a failed one does not run.
8. After every failure the input bytes are byte for byte what they were, and a document held by the caller of `Document.replace_from_bytes` is equal to what it was and encodes to the same bytes. A step always starts with an empty buffer, so a refused step's partial output cannot reach a later result.
9. `MAX_DOCUMENT_BYTES` applies to the input and to every intermediate and final result, tested at small limits and at the real one.
10. Decoding a current document is no slower: the 16 MiB benchmark is run before and after, and `load` of a current document costs what `decode` does.
11. Bridge status 109 is retired and never reused, 129 (`DECODE_NEWER_VERSION`) and 130 (`DECODE_OLDER_VERSION`) are added, no other number moves and the proof ABI stays 1. `docs/bridge.md`, the generated header and every proof host follow, and each host is shown a newer and an older document.
12. ADR-045 and the review's third point are implemented with no change to the format or to a public read: the language sits beside `dir`, `Attributes` is the sorted list only, an inline node stores its label as a string that is empty when absent, and the size preflight skips comparing a run's marks with themselves. The two invariant violations that can no longer be built are removed from the checker with their corruption tests, and nothing else in the existing suite changes meaning.
13. Properties: the arbitrary-bytes properties also assert that `load` and `compatibility` agree with `decode`; a new tape-driven property runs random chains over random documents and checks the outcome against a model, with the input and the held document intact after every failure.
14. R1-02 and R1-03 from the P1-06b review are added. Every new public read is in `core/reads_tests.blood` and `proof/run.sh reads-check` passes.
15. `blood test`, `blood check` and `blood lint` pass for the workspace after the item.

### P1-08 — Extension registry

**Requirement.** "Register custom blocks, inline objects, marks, attributes, and command hooks by stable IDs with validation, serialization, and fallbacks; reject duplicates." Command hooks, and creating or editing registered content, arrive with P2-02 (ADR-044, AR1-05); the checkbox stays open until then.

**Probed before the brief**: another package builds `BlockSpec` and `AttributeSpec` as struct literals with defaults, registers them, validates a document and forwards a label lent `from { registry, block }`; the registry's violation type cannot be called `Violation`, which the test checker already uses in the same namespace, so it is `Registry.Violation` with `Registry.Violation.Kind`; `Name` has no `Show`, so a violation derives `Eq` only.

**Acceptance criteria.**

1. `docs/extensions.md` describes what an application registers, what validation checks and in which order, the fallback labels, and what does not exist yet (command hooks, creating registered content, a bridge call). `docs/format.md` says the format never depends on a registry, `docs/architecture.md` describes the registry as built, and `docs/bridge.md` says that no registry call crosses proof ABI 1.
2. A block kind, an inline node kind, a mark, a document attribute and an attribute of every block can each be registered once under an `ExtensionName`. Lookups by name and the lists in name order return what was registered, with a spec's attributes in name order. A core name cannot be registered: no registration takes anything but an `ExtensionName`.
3. A name registered twice in one category, an attribute named twice on one owner (inside one spec, or on a block kind and for every block, in either order of registration), an empty fallback label and an inverted integer range are each refused with the `RegistryError` and precedence the brief fixes. A refused registration changes nothing any read can observe.
4. The codec takes no registry. A document with registered content encodes to the same bytes whether or not a registry exists, in every member order and escape spelling of its input, and validation gives the same result for every presentation of the same document and after a save and reload.
5. `Registry.validate` reports nothing for a document that follows the registry, and otherwise the first violation in the order of ADR-042 with its exact kind and location: each kind of violation at each kind of owner (the document, a block by its kind, every block, an inline node, a mark on a run and on a node), in a paragraph and in an unrecognized block, at the top level and nested. Every adjacent pair in the order is pinned by a document that breaks both rules. Every `ValueShape` is checked against every kind of value, and an integer range at both ends and one outside each.
6. A name nobody registered is valid wherever it appears, including an unregistered attribute on a registered kind and an unregistered mark on registered content. A violation holds only indexes and names cloned from the registry.
7. The fallback label of a block and of an inline node with a registry is its own label, else the registered one, else the kind's name. `Registry.plain_text` follows ADR-027 with those labels and equals `Document.to_plain_text` for an empty registry. The plain-text walk exists once, and `core/model/` and `core/codec/` do not name `Registry`.
8. Every new public read is in `core/reads_tests.blood`, changes neither the document nor the registry, and `proof/run.sh reads-check` passes. A helper in another package registers, validates and forwards a lent label and a lent spec.
9. A tape-driven property registers random specs against a model, validates random documents against an oracle written in the test, and checks that validation is the same for every presentation and changes nothing.
10. Scale, in release mode: validation and plain text over a paragraph of 100,000 inline nodes and over 10,000 blocks, with a registry of 1,000 kinds, in time that does not grow quadratically; the times are recorded.
11. Nothing creates or changes extension content, no command hook is registered, no bridge call is added and the proof ABI stays 1.
12. `blood test`, `blood check` and `blood lint` pass for the workspace after the item.

### The chunk, tested once

1. `blood test`, `blood test --release`, `blood check` and `blood lint` pass; `proof/run.sh` passes for `desktop`, `node`, `chrome`, `header-check`, `reads-check`, and for `native` and `native-asan` because the bridge and the C host change. The other platforms are not run (ADR-031).
2. `blood test --fuzz` runs 300 seconds per property with zero failures, and the cases executed are recorded with the hash of the Blood sources.
3. Playground: the refused samples show a newer and an older version with their own statuses; the notice says that the registry has no bridge call yet and so cannot be shown; an inline chip's label is cut against the view limit with its single U+FFFC kept (R1-01); a stand-in instance makes `load` return a status that is not a decode status (K-02). `playground/build.sh` and both checks pass, and the page is looked at in light, in dark and at 360 px.
4. The implementer's injected-bug sweep covers every condition, early return, guard and fallback in the non-test code the chunk changed; each survivor has a test or a stated equivalence.
