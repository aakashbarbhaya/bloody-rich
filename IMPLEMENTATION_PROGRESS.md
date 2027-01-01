# Implementation Progress

Source of truth for the sequential implementation of [requirements.md](requirements.md). Reconcile this file against `git log` and the source tree before resuming work.

This file holds the current state: the work item table, the item in progress, review outcomes and notes carried forward. Decisions are in the [decision log](docs/decisions.md). Completed items are archived per phase: [Phase 1](docs/history/phase-1.md), [Phase 2](docs/history/phase-2.md). How the editor compares with other web editors in size, speed and features is in [docs/comparison.md](docs/comparison.md).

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

All four were reported available by `orchestrator_capabilities` on 2026-12-30 and again on 2026-12-31, before P1-06a, before P1-06b, before the chunk of P1-07 and P1-08 and before the chunk of AR1-06, P2-01 and P2-02, and on 2027-01-01 before the chunk of P2-03, P2-04, P2-05 and P2-10, before the chunk of PG-02, P2-06, P2-07, P2-08 and P2-09 and before the chunk of P2-11, P2-12 and PG-03.

### Working rules that keep an item short

P1-06a took five review rounds and most of a day. Nothing was found in the core after round 1; the time went into the playground's tests, repeated full reviews, repeated long runs and one avoidable regression. These rules come from that item and apply to every later one. P1-06b followed them and took an hour and fifty minutes with one review round (implementation about 15 minutes, review 13, the fuzz campaign 55); rules 11 and 12 and the additions to rules 3 and 6 come from it. P1-07 and P1-08 followed rule 13 as one chunk and took about two hours of work for the two of them, with one review round; the addition to rule 7 comes from that chunk. AR1-06, P2-01 and P2-02 were the second chunk, three items with two review rounds; rules 14 to 17 come from it. P2-03, P2-04, P2-05, P2-10 and CMP-01 were the third, four engine items in five briefs with two review rounds; rule 18 and the additions to rules 3 and 14 come from it. PG-02, P2-06, P2-07, P2-08 and P2-09 were the fourth, five items in six briefs with two review rounds; the additions to rules 2, 3, 6 and 12 come from it. P2-11, P2-12, PG-03, PG-04 and FMT-01 were the fifth, which closed Phase 2: five items in five briefs, two of them asked for by the owner while the chunk was open, with one review round and one campaign; rules 19 to 22 come from it.

1. **The implementer sweeps its own work with injected bugs before handing off.** Every condition, early return, guard and fallback in the non-test code it changed, Blood and JavaScript alike, is broken once in a scratch copy. Each survivor gets a test or a one-line reason why nothing changes. The table is part of the handoff. Three reviews in a row each found one more untested line in `playground/selection.mjs` until this was done.
2. **Round 1 is the only full review.** A later round goes to a fresh Neon with the earlier findings and the diff since the previous round (Fable saves `git diff HEAD` as a patch before each round). It checks that each finding is closed, reviews what changed, reruns the suites the change can affect, and carries forward the scores of dimensions the change cannot affect. It reviews the whole item again only if the change reaches past the files of the findings. A review reads a frozen copy of the tree (`rsync` into `/tmp`, with `.git`), never the checkout: in the chunk of PG-02 and P2-06 to P2-09 the lead's own finding was fixed in the checkout while round 1 read its copy, which saved the twenty minutes the fix would otherwise have waited, and the delta review then covered that fix with the others.
3. **One long fuzz campaign per item.** The implementer runs `blood test --fuzz 30s`. Fable runs the single `--fuzz 300s` campaign (about 55 minutes for 11 properties) in a scratch copy as soon as the Blood sources stop changing, usually while round 1 is under review, and records a hash of the Blood sources with it. The result stands for as long as the hash matches; it is repeated only if a Blood file changes. The hash covers test files, so a test added after the campaign starts costs another 55 minutes: a suggestion that only adds a Blood test is deferred to the first Blood change of the next item, unless something else forces a rerun anyway. In the chunk of P2-03, P2-04, P2-05 and P2-10 the campaign covered 19 properties, 95 minutes as one job; the first review came back after 17 minutes with a finding in the Blood sources, so the campaign that had started beside it was stopped and started again after the fix. The fuzzer uses one core of eight. The same 19 properties were then run as three jobs at the same time, each in its own scratch copy with one `blood test --fuzz 300s -k <property>` per property: 35 minutes, no collision on Blood's lock, and a result per property as it ends (a single job prints nothing until its end, so a stopped one leaves nothing). From the next chunk on the campaign runs that way, and a restart after a review finding costs half an hour. The first version of the worker script read its lists from the wrong folder and reported success within a second, so a worker counts the properties it ran and fails when the count is short. Thirty seconds are not a campaign: in the chunk of PG-02 and P2-06 to P2-09 the implementer's 30-second run drew 10 cases of the composition property and passed, and the 300-second run failed at its 52nd (a twin in the test that did not follow the state's selection changes, so that the pending marks new in that chunk differed). When a chunk adds state to `EditorState`, read every property's model for it before the campaign. When a property fails, let the other jobs finish: their results say whether one fix is enough before the half hour is spent again.
4. **Two targets only, and nothing twice** (ADR-031, the owner's decision of 2026-12-31). An item is verified on Blood on macOS and on WebAssembly: `blood test` and `--release` once from the root (a run from any directory covers the whole workspace, so the runs in `bridge/` and `proof/desktop/` were repeats), `blood check`, `blood lint`, `proof/run.sh` for `desktop`, `node`, `chrome`, `header-check` and `reads-check`, and the playground build and both checks. `native` and `native-asan` run only when `bridge/`, `proof/native.c` or `proof/fixture/` changed. `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64` and `linux-x64` are not run, and Docker, the simulator and the emulator are not started; reports list them as not run. A check that passed is not repeated while a hash of its inputs is unchanged: the implementer's runs stand for the reviewer and for final verification, which rerun only what changed since.
5. **Fable does not write source in remediation.** It may add a test of up to about 30 lines for a finding. Anything larger, and any change, removal or simplification of non-test code, goes to Opus. Fable's own six "simplifications" in round 3 of P1-06a cost a round and one was a regression.
6. **A script that injects bugs makes its own scratch copy every time it starts** (`rsync` from the repository at the top of the script). A stale copy cost a full run. The script keeps each run's output, so that a bug the compiler refused can be told from one a test caught, and it runs after the fuzz campaign or with `-k` on the tests that could notice: a whole-suite run per bug beside the campaign took about three minutes each in P1-06b. Beside a campaign the timing tests named "… scale …" fail by themselves, so a whole-suite run counts a bug as caught only when a test that names the behaviour failed; read which tests failed, not the exit code.
7. **A background job dies with the session.** Give it a log file with a start line and an exit line, and on resuming read the log before assuming it finished. A 55-minute fuzz run was lost this way. A laptop that sleeps does the same damage more quietly: with the lid closed on battery every process is paused, the fuzzer's clock stops with it, and the time limit of a background job keeps counting, so a campaign in the chunk of P1-07 and P1-08 was cut off after an hour of sleep and had to start again. Start long runs under `caffeinate -i`, give them the longest limit, ask the owner to keep the lid open and the power connected, and when a run is late read `pmset -g log` before anything else.
8. **Nothing else changes the checkout while an item is open.** The project rename landed in the middle of P1-06a and every check had to be repeated. Repository-wide changes wait for the gap between items.
9. **Keep the playground part of an item small**: the samples, the notice and the least rendering that keeps the page honest. Anything that needs new selection or offset logic is its own `PG-nn` item right after, with its own review, so that a gap in a page test cannot hold up the core.
10. **Suggestions on approval do not reopen the item.** Each is applied as a small test, deferred to a named later item, or declined with a reason.
11. **Probe the design before writing the brief.** Fable builds the riskiest shapes in a scratch workspace with a second package that uses them, runs `blood check` and `blood bench`, and writes the decisions and the brief from what it measured. In P1-06b a twenty-minute probe showed that the drafted public enum could not lend across packages and what the alternative costs; the brief named the working shape, and the first review approved.
12. **The brief gives the exact public names, error precedence, fixture script and documents to update**, and says which files the implementer must not touch. What the brief leaves open comes back as a review finding, and so does what it gets wrong: read every sentence of a brief and every acceptance criterion against the decision it rests on before it goes out. In the chunk of PG-02 and P2-06 to P2-09 the brief for core blocks said that a conversion removes `level` "otherwise", where ADR-077 says a conversion changes only a kind's own attributes; the implementer followed the brief, and an opaque `level` on a paragraph was lost by a conversion to a quote (finding F-01). One criterion (which half of a split task stays checked) contradicted ADR-078 the same way and was corrected before review.
13. **Implement a chunk, then test it once** (the owner's decision of 2026-12-31, after P1-06b). Verification has a fixed cost per cycle that dwarfs implementation: in P1-06b about 15 minutes of implementation were followed by 95 of fuzzing, injected bugs and review. From the next thread on, a thread takes a chunk of related items. Design comes first for all of them (probes, decisions, criteria, one brief per item). They are then implemented one after another with only the fast checks between them (`blood test`, `blood check`, `blood lint`). The expensive steps run once for the chunk: the implementer's injected-bug sweep, the full review, the 300-second fuzz campaign, the proof targets, the playground update and Fable's final verification. Findings are fixed and re-reviewed by delta as before. Each item still gets its own acceptance criteria, its own history entry and, where its files allow, its own commit; nothing is pushed until the whole chunk has passed. The first chunk, P1-07 and P1-08, bore this out: design 19 minutes, implementation 16, the implementer's testing pass 12, one review of about 20 and one fuzz campaign of 65, about two hours of work for two items against an hour and fifty minutes for P1-06b alone.
14. **Read the implementer's measurements before the review and the long campaign start.** Anything that grows faster than its input is a finding of the lead's own, and its fix goes to Opus before round 1, so that the one full review covers it. In the chunk of AR1-06, P2-01 and P2-02 the testing handoff showed 511 ms for removing 8,000 blocks in one transaction; fixing it first kept a change at the heart of the engine inside the full review instead of behind it. Read the handoff for changes of design as well as for numbers: in the chunk of P2-03, P2-04, P2-05 and P2-10 the measurements were good because the testing pass had put fast paths into the transaction applier, and that was the finding.
15. **A thread ends by starting the next one** (the owner's decision of 2026-12-31, confirmed the same day in the first chained thread: the chain continues until everything is implemented). Work runs as a chain of threads. Each takes a big chunk, implements it first and tests it once; when the chunk is committed, pushed and live, it writes the prompt for the next chunk to `.agent/prompts/` (gitignored, one file per chunk, named after its items), starts a new thread whose first message names that file, posts its report and stops. The prompt is a file because a thread can read a file again after its context has been summarized. A thread does not start the next one when the chunk did not pass the quality gate, when it is paused for the owner, when the push or the live page could not be confirmed, or when the owner has said to stop.
16. **Keep the comparison current** (the owner's request of 2027-01-01). [docs/comparison.md](docs/comparison.md) compares the editor with the popular web editors in size, speed and features. Every chunk updates it from measurements taken then, on realistic documents and actions, and says in plain words what each number does and does not show. Nothing in it is quoted from memory: a remembered bundle size was wrong by a factor of three.
17. **Commit each cause on a tree that was tested.** When testing and review change the same file for two reasons, Fable commits the saved snapshot of the first and then the working tree, so that each cause has its own commit, and checks the hash of the Blood sources of each committed tree against the hash its checks ran on. Each round's tree is kept for this, not only its patch. In the chunk of AR1-06, P2-01 and P2-02 the fix for bulk structural changes and the fix for the registry checks both changed `core/edit/draft.blood`, and were committed apart this way.
18. **A scale criterion in a brief must not contradict a cost the project has accepted.** The testing brief of the chunk of P2-03, P2-04, P2-05 and P2-10 asked that typing 100,000 keys into one paragraph be linear, while a transaction copies each block it touches (accepted until P4-11). The implementer met the criterion with a second path through the applier, and a remediation of 21 minutes took it out again. Before writing a growth criterion, list the accepted costs on its path and bound what the new code adds instead.
19. **A request from the owner during a chunk becomes its own item and lands before the testing pass.** A row in the tracker, a decision, criteria, a brief (or a section of the brief that touches the same files, as the new layout went into the page brief), its own commit and `Requirement:` line. Say in one message what you decided on the owner's behalf and what they may overrule. In the chunk of P2-11, P2-12 and PG-03 two such requests (a new layout for the playground, PG-04, and the format's name, FMT-01) cost 25 minutes together and were covered by the one campaign and the one review.
20. **Push the code commits, measure what the live page serves, then write the `docs:` commit.** `docs/comparison.md` gives the size of the module the live page serves, which exists only after the workflow has built it. So when the gate has passed: commit the code, push, confirm the run and the page, measure, then commit the tracker, the history and the comparison, and push again.
21. **A measurement that moved is rerun on both trees before it is reported.** The testing pass of the chunk of P2-11, P2-12 and PG-03 reported one row 40% slower from a single run with a tripled p95; three alternating reruns on an export of the base and on the tree gave the same number on both. Ask the testing brief for this: any shared row that moves by more than 20% is rerun three times on each tree, alternating, before it is called a change.
22. **Keep the machine awake from the first minute.** Start `caffeinate -i` for the length of the chunk when the thread starts (record its PID; stop it by that PID at the end) and tell the owner then to connect power and keep the lid open. In the chunk of P2-11, P2-12 and PG-03 the Mac slept for 48 minutes on battery while a delegate was implementing; nothing noticed until the owner's next message. A delegate that is silent is looked at once after 15 minutes, and `pmset -g log | grep -E " (Sleep|Wake) "` is read before anything else.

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
| P1-04 | Safe load validation | P1-02 | Completed (checkbox open until Phase 4; the selection half was shown with P2-03) | `7e1c9a7` |
| P1-05 | Schema bounds and load fuzzing | P1-04 | Completed | `0702a89` |
| P1-06 | Unknown content preservation (parent of P1-06a and P1-06b) | P1-04 | Completed | See P1-06a and P1-06b |
| P1-06a | Unrecognized block kinds and attributes, child blocks and the block depth limit | P1-05 | Completed | `a847856` |
| P1-06b | Inline nodes, marks that carry values and unrecognized inline content | P1-06a | Completed | `39cee5f` |
| P1-07 | Version and migration handling | P1-06 | Completed | `6785c9a`, `be3121d` |
| P1-08 | Extension registry | P1-06, P1-07 | Completed (command hooks and the creation and editing of registered content came with P2-02) | `1cbbc5b`; playground part `716d717`; hooks and registered content `55fd019`, `3521623` |

### Playground

Requested by the project owner on 2026-12-31 and not a line in `requirements.md`: an HTML page in the repository that shows the editor's current state in a browser, updated after every work item. It starts with what the core can do through the proof bridge (a rendered read-only preview, controls to insert text and to set bold or italic on a range, a live view of the saved document, and a box that loads any document and shows the exact refusal) and becomes a typing playground when Phase 2 and Phase 4 land. It is published with GitHub Pages from `dist/playground/` by `.github/workflows/playground.yml`, at `https://aakashbarbhaya.github.io/bloody-rich-text/`, and is brought up to date after every work item.

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| PG-01 | Playground page for the current state of the core | P1-05 | Completed | `6ad028e`, `9bd4ee1` |
| PG-02 | A typing surface: a state handle, commands, movement, composition and undo behind the proof bridge as ABI 3, so that the page moves the caret and types through the core (ADR-070, ADR-080, ADR-081) | P2-10 | Completed | `569c8a5` (bridge), `1de4e26` (page); tests `58ddd02`, `a1deb34`; keys `554de60` |
| PG-03 | Controls for what the typing surface cannot reach from the keyboard: a block menu, list buttons, a link dialog and a task's checkbox (cut from PG-02 by the fifth review, approved cut 3), with a panel for feature policies and proof ABI 4 (ADR-088, ADR-089) | PG-02, P2-07, P2-09 | Completed | `250342a` (bridge), `17c95b3` (page); fix `ab0355d`; tests `40481b9` |
| PG-04 | A layout and a look for engineers, asked for by the owner on 2027-01-01: the editor on top with its toolbar, an inspector below it (the saved JSON, the core's state, a log of calls, load, policy) after the Lexical playground, in the visual language of blood-lang.org (ADR-090). Built with the page half of PG-03 | PG-03 | Completed | `17c95b3`; fix `ab0355d` |

### Comparison with other editors

Requested by the project owner on 2027-01-01 and not a line in `requirements.md`: a standing comparison of the editor with the popular web editors (Quill, ProseMirror, TipTap, Lexical, Slate) in size, speed of operations and features, in [docs/comparison.md](docs/comparison.md), kept current with every chunk (working rule 16). The first tables (bundle sizes, and five operations on each editor's engine without a browser) were measured by hand outside the repository on 2027-01-01.

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| CMP-01 | A harness in the repository that repeats the size and speed measurements on realistic documents and actions (an article with mixed formatting, a long report, several scripts with emoji, a paste of a whole page; a burst of typing, select-all and format, undo of a long session), and a feature table of each line of `requirements.md` against what each editor ships, each cell with its source. Packages are installed outside the repository with scripts disabled. | P2-02 | Completed | `b7df133`; native benchmark `1a95be5`; through ABI 3 `8a51064`; instances, policies and host updates through ABI 4 `18ad182` |
| CMP-02 | Keystroke latency of the whole editor in a browser against the others, on the same documents | Phase 4 (rendering) | Pending | |

### Requests from the owner outside `requirements.md`

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| FMT-01 | The stored format is named after the project: `"format":"bloodyrichtext"` instead of `"bloodyrich"`, the name the project had before it was renamed (the owner, 2027-01-01: "the format say bloodrich and not bloodrichtext, lets keep it consistent"; ADR-091) | P1-02 | Completed | `3a42357` |

### Phase 2: Core Editing Engine & Commands

| ID | Title | Depends on | Status | Commit |
| --- | --- | --- | --- | --- |
| AR1-06 | Positions anchored by block ID and the ID index (follow-up of the architectural reviews, not a line in `requirements.md`; its inverse changes are built with P2-02) | Phase 1 | Completed | `5d56e39`; bulk changes `a7a2aff` |
| P2-01 | UTF-8 and grapheme safety | Phase 1 | Completed | `7ab62c3`; playground part `be2b540` |
| P2-02 | Transactions, commands, and state queries (implemented as P2-02a and P2-02b) | P2-01, AR1-06 | Completed | `c7002a5`, `55fd019`; `a7a2aff`, `3521623`, tests `c351589`, `1ec9438` |
| P2-03 | Selection and navigation | P2-02 | Completed (checkbox open until Phase 4 verifies movement between a view's visual lines) | `00e7c92`; tests `ffd1690` |
| P2-04 | Basic text editing (implemented as P2-04a and P2-04b, with AR1-07) | P2-03 | Completed | `b9bdf44`, `14d8792`; tests `ffd1690`, `17f12cf`; playground part `3e34097` |
| P2-05 | Provisional composition state | P2-04 | Completed (checkbox open until the save events of P3-02) | `b39260d` |
| P2-06 | Core inline marks | P2-04 | Completed | `b1237c6`; tests `58ddd02`, `a1deb34` |
| P2-07 | Links | P2-06 | Completed (checkbox open until a host opens a link) | `cf1e15e`; tests `58ddd02`; the link read at a caret `a1deb34` |
| P2-08 | Core blocks | P2-04 | Completed | `8122832`; tests `58ddd02`; opaque `level` `e4b1bf1`; `a1deb34` |
| P2-09 | Lists and tasks | P2-08 | Completed | `7d36911`; tests `58ddd02`, `a1deb34` |
| P2-10 | Undo and redo | P2-02, P2-05 | Completed | `2949146`; group playback `ffd1690`; mark weights `17f12cf` |
| P2-11 | Instance lifecycle and isolation | P2-10 | Completed (checkbox open until the event queue of P3-02 is shown isolated between two sessions on WebAssembly and the real bridge carries host transactions) | `db4acf4`; tests `40481b9` |
| P2-12 | Decoupled feature policies | P2-06, P2-08, P2-11 | Completed (checkbox open until rich paste, P3-10, and the buttons of a Blood host, P4-06) | `a72889d`; tests `40481b9` |

Phase 2 was closed on 2027-01-01 by the sixth architectural review and the review of its last chunk: nothing in the engine has to be undone by Phase 3. Five of its checkboxes stay open for layers that later phases build (P2-03, P2-05, P2-07, P2-11, P2-12); each is named under "Carried forward".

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

The sixth review ran on 2027-01-01 in the design stage of the chunk of P2-11, P2-12 and PG-03, and is the review that closed Phase 2. Five items have been completed since (P2-11, P2-12, PG-03, PG-04 and FMT-01), so **the seventh is due now**: it runs in the design stage of the next chunk (P3-01 to P3-04), before anything of Phase 3 is built.

| When | Outcome | Follow-up items |
| --- | --- | --- |
| 2026-12-31, after P1-03b (five items complete) | No structural rewrite needed before P1-04. The core's purity, the offset-free format, the three-pass decoder, ordered duplicate detection, the reserved zero status and the single cross-platform fixture are sound and stay. The model's closed block kinds, text-only runs, copied mark sets and flat block-index edits will not survive unknown content and Phase 2, and are scheduled below. Measured in release mode: typing into a 100,000-character paragraph costs 5 to 8 microseconds per key, so flat run storage stays; building 10,000 blocks one at a time is quadratic (100 ms appended, 400 ms prepended) because each insertion scans for a duplicate ID, and an insertion that is not at the end also shifts the block vector; a whole-document JSON round trip through Wasm costs about 9 ms for 10,000 blocks, too slow to repeat per keystroke on a phone. | AR1-01 to AR1-08 below |
| 2026-12-31, before P1-07 (P1-04, P1-05, PG-01, P1-06a and P1-06b complete) | Nothing in the model, the codec or the bridge blocks versions, migrations or a registry. Three private cleanups are folded into the chunk, where they ride its one verification pass: the language moves out of `Attributes` to sit beside `dir`, so a node or a mark cannot hold one, and an inline node stores its label as a block does (ADR-045); the size preflight of a range edit no longer compares a run's marks with themselves. Declined: replacing the flat list of inline elements (0.6 ms for an edit among 100,000 nodes is far inside the Phase 4 budget; revisit at P4-11 only if a reference device shows it), and a namespace of its own for the registry (Blood's layout keeps a package's folders in one namespace, and the reads inventory reads one). The designs of P1-07 and P1-08 were reviewed before any code: `decode` stays strict and `load` migrates (ADR-037 to ADR-040); the registry is declarative, never touches the codec, and creation of registered content waits for commands (ADR-041 to ADR-044). The P1-07 checkbox may be ticked with an empty production chain if tests drive the production runner itself, cover every way a step can fail with the input and the held document intact, and pin the public entries at the real table. | AR1-05 to AR1-08 updated below; AR2-01 |
| 2026-12-31, closing Phase 1, before AR1-06 (P1-07 and P1-08 complete) | No rewrite. The model, the codec, the registry and the proof bridge are a sound base for an editing engine. Decided, as ADR-046 to ADR-058: the engine lives in folders of the core's one namespace, with the direction of dependency kept by folder; the document keeps a sorted vector of locations compared through the tree as its ID index (the standard library's ordered map cannot shift its values); positions are plain data validated against a document, with no registry involved; clusters come from the standard library and are computed per text segment; a transaction is atomic through a working copy of the blocks it touches, and the dry run is the same function, so availability agrees with application by construction; a transaction carries the selection it leaves; a command reads the selection widened to whole clusters; a command hook may only veto. Folded into the chunk: the private `Position` and `Step` are renamed so the public names are free, with the assert of R1-01; `BlockId` derives `Ord`; `Block.text_len`; the reads inventory learns that a mutable parameter anywhere makes a write; `Registry` loses `Eq` because a stored function has none. Decided by the lead against the review's preference: three read-only calls cross the proof bridge as ABI 2, because nothing else executes the standard library's Unicode code in the WebAssembly build before Phase 4 (ADR-051); a segment of several runs is copied per cluster read instead of a narrower window (1.8 microseconds per 100 KB; revisit at P4-11); the size preflight of the model is not generalized for registered marks, because a step on a working copy can measure its result (ADR-053). Declined: a workspace package for the engine (it would need public constructors for inert content and would form a cycle with the registry); applying in place and rolling back (two mechanisms that can drift); cluster deletions addressed by block index in the model (they are commands). | AR1-05 to AR1-08 updated below |
| 2027-01-01, in the design stage of the chunk of P2-03, P2-04, P2-05 and P2-10 (AR1-06, P2-01 and P2-02 complete) | No rewrite. The tree of blocks with a sorted vector of locations (ADR-047) stays when P2-08 and P2-09 nest recognized blocks: a location already addresses 32 levels, a text edit in a nested block does not touch the index, and only the working copy's habit of cloning a whole top-level block has to change then. Folded into the chunk so that nothing is redone at P2-08: one private predicate for "takes text" instead of `is_recognized`, one private function for the neighbouring block, `position_order` over the full location, `join_block` naming both blocks, a split of a paragraph created in the same transaction checked with it (it would have slipped past ADR-059), a caret-shaped composition place mapped with one bias, the ID counter advanced on every applied transaction, typing groups stored in order and reversed once, byte bounds counted from content so that macOS and WebAssembly drop the same entries, and `EditorState` without `Eq` once it holds a history. Decided as ADR-060 to ADR-070: a hard break is the core inline kind `break` with no new format version, and a raw newline in a paragraph is white space; movement is a read plus a selection change, not a command; the state owns a deterministic ID source, the composition and the history; typing is grouped without a clock. Decided by the lead against the review's preference: a block move crosses to the neighbouring block from an edge (a repeated paragraph move travels on every platform); a composition whose range is overtaken collapses to a caret instead of being dropped; the range builder and `commit_composition` stay in the command layer, which already names the edit layer, so no dependency turns; P2-03 is built before the split and join steps, because its half of the break (recognition, plain text, lines) needs no step. Declined: a format version 2 for the break; a history beside the state; changing the working copy now (6 µs and 3 ms are far inside the budget, and P2-08 reshapes it); a clock in the core; a command channel across the proof bridge in this chunk (PG-02, next chunk). The P2-03 checkbox stays open until Phase 4 verifies visual line movement. The next review is due after five more completed items or at the end of Phase 2. | AR1-07 completed with this chunk; AR1-08 gains composition, undo, redo and group closing in its scope; AR2-01 stays pending; PG-02 |
| 2027-01-01, in the design stage of the chunk of PG-02, P2-06, P2-07, P2-08 and P2-09 (P2-03, P2-04, P2-05, P2-10 and CMP-01 complete) | No rewrite. Decided as ADR-071 to ADR-081. **Flat blocks**: every core block kind of Phase 2 is a top-level text block or an atomic leaf, a list nests by an `indent` level and is numbered by a fold, and the tree stays for unrecognized blocks and Phase 5's containers, whose structural changes land then; lead and reviewer agreed, and the reviewer's objection (two models of nesting once containers exist) is recorded in ADR-071. **No format version 2**: the new vocabulary joins unreleased version 1 with strict shapes checked on load. This goes against the draft in the chunk's prompt, which counted any newly refused shape as a version change, and against the lead's first design of recognizing a name only in its shape: the reviewer showed that design to be a second, permissive rule beside the strict one, and the lead agreed. **Marks**: five flags in a bit set and `link` among the attributed marks; pending marks as a whole `Marks` value in the state; an edge rule that keeps a non-inclusive mark only between two runs that carry it; one insertion step so typing groups still form; clear formatting keeps links. **Bridge**: one generic run call with a numeric parameter, a session that holds no registry (a registry cannot be boxed), no toolbar polling of dry runs. Decided by the lead against the review's preference: the bridge half of PG-02 is built first, not after the engine items (the engine must run on WebAssembly before more is built on it, and an interpreted script makes each later addition a few lines); the text reads accept either kind of handle instead of new calls by block ID. Declined: renaming `Mark`; changing the working copy now (nothing nests, P4-11). Cut from the chunk under approved cut 3: the page's block menu, list buttons, link dialog and task checkbox, as `PG-03`. Folded into the chunk from the review: `check_target` and the deferred rule check for created core blocks; the join across a code block converting the second block; the two open suggestions on `core/edit/history.blood`. The next review is due after five more completed items or at the end of Phase 2; the chunk itself completed five (PG-02, P2-06 to P2-09), so it runs in the design stage of the chunk that closes Phase 2. | AR1-08 and AR2-01 stay pending where they are; PG-03 |
| 2027-01-01, closing Phase 2, in the design stage of the chunk of P2-11, P2-12 and PG-03 (PG-02, P2-06, P2-07, P2-08 and P2-09 complete) | No rewrite, and **Phase 2 can close after this chunk**: Phase 3 will not have to reopen the model, the codec, the working copy, the mapping or the history; it extends the one apply path (the change queue of P3-02) and reopens one signature, `update_document`, when read-only sessions must refuse a host's whole-document update (P3-07). Decided as ADR-082 to ADR-089. **The instance** has two layers: `EditorState` holds everything that can be boxed and every lifecycle operation, and `Editor` binds one state to one registry with no logic of its own, so a bridge session has the same lifecycle. **Callbacks**: a notification is never a stored function; P3-02 builds a queue the host drains, and this chunk gives the apply path an origin and the state a revision. **Host updates** in two forms (a transaction, a whole document that is a no-op when equal), mapped and never set selections, the history cleared. **Policy**: four things separated, the core enforcing one; a command is refused when the feature it names is disabled, checked in one place, so a toolbar needs no dry run. **ABI 4** and then a freeze of the proof surface until the real bridge. Corrections the review made to the lead's draft, all accepted: order a range on the old document before mapping its ends; keep pending marks only while the caret's block still takes marks; map a caret-shaped composition with `Before` under a host update and check the order of a composition's ends after a whole-document update; `toggle_task` names `TaskList` (the lead had drafted it as continuation); the link read is two calls, because a destination has no fixed bound; policy masks are validated before the session is borrowed; the task's checkbox on the page sits outside the paragraph's text. Declined, with reasons: splitting `Registry` into data and hooks now (it would break P1-08's API for nothing ABI 4 needs; AR1-08); dropping only the history entries that name a touched block (unsound); `HardBreak` and `Undo` as features; a numbering read across the proof bridge. Nothing was cut from the chunk; if the page half runs long, the policy panel goes first (approved cut 1). The P2-11 checkbox may be ticked when create, load, replace, both host updates, dispose and isolation are verified on both targets; P2-12 stays open for paste (P3-10) and a Blood host's buttons (P4-06); P2-07 stays open for a Blood host that opens a link (P4-03). | AR1-08 and AR2-01 stay pending where they are; P3-02 (the change queue and a deterministic change ID), P3-03 to P3-06 (a controller that consumes change records, outside `EditorState`), P3-07 (a read-only field of `Policy`, checked at the apply path; `update_document` becomes refusable), P3-10 (the fragment command that downgrades by policy), P6-08 or P5-09 (`Step.map`, rebasing the history through a host update) |

### Follow-ups from the reviews of 2026-12-31

| ID | Follow-up | Where it lands | Status |
| --- | --- | --- | --- |
| AR1-01 | A reusable invariant checker for documents (unique valid IDs, normalized runs, sorted unique attributes, value range, key order and depth, total JSON depth), run after every step of every property and after every decode in tests. Spell out the abbreviated decode error kinds (`UnknownAttr`, `InvalidDir`, `InvalidLang`). | P1-04 | Completed |
| AR1-02 | Split this tracker: decisions to `docs/decisions.md`, completed items to `docs/history/`. Correct ADR-003's rationale and ADR-007's React Native clause, and record three decisions the code had already made (ADR-020 to ADR-022). | Done with the review | Completed |
| AR1-03 | Block nesting limit of at most 32, so that the deepest document the model can build still fits the JSON parser's 128-container limit (3 + 2 x block depth + 5 + 32 value containers). Limits get their own typed errors. Boundary tests at every limit, and a scale test that would catch quadratic work. | P1-05, P1-06 | Done: limits, typed errors, boundary and scale tests in P1-05; block depth 32 with `BlockTooDeep` in P1-06a |
| AR1-04 | One breaking model and format change, made once: stored block kinds, inline content that is not only text, child blocks, a plain-text fallback label for unknown blocks and inline nodes, and marks that can carry values (a bit set for plain marks plus a sorted list for the rest, no longer copied). The decoder validates a block after its `kind` is known, whatever the member order. The format says how attributed marks are written and ordered. New properties: member-order and escape invariance, and unknown content surviving edits elsewhere. | P1-06a (names, stored kinds, labels, child blocks, kind-aware validation, the three properties), P1-06b (inline nodes, marks with values, the properties extended to them) | Completed in P1-06a and P1-06b |
| AR1-05 | The extension registry's "command hooks" cannot exist before commands do. P1-08 covers registration, validation, serialization and fallbacks; command hooks are delivered with P2-02, and the P1-08 checkbox is ticked only then. From the second review: P2-02 also delivers creating and editing registered blocks, inline nodes and marks (ADR-044), and a hook is declarative data, a function that captures nothing or a service, because a stored closure cannot capture. | P1-08, P2-02 | Completed with P2-02: a hook may only veto (ADR-057); a hook that adds steps is the command chaining of P5-12; registered content is created and edited through steps and commands (ADR-058, ADR-059) |
| AR1-06 | Positions anchored by block ID (text offset, inline slot, before or after an atomic block) replace block-index addressing before transactions are built. The document keeps an index from block ID to location, which removes the duplicate-ID scan; insertion away from the end stays linear while blocks are a flat vector, and block storage is reconsidered with the tree. Transactions produce inverse changes so undo never stores whole documents. The editing engine depends on the model and never the reverse. From the second review: blocks already nest (P1-06a), so the index must address nested blocks while a block's inline elements stay a flat list; and "its own namespace inside the core" does not fit Blood's layout or the reads inventory, so the engine is either a workspace package of its own or folders of the core's one namespace, decided when P2-02 is designed. From the third review: folders of the core's namespace (ADR-046); a sorted vector of locations (ADR-047); inverse changes come from the working copy of a transaction (ADR-052, ADR-053). | AR1-06 (index and positions), P2-02 (inverse changes), P2-08 (block storage and the size of the working copy when edits nest blocks), P2-10 (history) | Positions, the index and inverse changes completed with AR1-06 and P2-02; block storage waits for P2-08 and the history for P2-10 |
| AR1-07 | Decide one spelling for a line break inside a paragraph before hard breaks are added (an inline break node, with a raw newline kept for code blocks), so a document has one representation. From the second review: build on the inline node shape of P1-06b (`{"kind":…}`), and decide with it what marks a break carries and what `Block.to_text` and plain text write for it. From the third review: settle it with P2-03 if line movement has to honour a break. | P2-03, P2-04 | Completed (ADR-060): a hard break is the inline node kind `break`, a raw line terminator in a paragraph is white space, and the format stays at version 1 |
| AR1-08 | The real bridge is an incremental command and change channel, not whole-document JSON per call. It reads and validates host bytes before borrowing a document, and decides how handles are stored given the Wasm limit of 1,023. From the second review: it opens documents with `load` and carries the migration failure (step and cause), and it decides how a registry crosses the boundary. From the third review: a host across the bridge cannot hand over a Blood function, so its command hooks run on the host's side; transactions, commands, queries and the offset and cluster reads cross it as the real channel. From the fourth review: composition, undo, redo and closing a history group cross it too; a typing surface for the playground crosses the proof bridge first, as ABI 3 (PG-02). | P4-01, P4-02 | Pending |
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
- `std.BTreeMap` has no traversal that can change its stored values in key order, so a map from block ID to location cannot be shifted after an insertion and the index is a sorted vector instead (ADR-047). Is a mutable traversal planned?
- A comparison closure that captured a record which the same function then moved into a vector gave `UseUninit` during lowering instead of a diagnostic from the checker. Is that a compiler defect?
- The fuzz VM runs the transaction and command properties at three to five cases a second, against forty-six for the schema property. Is there a way to see where the VM spends the time?
- The standard library has grapheme clusters (`std.text.next_grapheme`) but no UAX #29 word boundaries, so word movement classes clusters by their first scalar (ADR-061). Are word boundaries planned?
- `blood lint` does not report a private function that only tests call; one stayed in the core until a review found it. Could it?
- The checksum in `blood --json bench` can come from fewer iterations than the timing statistics (3 against 21 samples), and a benchmark cannot tell which invocation it is in. Could the sample count be exposed?
- `std.json.Bad` gives no structured reason for a refusal, so nesting beyond 128 containers is recognized by the text of its `expected` field ("at most 128 levels of nesting"). Could it carry a kind?
- `blood test --fuzz` prints nothing until a property ends, and a replayed failure in the VM names the function whose assertion failed but not the line. Could a long run stream the property and its case count, and a failure give the line?
- A `Registry` cannot be put into a `std.hot` box because it stores functions, so a bridge session cannot own one (ADR-080). Is a box that holds function values planned?

## Carried forward

Notes from completed items that a later item must pick up. Remove a note when its item is done.

- Platforms (ADR-031): the owner decided on 2026-12-31 to finish the editor on Blood on macOS and on WebAssembly first, then add Linux, Windows, iOS, Android and the remaining browsers and runtimes one at a time, each as its own item. Until then no item runs them, their last results are those of commit `a847856` in `docs/platforms.md`, and a checkbox whose text names them stays open. When Phase 4 is planned, split each item whose text names several platforms into a macOS and WebAssembly part and one later part per platform.
- P1-03: Windows is `Blocked` (no Windows host; cross-linking fails for lack of the Windows SDK libraries). The checkbox stays open until the tests and the desktop proof run on Windows. The project owner decided on 2026-12-31 to build with the devices at hand and take Windows up once everything else is done, so no Windows job is added for now and every Windows row stays `Blocked` until then.
- P1-04: the checkbox stays open until Phase 4 shows that rendering changes no document. P2-03 showed it for selection changes: a test over every movement and selection call, a property over random motions, and the reads that `proof/run.sh reads-check` inventories.
- Format versions (AR2-01): the first change of `FORMAT_VERSION` adds its migration step and comes with a stored document of the old version loaded through public `load`. P4-14's backward-compatibility tests build on it.
- P2-03: the checkbox stays open until Phase 4 verifies movement between the visual lines of a host's layout; the core moves by logical line and the host computes a visual target and calls `select` (ADR-062). A run of letters in a script written without spaces is one word until a host supplies a better target (ADR-061).
- P2-05: the checkbox stays open until P3-02's save events show that a composition raises none before it is committed. A real IME is P4-04, which also decides whether the core must offer offsets that count the provisional text (ADR-067).
- P4-11 (R1-04 of the review of AR1-06, P2-01 and P2-02): a transaction clones each block it touches, about 3 ms for one character in a paragraph of 100,000 inline nodes against 0.65 ms for the model edit, and bulk edits over n blocks grow like n log n. Acceptable until the performance budgets of P4-11. Every key copies the paragraph it types into, so a word of 100,000 keys typed into one paragraph takes about 380 ms against 26 ms for 25,000; do not solve the copy in the applier with a second path (finding F-01 of the chunk of P2-03 to P2-10). A typing group records one inverse step per key and merges them at its first playback, so undoing 100,000 keys takes about 1.6 ms, most of it freeing the steps; joining adjacent deletions when the group is recorded would remove that (R1-05 of the review of PG-02 and P2-06 to P2-09). A key typed with marks that differ from what the caret would inherit rebuilds the run it lands in (15 to 19 µs in a paragraph of 100,000 characters against 5 µs). The toolbar reads coverage and never polls `is_available`, which is a dry run that copies each touched block. `HistoryLimits.bytes` counts content bytes, not heap; P4-11 measures the memory a full history really holds, and the download: the WebAssembly module is 650,250 bytes as built on the Mac (163,890 with Brotli) with proof ABI 4, and 665,056 bytes (222,595 with gzip) as the workflow builds it on Linux and the live page serves it; it was 620,021 with ABI 3.
- Phase 5 (containers): every core block of Phase 2 is a top-level text block or an atomic leaf (ADR-071), so `is_text_block`, `neighbour` and the working copy still assume that a text block is top-level. When a recognized block first holds blocks (tables, columns, a callout), those and the structural steps with their mappings change, and a list that nests by `indent` will stand beside containers that nest by the tree: the fifth review recorded that tension in ADR-071. Building a document by separate index-addressed insertions stays quadratic (ADR-047); a conversion or an insertion over many blocks is one transaction.
- P2-11: the checkbox stays open. On Blood on macOS every part of its text is verified. The proof bridge carries create, open, replace, the whole-document host update, dispose and two sessions that share no state and no history, but no host transaction, no registry, no `Editor` and no callback of any kind, so "instances never share … callbacks" cannot be shown on WebAssembly yet. Tick it when the event queue of P3-02 is shown isolated between two sessions there and the real bridge (AR1-08) carries host transactions. Every host update clears the undo history (ADR-084); rebasing it needs `Step.map` (P6-08 or P5-09).
- P2-12: the checkbox stays open for "blocks … paste" (rich paste is P3-10, which enters through one fragment command that downgrades by policy, ADR-087) and for "hiding a button" on a Blood host (its default UI is P4-06; on WebAssembly the playground's toolbar shows it). Read-only is P3-07: a second field of `Policy` checked at the apply path, which also makes `update_document` refusable, so its `Option` result is not final. Extension names in a policy do not cross the proof bridge.
- P3-01 (R1-01 of the review of P2-11, P2-12 and PG-03, a suggestion): `EditorState.blank()` in `core/edit/lifecycle.blood` builds its paragraph with the model's private pieces (`empty_paragraph`, `splice_blocks`, the cached length). Give `core/model/` an infallible constructor for the one-paragraph document in the first brief that touches the file; the result is pinned by a test against the decoded literal.
- P3-02: the apply path takes an `Origin` and the state has a revision (ADR-083), and a notification is never a stored function: the change events are a queue the host drains. `note_change` is called from `apply_to_state` (when the transaction has steps) and from `update_document`, the only two places a committed change exists. `replace_document` and `load` return the revision to 0, so a change ID cannot be the revision alone. The queue is new state: add it to `same_state` and to every property's twin before the campaign. P3-03 to P3-06 live in a controller outside `EditorState` (the sixth review).
- AR1-08: the engine crosses the proof bridge as ABI 4 (ADR-080, ADR-088): commands, movement, coverage, composition and history through a session that holds a state and no registry, and since ABI 4 a blank session, replace, the whole-document host update, the revision and origin, a policy of thirteen feature bits, the link read in two calls and `insert_link`. **The proof surface is frozen at ABI 4 until the real bridge**: a later item that needs more across it says why in its design stage. Registered content, hooks, transactions (so a host transaction), mappings, incremental change delivery, extension names in a policy and `ListCounter` do not cross, and a whole-document save is still the only way a host sees a change. The real channel is Phase 4's.
- P2-07: the checkbox stays open until a Blood host opens a link (P4-03). On WebAssembly the playground's link dialog does: its Open anchor exists only for a destination the core returned as checked (`state_link`, `state_link_destination`), with `target="_blank"` and `rel="noopener noreferrer"` (ADR-089). The core itself opens nothing. P3-08 (sanitization) reuses `Href` for imported content.
- Playground: the inspector has no tab for saving yet; P3-02 to P3-04 decide whether their calls cross the frozen proof bridge or are shown another way. The page computes list ordinals itself (`ordinals()` in `playground/render.mjs` mirrors `ListCounter`; a host that renders owns its numbering, ADR-088). The owner's direction for the page (2027-01-01, ADR-090): for engineers, the editor on top, an inspector with the saved JSON under it, in the look of blood-lang.org. Three choices were made on the owner's behalf and may be overruled: a light scheme is kept, the document's text stays proportional, and the interface uses the system's monospaced face instead of the site's fonts.
- P3-11 (end-to-end fuzzing): no generator draws an opaque `level`, `indent` or `checked` on a kind that does not own it; the conversion matrix pins them by table (finding F-01 of the chunk of PG-02 and P2-06 to P2-09). A property's model must follow every piece of state the engine keeps: the composition property's twin did not follow selection changes and so not pending marks (finding F-02 of the same chunk).
- Later platforms: `proof/native.sh` passes both fixtures to the iOS simulator and Android runs as well, and those two argument changes have not been run (ADR-031).
- Phase 4: the browser and Android proofs have not been started from a Linux host; Safari has not run the Wasm build; saving through the proof ABI encodes the document twice; the memory a load uses relative to its input has not been measured on Wasm or on a phone.

## Item details

The item in progress is described here. When it is completed, its section moves to the phase history, or to the [playground history](docs/history/playground.md).

No item is in progress. The chunk of the sixth architectural review, P2-11, P2-12, PG-03, PG-04 and FMT-01 was completed on 2027-01-01; its entries are in the [Phase 2 history](docs/history/phase-2.md) and the [playground history](docs/history/playground.md). The next chunk is the seventh architectural review with **P3-01** (lossless persistence contract), **P3-02** (committed change events), **P3-03** (save lifecycle states) and **P3-04** (failure and suspension safety); its thread writes its criteria here.

### The chain of threads

Work runs as a chain of threads (working rule 15). Each thread's mission is a file in `.agent/prompts/` (gitignored), named after its items, which the thread reads again after every context summary:

| Prompt | Chunk | State |
| --- | --- | --- |
| `P1-07-P1-08.md` | P1-07, P1-08 | Completed |
| `P2-01-P2-02.md` | AR1-06, P2-01, P2-02 | Completed |
| `P2-03-P2-04-P2-05-P2-10.md` | The fourth architectural review, P2-03, P2-04 (with AR1-07), P2-05, P2-10, CMP-01 | Completed |
| `P2-06-P2-07-P2-08-P2-09.md` | The fifth architectural review, PG-02, P2-06, P2-07, P2-08, P2-09 | Completed |
| `P2-11-P2-12-PG-03.md` | The sixth architectural review (it closed Phase 2), P2-11, P2-12, PG-03, and the owner's two requests of that day, PG-04 and FMT-01 | Completed (recorded in `c01e33b`) |
| `P3-01-P3-02-P3-03-P3-04.md` | The seventh architectural review, P3-01, P3-02, P3-03, P3-04 | Next: started by the thread that completed the chunk before it |

After it come P3-05 to P3-07 and then P3-08 to P3-11, in the tracker's order.
