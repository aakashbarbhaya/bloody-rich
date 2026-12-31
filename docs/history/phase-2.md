# Phase 2 history

Completed work items of Phase 2, in the order they were done: what each had to satisfy, what was built, how it was verified and how review went. The current state of the work is in the [progress tracker](../../IMPLEMENTATION_PROGRESS.md); decisions cited as ADR-001 onward are in the [decision log](../decisions.md). Phase 1 is in [phase-1.md](phase-1.md).

The first three items were worked as one chunk under rule 13 of the tracker: designed together, implemented one after another with only `blood test`, `blood check` and `blood lint` between them, and verified once. Their verification, review and timing are recorded once, in the last section.

## AR1-06 — Positions anchored by block ID and the ID index

**Source.** Follow-up AR1-06 of the architectural reviews, tracked like a work item; it is not a line in `requirements.md`. "Positions anchored by block ID replace block-index addressing before transactions are built. The document keeps an index from block ID to location, which removes the duplicate-ID scan. Transactions produce inverse changes so undo never stores whole documents. The editing engine depends on the model and never the reverse." Inverse changes were built with P2-02.

**Decisions.** ADR-046 (the engine lives in folders of the core's one namespace: `core/text/`, `core/edit/`, `core/command/`, with the direction of dependency kept by folder), ADR-047 (a sorted vector of locations, compared through the tree), ADR-048 (`Position`), written after the third architectural review and two probes.

**Probed before the brief**: the standard library's ordered map cannot shift its stored values, so an index kept in one would be rebuilt on every insertion away from the end; a sorted vector of index paths, searched by comparing IDs through the tree, appended 10,000 blocks in 46 ms against 176 ms with the duplicate scan, and found one among 10,000 in 250 ns.

**Acceptance criteria.**

1. The document holds a private index with exactly one location for every block in its tree, in ascending order of the bytes of the block's ID. It is exact after `Document.new`, `decode`, `load`, `Document.replace_from_bytes` and every edit, successful or refused.
2. The invariant checker verifies the index against a listing it builds itself, after every decode and every step of every property; a corruption test shows it notices a missing, extra, misplaced and out-of-order location.
3. `Document.block(id)` lends the block at any depth and `Document.block_path(id)` gives its index path; both answer none for an ID the document does not hold. `Document.contains_id` and `Document.block_index` keep their behaviour and use the index. `Block.text_len` equals the length of `Block.to_text` without building it.
4. `Document.insert_paragraph` finds a duplicate ID through the index, anywhere in the tree, and its refusals and their precedence are unchanged. `Document.remove_block` drops the locations of the whole removed subtree, so every ID in it is free again.
5. The decoder builds the index from its ordered map of IDs without sorting; a document's index is the same whether it was loaded or built by edits (documents that are equal compare equal).
6. `Position`, `Position.At` and `PositionError` exist as in ADR-048. `Document.check_position` accepts exactly: an offset on a scalar boundary within a recognized text block that has no unrecognized ancestor, and `Before` or `After` on an unrecognized block that has no unrecognized ancestor. Each refusal and the precedence between adjacent ones is pinned by a test.
7. The index-addressed edits, the format, the canonical bytes and proof ABI are unchanged; every existing test passes unmodified except where it names a renamed private item.
8. The private `Position` of `core/model/edit.blood` and the private `Step` of `core/codec/load.blood` are renamed so the public names are free, and `load_with` asserts that it was given no more steps than the current version (R1-01 of the review of P1-07 and P1-08).
9. Scale: building 10,000 blocks one at a time, appended and prepended, and looking each up by ID, is covered by a scale test at three sizes that asserts correctness; release timings before and after are recorded at verification, with the index's memory for 10,000 and 100,000 blocks.
10. Every new public read is in `core/reads_tests.blood` and `proof/run.sh reads-check` passes.
11. `docs/architecture.md`, `docs/learnings.md` and a new `docs/editing.md` describe what was built.

**Implementation summary.** Astra implemented the item from a brief that fixed the names and the precedence. `core/model/index.blood` keeps a private vector of index paths sorted by block ID; `BlockId` derives `Ord`; `Document.block` lends a block at any depth, `Document.block_path` returns its path, and `Document.contains_id` and `Document.block_index` search the index. `Block.text_len` counts bytes without allocating. The decoder fills the index from the ordered map it already used for duplicate detection. `core/edit/position.blood` adds `Position { block, at }` with `Position.At` (`Offset`, `Before`, `After`), `PositionError` and `Document.check_position`. The private `Step` of the loader became `Migration` and the private `Position` of the model became `Spot`, and `load_with` asserts its step count. The format, the index-addressed edits and proof ABI 1 did not change. Nothing deviated from the decisions.

Committed as `5d56e39`. The index's bulk maintenance was rewritten during verification (finding F-01, below).

| Behaviour | Where it is tested |
| --- | --- |
| One location per block at any depth, in ID order, after every way a document comes to exist and every edit | `core/model/index_tests.blood`, the invariant checker in every property |
| The checker notices a missing, extra, misplaced and out-of-order location | `core/invariants_tests.blood` |
| Lookups at any depth, case-sensitive, with long shared prefixes, misses, and no allocation | `core/model/index_tests.blood` |
| Duplicate detection anywhere in the tree with the old precedence; a removed subtree's IDs free again | `core/model/index_tests.blood`, the edit tests of `core/model/` |
| Every position place, refusal and adjacent precedence | `core/edit/position_tests.blood` |
| The assertion in `load_with`, at and beyond the boundary | `core/codec/migration_tests.blood` |
| 2,500, 5,000 and 10,000 blocks appended and prepended, every ID looked up | The scale tests of `core/model/` |
| Any combination of removals and insertions in one splice, against a separately built order | `core/model/splice_tests.blood` (1,280 combinations) |

**Outstanding issues.** Building a document by 10,000 separate insertions is still quadratic (47 ms appended, 627 ms prepended): each index-addressed edit shifts the block vector and the index once, by design (ADR-047). Bulk changes belong in one transaction, which is linear. Block storage is reconsidered with P2-08.

## P2-01 — UTF-8 and grapheme safety

**Requirement.** "Map cleanly between Blood UTF-8 byte offsets and host text offsets; move and delete by grapheme clusters (emoji, accents, complex scripts) without splitting characters."

**Decisions.** ADR-049 (clusters come from the standard library, computed per text segment; an inline node is one unit and joins nothing; the core ships no Unicode tables), ADR-050 (`HostUnit` with UTF-16 and scalars, per block), ADR-051 (three read-only calls cross the proof bridge as ABI 2). Deletion by cluster is two commands of P2-02 (ADR-055).

**Probed before the brief**: `std.text.next_grapheme` and `prev_grapheme` implement extended grapheme clusters of Unicode 18.0.0 and pass every hard case tried (family emoji, flags with an odd one out, skin tones, keycaps, tag flags, Devanagari and Tamil conjuncts, Thai, Hangul jamo, CR LF) with `caps: []`; a step costs about 5 ns in 100,000 ASCII characters; starting forward inside a cluster loses the context to its left, so a read first steps back to the start of the cluster before it.

**Acceptance criteria.**

1. `Block.is_cluster_boundary`, `cluster_floor`, `cluster_ceil`, `prev_cluster` and `next_cluster` exist with `OffsetError`, on any block. An offset past the end is `OutOfRange`; an offset inside a scalar or inside an inline node is `NotScalarBoundary`; `prev_cluster` is none at 0 and `next_cluster` is none at the end.
2. A hand-written table of hard cases is segmented exactly as UAX #29 says, forward and backward from every scalar boundary: CR LF, a base with twenty combining marks, a family emoji, flags with an odd one out, a skin tone modifier, a keycap, a tag flag, an emoji with a variation selector in a ZWJ sequence, Devanagari and Tamil conjuncts, Thai, Hangul jamo, a leading combining mark, a prepended mark.
3. Clusters are computed per text segment: an inline node is one unit and joins nothing, also before a combining mark; a mark boundary inside a cluster changes no boundary; a regional indicator pair split across two runs is still one cluster.
4. `Block.host_len`, `to_host_offset` and `from_host_offset` map both ways for `HostUnit.Utf16` and `HostUnit.Scalars`; an inline node is one unit; a byte offset inside a scalar and a UTF-16 offset inside a surrogate pair are `NotScalarBoundary`; past the end is `OutOfRange`; the two directions are inverse on every boundary.
5. One tape-driven property over a small alphabet compares every read at every offset with an oracle written in the test: boundaries from one forward walk of each segment, offsets from counting scalars.
6. The core ships no Unicode tables and stays pure (`caps: []`); the test records `std.text.unicode_version()`.
7. Proof ABI 2: `bloodyrichtext_host_offset`, `bloodyrichtext_byte_offset` and `bloodyrichtext_cluster_boundary`, with statuses for an unknown unit and an unknown direction, the existing statuses for block index and offsets, and nothing written on a refusal. The header, `docs/bridge.md` and the status tests agree.
8. A second fixture (a document of hard clusters and a table of expected offsets and boundaries) is run by the desktop program, the Wasm host in Node and Chrome and the C host; the JavaScript hosts also compare the UTF-16 column with their own strings. The first fixture's bytes are unchanged.
9. Costs are measured in release mode at verification and recorded: each cluster read and each mapping in a paragraph of 100,000 characters, as one run and as 1,000 runs, ASCII and mixed.
10. Every new public read is in `core/reads_tests.blood` and `proof/run.sh reads-check` passes.
11. `docs/editing.md`, `docs/architecture.md`, `docs/bridge.md` and `docs/learnings.md` describe what was built; the playground accepts ABI 2.

**Implementation summary.** Astra implemented the item on top of AR1-06. `core/text/cluster.blood` adds `OffsetError` and the five cluster reads on a block; a single run is lent to the standard library without a copy, and a segment of several runs is joined once. `core/text/offsets.blood` adds `HostUnit { Utf16, Scalars }` and `Block.host_len`, `to_host_offset` and `from_host_offset`, counting with the standard library's byte and scalar counters. The bridge gains three read-only exports and two statuses (`INVALID_UNIT` 7, `INVALID_DIRECTION` 8) and reports ABI 2; a second fixture of hard clusters with 37 expected rows is run by every host of the two targets, and the JavaScript hosts check the UTF-16 column against their own strings. Nothing deviated from the decisions.

Committed as `7ab62c3`.

| Behaviour | Where it is tested |
| --- | --- |
| The five reads, their refusals, empty, node-only and unrecognized blocks | `core/text/cluster_tests.blood` |
| Twenty hard cases, forward and backward from every scalar boundary, split across runs at every scalar and surrounded by inline nodes | `core/text/cluster_tests.blood` (cluster boundaries survive every mark split) |
| A single run is lent without allocating | `core/text/cluster_tests.blood` (borrow a single run) |
| Both host units, every scalar width, nodes, surrogate halves, limits, round trips | `core/text/offsets_tests.blood` |
| Every read at every offset against a forward walk and scalar counts | The property in `core/text/property_tests.blood` |
| The three exports: argument precedence, untouched outputs on refusal, statuses | `bridge/exports_tests.blood`, `bridge/status_tests.blood`, `bridge/sequence_tests.blood`, `proof/header-check.sh`, `proof/native.c` |
| The cluster fixture on every host; a changed answer is rejected | `proof/fixture/clusters.json` with `clusters-expected.json`, `proof/desktop/main_tests.blood`, `proof/wasm.mjs`, `proof/native.c` |

**Checkbox.** Ticked with the chunk. "Host text offsets" is verified for JavaScript's UTF-16 on WebAssembly and for Blood; "move … by grapheme clusters" is met by the reads a caret moves with, and "delete by grapheme clusters" by the two deletion commands of P2-02. Caret movement as commands is P2-03.

## P2-02 — Transactions, commands, and state queries

**Requirement.** "Apply every edit as an atomic transaction that maps selections; expose unified commands and availability/active/mixed queries that reject invalid edits cleanly." With it came the inverse changes of AR1-06 and what P1-08 had left open: command hooks, and creating and editing registered content (AR1-05, ADR-044).

**Decisions.** ADR-052 (an opaque `Step` addressed by block ID, calling the model's edits), ADR-053 (a transaction is atomic through a working copy of the blocks it touches; the dry run is the same function), ADR-054 (`Mapping`, `Bias`, `Selection`, `EditorState`), ADR-055 (one calling convention for commands; the selection is widened to whole clusters; the order of refusals), ADR-056 (`Coverage`: active, mixed, inactive, and what a caret inherits), ADR-057 (a command hook may only veto), ADR-058 (registered content is created and edited through steps), and ADR-059, added after the first review (what a step checks against the registry).

**Probed before the brief**: applying in place and rolling back with inverses against a working copy of the touched blocks (the copy costs 1.8 µs per 100 KB and leaves one mechanism, so the dry run cannot drift from the real one); a stored function that captures nothing can sit in a public record field of another package and be called from the core, but has no `Eq`, so `Registry` loses its own.

**Acceptance criteria**, part a (steps, transactions, mapping, selection, state, commands and queries for the core's own content):

1. A `Step` is opaque and has a public constructor for each change of ADR-052 on the core's own content; each is addressed by `BlockId`. Every refusal of every step is a `StepError` with the precedence the documents state, pinned by tests, and it equals what the model edit it calls would refuse.
2. `Document.apply(transaction, registry)` is atomic: for a transaction refused at any step, and for one refused for its selection, the document is equal to a clone taken before, byte for byte and index for index, and the error names the step's index and cause. A test refuses a transaction at every prefix length.
3. `Transaction.check` is a pure read and agrees with `Document.apply` on every transaction: the same success or the same error.
4. `Applied.inverse` applied to the result restores the canonical bytes and the document exactly, for every kind of step, including deleted inline nodes, unrecognized marks, a removed unrecognized block with a subtree, mark edits over mixed ranges and attribute changes. The inverse holds only what changed, never the document. An inverse applied to a document it was not made for is refused or applies cleanly; it never corrupts.
5. `Mapping.map` gives the documented result for a position before, at the start of, inside, at the end of and after every kind of change, with both biases, in the changed block and in another block, on an atomic block, and none for a removed block, also when its ID is inserted again in the same transaction.
6. `Selection` and `EditorState` exist as in ADR-054. `EditorState.select` refuses a selection with an end that does not exist. After every successful `EditorState.apply` and `run` the selection's ends exist in the document. A transaction's own selection wins over mapping, and the inverse a state returns restores the selection from before.
7. Every command of part a (insert text, delete selection, delete backward, delete forward, toggle bold, toggle italic) follows ADR-055: one calling convention, the cluster widening, the refusals in order, the selection it leaves. Backward and forward deletion remove exactly one cluster or one inline node on the hard cases of P2-01, across a mark boundary inside a cluster, and never part of one.
8. `Command.is_available`, `Command.prepare` and `EditorState.run` agree on every state: available exactly when `prepare` succeeds exactly when `run` succeeds, with the same error, and a refused `run` leaves the state unchanged.
9. `EditorState.mark_coverage` follows ADR-056 on every case: all, none and part of the text; inline nodes inside the range; a range of nodes only; a collapsed caret at a run boundary, inside a run, in an empty paragraph and beside a node; no selection; an atomic block; a selection across blocks.
10. One tape-driven property applies random transactions to random documents: atomic refusal, `check` against `apply`, the invariant checker after every application, the inverse restoring the bytes, and mapped positions that exist. A second applies random commands to random states against a model written in the test: availability against `run`, coverage, the selection left.
11. A one-character transaction in a paragraph of 100,000 characters is measured in release mode against the model edit alone, and so are a dry run and a transaction in a paragraph of 100,000 inline nodes; the numbers are recorded at verification.
12. `proof/reads-check.awk` treats a function with a mutable parameter anywhere as a write and accepts the new constructor shapes, each with an accepting and a refusing case in `proof/reads-check.sh`; every new public read is in `core/reads_tests.blood`.

Part b (registered content and command hooks):

13. Steps and commands create a leaf block of a registered kind, an inline node of a registered kind and a registered mark with attributes over a range, set and clear a registered mark, and set attributes on a registered inline node and on a top-level block of a registered kind, as in ADR-058. Each refusal (`Unregistered`, `EmptyLabel`, `DuplicateAttribute`, `MissingAttribute`, `InvalidValue`, `NotANode`) and its precedence is pinned.
14. A transaction never introduces a registry violation: for a document that `Registry.validate` accepts, it accepts the result of every applied transaction built from public steps; a violation the document was loaded with does not block an edit to another owner. A property checks both.
15. With an empty registry every registered-content step is refused and the document is unchanged; a step that names an unregistered kind or mark is refused with any registry. Unrecognized content stays inert to every public step; only the inverse of its removal puts it back.
16. Registered content created by steps saves to the canonical bytes a hand-written document has, reloads equal, validates, and loads unchanged on a reader with an empty registry, where it is inert and has its fallback label.
17. A `CommandHook` is registered by `ExtensionName`; a duplicate name is `RegistryError.DuplicateHook` and changes nothing. Hooks of a command run in name order during `prepare`; the first veto gives `CommandError.Vetoed` with that hook's name; a hook for another command is not consulted; availability agrees. A hook receives read-only borrows and cannot change a document.
18. `EditorState.extension_mark_coverage` follows ADR-056 for registered and unregistered mark names.
19. `docs/extensions.md` shows creating content and registering a hook with examples that compile; `docs/editing.md` and `docs/architecture.md` describe the engine as built.

**Implementation summary.** Astra implemented the item as two briefs, one after the other.

Part a, committed as `c7002a5`. `core/edit/` holds `Step` (eleven constructors on the core's own content, each addressed by block ID and each calling the model's edit), `Transaction`, `Document.apply` returning `Applied { inverse, mapping }`, `Transaction.check`, `Mapping` with `Bias`, `Selection` and `EditorState`, with typed errors that name the step. A transaction runs on a working copy of the blocks it touches and is committed only when every step and the selection have been accepted; `check` is the same function without the commit. The inverse holds only what changed (ten bytes for one character typed into 100,000). `core/command/` holds `Command` with a stable `Command.Id`, `prepare`, `is_available`, `EditorState.run`, `CommandError`, and `Coverage` with `EditorState.mark_coverage`. The six commands read the selection widened to whole clusters, so deletion takes exactly one cluster or one inline node.

Part b, committed as `55fd019`. `core/edit/registered.blood` adds the steps `insert_block`, `insert_node`, `set_mark`, `clear_mark` and `set_node_extension`, each validated against the registry given to `Document.apply`, with the refusals `Unregistered`, `EmptyLabel`, `DuplicateAttribute`, `MissingAttribute`, `InvalidValue` and `NotANode`. Four commands create and format registered content, and `EditorState.extension_mark_coverage` answers for a registered mark. `core/command/hook.blood` adds `CommandHook`: a name, the command it watches and a function that captures nothing and returns `Allow` or `Veto`; hooks run in name order during `prepare`, and the first veto refuses the command with that hook's name. `Registry` lost `Eq`, because a stored function has none.

| Behaviour | Where it is tested |
| --- | --- |
| Every step constructor, exact bytes, refusals and precedence | `core/edit/step_tests.blood` |
| Refusal at every prefix length and for either end of the selection, with the document equal to its clone; growth past the limit at small and real limits | `core/edit/transaction_tests.blood` |
| Inverses for every kind of step, undo and redo against exact bytes, an inverse on the wrong document | `core/edit/transaction_tests.blood`, `core/edit/step_tests.blood` |
| Mapping with both biases at every boundary, through several steps, a removed block and an ID that returns | `core/edit/state_tests.blood`, `core/edit/transaction_tests.blood` |
| Selection validity, a transaction's own selection, restoring the selection or its absence | `core/edit/state_tests.blood` |
| The order of many structural changes in one transaction and of its undo, 24 scripted cases | `core/edit/order_tests.blood` |
| Each command on the hard clusters, on nodes, on reversed ranges; `prepare`, `is_available` and `run` agreeing | `core/command/command_tests.blood` |
| Coverage for all, part, none, nodes inside, nodes only, each kind of caret, no selection, atomic and cross-block selections | `core/command/command_tests.blood`, `core/command/registered_tests.blood` |
| Registered leaf, node, mark and attribute steps: bytes, precedence, mapping, undo; reload with and without the registry | `core/edit/registered_tests.blood`, `core/command/registered_tests.blood` |
| What a step checks against the registry (ADR-059): only the attribute it names; a created paragraph checked when the steps have run; inverses unchecked | `core/edit/rules_tests.blood`, `core/edit/registered_tests.blood` |
| Hooks: duplicates, name order, the first veto, other commands' hooks not consulted, a hook from another package | `core/command/hook_tests.blood`, `proof/desktop/main_tests.blood` |
| Random transactions against sequential edits, `check`, the inverse, redo, mapped positions and registry validity | The property in `core/edit/property_tests.blood` |
| Random commands against a scalar model: availability, selection, marks, vetoes and undo | The property in `core/command/property_tests.blood` |
| 100,000 characters, 100,000 inline nodes, 1,000 steps, 10,000 structural steps in one transaction | `core/edit/scale_tests.blood` |
| Every public read; a mutable parameter anywhere is a write | `core/reads_tests.blood`, `proof/reads-check.sh` |

**Checkboxes.** P2-02 is ticked with the chunk, and so is P1-08: command hooks exist (veto only, ADR-057) and registered content is created and edited through steps and commands. A hook that adds steps is the command chaining of P5-12, and no hook or registry call crosses a bridge until AR1-08.

**Outstanding issues.** A transaction clones each block it touches, so one character typed into a paragraph of 100,000 inline nodes costs about 3 ms against 0.65 ms for the model edit alone (R1-04, deferred to P4-11; watch it when P2-06 polls availability). The transaction engine is not behind a bridge export yet (AR1-08), so the playground still edits through the model's index-addressed calls.

## AR1-06, P2-01 and P2-02 — the chunk, tested once

The second chunk worked under rule 13 of the tracker, and the first with three items. The architectural review that closes Phase 1 ran in its design stage; its outcome is in the tracker's table of reviews.

**Acceptance criteria.**

1. `blood test`, `blood test --release`, `blood check` and `blood lint` pass; `proof/run.sh` passes for `desktop`, `node`, `chrome`, `header-check`, `reads-check`, and for `native` and `native-asan` because the bridge, the C host and the fixtures change. The other platforms are not run (ADR-031).
2. `blood test --fuzz` runs 300 seconds per property with zero failures, and the cases executed are recorded with the hash of the Blood sources.
3. Playground: the page accepts proof ABI 2 and asks the core for the byte offset of a selection's end instead of computing it; a sample of hard clusters is added; the notice says that movement in the page is the browser's and that transactions, commands and the registry have no bridge call yet; a chip whose label is cut to nothing shows its kind, and a test pins the view notice for a document whose last shown element is a cut chip (R1-02 of the previous chunk). `playground/build.sh` and both checks pass, and the page is looked at in light, in dark and at 360 px.
4. The implementer's injected-bug sweep covers every condition, early return, guard and fallback in the non-test code the chunk changed; each survivor has a test or a stated equivalence.
5. The measurements the items' criteria name and the decode of a document just under 16 MiB, before and after, are taken in release mode and recorded.

**Playground.** The page accepts proof ABI 2 and asks the core, through the bridge's UTF-16 mapping, for the byte offset of each end of the browser's selection; its own conversion is gone. Selection events go through the page's trap recovery, after a test showed that a trap in the new read escaped it. A "Hard clusters" sample holds a family emoji, flags with an odd one out, accents and a conjunct, and a chip beside a combining mark. The notice says that the browser moves the caret and that the bridge has no call yet for transactions, commands, queries or the registry. A chip whose label is cut to nothing shows its kind. Committed as `be2b540`.

**A finding before review (F-01).** Astra's measurements showed that a transaction with many structural changes was quadratic: removing 8,000 blocks in one transaction took 511 ms and undoing it 411 ms, because each step replayed the earlier ones to find a neighbour and the commit shifted the blocks and the index once per change. Opus replaced the replayed log with a linked order kept in an ordered map beside each change, and the per-change commit with one splice that the model's own insertion and removal now share. Removing all of 10,000 blocks went from 807 ms to 4.9 ms and undoing it from 645 ms to 6.7 ms; restoring 2,000 containers with a child each went from 102 ms to 2.0 ms; one change among 10,000 blocks and one character among 100,000 cost what they did. Committed as `a7a2aff`.

**Testing and verification.** On the approved tree, by the hash of its inputs (Blood sources `a4e39f24…`, proof inputs `212f0344…`, playground `ca87de12…`), every command with exit code 0. `BLOOD_NO_VERDICT_CACHE=1 blood test` (251 of 251, 16 of them tape-driven properties) by Opus in the checkout and by Neon in a scratch copy; `blood test --release` (251 of 251), `blood check`, `blood lint` (0 findings), and `proof/run.sh` for `desktop`, `header-check`, `reads-check`, `native` and `native-asan` by Opus; `proof/run.sh node` and `chrome`, `playground/build.sh`, `node playground/check.mjs` (888 checks), `node playground/browser-check.mjs` (562 checks) and `git diff --check` by Fable. The playground's own files did not change after Astra's testing pass, which ran all of these on the tree as first implemented (237 tests then). By Fable in a scratch copy on the same hash: `blood test --fuzz 300s`, 16 properties for 300 seconds each, 51,263 cases, none failing (80 minutes, from 00:37 to 01:57; the cases per property are in the table below). A first campaign, started beside round 1 on the tree before its fixes, was stopped after 15 minutes when the review's findings meant the Blood sources would change. Fable looked at the built page in headless Chrome in light, in dark and at 360 px with the hard-clusters sample: the family emoji is selected as one unit (bytes 7 to 32), the two columns stack at 360 px and nothing overflows.

Not run (ADR-031): `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`. Docker, the simulator and the emulator were not started.

| Property, 300 seconds each | Cases |
| --- | ---: |
| a migration chain yields what its steps describe or changes nothing | 5,160 |
| arbitrary bytes and mutated documents decode safely | 4,659 |
| cluster and host reads agree with a forward walk and scalar counts | 8,927 |
| constructed extension values round trip with fixed canonical bytes | 2,104 |
| edit sequences match IDs, text, marks and canonical JSON after each step | 795 |
| escape spellings preserve every key and string in a tree | 2,265 |
| member order and whitespace preserve trees and locate forbidden values | 1,392 |
| random commands match a scalar model for availability selection marks and undo | 1,631 |
| random transactions agree with sequential edits check inverse redo and all mapped positions | 981 |
| registry random registrations and validation agree with a JSON oracle | 588 |
| replacement agrees with decode on generated, mutated and arbitrary bytes | 2,551 |
| schema errors are reported exactly and only for well-formed JSON | 13,967 |
| small limits accept exactly the edits whose canonical bytes fit | 649 |
| small load limits count input bytes and canonical encoding never grows | 2,373 |
| unrecognized content survives edits and refusals byte for byte | 482 |
| bridge operations match the core after each step | 2,739 |

Injected bugs, each in a scratch copy, one at a time, with `blood check` first so that a refusal by the compiler could not pass for a catch. Astra swept every condition, early return, guard and fallback the chunk changed in Blood, JavaScript, C and the awk script: 605, of which 581 were caught and 24 change nothing on any input the code supports (each with its reason in the handoff); 18 that first survived got a test. Opus, with the fix for F-01: 62, 58 caught, 4 that only add work. Neon in round 1: 69, 68 caught; the survivor was the untested boundary of R1-03. Opus, with the fixes of round 1: 48, 46 caught, and 2 that Neon judged equivalent in round 2 (a leaf is already checked whole when it is created; a shortened test loop cannot notice itself). Neon in round 2: 28, all caught. Fable: 68 in the core (clusters, offsets, mapping, state, commands, queries, registered edits, the working copy, the index, transactions, and the lines round 1 changed), all caught, none refused.

Measured in release mode on the development Mac, medians. Decoding a document just under 16 MiB: 78.57 ms before the chunk and 80.07 ms after (1.9% more, the cost of building the index). Finding a block by ID among 10,000: 11.1 µs before, 0.2 µs after. Building 10,000 paragraphs one at a time: appended 165 ms before and 47 ms after, prepended 739 ms before and 627 ms after. The index takes 32 bytes per block: 320,008 bytes for 10,000 blocks and 3,200,008 for 100,000. In a paragraph of 100,000 characters at its end: a cluster read 0.01 µs in one run of ASCII, 0.03 µs in one run of mixed scripts, 7 µs and 11 µs across 1,000 runs; a UTF-16 mapping 1.1 µs (ASCII, one run), 18 µs (mixed, one run), 7 µs and 46 µs across 1,000 runs; a scalar mapping 1.1, 3.1, 7 and 10 µs. One character typed in the middle of 100,000: the model edit 3.3 µs, `Document.apply` 5.8 µs, `Transaction.check` 10.7 µs, the command 6.2 µs, availability 9.9 µs. The same in a paragraph of 100,000 inline nodes: the model edit 0.59 ms, apply 3.1 ms, check 3.1 ms, the command 3.6 ms, availability 3.8 ms, and a bold toggle across them 7.7 ms. Mapping a position through 1, 10 and 100 changes: 6, 32 and 307 ns. A transaction of 10, 100 and 1,000 text steps: 1.1, 7.6 and 62 µs.

**Review outcome.** Two rounds. In round 1 a fresh Neon read the requirements, the decisions and the code before any report, ran the suites, the seven proofs and the playground checks in a scratch copy, and returned `CHANGES REQUIRED`: every criterion met except 13 and 14 of P2-02 in part, scores of 8 for requirements, correctness and architecture and 9 or 10 for the other ten. Opus fixed the findings, and a second fresh Neon reviewed the difference between the two snapshots and returned `APPROVED`: every finding closed at its cause, criteria 13 and 14 met, no new finding, every score 9 or 10 (maintainability, readability, test completeness, performance and regression risk at 9). It confirmed that the P2-01, P2-02 and P1-08 checkboxes can be ticked. The fixes of round 1 are committed as `3521623`, the tests of the testing pass as `c351589` and those for R1-03 and R1-05 as `1ec9438`.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-01 | (the lead's, before review) | Many structural changes in one transaction were quadratic. | Fixed before round 1, see above. |
| R1-01 | Medium | Every attribute step and `insert_paragraph` checked all the rules of its owner at that step, so some valid transactions of several steps could not exist: a paragraph under a rule that requires an attribute on every block, two required document attributes on a new document, an owner loaded with two violations. | Fixed: ADR-059. A step checks only the rule for the attribute it names; a created paragraph is checked when the steps have all run. Five regression tests and the transaction property, all seen to fail on the old code. |
| R1-02 | Medium | A language or direction change, and an unrelated attribute, were refused on an owner that carried a loaded violation. | Fixed with R1-01. |
| R1-03 | Low | The assertion in `load_with` had no test where the number of steps equals the current version. | Fixed: a test that fails against `<`. |
| R1-04 | Suggestion | A transaction clones each block it touches: about 3 ms for one character among 100,000 inline nodes. | Deferred to P4-11, with a note to measure availability polling in P2-06. Listed under carried forward. |
| R1-05 | Suggestion | The C host never called the three ABI 2 functions with a bad unit, a bad direction or an index out of range. | Fixed: twelve calls, each checking the status and that the output is untouched. |

**Time.** Design took about 30 minutes (baseline, the architectural review, probes of the index, the clusters and the working copy, fourteen decisions, three briefs). Implementation took 36 minutes of Astra's time over four briefs (5, 8, 13 and 10 minutes), each committed locally after the fast checks. The testing pass took 28 minutes, the fix for F-01 29, the full review about 15, the fixes of round 1 14, the second review about 10, and the fuzz campaign 80, with the second review, Fable's injected bugs and the final checks running beside it. On the clock the chunk took four hours and ten minutes, from about 21:50 to 02:00, for three items in four briefs, against two hours for the two items of the first chunk. Implementing first and testing once held: the expensive steps ran once for three items, and the first full review covered all of them. What it cost beyond the ideal was one cycle of remediation and delta review (about 40 minutes) and the 15 minutes of the superseded campaign. Rules 14 to 17 of the tracker come from this chunk.

**Outstanding issues.** R1-04 is carried forward. The engine is not behind a bridge export, so the playground and the WebAssembly build do not use it yet (AR1-08). `proof/native.sh` passes both fixtures to the iOS simulator and Android runs too, and those argument changes have not been run (ADR-031). The fourth architectural review runs in the design stage of the next chunk.
