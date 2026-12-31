# Phase 1 history

Completed work items of Phase 1, in the order they were done: what each had to satisfy, what was built, how it was verified and how review went. The current state of the work is in the [progress tracker](../../IMPLEMENTATION_PROGRESS.md); decisions cited as ADR-001 onward are in the [decision log](../decisions.md).

## P1-01 — Headless Blood core

**Requirement.** Create, inspect, edit, and serialize documents in pure Blood `0.0.26` with no UI, browser, JS runtime, network, or DB, passing `blood test`, `blood check`, and `blood lint`.

**Scope.** A walking skeleton of the pure core: paragraphs of text runs with a small combinable mark set, addressed by block index and UTF-8 byte offset. The versioned envelope, stable IDs, attributes, direction, language and extension data belong to P1-02.

**Acceptance criteria.**

1. The root is a workspace that pins `0.0.26`. The core package `bloodyrichtext` lives in `core/` with `caps: []`, `test_caps: []`, no `deps` and no `ffi`.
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

## P1-02a — Versioned envelope, stable block IDs and format specification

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

## P1-02b — Attributes, direction, language and extension data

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

## P1-03a — Bridge ABI, shared fixture, Blood desktop proof on macOS and Wasm proof in Node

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

**Implementation summary.** Astra implemented the item with no change to the core. `bridge/` (package `bloodyrichtext_bridge`, `caps: []`) exports eight functions: version query, load, insert text, add mark, remove mark, save length, save and free. Documents live in shared `std.hot` boxes behind `u64` handles. `bridge/status.blood` is the one source of the status table (1 for success and 2 to 6 for the bridge, with 0 reserved, 100 to 124 for decode kinds, 200 to 204 for edit errors), mapped through exhaustive matches. `proof/desktop/` is a Blood program that loads, edits and saves a file through the core. `proof/fixture/` holds the shared input, expected output and edit script. `proof/wasm.mjs` and `proof/native.c` are the host harnesses, and `proof/run.sh <target>` builds into the ignored `dist/` and runs each proof.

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

## P1-03b — Remaining targets, platform matrix and React Native hosting decision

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

## P1-04 — Safe load validation

**Requirement.** Validate before editing or rendering; reading or selecting must trigger zero writes, and failed loads must never overwrite data with an empty document.

**Scope.** The core has no editor instance, selection or renderer yet, so this item establishes the guarantees those layers will rely on and proves them at the core and at the proof bridge. Selection and rendering inherit them: selection state is not part of a document (the format excludes it), and both will read a document through the same read-only access. Carried forward: P2-03 must show that changing a selection changes no document, and Phase 4 that rendering does not.

**Acceptance criteria.**

1. Every document is valid by construction. The only ways to obtain one are `Document.new()`, `decode` and the edit operations, and each yields a document that satisfies every model invariant. A reusable invariant checker (AR1-01) verifies: valid and unique block IDs; non-empty runs with no two adjacent runs carrying equal marks; valid language tags; valid, unique extension names in ascending byte order; every extension value within the integer range, with unique map keys in ascending byte order and an exact recorded depth of at most 32; and a canonical encoding that the decoder accepts and that decodes to an equal document and re-encodes to the same bytes.
2. The checker runs after every decode in the tests and after every step of every property. The checker itself is tested: for each invariant, a deliberately invalid document is reported as that violation.
3. Reading writes nothing. Every public read operation and `encode` takes the document read-only, which the compiler enforces. A test exercises every public read operation and shows the document equal and its encoding byte-identical afterwards, and fails if a new public read operation is added without being covered or the gap is made visible in review. At the bridge, read calls and refused calls leave the saved bytes identical.
4. A failed load leaves existing data untouched. The core offers one operation that replaces a document's whole content from bytes: on success the document equals `decode` of those bytes; on any failure it is equal and byte-identical to what it was, and the error is the one `decode` reports. A property shows this for arbitrary prior documents and arbitrary bytes, including empty input, whitespace, `{}`, a valid envelope with no blocks, and every truncation of the document's own encoding.
5. No failure path substitutes an empty document. `Document.new()` is the only source of an empty document, and no decode or replace path calls it to recover from an error. A valid document with no blocks is still loaded as such.
6. The abbreviated decode error kinds are spelled out (`UnknownAttribute`, `InvalidDirection`, `InvalidLanguage`), with the bridge's constant names following and its numbers unchanged (AR1-01).
7. `docs/architecture.md` states the load-safety guarantees and how each is enforced. `docs/format.md` and `docs/bridge.md` use the new names.
8. `blood test`, `blood test --release`, a fuzz run, `blood check` and `blood lint` pass for the whole workspace, and every proof target that passed before still passes.

**Implementation summary.** Astra implemented the item. `core/invariants_tests.blood` holds the checker: it reads a document's private fields, recomputes each rule independently of the constructors, and reports the first violation as a typed value with its location. A `checked_decode` helper and `assert_valid` run it after every successful decode in the core tests and after every property step. `core/reads_tests.blood` exercises all 24 public read methods and `encode`. `Document.replace_from_bytes` (in the codec) is `doc = decode(bytes)?`: the only assignment happens after validation. Production code never calls `Document.new()` outside its definition. The three decode error kinds and their bridge constants are spelled out, numbers unchanged. The suite grew from 91 to 100 tests, and to 104 through review.

**Testing and verification.** Fable's final run on the approved tree, every command with exit code 0: `BLOOD_NO_VERDICT_CACHE=1 blood test` and `--release`, 104 of 104, also from `bridge/` and `proof/desktop/`; `blood test --fuzz 45s`, six properties, 12,321 cases; `blood check`; `blood lint`, no findings; `git diff --check`; `/bin/bash -n` on the five scripts and `node --check` on the three modules; `proof/run.sh` for `desktop`, `desktop-x64`, `native`, `native-x64`, `native-asan`, `node` (also without `BLOOD_WASM_LD`), `bun`, `chrome`, `firefox`, `header-check`, `reads-check`, `ios-sim`, `android`, `linux-arm64` and `linux-x64` (each container ran the 104 tests, `blood check`, and the desktop, native, sanitizer and Node proofs). The renamed constants reach the generated C header, so every native target was rebuilt. Ten bugs injected by Fable in a scratch copy were each caught: a replace that validates but does not assign; a changed status number; a status mapped to the wrong constant; a checker that accepts an empty block ID or a duplicate ID; a decode error of the wrong kind; `Marks.contains` answering for the wrong mark; a read covered only through method syntax; a new uncovered public read. A new `mut` method was correctly not flagged. The check's script and self-test also pass under Linux `mawk`; `gawk` was not available to try.

| Behaviour | Where it is tested |
| --- | --- |
| Every invariant holds after every decode and every property step | `checked_decode` and `assert_valid` in `core/invariants_tests.blood`, called from every core test file and all five core properties |
| The checker reports each violation, and accepts valid documents at every limit | The eight `invariants …` tests in `core/invariants_tests.blood` |
| Reads, hits and misses, leave the document and its bytes unchanged | `core/reads_tests.blood` |
| Every public read is in the read test | `proof/run.sh reads-check`, with its self-test `proof/reads-check.sh` |
| A failed replace changes nothing and reports the decode error; a successful one equals `decode` | `core/codec/replace_tests.blood`, `core/codec/decode_tests.blood` |
| A valid document with no blocks still loads | `core/codec/replace_tests.blood` |
| Bridge reads, refused calls and failed loads leave saved bytes unchanged | `bridge/exports_tests.blood`, `bridge/status_tests.blood`, `bridge/sequence_tests.blood` |
| Status numbers 113, 115 and 116 keep their meaning under the new names | `bridge/status_tests.blood` |

**Review outcome.** Round 1 (Neon): `CHANGES REQUIRED`. Neon re-ran every check with exit code 0 (100 tests in dev and release, six fuzzed properties, `blood check`, `blood lint`, ten host proof targets), found no invariant violation reachable through the public API in 12,500 hostile steps from an outside package, confirmed in the release IR that `replace_from_bytes` does not touch the target on failure, measured the replace property over 2,500 seeds (5,396 changing successes, 252 equal successes, 7,786 syntax, 2,390 envelope and 1,676 schema failures, 654 of them late), and confirmed that no assertion was weakened. Of 50 injected bugs 45 were caught, one is equivalent, and four in the checker itself survived. Scores were 8 for unit test quality, test completeness and edge case coverage and 9 or 10 elsewhere.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-01 | Medium | The checker's accepting side is untested at the limits: rejecting an 8-byte language subtag, a 64-byte language tag, a 64-byte extension name or an underscore in an extension name goes unnoticed. | Accepted. A valid document at every limit must pass the checker and a round trip. |
| F-02 | Low | The checker takes the depth limit from the production constant, so it would move with a mistaken change to it. | Accepted. The checker states 32 itself. |
| F-03 | Suggestion | The inventory of public reads is guarded by a comment, which later accessors can outgrow unnoticed. | Accepted. A check compares the public reads the toolchain reports with those the read test exercises. |
| F-04 | Suggestion | The read test looks up only keys that are present. | Accepted. It also looks up an absent block ID, extension name and map key, and a key in a list. |

Neon advised leaving the checkbox in `requirements.md` open until P2-03 shows that selection writes nothing and Phase 4 shows that rendering does not; Fable agrees.

Remediation (Opus), production code untouched. F-01: three tests put a valid document at every limit through the checker and a round trip (block IDs, languages and extension names of the shortest and longest legal form in every character class; both integer limits; depth 32 as lists, as maps and mixed; every change of marks between one-byte runs), on the document and on a block. Opus also found and closed two more gaps on the accepting side (a digit `0` in a language subtag, a list whose deepest child is not last) and fourteen on the rejecting side (the character just outside each accepted range). F-02: the checker states 32 itself; with the production limit raised to 33 in a scratch copy the checker now refuses the document. F-03: `proof/run.sh reads-check` compares the public reads that `blood map --sig core/` reports with the reads `core/reads_tests.blood` calls by qualified name, so the calls are the inventory; it fails on an uncovered read, on a call to a read that no longer exists, on a public function of a shape it does not recognize, and when the map fails or is empty. A known limit: a qualified call counts even inside a helper that no test runs. F-04: the read test looks up an absent block ID, absent extension names on both owners, an absent map key and a key in a list. Opus reported 103 tests in dev and release and 55 of 55 injected bugs caught. Fable ran the check's script under Linux `mawk` as well (passes on the tree, fails naming the function when a read is uncovered).

Round 2 (fresh Neon): `CHANGES REQUIRED`. All twenty commands passed again (103 tests in dev and release, six fuzzed properties, eleven host proof targets). F-01, F-02 and F-04 are fixed: the four round 1 mutants and 21 new ones in the checker and the read test were all caught, and the checker itself now refuses a 33-deep value. All eight acceptance criteria are met. Scores were 8 for maintainability and 9 or 10 elsewhere. The new read inventory check has faults of its own:

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-05 | Low | The check reads inside string literals and has no boundary before a type name, so a read named only in a string or a test title counts as covered, a string that looks like a call is reported as a stale call, `//` inside a string hides the rest of the line, and `myDocument.to_plain_text()` counts as `Document.to_plain_text`. | Accepted. |
| F-06 | Low | Any public function with a single `move` parameter is exempt, including a generic one or one that takes a document. | Accepted. Unrecognized shapes fail. |
| F-07 | Suggestion | The absent block ID and extension name in the read test are fixed strings, so a property that happens to generate them would fail the guard. | Accepted. They are derived from the document. |

Neon judged the known limit (a qualified call in a helper that no test runs) acceptable. The check gets its own self-test, as the header check has.

Second remediation (Opus). F-05: the check now empties string, raw string and character literals and drops comments in one pass before it looks for calls, requires a boundary before a type name, and fails when it meets a literal it cannot scan on one line (a string that spans lines or holds `${...}`). F-06: only the parameter shapes that constructors use are allowed; a generic function, or one that consumes a document, fails as unsupported. F-07: the read test derives an unused block ID and extension name from the document, with a test where the first candidates are taken (104 tests). The check has a self-test, `proof/reads-check.sh`, whose refuse cases compare the complete message. Opus reported 34 of 34 mutants of the check caught. The script grew from 47 to 80 lines. Fable ran the self-test and the real comparison under Linux `mawk` (both pass); `gawk` is not installed on the host or in the container and has not been tried.

Round 3 (fresh Neon): `APPROVED`. All seventeen commands passed (104 tests in dev and release, six fuzzed properties with 11,617 cases, seven host proof targets). F-05, F-06 and F-07 are fixed: the eight round 2 cases behave correctly against the real map, 16 of 16 mutants of the check are caught by its self-test and 7 of 7 in the read test. Neon judged the check proportionate and advised keeping the design over a checked-in snapshot of the public API, which would show a new function in review but not that the read test calls it. All eight criteria are met and every score is 9 or 10. Three suggestions:

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-08 | Suggestion | A signature that spans source lines without a trailing comma is reported as unsupported (a false failure with a clear message). | Applied by Fable after approval, with self-test cases. |
| F-09 | Suggestion | A function that consumes `Vec<Value>` and returns something other than a `Value` was accepted as a constructor. | Applied by Fable after approval: the `move` shapes must return `Value`, with self-test cases. |
| F-10 | Suggestion | A byte string containing `${` is refused as unscannable although Blood does not interpolate it. | Declined. It fails with a clear message, the read test has no such literal, and each exception makes the scanner longer. |

The two applied suggestions were not re-reviewed; reverting either fails the self-test.

**Outstanding issues.** The checkbox in `requirements.md` stays open: the requirement also covers selecting and rendering, which do not exist yet. Carried forward: P2-03 must show that changing a selection changes no document, and Phase 4 that rendering does not. Known limits of `reads-check`: a qualified call counts even in a helper that no test runs; a string in the read test that spans lines or contains `${` is refused rather than scanned; `gawk` has not run it.

## P1-05 — Schema bounds and load fuzzing

**Requirement.** Enforce limits on document size, nesting depth, duplicate IDs, invalid spans, and cycles with typed errors; fuzz load, validation, and serialization with zero crashes.

**Scope.** How each term of the requirement maps to the format as it stands:

- Document size: new. One limit on the canonical encoding, enforced on load and on edit (ADR-023).
- Nesting depth: extension values are already limited to 32 containers with a typed error. JSON nesting beyond 128 containers becomes its own typed error (ADR-024). Blocks do not nest until P1-06, which enforces the block depth of 32 decided here.
- Duplicate IDs: already refused on load and on edit with typed errors, found with ordered structures (ADR-021). This item adds evidence at scale.
- Invalid spans: the format has no offsets. Its spans are runs (empty runs, adjacent runs with equal marks and malformed mark lists are refused on load) and edit ranges (out of range, inverted and mid-character ranges are refused). This item adds tests at the extremes of `u64`.
- Cycles: the format has no references between blocks; a block appears once, by value, and IDs are unique. A cycle cannot be written. The specification says so, and says that any future reference by ID must be validated against cycles.

The checkbox in `requirements.md` stays open until P1-06 enforces block nesting depth.

**Acceptance criteria.**

1. `docs/format.md` has a section listing every limit, its value, and the error reported on load and on edit, and states the two rules of ADR-023: limits are fixed, and nothing the model can build exceeds them.
2. Load refuses input longer than 16,777,216 bytes with a typed error before parsing, and refuses any input whose document would have a canonical encoding longer than that. For every accepted input the canonical encoding is no longer than the limit.
3. Every operation that can grow a document fails with a typed error and leaves the document unchanged when the result's canonical encoding would exceed the limit, and succeeds when it would not. No operation re-encodes the whole document to find out; the cost of each operation is stated and the cost of typing into a 100,000-character paragraph is measured before and after.
4. The invariant checker verifies after every step that the size the document tracks equals the length of its canonical encoding and is within the limit.
5. JSON nesting beyond 128 containers is reported as its own typed error at the bracket one level too deep, on every path that used to report it as malformed JSON.
6. Boundary tests for every limit, old and new: at the limit it is accepted, one past it is refused with the right error and offset. The limit paths are also exercised by a tape-driven property that runs the same production code with a small limit.
7. Every edit operation given offsets, indexes and ranges at the extremes of `u64` returns a typed error and does not trap.
8. A test at full scale: a document at the size limit made of many small blocks loads, encodes to the same bytes and is refused when one byte longer; a duplicate ID at the end of such a document is found. The suite stays practical to run (the added time is measured and reported).
9. Fuzzing: the properties' generators reach the limit paths; `blood test --fuzz` runs for at least five minutes per property with zero crashes, and the cases executed are recorded.
10. The bridge maps the new errors to new status numbers without renumbering any existing one; `docs/bridge.md` and the generated header follow.
11. `blood test`, `blood test --release`, `blood check` and `blood lint` pass for the whole workspace, and every proof target that passed before still passes, including `reads-check`.

**Implementation summary.** Astra implemented the item. Documents, blocks and extension values cache the length of their canonical encoding privately; `core/codec/size.blood` holds the size rules, and every growing edit computes the exact change before it commits. `decode` refuses input longer than `MAX_DOCUMENT_BYTES` before parsing. The canonical encoding is never longer than an accepted input, shown by a property. Public operations pass the fixed limit to private implementations, which tests call with small limits. Nesting beyond 128 containers is recognized from the JSON parser's own diagnostic, at no extra cost, and reported as `JsonTooDeep`. `Document.set_language` and `Document.set_extension` can now fail. New error kinds: `DecodeError.Kind.DocumentTooLarge` and `JsonTooDeep`, `EditError.DocumentTooLarge`; bridge statuses 125, 126 and 205, no existing number changed. The suite grew from 104 to 113 tests.

**Testing and verification.** Fable's final run on the approved tree with the three tests added after approval, every command with exit code 0: `BLOOD_NO_VERDICT_CACHE=1 blood test` and `--release`, 116 of 116, also from `bridge/` and `proof/desktop/`; `blood test --fuzz 300s`, eight properties, 63,194 cases (between 1,406 and 23,171 per property), zero crashes; `blood check`; `blood lint`, no findings; `git diff --check`; `/bin/bash -n` on the five scripts and `node --check` on the three modules; `proof/run.sh` for `desktop`, `desktop-x64`, `native`, `native-x64`, `native-asan`, `node` (also without `BLOOD_WASM_LD`), `bun`, `chrome`, `firefox`, `header-check`, `reads-check`, `ios-sim`, `android`, `linux-arm64` and `linux-x64` (each container ran the 116 tests, `blood check`, and the desktop, native, sanitizer and Node proofs). Astra measured typing one character into a 100,000-character paragraph at 3.6 microseconds before the change and 3.9 after, and Neon reproduced that in release mode. The full-scale test takes 1.9 seconds in dev and the minimal-block test under four.

Fable then injected 20 bugs in a scratch copy, one at a time. Eighteen were caught: the load limit off by one, reporting the wrong offset, or checked after the syntax; the edit limit off by one; a block length not updated; a wrong separator, quote, comma, colon, wrapper, sign or language length in the size rules; a comma not given back when a paragraph is removed; the limit value changed; the nesting diagnostic no longer recognized; a status renumbered or mapped to the wrong constant; and a loosened limit in `insert_text`. Two survived: `Document.set_language` and `Document.set_block_extension` passing a limit one byte too large. The small-limit tests call the private implementations and cannot see which limit a public operation passes on, and only `insert_text` was exercised at full size. Fable added a test that fills a document until each of nine public growing edits lands one byte past the real limit (refused, nothing changed) and then exactly on it (accepted, 16,777,216 bytes). With the limit loosened by one byte in each of the nine public operations in turn, the new test fails every time. It takes under eight seconds in dev including the build. After adding it Fable ran again, each with exit code 0: `blood test` and `--release` (117 of 117), `blood check`, `blood lint`, `git diff --check`, `proof/run.sh reads-check` and `proof/run.sh linux-arm64`; the other proof targets were not repeated because only a test file changed.

| Behaviour | Where it is tested |
| --- | --- |
| Input longer than the limit is refused before parsing, with the limit as the offset; input at the limit loads | `core/codec/limits_tests.blood` (many small blocks fill the limit), `core/codec/decode_tests.blood` |
| The canonical encoding is never longer than an accepted input, and a small load limit counts input bytes | The property "small load limits count input bytes and canonical encoding never grows" in `core/codec/robustness_tests.blood` |
| Every growing edit succeeds when the result fits exactly and fails one byte short, leaving the document unchanged | `core/model/limits_tests.blood` (every growing edit fits exactly and fails atomically one byte short) |
| Edits that shrink a document or keep its size succeed at the exact limit | `core/model/limits_tests.blood` (ten edits at the exact limit) |
| An edit fails exactly when its canonical result would not fit, over random sequences | The property "small limits accept exactly the edits whose canonical bytes fit" in `core/model/limits_tests.blood` |
| Every public growing operation passes on the real limit: one byte past it is refused, exactly on it is accepted | `core/model/limits_tests.blood` (every public growing edit stops at the real document limit) |
| Indexes, offsets and ranges at the extremes of `u64` return typed errors and do not trap | `core/model/limits_tests.blood` (extreme indexes and byte ranges fail atomically before arithmetic) |
| Nesting beyond 128 containers is `JsonTooDeep` at the 129th opener; a value too deep for both limits reports the JSON limit only when the syntax does not fit; brackets inside a string do not count | `core/codec/limits_tests.blood`, `core/codec/decode_tests.blood` (the nesting limit separates syntax errors from schema errors) |
| Load at scale stays linear: 28,532 full-size blocks at the limit, about 479,000 minimal blocks near it, a duplicate ID found at the very end | `core/codec/limits_tests.blood` |
| The cached lengths of the document, each block and each value equal the canonical encoding after every step, and an oversized document is refused even with an accurate length | `assert_valid` in `core/invariants_tests.blood`, called from every property step, and its two tests on cached lengths |
| Statuses 125, 126 and 205 are pinned, no other number moved, and an oversized insertion leaves the handle's document unchanged | `bridge/status_tests.blood` |

**Review outcome.** The first review delegate ended without a report (it stopped while its own fuzz run was still going) and was discarded; a fresh one was launched with the same brief.

Round 1 (Neon): `APPROVED`. All nineteen commands passed (113 tests in dev and release, eight fuzzed properties with 13,264 cases, eleven host proof targets). Neon checked the size rules against the encoder rule by rule; compared `std.json.str_encoded_len` with the writer for all 1,112,064 Unicode scalars; ran 1,200 hostile steps from an outside package and 2,500 inside with the cached lengths compared after every step, with no drift; confirmed that an edit fails exactly when the result would not fit, per operation at the limit; found no input whose canonical form is longer than itself; confirmed the small-limit entry points are unreachable from outside the package (six compile probes) and are the only path, one-line delegations from the public operations; measured the generators over 1,000 seeds (295 edits fitting exactly and 138 failing by one byte out of 20,000; 3,003 loads fitting exactly and 3,009 failing by one out of 8,000); and reproduced the performance claims in release mode (typing into a 100,000-character paragraph unchanged within noise, 6 to 15 nanoseconds added elsewhere, nothing dependent on the other blocks). 42 of 42 injected bugs were caught. All eleven criteria are met and every score is 9 or 10. Neon judged ADR-023 and ADR-024 sound.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-01 | Suggestion | No deterministic test for a value that is too deep for both limits, or for brackets inside a string. | Applied by Fable after approval. |
| F-02 | Suggestion | Edits that shrink or keep the size at the exact limit are covered only by the property. | Applied by Fable after approval: ten such edits at the exact limit. |
| F-03 | Suggestion | `JsonTooDeep` depends on the wording of a standard library diagnostic; four tests fail if it changes. Ask upstream for a structured reason. | Accepted: added to the questions for the Blood toolchain. |

Fable also added a test Neon did not ask for: a document of about 479,000 minimal blocks near the limit loads and encodes unchanged, so that work growing faster than the block count on load would stall the suite (the reviewed full-scale test has 28,532 blocks). It takes under four seconds in dev. After Fable's own injected bugs showed that a loosened limit in a public operation went unnoticed, Fable added a fourth test, described under testing above. These four additions were not re-reviewed.

**Outstanding issues.** The checkbox in `requirements.md` stays open until P1-06 enforces the block nesting depth of 32 (ADR-024). `JsonTooDeep` is recognized by the wording of a standard library diagnostic; four tests fail if a toolchain upgrade changes it, and a structured reason is on the list of questions for the Blood project. How much memory a load uses relative to its input has not been measured on Wasm or on a phone. Carried forward: P1-07 must apply the size limit to the result of a migration.

## P1-06 — Unknown content preservation: the split

**Requirement.** Keep unrecognized blocks, marks, and attributes intact as inert data with a plain-text fallback label; block edits that would corrupt them.

The item carried AR1-04 (the one breaking model and format change) and the rest of AR1-03 (block depth). It was split by layer, so that each layer of the model and the format changed once and each commit could be reviewed on its own. The checkbox was ticked with P1-06b.

| Order | Sub-item | What it delivered |
| --- | --- | --- |
| 1 | P1-06a — Unrecognized block kinds and attributes, child blocks and the block depth limit | One name grammar. Stored block kinds; a block of any well-formed kind is kept with its `label`, attributes, content and `children`. Core attributes the reader does not define are kept. Rules that depend on the kind are checked whatever the member order. Block nesting of at most 32 with `BlockTooDeep` (closes the P1-05 checkbox). Unrecognized blocks are inert. The three new properties, for blocks and attributes. Bridge statuses, the shared fixture and the playground follow. |
| 2 | P1-06b — Inline nodes, marks that carry values and unrecognized inline content | Content holds text runs and non-text inline nodes. Marks are two bits for the plain core marks plus a sorted list for the rest, and are no longer copied. The format says how a mark with attributes is written and ordered. Unrecognized marks and inline nodes are kept, with a fallback label on inline nodes. Edit offsets and the edits around inline nodes are defined. The properties are extended to inline content. `UnknownMark` is retired. |

## P1-06a — Unrecognized block kinds and attributes, child blocks and the block depth limit

**Requirement.** The parent's text above, for blocks and attributes; and from P1-05, "Enforce limits on ... nesting depth ... with typed errors" for the block tree.

**Decisions.** ADR-025 to ADR-030, written before implementation. They build on ADR-004, ADR-009, ADR-012, ADR-013, ADR-020, ADR-021, ADR-023 and ADR-024.

**Acceptance criteria.**

1. `docs/format.md` defines the name grammar, the members of a block (`id`, `kind`, `label`, `attrs`, `content`, `children`), what is kept when unrecognized and what is refused, the rules of the `paragraph` kind, the block nesting limit in the limits table, the new and the retired errors with their offsets, the error precedence including the rules that depend on the kind, the canonical member order, the reserved vocabulary that remains, and examples.
2. Load keeps a block of any well-formed kind name, core or extension, with its label, attributes, text runs and children, and keeps a well-formed core attribute name that is not defined for its owner, on the document and on every block, with any extension value. Encoding such a document gives canonical bytes that decode to an equal document. Nothing is dropped or repaired.
3. Load refuses, with the typed error and exact offset the format gives: a malformed kind or attribute name (`InvalidName`); an empty `label` or `children` (`EmptyOptional`); `label` or `children` on a paragraph (`UnexpectedMember`); a block at nesting level 33 (`BlockTooDeep`), while level 32 loads; an ID used twice anywhere in the tree (`DuplicateId` at the second occurrence in reading order); and everything refused before for structural reasons. `dir` and `lang` are validated on every block whatever its kind. `DecodeError.Kind.UnknownBlock` and `UnknownAttribute` no longer exist.
4. A rule that depends on the kind gives the same result for every order of the block's members. The schema is still read in one pass: no block is read again because its `kind` came late, and a scale test with `kind` last at every level of a deep, wide document shows load time stays linear.
5. A block stores its kind, its optional label and its children. Public reads expose the kind's name and whether it is recognized, the label, the fallback label, the children and the attributes kept without interpretation, lending and not copying. No public operation creates or changes unrecognized content. Every public read is covered by the read tests, and `proof/run.sh reads-check` passes.
6. Unrecognized blocks are inert. Every public edit addressed to one fails with `EditError.UnrecognizedBlock`, checked after `BlockOutOfRange` and before every other rule, and leaves the document and its canonical bytes unchanged. `remove_block` removes one whole, with its descendants, and frees their IDs. `insert_paragraph` refuses an ID in use anywhere in the tree, and a public read answers whether an ID is in use anywhere. Edits to paragraphs leave every unrecognized block and attribute byte-identical in the canonical encoding.
7. Cached lengths stay exact at every level, including nested blocks, labels and kept attributes. Every growing public edit still stops at the real document limit in a document that holds unrecognized content. No operation re-encodes the document. Typing one character into a 100,000-character paragraph is measured in release mode before and after.
8. The invariant checker also verifies names, the rules of the kind, depth of at most 32, IDs unique across the tree, kept attributes sorted, unique and free of names the owner defines, nonempty labels and nonempty children lists, and the cached length of every nested block. Each new violation has a test that corrupts a document and sees the violation located. The checker runs after every decode and every property step.
9. Three new tape-driven properties, each with the checker after every step: member-order invariance, escape invariance, and unrecognized content surviving edits elsewhere and refused edits to itself. The generators of the existing properties also produce unrecognized blocks, child blocks and kept core attributes. `blood test --fuzz` runs at least 300 seconds per property with zero crashes, and the cases executed are recorded.
10. Boundary and scale tests: nesting levels 32 and 33, also with members in an adverse order and with an attribute value 32 containers deep at block level 32; a deep and wide document near the size limit loads and encodes unchanged.
11. Plain text has one stated rule for nested and unrecognized blocks, and tests for it.
12. The bridge gains statuses 127 (`DECODE_BLOCK_TOO_DEEP`), 128 (`DECODE_UNEXPECTED_MEMBER`) and 206 (`EDIT_UNRECOGNIZED_BLOCK`). Statuses 113 and 119 are retired and never reused. No other number moves. `docs/bridge.md` and the generated header follow, and tests pin all of it.
13. The shared fixture's input gains an unrecognized block (a label, a core and an extension attribute, children that include a paragraph) and unrecognized core attributes on the document and on a paragraph. Every host also attempts an edit on the unrecognized block and requires the refusal. The expected bytes hold the unrecognized content intact, and every proof target produces them.
14. The playground shows an unrecognized block as an inert box with its fallback label and its children, offers a sample for it, keeps every sample under "refused" refused with the right status, and says in its notice what a visitor can and cannot do. Both of its checks pass with cases for the new behaviour.
15. `blood test`, `blood test --release`, `blood check` and `blood lint` pass for the workspace, and every proof target that passed before still passes.

**Implementation summary.** Astra implemented the item; Opus and Fable changed it in remediation (below). A new `Name` type holds the one name grammar (ADR-026); `ExtensionName` wraps it, so callers can read any name and write only extension names. A block stores an opaque `Block.Kind`, a label (a plain string, empty when absent, read as an option) and its children (a list, empty when it has none), so an empty label or an empty list of children cannot be built. `PARAGRAPH` is the one recognized kind. The decoder reads a block once: rules that do not depend on the kind are checked in reading order, and the two that do (`label` and `children` on a paragraph) at the closing brace from saved offsets, so a late `kind` costs nothing. Nesting level 33 fails with `BlockTooDeep` at its opening brace, after the check that the value is an object. A well-formed attribute name that its owner does not define is kept; `dir` and `lang` are validated on every block. IDs are unique across the tree, on load and on `insert_paragraph`; `Document.contains_id` answers for the whole tree. Every in-place edit addressed to an unrecognized block fails with `EditError.UnrecognizedBlock` after `BlockOutOfRange` and before every other rule; `remove_block` removes one whole. Cached lengths cover labels, children and kept attributes at every level. Plain text follows ADR-027. `DecodeError.Kind` lost `UnknownBlock` and `UnknownAttribute` and gained `BlockTooDeep` and `UnexpectedMember`. Bridge: statuses 127, 128 and 206 added, 113 and 119 retired, proof ABI still 1. The shared fixture gained a poll block with a label, a core and an extension attribute and two children, and every host attempts an edit on it and requires the refusal. The playground draws an unrecognized block as a read-only box with its kind, label, text and children, has the samples "Read-only poll", "Paragraph with children" and "Blocks too deep", and never selects or edits a box. The suite grew from 117 to 136 tests, the playground's checks from 348 to 449 in Node and from 103 to 510 in the browser.

While the item was in remediation another session, at the owner's request, renamed the project to Bloody Rich Text (`9461893`): packages `bloodyrichtext`, `bloodyrichtext_bridge` and `bloodyrichtext_desktop`, symbols `bloodyrichtext_*` and `BLOODYRICHTEXT_*`, format value still `"bloodyrich"`. The uncommitted work was carried across with the same mechanical renames, and every check below was run on the renamed tree.

**Testing and verification.** Fable's final run on the approved tree, every command with exit code 0: `BLOOD_NO_VERDICT_CACHE=1 blood test` and `--release` at the root, in `bridge/` and in `proof/desktop/`, 136 of 136 each; `blood check`; `blood lint`, no findings; `git diff --check`; `blood test --fuzz 300s`, 11 properties, 52,954 cases (between 830 and 21,598 per property), zero failures, 55 minutes, on Blood sources byte-identical to the committed ones (checked by hash); `proof/run.sh` for `desktop`, `desktop-x64`, `native`, `native-x64`, `native-asan`, `node`, `bun`, `chrome`, `firefox`, `header-check`, `reads-check`, `ios-sim` (iPhone 17 Pro Max simulator), `android` (API 35 emulator), `linux-arm64` and `linux-x64` (each container ran the 136 tests, `blood check`, and the desktop, native, sanitizer and Node proofs); `playground/build.sh`, `node playground/check.mjs` (449 checks) and `node playground/browser-check.mjs` (510 checks). Fable looked at the built page in headless Chrome with the "Read-only poll" sample in light and dark at 1280 px and at 360 px: the poll box, its nested map box and the paragraph after it render as intended, the caret sits in the paragraph, and nothing scrolls sideways.

Injected bugs, each in a scratch copy, one at a time. Core and bridge: Fable injected 31 into the approved tree (depth off by one, the kind rules skipped or reordered, an empty label or list of children accepted, a label or separator left out of a cached length, a duplicate member overwriting the first, a setter or range edit skipping the recognition check, the check placed after an argument rule, a shallow ID search, each plain-text rule bent, a retired status reused, two statuses swapped, and others) and all 31 were caught. Before remediation 29 of 30 were caught; the survivor (the depth check placed before the object-type check, so that a non-object at level 33 would be reported as too deep) became FB-01 and is now caught. The reviewers injected their own in every round (16 to 29 in the core and bridge each time, all caught in every round). Playground: Fable injected 40 into the lines the item changed (15 survived at first; all 39 of the final list are caught), and Opus then swept `selection.mjs`, `boundary.mjs`, `render.mjs`, `main.mjs` and `offsets.mjs` with 405, of which 380 are caught and 25 are equivalent with a reason recorded for each; the last reviewer challenged ten of those reasons and upheld nine (K-03).

Astra measured typing one character into a 100,000-character paragraph in release mode at 3.3 microseconds before and after the change; the reviewers measured 3.2 to 4.3 on an idle machine and 8.4 on a loaded one. Loading a 32-level tree with `kind` last at every level is linear: about 2.5, 4.7 and 10 milliseconds for 4.1, 8.2 and 16.4 MB.

| Behaviour | Where it is tested |
| --- | --- |
| Names: 1 to 64 bytes, every byte, segments, escapes; kinds and attribute names share the grammar | `core/codec/tree_tests.blood`, `core/codec/attributes_tests.blood`, `core/model/attributes_tests.blood` |
| Unrecognized kinds, labels, children and attributes load and encode to canonical bytes that decode to an equal document | `core/codec/tree_tests.blood`, `core/codec/encode_tests.blood`, the three properties in `core/codec/preservation_tests.blood` |
| `label` and `children` on a paragraph are `UnexpectedMember`, after missing members, label first, for all 24 member orders | `core/codec/tree_tests.blood` (paragraph kind rules follow missing members and use canonical order in every permutation) |
| Level 32 loads with an attribute value 32 containers deep; level 33 is `BlockTooDeep` at its brace; a non-object is `WrongType` at levels 1, 32 and 33 | `core/codec/tree_tests.blood`, `bridge/status_tests.blood` |
| IDs are unique across the tree on load and on insertion; removal frees a subtree's IDs | `core/codec/tree_tests.blood`, `core/model/inert_tests.blood` |
| Every edit addressed to an unrecognized block is refused before its arguments are looked at, and changes nothing | `core/model/inert_tests.blood`, the property "unrecognized content survives edits and refusals byte for byte" |
| Member order, whitespace and escape spellings do not change the document | The properties "member order and whitespace preserve trees and locate forbidden values" and "escape spellings preserve every key and string in a tree" |
| A deep, wide tree near the size limit with `kind` last loads in linear time and encodes unchanged; every public growing edit stops at the real limit in a mixed document | `core/codec/limits_tests.blood`, `core/model/limits_tests.blood` |
| Plain text: content before children, an empty paragraph is an empty line, a fallback label only for an unrecognized leaf without content | `core/codec/tree_tests.blood`, `core/reads_tests.blood` |
| Invariants: names, kind rules, depth, tree-wide IDs, kept attributes sorted and free of defined names, nested cached lengths, each with a corruption test | `core/invariants_tests.blood` |
| Statuses 127, 128 and 206 pinned, 113 and 119 never reused, the three edit exports refuse an unrecognized block | `bridge/status_tests.blood`, `bridge/exports_tests.blood`, `proof/header-check.sh` |
| Every host keeps the poll block intact and is refused an edit on it | `proof/run.sh` targets against `proof/fixture/` |
| Playground: one rule for a native range next to or over read-only boxes; a selection is cleared only when it lies in the view and on a box; labels are text, cut by the view limit, never an empty element; the keyboard, clicks, loads and recovery | `playground/check.mjs`, `playground/browser-check.mjs` |

**Review outcome.** Five rounds, each by a fresh Neon delegate that ran the suites, the proofs and its own injected bugs.

Round 1: `CHANGES REQUIRED`. Scores 8 to 10. Round 2: `CHANGES REQUIRED`, test completeness 8. Round 3: `CHANGES REQUIRED`, test completeness 8. Round 4: `CHANGES REQUIRED`, functional correctness and test completeness 8. Round 5: `APPROVED`, all fifteen criteria met, every score 9 or 10 (maintainability, readability, test completeness and regression risk at 9), 39 of 42 injected bugs caught with the three survivors being one equivalent and two in files this item did not touch. From round 2 on, nothing was found in the core, the bridge, the proofs or the documents; every later finding was in the playground.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-01 | Medium | A triple click on the paragraph before a read-only box cleared the selection. | Fixed by Opus: a read-only block has no selectable text, and `resolveRange` moves a range end in or beside one to the nearest paragraph in the range. |
| F-02 | Low | A label cut at the view limit rendered an empty or doubled title. | Fixed by Opus: the view model keeps a missing label missing. |
| F-03 | Suggestion | Store `children` as a list, not an optional list. | Accepted, done by Opus. Fable did the same for `label` on Opus's recommendation; round 2 reviewed both. |
| F-04 | Suggestion | ADR-027's plain-text sentence was looser than the format. | Fixed by Fable. |
| FB-01 | Low | Fable's injected bug: nothing pinned `WrongType` for a non-object at level 33. | Fixed by Opus with a core test and a bridge test. |
| G-01 | Low | Deleting the guard that clears a selection landing only on a box survived both playground suites. | Fixed by Fable with a browser test. |
| G-02 | Suggestion | No browser test for a range from a box into the paragraph after it. | Accepted, added by Fable. |
| H-01 | Low | A label written with `innerHTML` survived. | Fixed by Fable with a browser test. |
| H-02 | Low | Deleting the `keydown` return when there is no paragraph survived. | Fixed by Fable with a browser test. Fable also removed three unreachable checks and simplified three conditions after a sweep of its own. |
| J-01 | Medium | One of those simplifications was wrong: with `.matches('.readonly')` gone from the clear in `capture()`, a range from above the view to the start of a paragraph cleared the selection on a document with no read-only block. It never left the working tree. | Fixed by Opus: a selection is cleared only when it lies wholly in the view and touches a read-only box. Opus re-verified the other five changes by differential runs. |
| J-02, J-03 | Low | Untested guards in `keydown` and `edit()`; `run()`'s recovery could fire unnoticed. | Fixed by Opus with tests; the browser suite now checks after every test how many WebAssembly instances were made. |
| J-04 | Suggestion | Older selection guards unpinned. | Accepted, done by Opus, who found and fixed a defect on the way: `reset()` looked only at the selection's anchor, so a backwards drag from below the view followed by a load left the new document selected. |
| K-01 | Suggestion | `toIndex` is not tested with fractional or missing offsets. | Applied by Fable after approval: three cases added, which fail without the check. Not re-reviewed. |
| K-02 | Suggestion | No test makes `bloodyrichtext_load` return a status that is not a decode status. | Deferred to the next playground item that touches `bridge.mjs`: it needs a stand-in Wasm instance the Node suite does not have, and the file is unchanged since PG-01. Listed under carried forward. |
| K-03 | Suggestion | One of Opus's 25 "equivalent" bugs (dropping the `break` after a cut run in `excerpt()`) differs for a caret that splits a surrogate pair, which the page never passes, and costs time on many runs. | Declined: the code is right as it stands and the input cannot come from the page. Recorded here. |

Two things about the process are worth keeping. Fable's round 3 remediation was larger than what the orchestrator should fix itself (about 70 lines of tests and six of source), and one of its simplifications was the regression J-01; remediation of that size goes to Opus. And the playground's suites had never been swept by injected bugs the way the core's had, which is why three rounds each found one more untested line; the sweep in round 4 ended that.

**Outstanding issues.** The P1-06 checkbox stays open until P1-06b keeps unrecognized marks and inline nodes. Until then a mark other than `bold` and `italic`, and an inline node without `text`, are still refused. K-02 is carried forward. In the playground, noticed by Opus and left alone: Cmd with an arrow key is taken as a plain character move, so the browser's own shortcuts on those keys do not work while the document has focus, and on a document with no paragraph the arrow keys are taken and do nothing, so they do not scroll it.

## P1-06b — Inline nodes, marks that carry values and unrecognized inline content

**Requirement.** The parent's text above, for inline content: unrecognized marks and inline nodes are kept intact as inert data, an inline node has a plain-text fallback label, and edits that would corrupt them are refused or leave them alone.

**Decisions.** ADR-032 to ADR-036, written before implementation and after a probe on Blood 0.0.26. They build on ADR-005, ADR-008, ADR-009, ADR-012, ADR-014, ADR-021 and ADR-025 to ADR-030. The probe changed one point of the draft design: a public enum stored directly cannot lend a matched payload on to a caller in another package, so `Inline` is opaque and is read through `Inline.view()`, as `Value` is (ADR-036).

**Acceptance criteria.**

1. `docs/format.md` defines the two content elements (text run and inline node) and their members, a mark in both forms, what is kept when unrecognized and what is refused, every error with its offset, the precedence of errors inside a content element and inside `marks` including the rules checked at a closing brace, the canonical member order of a run, a node and a mark and the order of marks, the count of the deepest JSON a valid document needs, how an inline node counts in edit offsets and in plain text, the retired `UnknownMark`, the reserved vocabulary that remains, and examples.
2. Load keeps an inline node of any well-formed kind with its label, attributes and marks, and a mark of any well-formed name, plain or with attributes, on text runs and on inline nodes, in a paragraph and in an unrecognized block alike. Encoding such a document gives canonical bytes that decode to an equal document. Nothing is dropped or repaired.
3. Load refuses, with the typed error and exact offset the format gives: a content element with neither `text` nor `kind` (`MissingMember`); `kind`, `label` or `attrs` beside `text` (`UnexpectedMember`, in that order); a malformed inline kind or mark name (`InvalidName`); an empty node `label`, node `attrs`, mark `attrs` or `marks` (`EmptyOptional`); a mark object without `kind` or without `attrs` (`MissingMember`); `bold` or `italic` in object form (`UnexpectedMember` at the `attrs` value); a mark that is neither a string nor an object (`WrongType`); a repeated mark name in either form (`DuplicateMark`) and a mark out of order (`MarkOrder`), the repeat reported first; two adjacent text runs whose marks are equal including attribute values (`AdjacentEqualMarks`); and everything refused before for structural reasons. `DecodeError.Kind.UnknownMark` no longer exists.
4. A rule that depends on what an element is gives the same result for every order of the members of a content element and of a mark object. The schema is still read in one pass.
5. The model stores a block's content as inline elements. Public reads expose the content, whether an element is a text run or an inline node, a run's text and marks, a node's kind, label, fallback label, attributes and marks, the two core marks, and an unrecognized mark's name and attributes, lending and not copying; a caller in another package can pass a lent part on without cloning. `Marks` is not `Copy`. No public operation creates or changes an inline node or an unrecognized mark. Every public read is covered by the read tests and `proof/run.sh reads-check` passes.
6. An inline node occupies the three bytes of U+FFFC in its block's offsets and `Block.to_text` writes that character for it. An offset inside a node is `NotScalarBoundary`, and one past the end counts nodes. `Document.to_plain_text` writes each node's fallback label in its place, in every kind of block.
7. Edits follow ADR-035. Inserted text joins the run that ends at the offset, else the run that starts there, else becomes a new unmarked run, including before, between and after nodes. A deletion removes the nodes its range covers whole and joins text runs that become adjacent with equal marks. `add_mark` and `remove_mark` change only text runs and leave a node and its marks untouched, also when the range holds nothing but nodes. An unrecognized mark stays on its text through every split, join, insertion and deletion, and no edit to `bold` or `italic` changes one. A refused edit changes nothing. An edit elsewhere leaves every inline node and every unrecognized mark byte-identical in the canonical encoding.
8. Cached lengths stay exact at every level, including marks, nodes and their attributes. Every growing public edit still stops at the real document limit, including a mark edit whose split repeats an unrecognized mark with attributes. No operation re-encodes the document. Typing one character into a 100,000-character paragraph is measured in release mode before and after.
9. The invariant checker also verifies, for every content element at every block level: a nonempty run text; adjacent text runs with different marks; a valid node kind; a nonempty stored label; node and mark attributes sorted, unique, well-named and with valid values; the other marks in strictly ascending name order with valid names and never `bold` or `italic`; and every cached length of a mark, a mark set and a node. Each violation has a test that corrupts a document and sees the violation located. The checker runs after every decode and every property step.
10. The three properties of P1-06a (member order, escape spellings, survival under edits and refusals) cover inline nodes, both forms of mark and their attributes. The sequence model in `core/model/sequence_tests.blood` models inline nodes and unrecognized marks per byte and checks every edit against it, including offsets inside a node. The generators of the other properties produce the new shapes. `blood test --fuzz` runs 300 seconds per property with zero crashes, and the cases executed are recorded.
11. Scale tests in release mode: a run with very many marks and a paragraph with very many inline nodes load, encode unchanged and are edited in time that grows no faster than linearly with a logarithmic factor; the times are recorded.
12. Bridge status 120 (`DECODE_UNKNOWN_MARK`) is retired and never reused. No other number moves and the proof ABI stays 1. `docs/bridge.md` and the generated header follow, and tests pin all of it.
13. The shared fixture's input gains an unrecognized plain mark and an unrecognized mark with attributes on the run the script splits, and an inline node with a label, an attribute and a mark. The script's offsets count three bytes for the node; it adds a mark edit across the node and a refused edit inside it. The expected bytes hold the unrecognized marks on every part of the split run and the node intact, and every proof target that is run produces them.
14. The playground draws an inline node as an inert chip with its fallback label, counts three bytes for it so that an edit lands where the caret is, leaves an unrecognized mark visibly unstyled, has a sample for both, and says in its notice what a visitor can and cannot do. Both of its checks pass with cases for the new behaviour.
15. `blood test`, `blood test --release`, `blood check` and `blood lint` pass for the workspace, and `proof/run.sh` passes for `desktop`, `native`, `native-asan`, `node`, `chrome`, `header-check` and `reads-check`. The other platforms are not run (ADR-031).

**Implementation summary.** Astra implemented the item from a brief that fixed the public names, the error precedence and the fixture script; nothing was changed after its handoff. A block now stores `content: Vec<Inline>`. `Inline` wraps a private enum of `Run` and `InlineNode` and lends `Inline.View` (`.Text(view Run)` or `.Node(view InlineNode)`); `Block.content()` replaces `Block.runs()`. `Marks` holds the two core bits, the other marks as `OpaqueMark` values in ascending name order (name, sorted attributes, cached encoded length) and the sum of their lengths, so its own encoded length is O(1); it is no longer `Copy`. An inline node stores its kind, optional label, attributes, marks and cached encoded length, and no operation changes one. `INLINE_OBJECT` is the public constant for U+FFFC. The decoder reads a content element once, decides at its closing brace whether it is a run or a node, and reads a mark as a string or as `{kind, attrs}`; a repeated mark name is found by a binary search over the sorted names read so far, only when a name is not above its predecessor. `DecodeError.Kind` lost `UnknownMark`. The encoder merges `bold` and `italic` into the other marks by name. Edits locate an offset as a place in a run or a gap with no adjacent run; a range edit computes the exact resulting size from cached lengths before it moves anything, treating a surviving node as a barrier between runs and comparing whole mark sets where runs might join. Bridge: status 120 retired, nothing else moved, proof ABI still 1. The fixture's first paragraph gained a run with `bold`, an attributed `link` and plain `underline`, an `app.mention` node and a six-step script; every host applies it. The playground draws a node as a chip whose only text is one U+FFFC with the label as generated content, so the page's offsets are the core's with no change to the offset code; `selection.mjs` gained twelve lines for drawing the caret at a chip's edge and for clicks on a chip. The suite grew from 136 to 151 tests, the playground's checks from 449 to 472 in Node and from 510 to 547 in the browser.

**Testing and verification.** On the approved tree, by the hash of its inputs (Blood sources `548f07c2…`, proof inputs `f22084e9…`, playground `6050ddfd…`, the same at handoff, review and commit), every command with exit code 0. By Astra, and again by Neon in a scratch copy except where noted: `BLOOD_NO_VERDICT_CACHE=1 blood test`, 151 of 151; `blood test --release`, 151 of 151 (Astra); `blood check`; `blood lint`, no findings; `git diff --check`; `proof/run.sh` for `desktop`, `native`, `native-asan`, `node`, `chrome`, `header-check` and `reads-check`, each host saving the same 1,228 bytes; `playground/build.sh`, `node playground/check.mjs` (472 checks) and `node playground/browser-check.mjs` (547 checks). By Fable: `blood test --fuzz 300s` in a scratch copy, 11 properties, 42,117 cases (between 407 and 18,497 per property), zero failures, 55 minutes; `git diff --check`; a look at the built page in headless Chrome with the "Mention and link" sample in light and dark at 1280 px and at 360 px, where the chip, the unstyled link, the caret after an insertion beside the chip and the saved JSON are as intended, a click on the chip's right half reports byte 8, the insertion lands there and nothing scrolls sideways. Not run, under ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`; no Docker, simulator or emulator was started.

Injected bugs, each in a fresh scratch copy, one at a time. Astra swept every condition, early return, guard and fallback it had changed in Blood, JavaScript and C before handing off: 228, of which 225 are caught; three first survived and got tests, and the three that remain change no behaviour (an insertion at the end of a run taking the general path, a mark edit that re-splits and rejoins a run that already has the mark, and a defensive branch no public input reaches). Neon injected 34 of its own, all caught. Fable injected 28 into the core of the approved tree (an offset just after a node taken as inside it, the wrapper of a first run left out of a size, each bound of a covered node moved by one, a split that drops the other marks from its left part or gives the changed bits to its tail, a join that ignores the other marks or the two bits, a wrong separator or prefix in the size preflight, each fragment bound moved by one, the closing-brace checks skipped, a missing `attrs` accepted, a repeat told from order wrongly, a cached length left out, an attributed mark written as a string, a node written without its marks, plain text and edit text swapped, `lang` validated on a node, and others). Every one still passes `blood check`, and every one fails the suite: 28 of 28.

Measured in release mode. Typing one character into the middle of a 100,000-character paragraph: 3.37 microseconds before, 3.56 after. A run with 12,500, 25,000 and 50,000 marks decodes in 0.56, 1.14 and 2.40 ms and encodes in 0.12, 0.23 and 0.47 ms. A paragraph with 25,000, 50,000 and 100,000 inline nodes decodes in 2.0, 4.3 and 8.7 ms, encodes in 0.70, 1.44 and 2.87 ms, and takes an insertion at its midpoint in 0.12, 0.25 and 0.63 ms: an edit walks every element of its block.

| Behaviour | Where it is tested |
| --- | --- |
| Every refusal inside a content element and inside `marks`, with its offset, in a paragraph and in an unrecognized block, for all 24 orders of conflicting members and both orders of a mark object | `core/codec/inline_tests.blood` (inline member errors precede shape and adjacency checks in every block; inline marks validate both forms before checking for repeats and order) |
| Node and mark attributes take every extension value and keep `dir` and `lang` as data | `core/codec/inline_tests.blood` (inline node and mark attributes enforce the complete opaque value grammar) |
| Canonical order of members and of marks across both forms; adjacency compared on attribute values | `core/codec/inline_tests.blood`, `core/codec/encode_tests.blood` |
| The deepest valid document has 102 containers and one more is a schema error | `core/codec/inline_tests.blood` (inline attributed mark at 102 containers loads and one more gives a schema error) |
| Insertion joins left, then right, then opens a gap; deletion removes covered nodes whole and joins equal runs; mark edits skip nodes and keep an attributed set through every split and join | `core/model/inline_tests.blood`, the per-byte model in `core/model/sequence_tests.blood` |
| Offsets around and inside a node, a literal U+FFFC against a node, plain text with fallback labels | `core/model/inline_tests.blood`, `core/codec/inline_tests.blood`, `core/model/document_tests.blood` |
| Member order, whitespace and escape spellings do not change inline content; unrecognized inline content survives edits and refusals byte for byte | The three properties in `core/codec/preservation_tests.blood` |
| Every growing edit fits exactly and fails one byte short at the real limit, including a split that repeats a million-byte link | `core/model/limits_tests.blood` |
| 50,000 marks on a run and 100,000 nodes in a paragraph load, encode unchanged and take an edit | `core/codec/limits_tests.blood` |
| Invariants of every element, mark and cached length, each with a corruption test | `core/invariants_tests.blood` |
| Every public read, and lending across a package boundary | `core/reads_tests.blood`, `proof/desktop/main_tests.blood`, `proof/run.sh reads-check` |
| Status 120 gone and unused, the other numbers unchanged, a formerly unknown mark survives an exported load | `bridge/status_tests.blood`, `bridge/exports_tests.blood`, `proof/header-check.sh` |
| Every host applies the six-step script and saves the same bytes | `proof/run.sh` targets against `proof/fixture/` |
| Playground: one U+FFFC per chip, the label outside the text, unstyled marks, the caret at both edges of a chip in both directions, clicks, arrows and edits beside a chip | `playground/check.mjs`, `playground/browser-check.mjs` |

**Review outcome.** One round. A fresh Neon read the requirement, the decisions and the code before the implementer's report, ran the suites, the proofs and its own injected bugs in a scratch copy, and returned `APPROVED`: all fifteen criteria met, every score 9 or 10 (unit test quality and performance at 9), no finding above `Suggestion`.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| R1-01 | Suggestion | The playground's `excerpt()` does not cut an inline chip's label, so a very long label is written whole into the page. | Deferred to the playground part of the next item: it changes non-test code, which is not Fable's to write. Listed under carried forward. |
| R1-02 | Suggestion | No focused test joins across a removed node where two link values differ but have the same encoded length; the sequence property catches that bug, the inline tests alone do not. | Deferred to the first Blood change of the next item. A test added now would have changed the Blood sources under a fuzz campaign already running. Listed under carried forward. |
| R1-03 | Suggestion | The cross-package lending test forwards two of the new reads and not the other five. | Deferred with R1-02. |

The item took about an hour and fifty minutes from baseline to commit, against most of a day for P1-06a. What made the difference: the probe before the brief, which replaced the one part of the draft design that would not have worked; a brief that fixed names, precedence and the fixture script; the implementer's own sweep of injected bugs; and the two-target rule, which removed every container, simulator and emulator run. What did not go well: Fable's injected bugs ran the whole suite for each bug beside the fuzz campaign, about three minutes each, and the runner kept no output per bug; both are now in the working rules.

**Outstanding issues.** R1-01 to R1-03 are carried forward. K-02 is still carried forward, since `playground/bridge.mjs` was not touched. For the architectural review that is now due: an inline node stores its label as an option while a block stores an empty string; inline nodes and unrecognized marks reuse the block `Attributes` type, whose language field they must never set; an edit still walks every element of its block. The line break inside a paragraph (AR1-07) will be the first recognized inline kind.
