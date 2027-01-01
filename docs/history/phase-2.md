# Phase 2 history

Completed work items of Phase 2, in the order they were done: what each had to satisfy, what was built, how it was verified and how review went. The current state of the work is in the [progress tracker](../../IMPLEMENTATION_PROGRESS.md); decisions cited as ADR-001 onward are in the [decision log](../decisions.md). Phase 1 is in [phase-1.md](phase-1.md).

The items were worked in chunks under rule 13 of the tracker: designed together, implemented one after another with only `blood test`, `blood check` and `blood lint` between them, and verified once. Each chunk's verification, review and timing are recorded once, in a section after its items: AR1-06, P2-01 and P2-02 first, then P2-03, P2-04, P2-05, P2-10 and the comparison harness CMP-01, then P2-06 to P2-09 with the playground's typing surface, and last P2-11 and P2-12 with the playground's controls and two requests of the owner's (FMT-01 is recorded here, PG-03 and PG-04 in the playground history). That chunk closed the phase.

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

## P2-03 — Selection and navigation

**Requirement.** "Support forward/backward selection across blocks, word/line movement, and atomic object selection with carets before or after non-text blocks."

**Decisions.** ADR-060 (the reading half of the hard break), ADR-061 (words without Unicode tables of the core's own), ADR-062 (document order, logical lines, one predicate for "takes text"), ADR-063 (movement is not a command).

**Probed before the brief**: the standard library has grapheme clusters but no UAX #29 word boundaries, and classes a scalar as alphanumeric or white space (`é`, `日`, `ก` and `5` are alphanumeric, U+00A0 is white space, punctuation, an emoji and a lone combining mark are neither); the decoder keeps a raw U+000A, U+000D, U+2028 and U+2029 in a paragraph's text and keeps `{"kind":"break"}` as an inline node with or without a label, attributes and marks, so a break needs no new format version.

**Acceptance criteria.**

1. `Document.position_order` gives the document order of every pair of valid positions (text offsets, `Before`, `After`, across text and atomic blocks) and refuses an invalid one with its `PositionError`, the first argument first. `SelectionRange` gives a selection's ends in order with `backward`, for forward, backward and collapsed selections.
2. `Block.next_word_end` and `Block.prev_word_start` follow ADR-061 on a literal table: punctuation, spaces, digits, apostrophes, combining sequences, emoji, scripts without spaces, inline nodes, hard breaks, offsets inside a cluster, a word across a mark boundary, both refusals. A word read is linear in what it crosses, shown at three sizes.
3. `Block.line_start` and `Block.line_end` give the logical line between hard breaks; a raw newline in text and an inline node that is not a break are not boundaries.
4. `Document.move_position` follows the table of ADR-063 for every unit and direction at every kind of place: inside a run, inside a cluster, beside and across an inline node, at a block's first and last position, in an empty paragraph, on `Before` and `After`, across atomic blocks in a row, with an atomic block first and last, and at both ends of the document. It never lands inside a cluster or a node from a boundary.
5. `EditorState.moved_selection` and `move_selection` move and extend: a range collapses to its edge in the direction of travel, extending keeps the anchor and can cross blocks and come back, and the selection's ends always exist in the document. Movement runs no hook and builds no transaction.
6. An atomic block is selected as `Before`..`After` and an inline node as its three bytes; `EditorState.selected_object` reports exactly those, in both directions, and nothing else (not a text range, a literal U+FFFC, a hard break or two objects).
7. A hard break is recognized by its kind whatever else it carries; plain text writes one LF for it; `Block.to_text`, the offset space, the cluster reads and host offsets are unchanged around it. `docs/format.md` says what a writer may produce and what a raw line terminator in a paragraph means.
8. No selection call writes to a document (the P2-03 half of P1-04): a test runs every state-changing selection call and every read of the item and compares the document, its canonical bytes and its index with a clone after each; one tape-driven property does the same for random motion sequences and checks the motions against a model of caret stops written in the test.
9. `is_text_block` is the one private predicate for "takes text" in the edit and command layers, and the neighbouring block comes from one private function. Every new public read is in `core/reads_tests.blood` and `proof/run.sh reads-check` passes.

**Implementation summary.** Committed as `00e7c92`. `InlineNode.is_break` recognizes a hard break by its kind, and plain text writes one LF for it with or without a registry. `core/text/word.blood` adds `Block.next_word_end` and `prev_word_start` on the segment lookup it shares with the cluster reads; `core/text/line.blood` adds `Block.line_start` and `line_end`. `core/edit/navigate.blood` holds `Motion` with its `Unit` (cluster, word, line, block, document) and `Way`, `SelectionRange`, `SelectedObject`, `Document.position_order`, `selection_range`, `first_position`, `last_position` and `move_position`, `Selection.block` and `node`, and `EditorState.selection_range`, `selected_object`, `moved_selection` and `move_selection`; `select_all` came with P2-04. A move is a read that computes a position and a state change that writes only the selection. Every top-level block has a first and a last position, so an atomic block is entered at `Before`, crossed to `After` and left by the same rule that crosses a paragraph's edge. A backward word search scans its segment forward once instead of looking back through Unicode data per step.

| Behaviour | Where it is tested |
| --- | --- |
| The order of all 324 pairs of 18 positions, range direction, refusals in argument order | `core/edit/navigate_tests.blood` |
| Word walks over scripts, punctuation, quotes, partial clusters, marks, nodes and breaks; both refusals | `core/text/word_tests.blood` |
| Logical lines between breaks; raw terminators and other nodes are no boundary | `core/text/line_tests.blood` |
| 18 places by 10 motions, the hard clusters of the fixture, empty documents; collapse, extension and return to the anchor; exactly one object | `core/edit/navigate_tests.blood` |
| LF for a break in plain text; offsets, clusters and host offsets unchanged around it | `core/plain_text_tests.blood` |
| No selection call or read changes the document, its bytes or its index | `core/reads_tests.blood` |
| Random walks against caret stops enumerated in the test | The property in `core/edit/navigation_property_tests.blood` |
| Word reads at 25,000, 50,000 and 100,000 letters in one and 1,000 runs; movement among 10,000 blocks | `core/edit/navigation_scale_tests.blood` |

**Checkbox.** Stays open. Everything the core can do is built and verified: selection forward and backward across blocks, movement by cluster, word, logical line, block and document, object selection, and carets before and after atomic blocks. "Line movement" as a person means it is movement between the lines a layout wraps, which exists only in a host's view; it is verified in Phase 4, and the box is ticked then. The P1-04 box also stays open for Phase 4's rendering; its selection half is met here.

**Outstanding issues.** A run of letters in a script written without spaces is one word (ADR-061); a host that knows better computes its target and calls `select`. The playground's caret is still the browser's (`PG-02`).

## P2-04 — Basic text editing, with AR1-07

**Requirement.** "Support insert, replace, delete, paragraph split/join, hard line breaks, and select all; deleting everything leaves a valid caret, and empty docs never serialize placeholder text." AR1-07, one spelling for a line break, was settled first.

**Decisions.** ADR-060 (a hard break is the inline node kind `break`; a raw line terminator in a paragraph is white space; the format stays at version 1), ADR-064 (`split_block`, `join_block` and `insert_break`, with mapping across blocks), ADR-065 (the state owns a deterministic source of block IDs), ADR-066 (one range builder; what each command does across blocks and at a block's edge; what deleting everything leaves).

**Probed before the brief**: what the decoder does with raw line terminators and stored breaks (as for P2-03), and an ID made of a prefix and a counter checked against the document's index. Considered and rejected: a join that names one block and means "the block before it", which P2-08's nested blocks would redefine; an ID passed by the caller on every Backspace.

**Acceptance criteria**, part a (steps):

1. `Step.split_block`, `Step.join_block` and `Step.insert_break` exist as in ADR-064, with literal expected bytes for a split at the start, inside a run, at a run boundary, beside a node, inside a marked run and at the end, and for joins that meet runs with equal marks (merged) and different marks. The new block of a split carries the kind, language, direction and every attribute of the first, also attributes the core does not recognize.
2. Every refusal and its precedence is pinned: unknown, nested and atomic targets, an offset out of range or inside a scalar, a duplicate ID (the block's own included), `CannotJoin` for two text blocks that are not neighbours in that order (an atomic or nested operand is refused earlier by its own resolution, `UnrecognizedBlock`, the target before the source), the document limit.
3. Each step's inverse restores the canonical bytes exactly, and the inverse of that inverse redoes it: split then join, join then its private inverse with the source's own attributes, language and direction restored, a break. An inverse applied to another document is refused or applies cleanly.
4. `Mapping.map` carries a position across a split and a join with both biases: before, at and after the offset, in the other block, on an atomic block, and through a later removal of the block it moved to.
5. A paragraph made by a split is not checked against the registry's rules for every block, so a paragraph loaded with a violation can be split; a split of a paragraph created in the same transaction is checked with it, so `insert_paragraph`, `split_block`, `remove_block` cannot leave an unchecked paragraph. A property keeps "valid before implies valid after".
6. The transaction property draws the three steps; atomic refusal, `check` against `apply`, the invariant checker, inverses and mapped positions hold. The run prints how often each new step was committed, so that the generator is seen to reach them.

Part b (the ID source and the commands):

7. The state's ID source follows ADR-065: default and seeded prefixes, a candidate in the document skipped, `prepare` twice on one state gives equal transactions, the counter never goes back on undo, a bad prefix refused. A state made from a document of 10,000 blocks named by the default prefix stays linear to create.
8. One range builder serves every command (ADR-066): a literal table over the two ends (text, `Before`, `After`) with blocks between, including unrecognized blocks with subtrees removed whole, ranges inside one block, a range that covers nothing, clusters widened at both ends, and the caret each leaves.
9. `Command.insert_text` replaces a selection across blocks, turns each line terminator into a hard break with the caret counted in three-byte breaks, and makes a paragraph at a caret beside an atomic block. `insert_node` and `Command.insert_break` follow the same rule.
10. `Command.split_block` splits at a text caret, replaces a selection first, and makes a paragraph at an atomic caret; the caret is at the start of the new block.
11. `delete_backward` and `delete_forward` at a block's edge: join with a text neighbour, remove an empty paragraph instead of joining with it, select an atomic neighbour on the first press and remove it on the second, and refuse at the document's edge. Every case of the table in the brief is pinned in both directions.
12. `EditorState.select_all` selects from the first position to the last; select all then delete leaves exactly one empty paragraph with the caret in it for a document that starts with a text block, ends with one, or holds none, and its saved bytes hold no text. A document with zero blocks loads, saves, has no caret and accepts a first paragraph.
13. `is_available`, `prepare` and `run` agree on every state for every command, hooks see the two new command IDs, a refused `run` changes nothing, and every command's inverse restores the bytes and the selection. The command property draws the new commands and selections across blocks against its model.
14. Select all and delete in 2,500, 5,000 and 10,000 blocks, and its undo, stay linear; the numbers are recorded at verification.

**Implementation summary.** Two briefs.

Part a, committed as `b9bdf44`. `Step.split_block(block, offset, new_id)` cuts a text block and puts what follows into a new block right after it, with the kind, language, direction and every attribute of the first; `Step.join_block(target, source)` appends the block right after the target and frees its ID, merging adjacent runs with equal marks; `Step.insert_break(block, offset)` inserts a bare break. The inverse of a split is the join, and the inverse of a join is a private step that holds only the cut offset and the emptied source block. `Mapping` carries a position from one block to another across both. `Step` and `Transaction` gained `Eq`. In 1,000 seeds of the transaction property, 408 successful transactions committed 461 splits, 372 joins and 461 breaks.

Part b, committed as `14d8792`. `core/edit/ids.blood` gives the state its ID source (`EditorState.seed_block_ids`, `next_block_id`): a prefix, a hyphen and a counter kept at a candidate that is not in the document. `core/command/range.blood` is the one builder that turns a selection into the steps that delete it, and `core/command/edit.blood` builds every editing command on it: insert text (line terminators become breaks), insert node, `Command.insert_break`, `Command.split_block`, and the three deletions, which join at a block's edge, remove an empty paragraph instead of joining with it, and select an atomic neighbour on the first press and remove it on the second. `EditorState.select_all` is a selection change. Deleting everything leaves one empty paragraph with the caret in it, saved as `{"id":…,"kind":"paragraph"}` with no text. In 10,000 seeds of the command property: 606 deletions across blocks, 437 splits, 68 joins by Backspace or Delete, 294 object selections, 808 paragraphs created at atomic carets and 195 deletions that left one empty paragraph.

| Behaviour | Where it is tested |
| --- | --- |
| Split, join and break: exact bytes, marks, nodes, attributes, empty sides; refusals and their precedence; inverses and stale inverses; the document limit | `core/edit/paragraph_tests.blood`, `core/edit/transaction_tests.blood` |
| Mapping across a split and a join with both biases, through later edits and a removal | `core/edit/paragraph_tests.blood` |
| Which paragraphs a transaction checks against the registry's rules: loaded, created, split from either, removed, an ID used again | `core/edit/paragraph_tests.blood`, `core/edit/rules_tests.blood` |
| The ID source: seeds, bad prefixes, collisions in a row, nested collisions, undo, `prepare` twice, the largest suffix | `core/edit/ids_tests.blood`, `core/command/command_tests.blood` |
| The range builder over all nine pairs of ends in both directions, subtrees, gaps, widened clusters, the exact steps and the caret | `core/command/range_tests.blood` |
| Insertion and Enter: replacement across blocks, every line terminator, doubled LF, nodes, atomic carets, required attributes | `core/command/insert_tests.blood` |
| Deletion at every edge in both directions, empty neighbours, marked joins, two presses for an object, select all in every shape of document, zero blocks | `core/command/delete_tests.blood` |
| Availability against `prepare` and `run`, hooks and both new command IDs, inverses | `core/command/command_tests.blood`, `core/command/hook_tests.blood`, the property in `core/command/property_tests.blood` |
| Random transactions with the three new steps | The property in `core/edit/property_tests.blood` |
| State creation, select all and delete, undo, 1,000 splits and joins at 2,500, 5,000 and 10,000 paragraphs | `core/command/scale_tests.blood`, `core/edit/scale_tests.blood` |

**Checkbox.** Ticked. Every part of the text is built in the core and verified on Blood on macOS: insert, replace, delete, split, join, hard breaks, select all, the caret after deleting everything, and the saved form of an empty paragraph and of an empty document. On WebAssembly the same pure sources are compiled and the proofs load, edit through the model and save documents with stored breaks and empty paragraphs; no command crosses the proof bridge yet, as for P2-02 before it (AR1-08, `PG-02`).

**Outstanding issues.** `CommandError.SelectionSpansBlocks` remains for the mark commands, the coverage queries and `insert_block` until P2-06. What typing after a break inherits is decided with pending marks in P2-06. A command that must create a paragraph beside an atomic block is refused under a rule that requires an attribute on every block, until P2-08 creates a block with its attributes in one step.

## P2-05 — Provisional composition state

**Requirement.** "Model IME composition as provisional edits separate from committed text, undo history, and save events until committed or canceled."

**Decision.** ADR-067: a composition is state beside the document, not text in it.

**Considered and rejected**: applying each provisional update to the document and reverting it. A save in between would write uncommitted text, the history would record it, and every position would be mapped through every update.

**Acceptance criteria.**

1. `begin_composition`, `update_composition`, `commit_composition` and `cancel_composition` follow ADR-067, with every refusal typed: no selection, already composing, not composing, a commit the command layer refuses (which leaves the composition in place).
2. While a composition lasts, the document equals a clone taken before it began: `==`, canonical bytes and index, after begin, after every update and after cancel. The history depth does not change until the commit.
3. A commit equals one `insert_text` at the place on a twin state: the same bytes and the same selection; it is one undo step; empty text deletes a range and does nothing at a caret; line terminators become breaks; a place across blocks and one at an atomic caret work as the commands do.
4. While composing, `prepare`, `is_available` and `run` refuse every command with `Composing` before any other reason, undo and redo refuse, `can_undo` and `can_redo` are false, and selection changes are allowed without moving the place.
5. A transaction applied from elsewhere maps the place: text inserted before, at and after a caret place and both ends of a range, a deletion over it, a split inside it, and the removal of its block, which drops the composition. The place's ends always exist in the document and are in order.
6. One tape-driven property against a model in the test: random begin, update, select, apply, commit and cancel; the bytes never change before a commit, and a commit equals the model's insertion.

**Implementation summary.** Committed as `b39260d`. `core/edit/composition.blood` holds `Composition` (the place as two positions, taken from the selection widened to whole clusters, and the provisional text) and its mapping under a transaction applied from elsewhere; `EditorState` gains `composition`, `begin_composition`, `update_composition` and `cancel_composition`, and `core/command/compose.blood` adds `commit_composition`, which builds one ordinary transaction through the builder `insert_text` uses, with its hooks. `CommandError.Composing` is the first refusal of every command. `CompositionError` sits at the core's root because its `Refused` payload names the command layer. In 1,000 seeds the property reached 698 commits over a range (474 of them across blocks), 649 dropped compositions and 31 collapsed places.

| Behaviour | Where it is tested |
| --- | --- |
| The four calls, typed refusals, a vetoed commit that can be tried again, 1 MiB of provisional text | `core/command/compose_tests.blood` |
| The document, its bytes, its index and the history depth unchanged until the commit | `core/command/compose_tests.blood`, `core/reads_tests.blood` |
| A commit against a twin command: bytes, selection, breaks, empty text, one undo step | `core/command/compose_tests.blood`, `core/edit/history_group_tests.blood` |
| Every command refused with `Composing` first; undo and redo refused; movement allowed | `core/command/compose_tests.blood`, `core/edit/history_tests.blood` |
| The place mapped under edits at its edges, a deletion over it, a split, a join, a removed block, an ID used again | `core/command/compose_mapping_tests.blood` |
| Random sessions against a twin state | The property in `core/command/compose_property_tests.blood` |

**Checkbox.** Stays open. Provisional text is separate from the committed text and from the history, and that is verified: the bytes a save would write are equal before, during and after a cancelled composition, and a committed one equals one insertion. "Save events" do not exist until Phase 3 (P3-02), so the third part of the text cannot be verified yet; the box is ticked with it. A real IME is Phase 4 (P4-04).

**Outstanding issues.** A host that shows the provisional text inline adds its length to its own offsets; the core offers no mapping for it until P4-04 shows a need.

## P2-10 — Undo and redo

**Requirement.** "Group consecutive typing and treat each atomic transaction as one step; restore selection on undo/redo and reset history when loading a new document."

**Decisions.** ADR-068 (the state owns the history; `EditorState` has no `Eq`), ADR-069 (grouping without a clock; the bounds and their weights).

**Considered and rejected**: a history value beside the state, passed to every call, which a direct `apply` or a selection change would desynchronize; a timestamp to group typing, which the core cannot have and stay pure and deterministic; weights taken from heap sizes, which would make macOS and WebAssembly drop different entries.

**Acceptance criteria.**

1. Every transaction with steps that `run` or `apply` commits is one undo entry, and one with no steps is none. `undo` restores the bytes and the selection from before the edit; `redo` restores the bytes and the selection from after it, also when the caret was moved in between. For every command of the chunk and of P2-02.
2. A new edit clears redo. `can_undo`, `can_redo`, `undo_depth` and `redo_depth` report the stacks. A refused transaction or command leaves the history as it was.
3. Grouping follows ADR-069 on a literal script: typed clusters join; a word boundary starts an entry; cluster deletions in one direction join and a change of direction does not; a selection change, `close_history_group`, undo, redo, a break, a split, a join, a replaced range, text of several clusters and a direct `apply` each end the group. A group is undone and redone as one step with the selections of its ends.
4. The bounds hold: with a depth of n the oldest entry goes first; with a byte bound the entries dropped are exactly those the stated weights predict, on both stacks; an entry that alone exceeds the bound is not kept; limits of zero keep nothing; setting smaller limits trims at once.
5. `EditorState.replace_document` returns the old document and clears the selection, the composition and the history; a new state has an empty history; `clear_history` empties both stacks.
6. `EditorState` no longer derives `Eq`; the tests that compared states compare the document, the selection, the composition and the history, and are no weaker than before.
7. One tape-driven property: random commands, transactions, selection changes and group closings on random states; undo everything and the bytes equal the start; redo everything and they equal the end; the invariant checker after every step; the depth and byte bounds never exceeded.
8. Typing one character as a command in a paragraph of 100,000 characters with the history on is measured against the same with limits of zero; undoing a group of 1,000 typed characters and a select-all deletion of 10,000 blocks are measured; the numbers are recorded at verification.

**Implementation summary.** Committed as `2949146`, with the playback of groups in `ffd1690` and the weight of marks in `17f12cf`, after the testing pass and the review (see the chunk below). `core/edit/history.blood` holds two stacks of entries inside `EditorState`. An entry is the inverse steps of one transaction, never a document, with the selection from before the edit and the one from after it. `EditorState.apply` and `run` are the one path that changes a document, and it records; `undo`, `redo`, `can_undo`, `can_redo`, `undo_depth`, `redo_depth`, `close_history_group`, `clear_history`, `history_limits`, `set_history_limits` and `replace_document` are the surface. Typing and one-cluster deletions join the entry on top by what they are and where they start; a word boundary, any selection change, undo, redo and `close_history_group` end a group. `HistoryLimits` bounds the entries (100) and their bytes (twice the document limit): an entry weighs 64 bytes, 64 for each step, and the bytes of the content its steps hold, where a saved run counts its text and the encoded length of each of its marks other than bold and italic. A group records one inverse per key and is merged into one step by the history the first time it is played back. In 1,000 seeds the property reached 408 typing joins, 115 deletion joins, 3,680 evictions and 416 redos after a partial undo.

| Behaviour | Where it is tested |
| --- | --- |
| Undo and redo of all eleven kinds of command and of a transaction of several steps: literal bytes and both selections, also no selection | `core/edit/history_tests.blood` |
| Redo cleared by an edit; refused edits; selection-only changes; a damaged entry clears the history | `core/edit/history_tests.blood` |
| The grouping script, every event that closes a group, deletion direction, a composition's commit | `core/edit/history_group_tests.blood` |
| Exact weights on both stacks, the oldest dropped first, an entry too large to keep, zero limits, trimming at once, the weight of marks with a 1 MiB attribute | `core/edit/history_limits_tests.blood` |
| A group played back as one step equal to its keys: typing, both deletions, restored runs with equal and different marks, keys that do not touch, no steps | `core/edit/history_playback_tests.blood` |
| Replacing the document and clearing the history | `core/edit/history_tests.blood` |
| States compared by document, selection, composition, both stacks, weights, group, limits and ID source | `core/edit/state_tests.blood`, `core/command/command_tests.blood` |
| Random sessions against snapshots: rewind to the start, replay to the end, bounds never exceeded | The property in `core/edit/history_property_tests.blood` |
| The cost of recording per key, playback of 1,000 to 16,000 keys, 10,000 isolated edits, 10,000 paragraphs deleted and restored | `core/edit/history_scale_tests.blood`, `core/command/scale_tests.blood` |

**Checkbox.** Ticked. Consecutive typing is grouped, each transaction is one step, undo and redo restore the selection, and the history is reset when a document is replaced and empty in a new state. Verified on Blood on macOS; on WebAssembly as for P2-04.

**Outstanding issues.** A weight counts content bytes and is not a heap size. Two suggestions of the second review wait for P2-11, when `core/edit/history.blood` is next changed: a comment that should say "each mark other than bold and italic" (R2-01), and an arm of the weight function that no stored inverse reaches (R2-02). A host update that must not be undoable is P2-11's.

## CMP-01 — Comparison harness

**Requirement.** The owner's request of 2027-01-01: sizes, performance and functionality measured against popular web editors and kept current, in realistic conditions. Decision: ADR-070.

**Acceptance criteria.**

1. `compare/run.sh size`, `model` and `all` run from the repository, install their packages outside the checkout with scripts disabled, and send nothing private in any request.
2. Sizes are reported minified, gzip and Brotli with installed versions; ours has the WebAssembly file and the JavaScript beside it as separate rows.
3. The documents are generated deterministically and are the same in words and paragraphs for every editor; each timed action is followed by an assertion that the document changed as expected; a number is never shown for work that was not done.
4. Every table says its level (engine only, no browser) and what it does not show; the stress cases are a separate, labelled table; what our build cannot do behind the proof bridge is marked as such.
5. The feature table has a row for each user-visible line of Phases 1 to 4, and every cell that is not ours and not "not checked" names its source.
6. `docs/comparison.md` holds the harness's output from the final tree, with the date and the versions.

**Implementation summary.** Committed as `b7df133`, with the native benchmark in `1a95be5`. `compare/` has its own `package.json` and lockfile (118 entries, all from the public registry) and is never part of the library, the playground or the published page. `compare/run.sh size` bundles a minimal rich-text setup of Quill, ProseMirror, Lexical, TipTap and Slate with esbuild and prints minified, gzip and Brotli sizes beside our WebAssembly file and its JavaScript. `compare/run.sh model` generates a note, an article, a report of about 50 pages and a multilingual article from a fixed seed and runs ten actions a person performs on the engines of ProseMirror, Lexical and Slate and on ours through the proof bridge, with an assertion after each action; a stress table is separate. What our bridge cannot do says "not behind the bridge yet". `compare/run.sh engine`, added in the testing pass, runs the same documents and actions on the core natively with `blood bench` (105 measurements) and prints the table "Bloody Rich Text natively", which stands in for those cells and says that it is not like for like. The feature table has 41 rows with a source for every assessed cell. The harness gates nothing; only the lead runs it, once per chunk.

**Outstanding issues.** Whole-editor keystroke latency in a browser is CMP-02, in Phase 4. `blood bench` does not expose its sample count to a benchmark's checksum run, a question kept for the toolchain.

## P2-03, P2-04, P2-05, P2-10 and CMP-01 — the chunk, tested once

The third chunk worked under rule 13 of the tracker, and the first with four items of the editing engine in five briefs. The fourth architectural review ran in its design stage; its outcome is in the tracker's table of reviews.

**Acceptance criteria.**

1. Every criterion of the items holds on the final tree on Blood on macOS and on WebAssembly.
2. `blood test`, `blood test --release`, `blood check` and `blood lint` (zero findings) pass; one `--fuzz 300s` campaign over every property passes on the final Blood sources, by hash.
3. `proof/run.sh` passes for `desktop`, `node`, `chrome`, `header-check` and `reads-check`; the proof ABI is still 2 and `bridge/` is unchanged, so `native` and `native-asan` are not run.
4. The playground is built and both checks pass; it renders a stored hard break as a line break, its notice says what the core can do that the page cannot show yet, and it was looked at in light, dark and at 360 px.
5. The injected-bug sweep covers every condition, early return, guard and fallback of the non-test code the chunk changed, and every survivor has a test or a reason.
6. One full review approves with every dimension at 9 or more and no open finding.
7. The documents are current: `docs/editing.md`, `docs/format.md`, `docs/architecture.md`, `docs/learnings.md`, `docs/playground.md`, `docs/comparison.md`, the decision log, the history and the tracker.

**Playground.** The proof bridge did not change, so the page still edits through the model. It now draws a stored hard break as a line break with a small return mark, keeping one U+FFFC per break in its offsets, and shows a raw line terminator in a paragraph as a space. A "Line breaks" sample holds an address with one break, two breaks in a row and a break at the end of a paragraph; its saved JSON shows `{"kind":"break"}`. The notice says that the core can now move and extend a selection by character, word, logical line or block, type across paragraphs, split with Enter, join with Backspace, handle composition and undo, and that the proof bridge has no calls for these yet (`PG-02`). Committed as `3e34097`.

**A finding before review (F-01).** The brief for the testing pass asked that typing 100,000 keys into one paragraph be linear, which contradicted a cost the last chunk had accepted (a transaction copies each block it touches; R1-04, P4-11). To meet it, the testing pass put fast paths into the transaction applier: one that inserted at a caret without the working copy, and two that batched adjacent deletions and restorations. The measurements were good and the design was wrong: the applier had two paths, and the dry run could drift from the real one. The lead ruled that a group's playback is the history's business. Opus returned `core/edit/transaction.blood` to its content of `b39260d`, byte for byte, and merges a group into one step in `core/edit/history.blood` the first time it is played back: adjacent deletions become one range, and restored slices are joined in document order through the model's slice operation. The scale test now bounds what the history adds per key and how undo and redo grow. Undoing 16,000 typed keys takes 0.12 ms and undoing 16,000 Backspace or Delete presses about 1 ms. Typing a word of 100,000 keys is again not linear (372 ms against 23 ms for 25,000), which is R1-04 and waits for P4-11. Committed with the tests of the testing pass as `ffd1690`.

**Testing and verification.** On the approved tree, by the hash of its inputs (Blood sources `884547c5…`, proof inputs `acddd970…`, playground `b44a55b4…`), every command with exit code 0. `BLOOD_NO_VERDICT_CACHE=1 blood test` (352 of 352, 19 of them tape-driven properties) by Opus in the checkout and by Neon in a scratch copy; `blood test --release` (352 of 352), `blood check`, `blood lint` (0 findings) and `proof/run.sh` for `desktop` and `reads-check` by Opus; `proof/run.sh node`, `chrome` and `header-check`, `playground/build.sh`, `node playground/check.mjs` (932 checks), `node playground/browser-check.mjs` (569 checks) and `git diff --check` by Fable. Astra's testing pass had run all of these on the tree as first tested (343 tests then), with `blood test --fuzz 30s` over the 19 properties. By Fable on the same hash: the fuzz campaign, 19 properties for 300 seconds each, 50,260 cases, none failing (the cases per property are in the table below). It ran as three jobs at the same time, each in its own scratch copy with one `blood test --fuzz 300s -k <property>` per property, and took 35 minutes, from 05:28 to 06:04; the fuzzer uses one core, and the jobs did not collide. Two single jobs over all 19 properties gave no result: the first, started beside round 1, was stopped after 18 minutes when the review's first finding meant the Blood sources would change, and the second, started at 05:01 on the final sources, was stopped after an hour when the parallel jobs had finished (a single job prints nothing until it ends). Fable looked at the built page in headless Chrome in light, in dark and at 360 px with the Line breaks sample: each break starts a new line after its return mark, the status line reads "Block 0 · bytes 13–16" for a selection across one break, and nothing overflows at 360 px.

Not run: `native` and `native-asan`, because `bridge/`, `proof/native.c` and `proof/fixture/` did not change. Not run under ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`. Docker, the simulator and the emulator were not started.

| Property, 300 seconds each | Cases |
| --- | ---: |
| a migration chain yields what its steps describe or changes nothing | 4,925 |
| arbitrary bytes and mutated documents decode safely | 5,063 |
| cluster and host reads agree with a forward walk and scalar counts | 6,290 |
| constructed extension values round trip with fixed canonical bytes | 2,154 |
| edit sequences match IDs, text, marks and canonical JSON after each step | 693 |
| escape spellings preserve every key and string in a tree | 2,192 |
| member order and whitespace preserve trees and locate forbidden values | 1,319 |
| random commands match a scalar model for availability selection marks and undo | 1,714 |
| random composition keeps bytes in step with outside edits and one command per commit | 142 |
| random history replays each retained snapshot across branches grouping and limits | 293 |
| random navigation agrees with model stops and preserves every document and anchor | 285 |
| random transactions agree with sequential edits check inverse redo and all mapped positions | 784 |
| registry random registrations and validation agree with a JSON oracle | 549 |
| replacement agrees with decode on generated, mutated and arbitrary bytes | 2,823 |
| schema errors are reported exactly and only for well-formed JSON | 14,972 |
| small limits accept exactly the edits whose canonical bytes fit | 789 |
| small load limits count input bytes and canonical encoding never grows | 2,254 |
| unrecognized content survives edits and refusals byte for byte | 458 |
| bridge operations match the core after each step | 2,561 |

Injected bugs, each in a scratch copy, one at a time, with `blood check` first so that a refusal by the compiler could not pass for a catch. Astra swept every condition, early return, guard and fallback the chunk changed in Blood and JavaScript: 671, of which 635 were caught and 36 change nothing on any input the code supports (each with its reason in the handoff); 43 that first survived were caught with a test added or on a run of the whole suite. Opus, with the fix for F-01: 27, all caught. Neon in round 1: 68, 67 caught; the survivor was the untested condition of R1-02. Opus, with the fixes of round 1: 38, 36 caught, and 2 that change nothing (a weight arm that no stored inverse reaches, which became R2-02; a comparison of slots that agrees with its stricter form because slots only grow). Neon in round 2: 28, 26 caught; its 2 survivors were the same two. Fable: 26 in the core (movement, mapping, the range builder and the editing commands, the ID source, composition, the history, the state, the draft, slices, words and command dispatch), all caught; two of them only by the tests that name the behaviour, after a first run whose `-k` had picked other tests.

Measured in release mode on the development Mac with `compare/run.sh engine` on the final tree, medians; the whole table is "Bloody Rich Text natively" in `docs/comparison.md`. Every action on the note, the article and the 50-page report stayed under 1 ms: a typed key 0.8 to 1.2 µs, six Backspaces over a word 6 to 9 µs, Enter then Backspace 3 to 10 µs, 500 words inserted as eight paragraphs 7 to 11 µs, select all and delete the report 0.33 ms and its undo 0.28 ms, undoing 200 typed characters 29 to 34 µs, a move by word through a paragraph 7 to 17 µs. Select all and delete in 2,500, 5,000 and 10,000 paragraphs: 1.6, 3.3 and 6.8 ms; its undo 1.7, 3.6 and 7.3 ms; its redo 1.3, 2.7 and 5.6 ms (P2-04 criterion 14). Creating a state over 10,000 blocks named by the default prefix: 0.10 ms. 1,000 splits took 1.3 to 1.4 ms and 1,000 joins 1.0 to 1.1 ms at all three sizes. Undoing 1,000, 4,000 and 16,000 typed keys: 0.01, 0.03 and 0.12 ms; the same numbers of Backspaces: 0.06, 0.25 and 1.00 ms. One key in a paragraph of 100,000 characters: 5.4 µs with the history on and 5.2 µs with limits of zero, a difference inside the noise (P2-10 criterion 8). Recording 5,000, 10,000 and 20,000 isolated edits at a depth of 10,000: 2.7, 5.4 and 11.1 ms. A word read across 25,000, 50,000 and 100,000 letters: 117, 233 and 461 µs. Typing one word of 25,000, 50,000 and 100,000 keys: 23, 57 and 372 ms, which is not linear and is R1-04. A previous-cluster read at 100,000 bytes across 1,000 runs: 6.6 µs against 18.1 µs at `470192e`; decoding a document just under 16 MiB: 76.1 ms against 78.2 ms.

**Review outcome.** Two rounds. In round 1 a fresh Neon read the requirements, the decisions and the code before any report, ran the suite, the five proofs and the playground checks in a scratch copy, and returned `CHANGES REQUIRED`: one criterion of P2-10 (the byte bound) not met, test completeness and performance at 8, the other eleven dimensions at 9 or 10. Opus fixed the four findings, and a second fresh Neon reviewed the difference between the two snapshots and returned `APPROVED`: every finding closed at its cause, no new finding above a suggestion, type safety at 10 and the other twelve dimensions at 9. It confirmed that the P2-04 and P2-10 checkboxes can be ticked and that P2-03 and P2-05 stay open for the reasons above. The fixes of round 1 are committed as `17f12cf`.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-01 | (the lead's, before review) | The testing pass added fast paths to the transaction applier to meet a scale criterion that contradicted an accepted cost. | Fixed before round 1, see above. |
| R1-01 | Medium | The weight of a history entry counted a saved run's text and not its marks, so entries holding large mark attributes escaped `HistoryLimits.bytes`. | Fixed: a run weighs its text and the encoded length of each mark other than bold and italic. Literal weights on both stacks and an eviction test with a 1 MiB attribute, seen to fail on the old code (`129 != 174`). |
| R1-02 | Low | No test split a loaded paragraph in a transaction that also created one, and a changed comparison in `created_here` survived. | Fixed: two tests, one for each order of the slots; a neighbouring survivor found by Opus is caught too. |
| R1-03 | Low | `free_ids` was called only by tests. | Fixed: removed; consecutive collisions and the largest suffix are tested through `next_block_id` and `apply`. |
| R1-04 | Suggestion | `merge_group` indexed its first step without a guard. | Fixed: `merge_group` and `merge_restores` return nothing for no steps, with a test that trapped before. |
| R2-01 | Suggestion | The documents and a comment said "extension marks" where the weight counts every mark other than bold and italic. | `docs/editing.md` corrected. The comment in `core/edit/history.blood` waits for P2-11, so that the tested sources do not change for a comment. |
| R2-02 | Suggestion | One arm of the weight function is reached by no stored inverse. | Deferred to P2-11, when the history is next changed. |

**Time.** Design took about 20 minutes to the first brief (baseline, the architectural review, probes of line terminators, stored breaks and the ID source, eleven decisions), with the later briefs written while Astra implemented. Implementation took about 47 minutes over five briefs (8 to 10 minutes each), with the harness built beside them, each committed locally after the fast checks. The testing pass took 39 minutes, the fix for F-01 21, the full review 17, the fixes of round 1 16 and the second review about 10. The fuzz campaign took 35 minutes as three parallel jobs, after 18 minutes and an hour of single jobs that were stopped. On the clock the chunk took about four hours and twenty minutes, from 02:00 to 06:20, for four items of the engine in five briefs and the harness, against four hours and ten minutes for the three items of the chunk before. Implementing first and testing once held again: the sweep, the full review and the campaign ran once for four items. What it cost beyond the ideal: the remediation of F-01, which the lead's own testing brief caused (21 minutes; rule 18 of the tracker), one cycle of remediation and delta review (about 26 minutes), and about half an hour of waiting for a campaign that ran on one core of eight until it was split. Rule 18 and the additions to rules 3 and 14 come from this chunk.

**Outstanding issues.** R1-04 of the last chunk still stands and now shows in typing: every key copies the paragraph it types into (P4-11). No command, movement, composition or history call crosses the proof bridge, so the page and the WebAssembly build do not use them yet; `PG-02` in the next chunk adds a typing surface as proof ABI 3, and AR1-08 remains the real channel. The marks a selection across blocks can take, and what typing after a break inherits, are P2-06's. The fifth architectural review is due after five more completed items or at the end of Phase 2.

## P2-06 — Core inline marks

**Requirement.** "Toggle and combine bold, italic, underline, strikethrough, and inline code; clear formatting on selection only, and keep marks when replacing a uniformly formatted word."

**Decisions.** ADR-072 (strict shapes, no new format version), ADR-073 (five marks as one bit set; marks across blocks), ADR-074 (what typed text takes; pending marks), ADR-075 (clear formatting).

**Considered and rejected**: marks as names only, which would have made the five commonest marks cost an allocation and a comparison of strings on every run; a sixth flag for `link`, which carries an attribute and so cannot be a bit; pending marks kept by the host, which would let two hosts type differently into the same document; a pending-mark change as an undo step, which makes Undo appear to do nothing; an insertion followed by a mark step for text typed with chosen marks, which would have made one typed key two steps and broken the typing groups of ADR-069 (the fifth review's first required change).

**Acceptance criteria.**

- M1. `underline`, `strikethrough` and `code` are stored and loaded as plain strings in canonical order with `bold` and `italic`; the object form of any of the five is refused; cached lengths stay exact; the proof ABI carries their codes.
- M2. `toggle_mark` works for each of the five, alone and combined, over a range: active coverage clears, anything else sets, other marks and inline nodes are untouched, one transaction with an exact inverse.
- M3. Mark commands, clear formatting and coverage act across blocks, skipping atomic blocks and inline nodes, and agree with each other; `SelectionSpansBlocks` is returned only by `insert_block`.
- M4. Typed text takes its marks by the five-case rule of ADR-074: emphasis and unregistered marks continue at an edge; `code`, a `link`-named mark and a registered non-inclusive mark are kept only between two runs that carry the equal mark; after hard breaks the run before them continues.
- M5. Pending marks are set by a toggle or clear formatting at a caret (no change to the document, its bytes or the history; hooks run; available), by a deletion and by Enter and a hard break; typing and a committed composition use and keep them; every clearing event of ADR-074 clears them; a refusal leaves them; coverage at a caret reports them.
- M6. Text that replaces a selection takes all marks of the first text run of that selection, for a uniform word, a mixed one, one under a mark with attributes, and a range across blocks.
- M7. `clear_formatting` removes the five marks and clearable registered marks from the selection only, across blocks, keeps `link`, unregistered and non-clearable marks, leaves every byte outside the selection unchanged, and is `NothingToChange` when nothing would change.
- M8. Typing stays one step: text typed with explicit marks forms typing groups, a group undoes and redoes as one entry with its marks, its weight counts the marks it holds, and a change of pending marks is never an undo step.
- M9. `MarkSpec.inclusive` and `MarkSpec.clearable` default to true and existing registrations are unchanged; `extension_mark_coverage` takes the registry.
- M10. The refusal order (`Composing`, `NoSelection`, `NotText`, `NothingToChange`, `Vetoed`, `Refused`) is documented and pinned pair by pair.
- M11. The command and history properties draw the new marks, caret toggles and clear formatting and hold every invariant they held; no property is added.
- M12. The editing script exercises the three marks across blocks, a caret toggle through a typing group and its undo, both kinds of trailing edge, a replaced word and clear formatting, with one expected output on every host.
- M13. `docs/format.md`, `docs/editing.md`, `docs/extensions.md` and `docs/bridge.md` describe all of it.
- M14. A toggle and a coverage read over `select_all` of 10,000 paragraphs do not grow faster than the input.

**Implementation summary.** Committed as `b1237c6`, with tests of the testing pass in `58ddd02` and the seam of `code` and the composition property's model in `a1deb34` (see the chunk below). `Mark` has five cases held as one private `u8` bit set beside the sorted list of other marks; the saved names are `bold`, `code`, `italic`, `strikethrough` and `underline`, plain strings only, written in one order with the listed marks. `core/command/marks.blood` holds the rule for what typed text takes (`insertion_marks`: inside a run, at a trailing edge, after hard breaks, at a leading edge, nowhere), with `code`, `link` and a registered mark whose `MarkSpec.inclusive` is false kept only between two runs that carry the equal mark. `EditorState` holds pending marks (`pending_marks()`): a toggle or `clear_formatting` at a caret, a deletion, Enter and a hard break set them; typing and a committed composition use and keep them; a selection change, any other transaction, undo, redo and `replace_document` clear them; they are never in the document, the bytes or the history, and a change of them closes the typing group. Inserted text is one step with optional explicit marks, so typing with chosen marks still groups, and a group is undone and redone as one entry with its marks. The mark commands, `clear_formatting` and coverage act across blocks; `SelectionSpansBlocks` is left to `insert_block`. Text that replaces a selection takes the marks of the first text run it replaced. `Step.clear_formatting` removes the five marks and registered marks that are `clearable`, and keeps links and marks nobody registered. The two history suggestions of the last chunk (R2-01, R2-02) went in with it.

| Behaviour | Where it is tested |
| --- | --- |
| The five marks in the saved form: one spelling each, one order with the attributed marks, exact lengths at the document limit | `core/codec/inline_tests.blood` |
| What typed text takes inside a run, at a seam, across hard breaks and beside nodes, and that coverage at a caret reports the same | `core/command/marks_tests.blood` |
| Replacement takes the marks of the first selected text, across words, nodes, paragraphs and line terminators; every middle piece of a multi-line insertion | `core/command/marks_tests.blood` |
| Toggles and marks across blocks, backward selections, skipped objects, one history entry per command; the refusal order; large repeated marks | `core/command/marks_tests.blood` |
| Pending marks through typing, a word boundary and a committed composition; hooks; nothing in undo, redo or the saved bytes; what clears and what keeps them; deletion, Enter and a hard break; clear formatting at a caret | `core/command/pending_tests.blood` |
| The clear-formatting step clips runs, keeps links and other owners' marks and joins equal neighbours; an insertion with explicit marks joins either neighbour and undoes exactly | `core/edit/formatting_tests.blood` |
| A typing group with marks: its weight, its playback as one step | `core/edit/history_limits_tests.blood`, `core/edit/history_playback_tests.blood` |
| Random commands and random histories with the five marks, caret toggles and clear formatting | The properties in `core/command/property_tests.blood` and `core/edit/history_property_tests.blood` |
| A toggle and a coverage read over 2,500, 5,000 and 10,000 paragraphs | `core/command/scale_tests.blood` |
| The same behaviour on every host | `proof/fixture/editing.script` |

**Checkbox.** Ticked. Every part of the text is verified on Blood on macOS and, through the editing script and the page, on WebAssembly in Node and headless Chrome. What a registered mark declares (`inclusive`, `clearable`) is verified natively only, because a session of the proof bridge holds no registry; the requirement's text does not name it.

**Outstanding issues.** A key typed with marks that differ from what the caret would inherit rebuilds the run it lands in: 15 to 19 µs in a paragraph of 100,000 characters against 5 µs for a plain key (P4-11). Paste is P3-10 and will consume pending marks as typing does. A toolbar for registered marks needs a registry across the bridge (AR1-08).

## P2-07 — Links

**Requirement.** "Create, edit, open, and remove links independently of label text while enforcing safe URL schemes; trailing-edge typing continues emphasis but exits links and inline code by default."

**Decisions.** ADR-076 (the checked destination and the commands), with ADR-072 (the stored shape) and ADR-074 (the edges).

**Considered and rejected**: checking the scheme on load, which would refuse or silently change a document another writer saved and break the round trip; rewriting an unsafe stored destination, for the same reason; a denylist of schemes, which the next scheme a browser invents walks past; normalizing a destination beyond trimming, which would make the saved bytes differ from what the user typed; a link as an inline node holding its label, which would have made the label something other than ordinary text.

**Acceptance criteria.**

- L1. A link is stored as `{"kind":"link","attrs":{"href":…}}`; a plain string `link`, a missing `href` and an `href` that is not a string are refused on load with the documented error and offset; other attributes of a link survive; the scheme is not checked on load.
- L2. `Href` accepts exactly the destinations of ADR-076 and refuses every other with the reason and no text: the table of schemes, case, white space at the ends, white space, control characters and backslashes inside, `//` and `/\`, a scheme-like prefix after a `/`, `?` or `#`, an empty authority, an empty `mailto` or `tel`, a bare word.
- L3. `set_link` creates a link over selected text across blocks, changes the destination of a link under a caret or touched by the selection over its whole extent and keeps its other attributes; `insert_link` replaces the selection with linked text; `remove_link` removes the link over the same extent; each is one transaction with an exact inverse, and the label's text is never changed by any of them.
- L4. Editing the label (typing inside, deleting part, replacing it) never changes the destination.
- L5. `selected_link` and `link_at` give a link's extent, and a destination only when it passes the `Href` check; a stored link with another scheme survives load, edits elsewhere, edits inside its label and save byte for byte and is never handed out as a destination.
- L6. Typing at the trailing edge of a link leaves it, typing at its leading edge does not start it, typing inside continues it, and emphasis still continues (M4 with a real link).
- L7. Links are refused inside a code block once P2-08 lands, and the refusal order is documented and pinned.
- L8. The editing script creates, edits and removes a link and is refused an unsafe destination, with one expected output on every host.
- L9. The checkbox stays open: "open" needs a host (Phase 4). The tracker says so.

**Implementation summary.** Committed as `cf1e15e`, with tests of the testing pass in `58ddd02` and the link read at a caret inside a cluster in `a1deb34`. A link is the mark `{"kind":"link","attrs":{"href":"…"}}` in the sorted list of marks; a plain string `link`, a missing `href` and an `href` that is not a string are refused on load, and the scheme is not checked there. `Href` (`core/model/link.blood`) is a destination that passed the check: trimmed of ASCII white space, with no white space, control character or backslash, and either `http` or `https` with an authority, `mailto` or `tel` with something after the colon, or a relative reference that starts with `/` (not `//`), `#`, `?`, `./` or `../`. `Command.set_link` creates a link over selected text or changes the destination of the link under the caret or touched by the selection over its whole extent, keeping its other attributes; `insert_link` replaces the selection with linked text; `remove_link` removes it over the same extent. `Document.link_at` and `EditorState.selected_link` return a `LinkSpan` whose destination is present only when the stored string passes the check unchanged, so a stored `javascript:` link survives every edit and save byte for byte and is never handed to a host as something to open. Typing at a link's trailing edge leaves it, by the rule of P2-06.

| Behaviour | Where it is tested |
| --- | --- |
| The stored shape of a link and its refusals; the scheme is not checked on load | `core/codec/inline_tests.blood` |
| The table of destinations: schemes and their case, trimming, white space, control characters and backslashes inside, `//`, a scheme-like prefix after `/`, `?` or `#`, empty authorities, a bare word | `core/model/link_tests.blood` |
| A stored destination is handed out only when it passes the whole table unchanged | `core/command/link_tests.blood` |
| The extent of a link at a caret and under a range; a gap between two linked nodes | `core/command/link_tests.blood` |
| `set_link`, `remove_link` and `insert_link`: widened extents, other attributes kept, selection direction, across paragraphs, the label never changed | `core/command/link_tests.blood` |
| Label edits keep the destination; typing at both edges of a link, of inline code and of emphasis | `core/command/link_tests.blood`, `core/command/marks_tests.blood` |
| A stored `javascript:` link through unrelated edits, typing inside, a split and undo | `core/command/link_tests.blood` |
| The link steps at every boundary, over a linked node, with split attributes and merged neighbours; what the history charges | `core/edit/link_tests.blood` |
| The refusal order, and links refused in a code block | `core/command/link_tests.blood`, `core/command/block_tests.blood` |
| Creating, retargeting and removing a link and a refused unsafe destination on every host | `proof/fixture/editing.script` |

**Checkbox.** Open. "Open" needs a host: the core offers the checked destination and opens nothing, and no host of the two targets opens a link yet (the playground shows a link's destination and deliberately has no link a click can follow). Everything else in the text is built and verified on Blood on macOS and on WebAssembly.

**Outstanding issues.** Opening a link waits for a host. `selected_link`, `link_at` and `insert_link` do not cross the proof ABI; PG-03's dialog needs them. Sanitizing destinations in imported content is P3-08 and reuses `Href`. The link steps change text runs only: an inline node that carries a link mark in a stored document keeps it and ends an extent.

## P2-08 — Core blocks

**Requirement.** "Convert between paragraphs, headings (H1–H6), blockquotes, code blocks (preserving whitespace), and dividers; Enter at the end of a heading starts a paragraph."

**Decisions.** ADR-071 (flat blocks), ADR-072 (strict shapes), ADR-077 (the conversion step, the code rule, the commands), ADR-078 (Enter and Backspace by type).

**Considered and rejected**: a quote as a container of paragraphs and lists as containers of items, which needs recognized blocks that nest (structural steps with inverses and mappings, a range deletion that re-parents children) and freezes everything inside a container on a device that does not know it; format version 2 with a migration for the new names, which the fifth review declined because version 1 is unreleased and its vocabulary grows until the first release; recognizing a name only in its strict shape and keeping every other shape inert, which would have put a permissive rule beside the strict one and accepted two spellings; keeping emphasis inside a code block; a divider made from a block with text, which would lose the text.

**Acceptance criteria.**

- B1. `heading` (levels 1 to 6), `quote`, `code` and `divider` are loaded, saved and recognized in exactly the shapes of ADR-072; every other shape is refused with the documented error and offset; a nested core block under an unrecognized ancestor stays inert.
- B2. `set_block_type` converts between every pair of types in both directions with marks, nodes, breaks, attributes, language and direction on the block, and its inverse restores the bytes exactly; to and from `code` the breaks and line feeds convert and the six core marks are removed on the way in; a divider converts only from and to an empty block.
- B3. `Command.set_block_type` converts every core block of a selection in one transaction and is refused cleanly when nothing would change or the conversion is not allowed; `insert_divider` and `insert_paragraph` behave as ADR-077 says.
- B4. Enter and Backspace follow ADR-078 at every edge of every type, and "Enter at the end of a heading starts a paragraph" holds for every level.
- B5. Whitespace in a code block (spaces, tabs, line feeds, a trailing line feed, other line terminators) survives typing, Enter, Shift+Enter, deletion, a split and a join, save and reload byte for byte; no mark, link or hard break can be put into a code block by any command or step.
- B6. Movement, selection, the range builder, deletion across blocks and joins work across the new types; a join across a code block and another type converts the second block; a divider is passed and selected like any atomic block and removed by the second press.
- B7. A created core block is checked against the registry's rules for every block when the transaction's steps have run, and attribute steps address a divider.
- B8. Plain text, the reads inventory and the invariant checker know the new types.
- B9. A conversion over 10,000 blocks is one transaction that does not grow faster than its input; the history weighs a conversion's inverse by the content it holds.
- B10. The editing script converts through every type, splits a heading at its end, leaves a quote and a code block by keyboard, and inserts and removes a divider, with one expected output on every host.

**Implementation summary.** Committed as `8122832`, with tests of the testing pass in `58ddd02`, the fix for an opaque `level` in `e4b1bf1` and the read of a level on another kind pinned in `a1deb34`. `heading` (with `level` 1 to 6), `quote` and `code` are text blocks and `divider` is a recognized atomic block, all at the top level; `BlockType` names them and `Block.block_type` and `heading_level` read them. `level` lives in the block's attribute list and is changed only by a conversion. `Step.set_block_type` changes the kind and its own attributes and, to and from `code`, the content: each hard break becomes U+000A and back, and the six core marks are removed on the way in; its private inverse holds what it replaced, so undo is exact; the mapping moves positions after each converted break by two bytes. A block becomes a divider only when it is empty. In a code block a line ends at U+000A, and the model, the steps and the commands refuse a core mark, a link and a hard break there (`NotAllowed`); two text blocks join only when both are code or neither is, and a command that joins across that line converts the second block first. `Step.insert_core_block` creates an empty block of any type, checked against the registry's rules for every block when the transaction's steps have run. `Command.set_block_type` converts every recognized block of the selection in one transaction; `insert_divider` and `insert_paragraph` are the two insertions. Enter inserts a line feed in a code block, turns an empty quote into a paragraph, and after the end of a heading starts a paragraph; Backspace at the start of a heading, a quote or a code block makes it a paragraph before the next press joins.

| Behaviour | Where it is tested |
| --- | --- |
| The shapes of `heading`, `quote`, `code` and `divider` and each refusal with its offset; `level`, `indent` and `checked` opaque on a kind that does not define them; inert under an unrecognized ancestor | `core/codec/block_tests.blood` |
| Every pair of types in both directions with foreign attributes, nodes and marks, and exact inverses; an opaque `level`, `indent` or `checked` displaced only by a kind that owns it | `core/edit/block_tests.blood` |
| Positions mapped through a conversion to and from code, and a literal line feed told from a converted break on undo | `core/edit/block_tests.blood` |
| The code rule in steps, saved inverses, model edits and both directions of a join; stale inverses | `core/edit/block_tests.blood` |
| Created blocks checked against the registry's rules; a divider's attributes; a registered opaque block refusing core attributes | `core/edit/block_tests.blood` |
| The commands over a selection, their refusal order, the two insertions | `core/command/block_tests.blood` |
| Enter at the start, middle and end of every type, in an empty block and over a selection; Backspace demoting before it joins | `core/command/block_tests.blood` |
| Whitespace in a code block through typing, composition, joins and typing groups; joins across the code line with undo | `core/command/block_tests.blood` |
| Movement over a divider, and the two presses that remove it | `core/command/block_tests.blood` |
| The weight of a conversion's inverse, with large attributed marks and a displaced level | `core/edit/block_tests.blood` |
| Plain text and the invariant checker for the new types | `core/plain_text_tests.blood`, `core/invariants_tests.blood` |
| Conversions over 2,500, 5,000 and 10,000 blocks | `core/command/scale_tests.blood` |
| Every type, the heading exit, the quote and code exits and a divider on every host | `proof/fixture/editing.script` |

**Checkbox.** Ticked. Every conversion pair, whitespace in code blocks and the heading exit at every level are verified on Blood on macOS; on WebAssembly the editing script and two extra matrices run every kind and level, representative conversions with content, whitespace and the keyboard exits in Node and headless Chrome.

**Outstanding issues.** A quote is one flat block: it cannot hold a list, a heading or a second paragraph until Phase 5 adds containers (ADR-071). Enter in an empty heading starts a paragraph below and leaves the empty heading; Backspace at its start makes it a paragraph. A code block has no language for highlighting beyond the block's `lang`. The page has no block menu yet (PG-03).

## P2-09 — Lists and tasks

**Requirement.** "Support nested bullet, numbered, and task lists with split, indent/outdent, Backspace join, task toggle, and a keyboard-only exit from empty items."

**Decisions.** ADR-071 (flat list items), ADR-072 (strict shapes), ADR-078 (Enter and Backspace), ADR-079 (indent, tasks, numbering).

**Considered and rejected**: nested list containers (see P2-08); a stored ordinal, which two devices could disagree on after a merge; a stored start number, left out until something needs it; `"checked":false` and `"indent":0` as second spellings of the absent state; an outdent that also moves the children below the selection, which changes blocks the user did not select.

**Acceptance criteria.**

- T1. `bullet`, `numbered` and `task` items with `indent` and `checked` are loaded, saved and recognized in exactly the shapes of ADR-072; every other shape is refused with the documented error and offset.
- T2. Enter splits an item and the new item keeps kind and level; of a checked task the half the split leaves empty, else the new half, is open (ADR-078), so exactly one half keeps the check; Enter in an empty item outdents and at the top level leaves the list.
- T3. `indent` and `outdent` move every list item of the selection together under the rules of ADR-079 (a list item before the first, one level deeper at most, never past 8, never above the top level), at every boundary and depth, across items and with other blocks between.
- T4. Backspace at the start of an item outdents, then makes a paragraph, then joins; Delete at its end joins the next block.
- T5. `toggle_task` checks and unchecks a task at a caret and every task of a selection.
- T6. `set_block_type` converts a selection of blocks to and from each list kind, keeping the level between list kinds.
- T7. `ListCounter` numbers any sibling sequence by ADR-079, including gaps and orphaned levels, and is pinned by a table of sequences.
- T8. Every command has an exact inverse and is one undo step; the command and history properties draw the list commands and hold their invariants.
- T9. The editing script builds a nested list of the three kinds, indents, outdents, toggles a task and leaves the list by keyboard, with one expected output on every host.

**Implementation summary.** Committed as `7d36911`, with tests of the testing pass in `58ddd02` and the steps of a task toggle pinned in `a1deb34`. `bullet`, `numbered` and `task` are text blocks; `indent` (1 to 8, absent at the top) nests an item and `checked` (only `true`) marks a task done; `Block.indent` and `is_checked` read them and `Step.set_indent` and `set_checked` change them, each with the old value as its inverse. `Command.indent` and `outdent` move every list item of the selection by one level together: indenting needs a list item right before the first of them and goes at most one level deeper than it and never past 8. `Command.toggle_task` checks every task of the selection, or opens them when all are checked. Enter splits an item and both halves keep kind and level, with one half of a checked task left open; in an empty item it outdents, and at the top level leaves the list. Backspace at an item's start outdents, then makes a paragraph, then joins. `set_block_type` converts to and from the three kinds and keeps the level between them. `ListCounter` is the numbering fold a host or an exporter feeds the blocks of one sibling sequence: a level counts on while its items are numbered, a deeper level starts at 1 under each parent, and any other block, or another list kind at the same level, starts a new count. Nothing is stored.

| Behaviour | Where it is tested |
| --- | --- |
| The shapes of the three list kinds with `indent` 1 to 8 and `checked`, and each refusal with its offset | `core/codec/block_tests.blood` |
| `ListCounter` over sibling sequences with gaps, orphaned levels and restarts | `core/model/list_tests.blood` |
| The indent and check steps with exact inverses; conversions between list kinds and out of them; what the history charges | `core/edit/list_tests.blood` |
| Indent and outdent at a caret and over ranges, at both bounds, with other blocks between | `core/command/list_tests.blood` |
| Toggling one task and every task of a selection | `core/command/list_tests.blood` |
| Enter at either edge and in the middle of an item, and which half of a checked task stays checked; the keyboard exit from an empty item | `core/command/list_tests.blood` |
| Backspace outdenting, then making a paragraph, then joining; Delete at an item's end | `core/command/list_tests.blood` |
| The refusal order | `core/command/list_tests.blood` |
| Random commands and histories with list turns | The properties in `core/command/property_tests.blood` and `core/edit/history_property_tests.blood` |
| A nested list of the three kinds, both indent directions, a check and the keyboard exit on every host | `proof/fixture/editing.script` |

**Checkbox.** Ticked. Every part of the text is verified on Blood on macOS, with the full tables for Backspace, checked splits and numbering; on WebAssembly the editing script and the page run nested lists of the three kinds, splits, indent and outdent, the Backspace steps, the task toggle and the keyboard exit in Node and headless Chrome. `ListCounter` does not cross the proof ABI: the page numbers with its own fold, checked against the same sequences.

**Outstanding issues.** An item is one block and cannot hold two paragraphs (ADR-071). `outdent` does not move the items below the selection, so a level can be skipped; the numbering fold is defined for that. There is no stored start number. The page has no list buttons and a task's box cannot be clicked yet (PG-03).

## PG-02, P2-06, P2-07, P2-08 and P2-09 — the chunk, tested once

The fourth chunk worked under rule 13 of the tracker: five items in six briefs, one of them across the bridge and one the page. PG-02's own entry is in the [playground history](playground.md). The fifth architectural review ran in its design stage; its outcome is in the tracker's table of reviews.

**What the design stage decided.** Blocks stay flat (ADR-071): every core block of Phase 2 is a top-level text block or an atomic leaf, a list nests by an `indent` level and is numbered by a fold, and containers wait for Phase 5. The new names join format version 1 with strict shapes checked on load, and there is no version 2 (ADR-072): version 1 has never been released. This went against the draft in the chunk's prompt, which counted any newly refused shape as a version change, and against the lead's first design of recognizing a name only in its shape; the reviewer showed that design to be a second, permissive rule beside the strict one. From the approved cuts the third was taken: the page's block menu, list buttons, link dialog and task checkbox are `PG-03`. Nothing of the engine was cut.

**Acceptance criteria.**

- C1. Every criterion of the items is met on Blood on macOS, and on WebAssembly (Node and headless Chrome) as far as the proof bridge reaches: every command through the editing script and the page, with registered content, the link reads, `insert_link` and `ListCounter` verified natively only, since they do not cross the proof ABI.
- C2. `blood test`, `blood test --release`, `blood check`, `blood lint`, the 300-second fuzz campaign over every property, `proof/run.sh` for `desktop`, `node`, `chrome`, `native`, `native-asan`, `header-check` and `reads-check`, the playground build and both checks are clean on the final tree by hash.
- C3. No document that loaded before the chunk and used none of the new names loads or saves differently; the fixtures of ABI 2 keep their bytes.
- C4. The transaction applier keeps one path, `EditorState.apply` and `run` stay the one way a document changes, and no item adds a cost that grows faster than its input beyond the accepted copy of each touched block.
- C5. Every public read is in the reads inventory; no user text is in any error.
- C6. `docs/comparison.md` is regenerated, with the engine called through ABI 3 for the cells that said "not behind the bridge yet".

Two criteria were reworded before review because they contradicted what they rested on, and the reviewer agreed with both: T2 had said that the new half of a split task is always the open one, where ADR-078 leaves open the half the split leaves empty; C1 had claimed WebAssembly for reads that do not cross the proof ABI.

**A finding before review (F-01).** The lead's brief for core blocks said that a conversion writes `level` on a heading and removes it "otherwise". ADR-077 says a conversion changes only the kind and its own attributes, and ADR-072 keeps `level` an extension value on a kind that does not define it. The code followed the brief: a paragraph carrying an opaque `level` lost it when it became a quote, a code block or a list item (undo restored it; a save in between did not). The lead found it with a probe while reading the testing handoff. Opus fixed it while round 1 read a frozen copy of the tree: `level` is written or removed only when a heading is on either side, as `indent` and `checked` already were, with the matrix of every pair of kinds that do not own it. Committed as `e4b1bf1`.

**A finding from the fuzz campaign (F-02).** The first 300-second campaign passed 18 of 19 properties. "Random composition keeps bytes in step with outside edits and one command per commit" failed at its 52nd case; the implementer's 30-second run had drawn 10. The property compares the state with a twin that runs one plain command per commit. It changed the state's selection and never the twin's, which did not matter until P2-06: a selection change now clears pending marks, so the twin kept marks the state had rightly dropped. The engine was right and the model stale. The twin now sees every selection change, is placed at a composition's place directly (a commit acts there without selecting it, which matters for a caret inside a cluster), and the property compares selection and pending marks on every turn; a unit test pins that a commit uses and keeps pending marks exactly as the same command would. Committed with the fixes of round 1 as `a1deb34`.

**Testing and verification.** On the approved tree, by the hash of its inputs (Blood sources `b6ecace5…`, proof inputs `dca014df…`, playground `266b791d…`), every command with exit code 0 unless said. By Opus in the checkout after its last change: `BLOOD_NO_VERDICT_CACHE=1 blood test` (445 of 445, 19 of them tape-driven properties; a first run had one timing test over its limit while other checks ran beside it), `blood test --release` (445 of 445), `blood check`, `blood lint` (0 findings), `proof/run.sh` for `desktop`, `node`, `chrome`, `native`, `native-asan`, `header-check` and `reads-check`, `playground/build.sh`, `node playground/check.mjs` (1,263 checks), `node playground/browser-check.mjs` (1,460 checks), `git diff --check`. By Neon in a scratch copy: the suite (442 passed beside the campaign, and the three timing tests named "… scale …" passed alone), the checks and the playground checks again. Astra's testing pass had run all of these on the tree as first tested (434 tests then), with `blood test --fuzz 30s` over the 19 properties (6,744 cases) and two extra matrices of 2,861 assertions through the bridge in Node and in Chrome. The committed trees were checked against the hashes the checks ran on (`58ddd02` is the tree of the testing pass, `e4b1bf1` the tree after F-01, `554de60` the approved tree).

By Fable on the approved Blood sources: the fuzz campaign, 19 properties for 300 seconds each as three jobs at the same time, 48,355 cases, none failing, in 35 minutes from 09:19 to 09:54 (the cases per property are in the table below). An earlier campaign, on the sources after F-01, had passed 18 of 19 properties in 36 minutes and found F-02. Fable looked at the built page in headless Chrome in light and dark at 1,280 px and at 360 px with the samples for the five marks, stored links, headings and a quote, a code block and nested lists: every kind is drawn, a numbered list counts across its nested items, checked and open tasks differ, nothing overflows at 360 px.

Not run under ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`. Docker, the simulator and the emulator were not started.

| Property, 300 seconds each | Cases |
| --- | ---: |
| a migration chain yields what its steps describe or changes nothing | 4,661 |
| arbitrary bytes and mutated documents decode safely | 4,760 |
| bridge operations match the core after each step | 2,493 |
| cluster and host reads agree with a forward walk and scalar counts | 6,195 |
| constructed extension values round trip with fixed canonical bytes | 1,998 |
| edit sequences match IDs, text, marks and canonical JSON after each step | 519 |
| escape spellings preserve every key and string in a tree | 2,164 |
| member order and whitespace preserve trees and locate forbidden values | 1,311 |
| random commands match a scalar model for availability selection marks and undo | 3,086 |
| random composition keeps bytes in step with outside edits and one command per commit | 152 |
| random history replays each retained snapshot across branches grouping and limits | 245 |
| random navigation agrees with model stops and preserves every document and anchor | 300 |
| random transactions agree with sequential edits check inverse redo and all mapped positions | 758 |
| registry random registrations and validation agree with a JSON oracle | 571 |
| replacement agrees with decode on generated, mutated and arbitrary bytes | 2,526 |
| schema errors are reported exactly and only for well-formed JSON | 13,348 |
| small limits accept exactly the edits whose canonical bytes fit | 669 |
| small load limits count input bytes and canonical encoding never grows | 2,168 |
| unrecognized content survives edits and refusals byte for byte | 431 |

Injected bugs, each in a scratch copy, one at a time, with `blood check` first so that a refusal by the compiler could not pass for a catch. Astra swept every condition, early return, guard and fallback the engine items and the bridge changed, Blood, JavaScript and C alike: 1,316, of which 1,298 were caught and 18 change nothing on any input the code supports (each with its reason in the handoff); and the page on its own: 433, 428 caught and 5 explained. Opus with the fix for F-01: 8, all caught. Neon in round 1: 92, 89 caught; the three survivors were guards no test pinned and became R1-03. Fable: 18 in the core (the destination check, the edge rule, the list commands, Enter by type, the join across code, the numbering fold), 17 caught and one survivor, a toggle that also wrote tasks already in the target state, which got its test (L18). Opus with the fixes of round 1: 22, all caught. Neon in round 2: 26, all caught.

Measured in release mode on the development Mac on the final tree, medians; the whole tables are in `docs/comparison.md`. A typed key in the report 1.5 to 1.6 µs (1.3 µs before the chunk: the price of the edge rule), a toggle at a caret followed by a key 1.5 to 2.7 µs, a key at the trailing edge of a link 1.7 to 2.4 µs, a heading and back 1.6 to 2.8 µs, a code block and back 6 to 9 µs, ten items indented 4 to 8 µs, a task checked 0.9 to 1.5 µs; the five coverage reads and the link read a toolbar needs, together, 72 to 120 µs in a paragraph of 100,000 characters. Over 2,500, 5,000 and 10,000 blocks: a toggle 1.7, 3.7 and 7.7 ms, its coverage 0.14, 0.28 and 0.56 ms, to headings 1.6, 3.2 and 6.7 ms, to code 2.2, 4.6 and 9.9 ms, an indent 1.4, 3.0 and 6.4 ms, numbering 0.15, 0.30 and 0.60 ms. The bulk edits grow a little faster than their input (4.3 to 4.5 times for four times the blocks), which is the n log n of the working copy's index and not a new cost. Typing one word of 25,000, 50,000 and 100,000 keys: 25, 62 and 375 ms (the accepted copy of each touched block); undoing it 0.18, 0.46 and 1.56 ms, which the first review took apart: the merge is linear and most of the time is freeing one step per key (R1-05, P4-11). One key in a paragraph of 100,000 characters: 5.3 µs plain, 15 µs with pending bold, 19 µs at a link's edge. Through the bridge on WebAssembly a typed key costs 3.2 to 3.6 µs, and on the page, with rendering and layout, about 1.0 ms. The WebAssembly module grew from 306,934 to 620,021 bytes (73,473 to 157,627 with Brotli) because the engine is exported for the first time.

**Review outcome.** Two rounds. In round 1 a fresh Neon read the requirements, the decisions and the code of a frozen copy before any report, ran the suite, the seven proofs and the playground checks, and returned `CHANGES REQUIRED` with three `Low` findings and every dimension at 9 or more. Opus fixed them with the two findings of the lead's, and a second fresh Neon reviewed the difference between the two trees, which included the fix for F-01, and returned `APPROVED`: every finding closed at its cause, no new finding, requirements, correctness, idiom and type safety at 10 and the other nine dimensions at 9.5. It confirmed that the P2-06, P2-08 and P2-09 checkboxes can be ticked and that P2-07 stays open.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-01 | Low (the lead's, before review) | A conversion between two kinds that do not own `level` dropped an opaque `level`. Caused by the lead's brief. | Fixed beside round 1, see above (`e4b1bf1`). |
| R1-01 | Low | `selected_link` resolved a caret without the command range, so inside a cluster split across a link's edge the read gave a link that `set_link` and `remove_link` refused. | Fixed: the read and the commands share one helper and one range; `link_at` says that it does not widen. A test over five split clusters, seen to fail first. |
| R1-02 | Low | The fixture's README carried a stray copy of one bullet of the editing script. | Removed. |
| R1-03 | Low | Three guards no test pinned (a level read on another kind, an exact-fit selection buffer, a 43-byte ID prefix), and the seam of `code` pinned only by the fixture. | Tests, no production change; each fails against its broken guard. |
| R1-04 | Suggestion | The page took Tab with Ctrl, Alt or Cmd as an indent, and on macOS moved one cluster on Cmd+Arrow. | Applied (`554de60`): a modified Tab is the browser's; Cmd+Left and Cmd+Right go to the ends of the visual line as Home and End do. |
| R1-05 | Suggestion | A typing group records one inverse step per key and merges them at its first playback. | Deferred to P4-11. |
| F-02 | (the lead's, from the campaign) | The composition property's twin did not follow selection changes. | Fixed in the test, see above; the second review judged it a gap in the model and not in the engine. |
| L18 | (the lead's injected bug) | Nothing counted the steps of a task toggle. | A test. |

**Time.** The thread started at 06:11. Design took 14 minutes to the first brief (baseline, the architectural review started at 06:17, a probe of a boxed state driven through the WebAssembly module), with the later briefs and the eleven decisions written while Astra implemented. Implementation took 86 minutes over six briefs (8 to 21 minutes each; the page half was the longest), each committed locally after the fast checks. The testing pass took 38 minutes, the full review 27, the fix for F-01 beside it 6, the fixes of round 1 12 and the second review 11. The fuzz campaign took 36 minutes twice: the first found F-02, the second ran on the final sources. On the clock the chunk took about four hours, from 06:11 to 10:10, for five items, against four hours and twenty minutes for the four items of the chunk before. Implementing first and testing once held for a chunk this size: one sweep, one full review and one delta review covered five items. What it cost beyond the ideal: one remediation caused by a sentence of the lead's own brief (rule 12 now says to read a brief against its decisions), and a second campaign because a property's model had not followed new state (rule 3). Reviewing a frozen copy while a fix ran in the checkout saved the wait the last two chunks paid (rule 2).

**Outstanding issues.** `PG-03`: the page's block menu, list buttons, link dialog and task checkbox, with the link reads across the bridge. The P2-07 checkbox stays open until a host opens a link. Registered content, hooks, transactions and mappings do not cross the proof bridge (AR1-08). The WebAssembly download doubled and is measured against a budget in P4-11, with the accepted copy of each touched block and the steps a typing group holds. No generator draws an opaque `level`, `indent` or `checked` on a kind that does not own it (P3-11). The sixth architectural review is due in the design stage of the next chunk, which closes Phase 2 with P2-11 and P2-12.

## P2-11 — Instance lifecycle and isolation

**Requirement.** "Support create, load, replace, controlled host updates (without moving caret or echoing saves), and dispose; instances never share state, history, or callbacks."

**Decisions.** ADR-082 (two layers: `EditorState` and `Editor`), ADR-083 (notifications are never stored functions; `Origin` and a revision now, a drained queue in P3-02), ADR-084 (host updates), ADR-085 (isolation by construction, shown by tests).

**Considered and rejected**: an instance type that hides `EditorState`, which the bridge could not box because a registry stores functions; callbacks as stored functions, which cannot capture, fail or use a service and cannot cross a bridge at all; an explicit `dispose` in Blood, where dropping the value is disposal and the compiler refuses a later use; a host update that keeps the undo history, whose entries could then be replayed on a document they were not made for, and one that rebases it, which needs `Step.map` (P6-08, P5-09); a selection moved to the host's edit, which is what "without moving caret" forbids; a whole-document update that diffs, when the host gave no diff and valid positions can simply be kept.

**Acceptance criteria.**

- L1. **Create.** `EditorState.blank()` and `Editor.new(registry)` give exactly one empty paragraph named by the ID source (`b-0`) with a collapsed caret at its start, no pending marks, no composition, an empty history and revision 0; its saved bytes are the literal one-paragraph document, and a typed key lands in it.
- L2. **Load.** `EditorState.load(bytes)` goes through `load` (ADR-038). A failure returns the `LoadError` unchanged and leaves the document, selection, pending marks, composition, history, ID source, revision and origin exactly as they were. A success behaves as `replace_document` and returns the source version.
- L3. **Replace.** `replace_document` resets the selection, pending marks, the composition, the history, the revision (0) and the origin (`None`), and keeps the ID prefix, the history limits and the policy.
- L4. **Origin and revision.** One function applies a transaction to a state and takes an `Origin`; `run`, `apply`, a committed composition, undo, redo and `apply_host` pass `Command`, `Transaction`, `Composition`, `Undo`, `Redo` and `Host`. A committed transaction that has steps adds one to the revision and sets `last_origin`; a refused call, a transaction without steps, a selection change and everything about an uncommitted composition change neither.
- L5. **`apply_host`** (ADR-084) is atomic and returns `Applied`. The selection is only mapped: a caret with `Before`; a range ordered on the old document, first end `After`, last end `Before`, collapsed to the first end if they cross, direction kept; no selection when an end's block is gone. A selection the transaction carries is validated and not used. Pending marks stay while the resulting caret's block takes marks and are cleared otherwise. A composition is mapped, a caret-shaped place with `Before`, and dropped when an end is gone. The update is not recorded and clears both history stacks; the limits stay. A transaction without steps changes nothing at all. No hook runs and the policy is not consulted.
- L6. **`update_document`** (ADR-084). An equal document changes nothing and returns `None`. A different one is swapped in and the old one returned; the selection stays when both ends are valid positions in the new document; a composition stays when both ends of its place are valid and in order; pending marks follow L5's rule; the history is cleared; the ID source is recomputed with its prefix; the revision goes up by one with origin `Host`.
- L7. **`Editor`** has private fields, no logic and no state of its own: each forwarder gives the result of the same call on a twin `EditorState` with the same registry. Nothing takes the registry out or puts another in. There is no `dispose`; dropping an instance changes no other.
- L8. **Isolation** (ADR-085). Two `Editor`s with different registries (one with a vetoing hook), ID prefixes, history limits and (after P2-12) policies are driven in an interleaved script of at least thirty calls that covers commands, selection, composition, undo, redo, both host updates, load and replace. After every call the other instance's saved bytes, selection, pending marks, composition, history depths, next block ID, limits, policy, revision and origin are unchanged, and at the end each equals a twin that ran its own calls alone. One is dropped half way and the other finishes the same.
- L9. **Properties**, none added: the transaction property also applies its transaction as a host update and checks the document, the selection against the biases, the empty history, pending marks, revision and origin; the history property keeps a bystander instance unchanged through every turn and has a host-update turn; the composition property makes some outside edits host updates. Every twin and model that compares whole states follows revision and origin. Counts over fixed seeds show each new branch is reached.
- L10. Every new public read and constructor is in `core/reads_tests.blood` and `proof/run.sh reads-check` passes; `docs/editing.md` has the section "Instances" and `docs/architecture.md` the layer; an equal `update_document` of 10,000 paragraphs is one comparison, and `apply_host` costs what `apply` costs plus dropping the history, with no second path through the applier.

**Implementation summary.** Committed as `db4acf4`, with tests of the testing pass in `40481b9`. `core/edit/lifecycle.blood` holds everything a session's life needs on `EditorState`: `blank()` (one empty paragraph with the caret in it, what deleting everything leaves), `load(bytes)` (atomic: a failure leaves every field as it was; a success returns the source version), `replace_document` (history, selection, pending marks, composition, revision and origin reset; the policy, the ID prefix and the history limits kept), `revision()` and `last_origin()` (`Origin` is `Command`, `Transaction`, `Composition`, `Undo`, `Redo` or `Host`; `is_local()` says whether this editor made the change), and the two host updates. `apply_host(transaction, registry)` goes through the one apply path with the origin `Host`: the selection is only mapped (a caret with the bias `Before`, so text a host inserts at the caret lands after it; a range ordered on the old document, its first end `After` and its last `Before`, collapsed when the ends cross, its direction kept), pending marks survive while the caret's block still takes marks, an open composition is mapped with its caret `Before`, nothing is recorded and both history stacks are cleared, and a transaction without steps changes nothing at all. `update_document(document)` takes the host's whole value: an equal document is nothing (`None`, after a cheap check of length and block count), otherwise the document is swapped, a selection and a composition whose positions are still valid are kept, the history is cleared, the ID source is recomputed and the revision advances with the origin `Host`. `apply_to_state` in `core/edit/state.blood` remains the only function that applies a transaction to a state; it now takes the origin. `core/editor/editor.blood` adds `Editor`, a state bound to its own registry for its whole life, with one-line forwarders and no logic of its own.

| Behaviour | Where it is tested |
| --- | --- |
| The blank state against the literal one-paragraph document, its index, its caret, the next ID and the first key | `core/edit/lifecycle_tests.blood` |
| `load` leaving every field on each kind of failure and resetting on success; what `replace_document` keeps and resets | `core/edit/lifecycle_tests.blood` |
| The revision and the origin after every entry point, and everything that must not move them (a refusal, no steps, a selection change, the composition calls) | `core/edit/lifecycle_tests.blood` |
| A host transaction against a caret and ranges in both directions at every edge, crossing ends, splits, joins, conversions and removals, a composition, pending marks, the history, an empty transaction | `core/edit/host_tests.blood` |
| A host value: equal, equal length but different, positions lost and kept, a composition out of order, mark eligibility, recomputed IDs | `core/edit/host_tests.blood` |
| `Editor` against a state and a registry used by hand, call by call, with whole states compared | `core/editor/editor_tests.blood` |
| Two instances with different registries, prefixes, limits, policies and a vetoing hook, interleaved, each compared with a twin that ran alone; one dropped while the other composes | `core/editor/isolation_tests.blood` |
| Host updates drawn at random among transactions, histories and compositions, with the revision and origin in every model | The properties in `core/edit/property_tests.blood`, `history_property_tests.blood` and `core/command/compose_property_tests.blood` |
| Create, replace, the whole-document update, the revision, two sessions, one freed while the other composes, a call on the freed handle | `bridge/instance_tests.blood`, `proof/fixture/editing.script` on every host |

**Checkbox.** Open. Every part of the text is verified on Blood on macOS. On WebAssembly the proof bridge verifies create, open from bytes, replace, the whole-document host update (the caret kept, an equal document reported unchanged, the origin `Host`), dispose (a freed handle refuses every call) and two sessions that share no state and no history. It does not carry a host transaction, a registry or the `Editor` wrapper, and **no callback of any kind crosses it yet**, so "instances never share … callbacks" cannot be shown there. The implementer and the reviewer both read it so. The box is ticked when the event queue of P3-02 is shown isolated between two sessions on WebAssembly and the real bridge (AR1-08) carries host transactions.

**Outstanding issues.** `EditorState.blank()` builds its paragraph with the model's private pieces (`empty_paragraph`, `splice_blocks`, the cached length); the review suggested an infallible constructor in `core/model/` instead (R1-01, deferred to the design stage of P3-01, which touches the same file). Every host update clears the undo history. `replace_document` returns the revision to 0, so a change ID (P3-02) cannot be the revision alone. A WebAssembly trap poisons the whole module instance and with it every session in it (ADR-022): shared fate, not shared state.

## P2-12 — Decoupled feature policies

**Requirement.** "Separate UI visibility, edit permissions, rendering, and data preservation; hiding a button never strips formatting, and disabling a feature blocks shortcuts and paste."

**Decisions.** ADR-086 (four axes, one of them enforced), ADR-087 (read-only is not a feature; paste enters through one command that downgrades by policy).

**Considered and rejected**: a check on the steps of a transaction, which would also bind undo, a host's own transactions and the continuation of existing content; a policy that removes or hides content it does not permit, against the core's invariant; a hook, which is a function and cannot cross a bridge; a dry run per toolbar button (`is_available` copies every block the command would touch); read-only as "everything disabled", which would still let `apply` and a host update through (P3-07 checks at the apply path instead).

**Acceptance criteria.**

- F1. **`Policy` is a value.** The default permits and shows every feature (the five marks, `Link`, `Heading`, `Quote`, `CodeBlock`, `Divider`, `BulletList`, `NumberedList`, `TaskList`, and any `Extension(name)`). `disable`, `enable`, `hide` and `show` each change exactly one answer of one set, are idempotent, and two call orders give equal policies. Names are kept without a hashed structure (ADR-021).
- F2. **`Command.feature`** is the static table of ADR-086: `toggle_mark(m)` names `Mark(m)`; `set_link` and `insert_link` name `Link`; `set_block_type` names the target type's feature and a paragraph names none; `insert_divider` names `Divider`; `toggle_task` names `TaskList`; `set_mark`, `insert_node` and `insert_block` name `Extension(name)`; every other command names none.
- F3. **Refusal.** A command that names a disabled feature is refused with `CommandError.Disabled(feature)` by `prepare`, `is_available` and `run` alike, from one check, after `Composing` and before `NoSelection` and every other reason; the state is untouched and no hook is asked. `toggle_mark` of a disabled mark is refused on plain text, on text that has the mark, over a mixed range and at a caret.
- F4. **Continuation, removal and preservation.** For each core feature, a document that already holds it loads, reads the same through every read, and saves byte for byte under a policy that disables it. Typing inside it, pending marks left by a deletion or Enter, a replaced word, Enter and Backspace by block type, `indent`, `outdent` and joins behave exactly as without the policy. `clear_formatting`, `remove_link`, `clear_mark` and `set_block_type(Paragraph)` work.
- F5. **Hidden changes nothing.** With a feature hidden, every command result, read and saved byte equals those under no policy; only `shows` differs. Hidden and disabled together behave as disabled.
- F6. **Not checked, not changed.** `EditorState.apply`, `apply_host`, `update_document`, `replace_document`, `load`, undo, redo and a committed composition are not checked against the policy: undo of an edit made before a feature was disabled restores it and redo re-applies it. `set_policy` changes nothing but the policy, including pending marks that hold a mark now disabled and an open typing group. `replace_document`, `load` and `update_document` keep the policy; `blank` and `new` start with the default.
- F7. **Extension names.** Disabling `Extension(name)` refuses `set_mark`, `insert_node` and `insert_block` for that name and no other; `clear_mark` is never refused; an unregistered disabled name is `Disabled`, not the registry's refusal.
- F8. **Every feature disabled** still leaves typing, deleting, Enter, Backspace, breaks, undo, redo, selection, movement and every read working on a document that holds all of them (the ground P3-07 builds on; read-only itself is not built).
- F9. **Properties**, none added: the command property and the history property draw a policy; a command that names a disabled feature is `Disabled` with the state unchanged, and everything else they assert today holds unchanged. Every new public read is in `core/reads_tests.blood`; `docs/editing.md` has the section "Feature policies"; status 408 is in the bridge's table.

**Implementation summary.** Committed as `a72889d`, with tests of the testing pass in `40481b9`. A `Policy` holds two independent sets of features, `disabled` and `hidden`; a `Feature` is one of the five core marks, `Link`, `Heading`, `Quote`, `CodeBlock`, `Divider`, `BulletList`, `NumberedList`, `TaskList`, or `Extension(name)`. The four things the requirement separates: **preservation** has no switch (loading, saving and every read ignore the policy); **rendering** is the host's; **edit permission** is the disabled set, enforced in exactly one place, `build_command`, after `Composing` and before `NoSelection`: a command is refused with `CommandError.Disabled(feature)` if and only if the feature it names (`Command.feature`) is disabled; **visibility** is the hidden set, stored and reported and never consulted by the engine. A command names a feature only when it explicitly asks for one: `toggle_mark` (in both directions), `set_link` and `insert_link`, `set_block_type` to anything but a paragraph, `insert_divider`, `toggle_task`, and the three commands for registered content. Typing inside bold text, Enter in a list, `indent`, deleting, `clear_formatting`, `remove_link`, undo, redo, a committed composition, `apply` and host updates name none, so a policy never changes the shape of what is already there and never strips anything. The policy belongs to the state and survives `load`, `replace_document` and a host update. Across the bridge a refusal is `COMMAND_DISABLED` (408).

| Behaviour | Where it is tested |
| --- | --- |
| The two sets: every feature both ways, independence, idempotence, sorted extension names, equality of policies built in different orders | `core/command/policy_tests.blood`, `core/edit/policy_tests.blood` |
| `Command.feature` row by row: every command, every target type, removal and continuation naming none | `core/command/policy_tests.blood` |
| The place of the check: after `Composing`, before `NoSelection`, before applicability and hooks | `core/command/policy_tests.blood` |
| For every feature, disabled and hidden independently: a document that holds it loads, reads, edits around it and saves byte for byte; every command that would add it is refused from `run`, `prepare` and `is_available`; typing inside it, deleting it and undo behave as the rule says | `core/command/policy_matrix_tests.blood` |
| Everything disabled: text, selection, breaks, movement, history and reads still work | `core/command/policy_matrix_tests.blood` |
| `set_policy` during a composition and an open typing group; the policy across load, replace, host updates and playback | `core/edit/policy_tests.blood` |
| Random commands and histories under random policies, with every drawn feature replayed on a disabled twin | The properties in `core/command/property_tests.blood` and `core/edit/history_property_tests.blood` |
| Each bit of the two masks in both directions, an unassigned bit, 408 from `state_run` and 0 from `state_available` | `bridge/instance_tests.blood`, `bridge/status_tests.blood`, `proof/fixture/editing.script` |
| A disabled control and its refused shortcut, a hidden control whose shortcut still works and whose content is still drawn and saved | `playground/browser-check.mjs` |

**Checkbox.** Open, for two parts of the text that need layers that do not exist yet: "blocks … paste" needs rich paste (P3-10, which enters through one fragment command that downgrades by policy, ADR-087), and "hiding a button" is verified on WebAssembly by the page and waits for the default UI of a Blood host (P4-06). Everything else in the text is verified on both targets.

**Outstanding issues.** Read-only is P3-07: a second field of `Policy` checked at the apply path, which also makes `update_document` refusable. Extension names in a policy do not cross the proof bridge (the masks carry the thirteen core features).

## FMT-01 — The format is named `bloodyrichtext`

**Requirement.** Not a line in `requirements.md`. The owner, on 2027-01-01, looking at a saved document on the playground while the chunk was open: "the format say bloodrich and not bloodrichtext, lets keep it consistent."

**Decision.** ADR-091. The name had been left behind when the project was renamed on 2026-12-31.

**Considered and rejected**: accepting the old name as an alias, which would be a second spelling for ever for documents that do not exist (version 1 is unreleased, ADR-072); a version bump and a migration, for the same reason; a hyphenated name, which the packages do not carry.

**Acceptance criteria.**

- N1. Every document the core writes starts `{"format":"bloodyrichtext","version":1`, and the name is one private constant that the encoder, the decoder and the size bound share.
- N2. `"bloodyrich"` is refused as any other unknown format is (`WrongFormat` at the value's offset): no alias and no migration, because version 1 is unreleased (ADR-072) and `FORMAT_VERSION` stays 1.
- N3. Every fixture, expected output, editing script, sample, benchmark document and document in the repository's documents carries the new name; every byte offset, length and size that a test or a document states after the name is recomputed by hand or by the hosts, not by loosening the assertion; no test is deleted or weakened.
- N4. The name `bloodyrich` appears nowhere in the repository except in the package names (`bloodyrichtext…`), the repository's own name, ADR-091, this tracker, the history entries written before the change, and the two places that use it deliberately as a wrong name (the refusal row in `core/codec/decode_tests.blood` and the wrong-name pool of the generator in `core/codec/robustness_tests.blood`).

**Implementation summary.** Committed as `3a42357`. One private constant, `FORMAT_NAME` in `core/codec/load.blood`, feeds the decoder's comparison, the encoder's field and the size bound, which was a literal whose length had to agree with the encoder's and is now computed from the constant. `"bloodyrich"` is refused as `WrongFormat` at the value's offset. 45 files changed, none in behaviour: every fixture, expected output, editing script, sample, benchmark document and document carries the new name, and every byte offset, length and size stated after the name moved by four where the `format` member precedes it (an empty document is 51 bytes, was 47; the version errors on the page are at byte 45, were at 41) and did not move where it follows. `FORMAT_VERSION` stays 1.

**Testing and review.** With the chunk, below. The review read the whole commit for an assertion loosened instead of recomputed and found none.

## The sixth architectural review, P2-11, P2-12, PG-03, PG-04 and FMT-01 — the chunk, tested once

The fifth chunk worked under rule 13 of the tracker, and the one that closes Phase 2: the engine's last two items, the controls the page lacked, and two requests the owner made while it was open. PG-03's and PG-04's entries are in the [playground history](playground.md). The sixth architectural review ran in the design stage; its outcome is in the tracker's table of reviews.

**What the design stage decided.** An instance is two layers (ADR-082): `EditorState` keeps everything that can be boxed and every lifecycle operation, and `Editor` binds a state to its registry with no logic, so that the bridge, which cannot box a registry, drives the same code a Blood application does. Notifications are never stored functions (ADR-083). A host update is either a transaction or a whole document, maps the selection and clears the history (ADR-084). A policy has four axes of which the core enforces one, at one place (ADR-086). The proof bridge grows once more, to ABI 4, and is then frozen until the real bridge (ADR-088). The reviewer corrected six points of the lead's draft before anything was built, all accepted: a range is ordered on the old document before a host transaction is applied; pending marks survive a host update only while the caret's block takes marks; a composition's caret maps `Before` and `update_document` checks its order; `toggle_task` names `TaskList`; the link read is two calls, so that no byte of an unchecked destination reaches a host; a task's checkbox is drawn outside the text element the selection code walks.

**Two requests from the owner while the chunk was open.** After the second item, the owner asked for the playground to be laid out like the Lexical playground, for engineers, in the look of blood-lang.org (PG-04, ADR-090), and then for the format's name to follow the project's (FMT-01, ADR-091). Each became its own item with a decision, criteria and a brief, and both landed before the single testing pass, so that the campaign and the review covered them: PG-04 in the same brief as the page half of PG-03, so that every control was placed once, and FMT-01 after the page, because both touch the samples.

**Acceptance criteria.**

- C1. `blood test` and `blood test --release` pass from the root; `blood check` and `blood lint` report nothing; `proof/run.sh` passes for `desktop`, `node`, `chrome`, `header-check`, `reads-check`, `native` and `native-asan`; the playground builds and both of its checks pass.
- C2. Every tape-driven property passes a 300-second campaign on the final Blood sources, recorded with their hash.
- C3. The implementer's injected-bug sweep covers every condition, early return, guard and fallback in the non-test code the chunk changed (Blood, JavaScript, C); each survivor has a test or a stated equivalence.
- C4. Nothing in the model, the codec, the working copy or the applier gains a second path; a key typed costs what it cost before within noise (`compare/run.sh engine`), and `docs/comparison.md` is regenerated and says which build its sizes are from, with the size the live page serves.
- C5. The checkboxes: P2-11 is ticked only if L1 to L8 hold on Blood on macOS and through the bridge on WebAssembly; P2-12 and P2-07 stay open with the reason stated.
- C6. The playground is built, checked, looked at in light, dark and at 360 px, pushed and confirmed live.

C5 as written asked for L1 to L8 through the bridge, which the proof bridge does not carry in full (no host transaction, no `Editor`); read literally it leaves P2-11's box open, and the implementer and the reviewer both read the requirement's own text the same way (see the checkbox of P2-11). N4 was reworded after the testing pass to allow the two tests that use the old name deliberately as a wrong one.

**Testing and verification.** On the approved tree, by the hash of its inputs (Blood sources `e889ed1a…`, proof inputs `3a8c618e…`, playground `9982be17…`), every command with exit code 0. By Astra in the checkout after its last change: `BLOOD_NO_VERDICT_CACHE=1 blood test` (487 of 487, 19 of them tape-driven properties), `blood test --release` (487 of 487), `blood check`, `blood lint` (0 findings), `blood test --fuzz 30s` (19 properties, 5,450 cases), `proof/run.sh` for `desktop`, `node`, `chrome`, `header-check`, `reads-check`, `native` and `native-asan`, `playground/build.sh`, `node playground/check.mjs` (1,781 checks; 1,292 before the chunk), `node playground/browser-check.mjs` (2,154 checks; 1,460 before), `git diff --check`. The reviewer repeated all of them but the release suite in a scratch copy of the same hashes (two timing tests named "select all scale" went over their bound beside the campaign and passed alone).

By Fable on the same Blood sources: the fuzz campaign, 19 properties for 300 seconds each as three jobs at the same time, 35,932 cases, none failing, in 35 minutes from 12:49 to 13:25 (the cases per property are in the table below). Fable looked at the built page in headless Chrome in dark and light at 1,280 px and at 360 px, with the new sample, each inspector tab and the link dialog, and after the push at the live page, which shows `proof ABI 4`, the served module's size and a document that starts `"format": "bloodyrichtext"`.

Not run under ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`. Docker, the simulator and the emulator were not started.

| Property | Cases in 300 seconds |
| --- | ---: |
| a migration chain yields what its steps describe or changes nothing | 3,848 |
| arbitrary bytes and mutated documents decode safely | 4,049 |
| bridge operations match the core after each step | 2,020 |
| cluster and host reads agree with a forward walk and scalar counts | 4,315 |
| constructed extension values round trip with fixed canonical bytes | 1,399 |
| edit sequences match IDs, text, marks and canonical JSON after each step | 416 |
| escape spellings preserve every key and string in a tree | 1,607 |
| member order and whitespace preserve trees and locate forbidden values | 932 |
| random commands match a scalar model for availability selection marks and undo | 1,512 |
| random composition keeps bytes in step with outside edits and one command per commit | 110 |
| random history replays each retained snapshot across branches grouping and limits | 240 |
| random navigation agrees with model stops and preserves every document and anchor | 269 |
| random transactions agree with sequential edits check inverse redo and all mapped positions | 540 |
| registry random registrations and validation agree with a JSON oracle | 444 |
| replacement agrees with decode on generated, mutated and arbitrary bytes | 1,952 |
| schema errors are reported exactly and only for well-formed JSON | 9,511 |
| small limits accept exactly the edits whose canonical bytes fit | 665 |
| small load limits count input bytes and canonical encoding never grows | 1,721 |
| unrecognized content survives edits and refusals byte for byte | 382 |

Injected bugs, each in a scratch copy, one at a time, with `blood check` first so that a refusal by the compiler could not pass for a catch. Astra swept every condition, early return, guard, fallback and table row the chunk changed outside the page, Blood, C and the proof hosts' JavaScript alike: 990, of which 932 were caught and 58 change nothing on any input the code supports (each with its reason in the handoff); and the page on its own: 120, all caught after the State and Policy read-back checks were strengthened, and 6 more with the page fix of the testing pass, all caught. Neon in round 1: 92, 91 caught and one refused by the compiler. Fable in the core and the bridge: 54, of which 52 were caught by a test that names the behaviour, one was refused by the compiler and one changes nothing: in `apply_to_state` the guard `!transaction.is_empty()` in front of the read of the selection's range can go, because an empty host transaction returns before the range is used.

Measured in release mode on the development Mac on the final tree, medians; the whole tables are in `docs/comparison.md`. A typed key through `Editor.run` costs what it costs through `EditorState.run` (0.96 against 1.00 µs in the note, 1.21 against 1.25 in the article: the forwarder is free), and the same under a policy that disables every feature; a refused toggle 14 ns; a host insertion 1.1 µs with an empty history and 4.2 µs with 100 entries to drop; a host value equal to the report 56 µs and one that differs in its last paragraph 23 µs (348 µs and 823 µs over 10,000 paragraphs: the equal case compares everything, the changed one drops the old document after the call); loading the report 0.43 ms; a blank session 0.2 µs. Nothing a key or a toolbar does got slower: a key in a paragraph of 100,000 characters 5.3 µs (5.3 before), with a pending mark 15.7 (16.0), at a link's edge 19.0 (20.1), the reads a toolbar makes on a selection change, now with the thirteen permission reads, 68 to 116 µs (74 to 119). The testing pass reported one row 40% slower, Enter in the middle of a list of 10,000 items; the lead reran it three times on each tree, alternating, and it is 112 µs before and 110 to 112 µs now with identical allocations, so the first value was noise of that run; the three list sizes were measured again after the campaign and the table carries those values with the story beside them. Four of the Mac's eight cores were busy with other programs all day (four orphaned terminal shells, not this thread's), which is where such noise comes from. The WebAssembly module is 650,250 bytes on the Mac (163,890 with Brotli), 30,229 more than with ABI 3, and the whole page 745,077 bytes (690,779 before). The module the live page serves is the workflow's Linux build: 665,056 bytes (222,595 with gzip as GitHub Pages sends it), 2.3% more than the Mac's, measured from the live page after the code commits were pushed and before this entry was committed; every other file served is byte for byte the local build.

**Review outcome.** One round. A fresh Neon read the requirements, the decisions and the code of a frozen copy before any report, ran the suite, the seven proofs and the playground checks, measured a key with each inspector tab selected, recomputed the contrast pairs from computed styles, injected 92 bugs and returned `APPROVED`: every criterion met, ten dimensions at 10 and three at 9 (idiomatic Blood, maintainability, regression risk), no finding above `Suggestion`. It judged each of the nine design points it was asked about sound, agreed that Phase 2 can close with nothing for Phase 3 to undo, and that the three open checkboxes are open for honest reasons.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| R1-01 | Suggestion | `EditorState.blank()` builds its paragraph with the model's private pieces instead of a constructor the model owns. | Deferred to the design stage of P3-01, which adds the snapshot read beside it; changing it now would restart the campaign for no change in behaviour. The result is pinned by a test against the decoded literal. |
| R1-02 | Suggestion | The Calls log keeps its running number after Replace and a sample. | Declined: the number counts the page's calls since it loaded, the same after Clear, and two entries of one visit never share a number. |
| R1-03 | Suggestion | The page brief gave two toolbar orders (the implementer followed the layout's); ADR-090 said the inspector adds no bridge call while the page now reads `state_composing`. | Applied: ADR-090 says what it meant, no new export. |
| (the testing pass) | — | After a host update dropped the core's composition, the page kept its own flag and suppressed input. | Fixed in the testing pass (`ab0355d`): the page reads the session. A browser check, seen to fail first. |

**Time.** The thread started at 10:05. Design took 17 minutes to the first brief (baseline, the architectural review, a probe of an `Editor` with private fields used from a second package, a policy inside a boxed state, and the cost of document equality), with the later briefs written while Astra implemented. P2-11 took 8 minutes and P2-12 8. The bridge half took an hour on the clock and about 12 minutes of work: **the Mac slept for 48 minutes on battery**, which nothing noticed until the owner's next message. The page with its new layout took 18 minutes, the rename 6, the testing pass 41, the full review 16 beside the campaign's 35. From 10:05 to 13:45, with one review round and one campaign: about three hours and forty minutes, of which 48 minutes asleep. Implementing first and testing once held: nothing the testing pass or the review found sent an item back.

**Outstanding issues.** The three open checkboxes (P2-11, P2-12, P2-07) and their items. R1-01. Registered content, hooks, host transactions and mappings do not cross the proof bridge, which is frozen at ABI 4 until AR1-08. The WebAssembly download grew by 5% and is measured against a budget in P4-11, with the accepted copy of each touched block.
