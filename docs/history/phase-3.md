# Phase 3 history

Completed work items of Phase 3, in the order they were done: what each had to satisfy, what was built, how it was verified and how review went. The current state of the work is in the [progress tracker](../../IMPLEMENTATION_PROGRESS.md); decisions cited as ADR-001 onward are in the [decision log](../decisions.md). Phase 2 is in [phase-2.md](phase-2.md); the playground's items are in [playground.md](playground.md).

The items are worked in chunks under rule 13 of the tracker: designed together, implemented one after another with only the fast checks between them, and verified once. Each chunk's verification, review and timing are recorded once, in a section after its items: P3-02, P3-01, P3-03 and P3-04 with proof ABI 5 and PG-05 first.

## P3-02 — Committed change events

**Requirement.** "Committed change events — Emit one event per committed transaction with document ID, origin, base revision, and change ID; selection-only changes and programmatic loads never trigger save loops."

**Decisions.** ADR-092 (a change ID is an epoch and a revision), ADR-093 (the document ID is the host's opaque string), ADR-094 (a bounded queue the host drains, made in one place).

**Considered and rejected**: a callback per change, which Blood cannot store with a capture, cannot let fail and cannot carry across a bridge (ADR-083); the revision alone as a change ID, which `replace_document` and `load` return to 0; a nonce from the host or a random source in the core, where a counter of the documents one instance has held is enough inside an instance and nothing in the core can promise more across devices; an event that holds the transaction and its mapping, which collaboration will want and a save does not, at a cost in memory the probe measured for every key; suppressing a host's own changes, when a host that mirrors a document elsewhere wants them and the origin lets every other host skip them; an unbounded queue, or one that drops its oldest entry silently; folding the two oldest entries at the bound, which would move an event the host may be about to read; a document ID copied into every event, which would make each event an allocation.

**Acceptance criteria.**

- E1. `ChangeId`, `ChangeEvent`, `DocumentId`, `InvalidDocumentId`, the two constants and the seven functions exist with the names above; `DocumentId` has no `Show`.
- E2. Every entry point of "one event" emits exactly one event with the stated origin, the base revision, the change ID and `count == 1`; every entry point of "none" emits none. One table, one row per entry point, through public calls.
- E3. A composition emits nothing from begin to just before its commit, whatever is updated or cancelled, and exactly one `Composition` event when a commit changes the document (this is what P2-05's checkbox waits for).
- E4. `replace_document` and a successful `load` advance the epoch, empty the queue, clear the document ID and return the revision to 0; a failed `load` (malformed JSON, a schema error, a newer version) changes none of them.
- E5. The bound is 64 at its real value through public calls: the 64th undrained change is an entry of its own, the 65th folds, and after 10,000 undrained changes the queue holds 64 entries whose counts sum to 10,000 and whose invariants hold; the fold's origin follows the rule for every pair of a local origin and `Host`.
- E6. `take_change` returns the entries oldest first and then `None`; neither it nor `queued_changes`, `change_id`, `document_id` allocates.
- E7. `DocumentId` accepts 1 and 256 bytes and refuses 0 and 257; multi-byte text is measured in bytes; `set_document_id` changes nothing else (compare the whole state before and after, except the ID).
- E8. Two instances never see each other's events, epoch or document ID (the isolation script, and `same_state`).
- E9. Every property that compares a state with a twin or a model follows the queue, the epoch and the ID; `assert_state_valid` checks the queue's invariants after every step of every property that calls it.
- E10. `blank()` builds its document through one model function and equals the decoded literal.
- E11. `BLOOD_NO_VERDICT_CACHE=1 blood test`, `blood check`, `blood lint` (zero findings, advices included) and `proof/run.sh reads-check` pass.

**Implementation summary.** Committed as `2dd86f5`. `core/edit/change.blood` holds `ChangeId { epoch, revision }`, `ChangeEvent { id, base_revision, origin, count }` with `is_local()`, `DocumentId` (1 to 256 bytes of the host's text, `Eq` and `Ord`, no `Show`), the two constants and the five reads and writes on `EditorState` (`change_id`, `document_id`, `set_document_id`, `queued_changes`, `take_change`); `Editor` forwards the two that change the state. The state gained three private fields: the epoch, the optional document ID and a `std.VecDeque<ChangeEvent>`. **`note_change` in `core/edit/lifecycle.blood` is the one place an event is made**, where the revision advances: called by the one apply path when a transaction has steps and by `update_document` when the value differs. At 64 waiting entries the newest one absorbs the next change: the ID becomes the new one, the count goes up (saturating), the base revision is kept, and the origin becomes the new origin when that is local and stays otherwise, so that a host's change can never hide a local edit that still waits to be saved. `replace_document` and a successful `load` advance the epoch, return the revision to 0, clear the document ID and empty the queue; a failed `load` changes none of them. `EditorState.blank()` now builds its document through one private model function, `blank_document` (the suggestion R1-01 of the last review). Every property that compares whole states follows the queue, the epoch and the ID, and `assert_state_valid` checks the queue's invariants after every step.

| Behaviour | Where it is tested |
| --- | --- |
| One event per entry point with its origin, base revision, ID and count; none for a selection change, a refusal, an empty transaction, a policy change | `core/edit/change_tests.blood`, `core/edit/lifecycle_tests.blood` |
| A composition: nothing from begin to just before the commit, whatever is updated or cancelled; exactly one at a commit that changes the document | `core/edit/change_tests.blood`; step 31 of `proof/fixture/editing.script` on every host |
| The bound at its real value: 63, 64, 65 and 10,000 waiting changes, a partial drain and more changes, every pair of origins in a fold, a saturated count, a wrapped revision | `core/edit/change_tests.blood` |
| Replacement and load: the epoch, the queue, the ID and the revision; every kind of failed load | `core/edit/lifecycle_tests.blood`, `core/edit/change_tests.blood` |
| `DocumentId` at 0, 1, 256 and 257 bytes with multi-byte text; `set_document_id` changing nothing else | `core/edit/change_tests.blood` |
| No allocation in the reads and in `take_change` | `core/edit/change_tests.blood`, `core/reads_tests.blood` |
| Two instances never seeing each other's events, epoch or ID | `core/editor/isolation_tests.blood`; step 40 of the script |
| The queue, the epoch and the ID in every twin and model | The properties in `core/edit/`, `core/command/` and `bridge/sequence_tests.blood` |

**Checkbox.** Ticked: both review rounds judged every part of the text verified on Blood on macOS and on WebAssembly. Read with ADR-093 and ADR-094: the document ID is read when an event is taken and is not copied into it, and after 64 undrained changes further commits share one counted entry. **P2-05 (provisional composition state) is ticked with it**: a composition raises no event until its commit, on both targets (step 31 of the script on every host, and the page).

**Outstanding issues.** A change ID is unique within one instance and not across devices or restarts; the host's own revision token, which P3-05 and P3-06 need, does not exist yet. An event belongs to the `document_id()` current when it is taken, so a host that renames drains first. After 64 undrained changes several commits share one counted entry. The event holds numbers only: a change log or collaboration (Phase 6) needs the transaction and its mapping through another channel.

## P3-01 — Lossless persistence contract

**Requirement.** "Lossless persistence contract — Expose a versioned document snapshot for lossless storage and reload; the host application owns database persistence, authorization, and synchronization."

**Decisions.** ADR-095 (a snapshot is a value read from the state; the contract is one document).

**Considered and rejected**: two or three separate reads, which a host could take at different moments around an edit; anything of the session in the snapshot (selection, history, policy, pending marks, the queue), which is not the document and must not travel between devices; a `Show` on the snapshot, which would print document text (ADR-020); a forwarder on `Editor`, which would be a second way to the same read; a revision or an ID inside the saved bytes, which the format does not have and a second device could not honour; a snapshot that includes provisional composition text, which would save what the user has not committed (P2-05).

**Acceptance criteria.**

- S1. `Snapshot` and `EditorState.snapshot` exist as above; `Snapshot` has `Eq` and no `Show`; `Editor` has no forwarder for it.
- S2. For each fixture document the repository holds (`proof/fixture/input.json`, `editing.json`, `clusters.json`, read as the core's tests already read fixtures, or as literals if the core's tests cannot read files) and for generated documents with unknown content: snapshot, `load` the bytes, snapshot the loaded document: the bytes are equal byte for byte and the documents are equal.
- S3. A snapshot taken between `begin_composition` and the commit equals the one taken before `begin_composition`; the one after the commit has the committed text and the next revision.
- S4. A snapshot holds nothing of the session: the table of "Behaviour" (selection, pending marks, history, policy, prefix, composition, queue each varied alone).
- S5. `snapshot()` changes nothing: the whole state compares equal before and after (`same_state`), and it is in the reads inventory.
- S6. `format_version == FORMAT_VERSION` and equals the version `load` reports for the bytes; `change == change_id()`; `document_id` equals what was set, and is `None` after a load or a replacement.
- S7. The allocation bound: with the state built outside, a snapshot allocates exactly what `encode` allocates for the same document when the ID is absent or at most 23 bytes, and exactly one more for a longer ID, pinned by `@budget(max_heap_allocs: …)` with literal counts for one literal document.
- S8. `docs/persistence.md` states the six points and is linked.
- S9. `BLOOD_NO_VERDICT_CACHE=1 blood test`, `blood check`, `blood lint` (zero findings, advices included) and `proof/run.sh reads-check` pass.

**Implementation summary.** Committed as `e2a3c24`. `core/edit/snapshot.blood` is twenty lines: `Snapshot { bytes, format_version, change, document_id }` with `Eq` and no `Show`, and `EditorState.snapshot()`, a read that cannot fail, changes nothing and returns the committed document even while a composition is open. Its cost is the cost of `encode` (107.8 µs against 108.0 µs for the report; two allocations, three when the document ID is longer than 23 bytes). `docs/persistence.md` is the contract: what the host owns and what the library guarantees, what a snapshot holds and what stays out of the bytes, how to save and reload, and what a change ID is and is not good for. The unknown-content property takes a snapshot, reloads it and compares bytes and documents on every turn.

| Behaviour | Where it is tested |
| --- | --- |
| Snapshot, load, snapshot again byte for byte for the three proof fixtures, the empty document and a document at the size limit | `core/edit/snapshot_tests.blood` |
| The same for generated documents with unknown content, on every turn | `core/codec/preservation_tests.blood` (the property) |
| The committed bytes through a composition and across a wrapped revision | `core/edit/snapshot_tests.blood` |
| Nothing of the session in the bytes, each piece varied alone; the state unchanged by the read | `core/edit/snapshot_tests.blood`, `core/reads_tests.blood` |
| The version against what `load` reports, the change ID, the owned document ID and its clearing | `core/edit/snapshot_tests.blood` |
| The exact number of allocations | `core/edit/snapshot_tests.blood` |
| Save and reload across the bridge with the change ID and the document ID read beside the bytes | `proof/fixture/editing.script` on every host |

**Checkbox.** Ticked: both review rounds judged every part of the text verified on Blood on macOS and on WebAssembly. On WebAssembly the snapshot is three reads of one session in one turn.

**Outstanding issues.** On WebAssembly a snapshot is three reads of one session (`state_save`, `state_change`, `state_document_id`), which are consistent because nothing can change the session between the calls of one JavaScript turn; the real bridge (AR1-08) decides whether it becomes one call. The migration chain is still empty (AR2-01).

## P3-03 — Save lifecycle states, and P3-04 — Failure and suspension safety

**Requirements.** "Save lifecycle states — Track host save states (`edited`, `pending`, `local draft`, `confirmed`, `failed`, `conflicted`) for explicit or debounced saves; stale confirmations never clear newer edits." and "Failure and suspension safety — Retain unsaved edits on error, timeout, backgrounding, or close; expose retry, save-as-copy, close-warning hooks, and a synchronous snapshot hook for best-effort host saves."

**Decisions.** ADR-096 (a controller beside the editor, its status derived), ADR-097 (its rules), ADR-098 (time comes from the host).

**Considered and rejected**: save state inside `EditorState`, which would put a host's failures into the value every transaction goes through (the sixth and seventh reviews); a stored status with transitions written out per pair, where six facts and one precedence cannot disagree with each other; a `local` flag on the controller and a carried draft or attempt in flight through a host's change, which would have confirmed a concurrent remote edit as saved (the seventh review); a failure that stands until the next attempt, which would stop a debounced autosave for good after one network fault; an implicit restart when an event of another epoch arrives, which a buffered old event would turn into a step backwards; a clock or a `tick` in the core (`caps: []`); callbacks for retry, copy and the close warning, which are calls and reads instead; **a documented order for the host ("drain before you report")**, which the first implementation had and the property exposed: see below.

**Acceptance criteria.**

P3-03:
- T1. The surface above exists; `SaveAttempt`'s fields are private; `SaveController` has `Eq` and is not `Copy`; nothing in `core/model/`, `codec/`, `registry/`, `text/`, `edit/`, `command/` or `editor/` names anything of `core/save/`.
- T2. The status is derived with the stated precedence: one table drives a controller into each status and each of its variants (`Pending` with and without later changes; `Failed` for each reason, with and without a current draft; `Conflicted` with and without a draft; `Confirmed`; `LocalDraft`; `Edited` from each way of getting there) and applies **every input** to each, asserting every read (`status`, `failure`, `in_flight`, `current`, `confirmed`, `draft`, `due_at`) against literals.
- T3. Stale reports: `finish` acts only on the attempt in flight; a confirmation confirms the state the attempt was started for, so a local change during the flight leaves `Edited`; a late report after a failure, a retry, a restart or a copy returns false and the controller compares equal to what it was.
- T4. A host's change is never an unsaved edit: `confirmed` is carried when and only when it named the state before **and the change was made after the confirmation was reported** (`finish` and `saved_as_copy` take the editor's change ID; a host's change still queued at that moment does not carry it, whichever order the host reports in); the draft and the attempt in flight are not carried.
- T5. `record` refuses another epoch, a skipped revision and a replayed event, returning false with the controller unchanged; a folded event is recorded by its `is_local()`.
- T6. `begin` refuses in the order `Pending`, `Conflicted`, `NotCurrent`, `NothingToSave` (each pair of simultaneous reasons shows the order) and changes nothing when it refuses.
- T7. Timing: no timing by default; `due_at` and `due` for the quiet deadline, the maximum, both, after a confirmation that did not cover later edits (the maximum counts from the first uncovered edit), after a failure cleared by an edit, at saturation, and with `now` going backwards; never due in `Pending`, `Failed`, `Conflicted`, `Confirmed`.
- T8. `draft_stored` only for the current state; `LocalDraft`; the next local change gives `Edited`; `Failed` outranks it and `draft()` still says it.
- T9. `new`, `unsaved`, `restart`, `restart_unsaved` as stated; the attempt counter and the timing survive a restart.
- T10. One tape-driven property (below) passes and reaches every branch it names.
- T11. No controller function allocates (`@budget(max_heap_allocs: 0)`).
- T12. `BLOOD_NO_VERDICT_CACHE=1 blood test`, `blood check`, `blood lint` (zero findings, advices included) and `proof/run.sh reads-check` pass; every read and constructor is in `core/reads_tests.blood`.

P3-04:
- F1. No outcome loses an edit: with a real `EditorState`, after each of `Failed(Error)`, `Failed(Timeout)`, `Failed(Interrupted)` and `Conflicted` the state compares equal to what it was (`same_state`), its snapshot has the same bytes, and `close_warning(state.change_id())` is not `None`.
- F2. Retry: `begin` from `Failed` gives a new attempt with a higher number for the current state, including changes made since the failure; its confirmation gives `Confirmed`.
- F3. `saved_as_copy`: the current state, an older state, another epoch, a revision above the current one; it clears the attempt in flight (whose late report is then stale), the trouble and the draft; it is the way out of `Conflicted` and of `Failed` without a retry.
- F4. `close_warning`: the three answers, in every status, and `Unsaved` for a change the host has not drained.
- F5. The synchronous snapshot is a read in every status and during a composition (the committed bytes), and a controller call never changes what it returns.
- F6. One scenario test plays a host through a save killed in flight: edits, `begin`, snapshot, `Interrupted`, a draft stored, `close_warning` is `DraftOnly`; a second state loads the draft's bytes and equals the first's document; its controller starts with `unsaved` and a save of it confirms.
- F7. `docs/persistence.md` has the section "When saving fails or the application stops".

**Implementation summary.** Committed as `71147dd` (two briefs; tests of the testing pass in `0391fca` and `0b23a2f`). `core/save/controller.blood` is one file of about 200 lines that names `ChangeEvent` and `ChangeId` and nothing else of the engine; nothing below it names it. `SaveController` keeps facts (the current state, the newest state known saved, the newest known stored locally, the attempt in flight, the trouble of the last attempt, an attempt counter, an optional timing and three times) and **derives** `status()` with one precedence: in flight is `Pending`, then `Conflicted`, then `Failed`, then `Confirmed` when the confirmed state is the current one, then `LocalDraft`, else `Edited`. The host feeds it the events it drains (`record`), starts a save (`begin`, which refuses `Pending`, `Conflicted`, `NotCurrent`, `NothingToSave` in that order; a retry is `begin` from `Failed`), and reports what happened (`finish` with `Confirmed`, `Failed(Error | Timeout | Interrupted)` or `Conflicted`; `draft_stored`; `saved_as_copy`). A report for any attempt but the one in flight changes nothing, and a confirmation confirms the state the attempt was started for, so an edit made meanwhile leaves `Edited`: that is "stale confirmations never clear newer edits". A host's change is never an unsaved edit: it carries the confirmation forward when the state before it was confirmed. Time is the host's (`now` in milliseconds): `set_timing`, `due_at` and `due` give a quiet period after the last edit and an optional maximum from the first unsaved one, with saturating sums and no subtraction. The maximum restarts only at a local edit made while the document is confirmed as current, or after a failure; when a write missed no local edit and a host's change made during it leaves the document unsaved, it keeps its old start, so a save can come early and never late (ADR-098 as the first review's remediation corrected it, finding F-03 below). P3-04 adds no code of its own on top, which is the point: every way a save can go wrong is an input, the controller holds no document, and so no outcome can touch an edit. `close_warning(at)` takes the editor's own change ID, so that an edit the host has not drained still warns; the synchronous snapshot is `EditorState.snapshot()`.

**The rule the property found.** The first implementation passed its table tests and its property, and its report said the host must "drain before reporting a write result or switching to a copy", which the property's model did and the documentation stated. The sequence behind that sentence: a save of state B is in flight; the host applies a change H of its own, whose event waits in the queue; the answer arrives and the host reports it before draining; H is then recorded as a host's change on a confirmed state and carries the confirmation to B+H, whose bytes were never saved. A rule for the host to remember would have left the item's one safety sentence to discipline. The lead extended ADR-097 instead: `finish` and `saved_as_copy` take the editor's own change ID, as `begin` and `close_warning` already did; the controller remembers the revision a confirmation was reported at, and a host's change whose base revision is lower does not carry it. The property's forced drains were removed so that the tape chooses the order; without the new condition it fails at seed 84 and four table rows fail. The seventh architectural review, which corrected seven other rules of the draft, had not seen this one.

| Behaviour | Where it is tested |
| --- | --- |
| Every status and each of its variants against every input, with every read asserted against literals; no allocation | `core/save/controller_tests.blood` (the transition table) |
| Stale reports after an edit, a failure, a retry, a restart and a copy; an attempt number that wraps past the largest `u64` to 1 | `core/save/controller_tests.blood` |
| A host's change: carried on a confirmed state, never on a draft or an attempt; both orders of report and drain; two queued host changes; a folded event that spans the report; a copy with a host's change queued behind it | `core/save/controller_tests.blood` |
| Continuity: another epoch, a skipped revision, a replayed event, a folded event by its `is_local()` | `core/save/controller_tests.blood` |
| The refusal order of `begin`; timing at its deadlines, at saturation and with a clock going backwards; the maximum keeping its start across a host's change and restarting at an edit made while confirmed | `core/save/controller_tests.blood` |
| No outcome loses an edit, with a real `EditorState`; retry; copy; the close warning in every status; the snapshot through a composition | `core/save/failure_tests.blood` |
| A save killed in flight, a draft stored, a second editor loading the draft and confirming | `core/save/failure_tests.blood` |
| Random interleavings of edits, host changes, drains, saves, outcomes, late reports, drafts, copies and restarts against a host that keeps its own record of everything the controller claims (the server's bytes, the draft's, what was recorded and stored, the trouble, the timing, the edits): status, confirmed ID, failure and deadline are computed from that record and compared with `==`, an event that skips a revision is refused, and a confirmed status or an absent close warning always means the server holds the editor's bytes | `core/save/property_tests.blood` (the chunk's one new property; its model was rebuilt after the first review) |
| The same states through the bridge and in the page | `bridge/save_tests.blood`; steps 33 to 40 of the script on every host; `playground/browser-check.mjs` |

**Checkboxes.** P3-03: Ticked: both review rounds judged every part of the text verified on Blood on macOS and on WebAssembly. `local draft` is a tracked state; storing and restoring one is P3-05. P3-04: Open. Every hook of the core (retention on error, timeout, interruption and conflict; retry; save-as-copy; the close warning; the synchronous snapshot) is verified on both targets, and the page shows them on `beforeunload`, `visibilitychange` and `pagehide`. "Backgrounding, or close" on a Blood host needs a host with a lifecycle (P4-03), and a draft that survives the close is P3-05.

**Outstanding issues.** `local draft` is a tracked state with no storage behind it (P3-05). `Conflicted` has no exit but a restart or a copy, and the controller knows nothing of the host's revision token, so it cannot make a save conditional (P3-06). The property's server accepts any write; a write that overwrites a change the server already had is what P3-06's atomic check refuses. Nothing in the types forces a host to feed the controller; across the bridge the session does it in the same call that hands out the event. The revision's and the attempt counter's wraps are stated and not defended.

## Proof ABI 5

The bridge's part of the chunk has no line in `requirements.md`: it is what lets the four items above be verified on WebAssembly and shown on the playground.

**Decision.** ADR-099: the freeze of ADR-088 reopened once, with its reason, and closed again at 5.

**Acceptance criteria.**

- B1. `abi_version` writes 5; the eleven exports exist with the signatures above; the generated C header carries them and the new constants (`proof/run.sh header-check`).
- B2. A session owns a controller; `state_new`, `state_create` and a successful `state_replace` start or restart it as confirmed at the state's change ID; a refused replace and `state_update` do not.
- B3. `state_take_change` returns the events oldest first and records each in the controller in the same call; no event leaves its outputs untouched.
- B4. The document ID: set, read, clear, the bounds at 1, 256 and 257 bytes, invalid UTF-8, the presence flag, the short buffer; cleared by a replacement.
- B5. Every save call: each success, each refusal with its status, a stale attempt number, each invalid code; every refusal leaves the session as it was (saved bytes, selection, revision, queue, status read).
- B6. Every new export returns `INVALID_HANDLE` for a dead handle, a freed session and a document handle, with its outputs untouched; arguments are validated before the borrow.
- B7. The script's twelve new steps run on the three hosts, which produce `editing-expected.json` byte for byte; a wrong expectation for each new verb fails each host.
- B8. No event between the begin and the commit of a composition and exactly one at the commit, on all three hosts (step 3); events, ID, status and timing are isolated between two sessions on all three (step 12).
- B9. `docs/bridge.md`, `proof/fixture/README.md` and `docs/persistence.md` are current.
- B10. The checks under "What to run" pass.

**Implementation summary.** Committed as `78b0903` (checks of the testing pass in `0391fca` and `0b23a2f`). A bridge session owns a `SaveController` beside its `EditorState`, started confirmed at create and open and restarted by a successful `state_replace`. Eleven exports (52 in all): `state_set_document_id` and `state_document_id` with a presence flag; `state_change`; `state_take_change(now, …)`, which takes the oldest event **and records it in the session's controller in the same call**, so that a host across the bridge cannot feed one without the other; `state_save_status` (status, failure, close warning, the attempt in flight), `state_save_due`, `state_save_timing`, `state_save_begin`, `state_save_finish`, `state_save_draft`, `state_save_copy`. New statuses `INVALID_DOCUMENT_ID` 20, `INVALID_OUTCOME` 21 and a family for a refused save, `SAVE_PENDING` 700 to `SAVE_NOTHING_TO_SAVE` 703. Everything that crosses is numbers and one opaque ID. The editing script gained fifteen verbs and steps 29 to 40 (669 lines), which the desktop program (driving `Editor`s and controllers through the core's API), `proof/wasm.mjs` and `proof/native.c` all interpret and must answer byte for byte; `proof/run.sh` feeds each host a wrong expectation for every new verb and field.

**Outstanding issues.** The surface is frozen at 5 until the real bridge (AR1-08) unless a decision reopens it. The names `SAVE_PENDING` (a refusal) and `STATUS_PENDING` (a save status) read alike. A controller cannot be started as unsaved across the bridge (P3-05).

## The seventh architectural review, P3-02, P3-01, P3-03, P3-04, proof ABI 5 and PG-05 — the chunk, tested once

The sixth chunk worked under rule 13 of the tracker and the first of Phase 3. PG-05's entry is in the [playground history](playground.md). The seventh architectural review ran in the design stage; its outcome is in the tracker's table of reviews.

**What the design stage decided.** Saving needs no change to the model, the codec, the applier or the history. Identity is an epoch and a revision (ADR-092) and the host's opaque document ID (ADR-093). Events are a bounded queue filled where the revision advances (ADR-094). A snapshot is one value (ADR-095). Save state lives in a controller beside the editor and is derived from facts (ADR-096 to ADR-098). The proof bridge is reopened once, as ABI 5 (ADR-099), and the page gains a Save tab against a simulated host (ADR-100). The reviewer corrected the lead's draft of the controller before anything was built, all accepted: no `local` flag; only `confirmed` is carried through a host's change; a failure is cleared by the next local edit; `record` refuses a gap and never restarts by itself; an unsaved start exists; a copy may be of an older state and clears the draft; a simpler close warning; optional timing with `due` defined through `due_at`; an opaque attempt; no `Show` on a snapshot and no forwarder on `Editor`. Nothing was cut from the chunk.

**One request from the owner while the chunk was open.** That every thread leave its lessons in `docs/learnings.md` for the next one, because Blood is a language no model was trained on. It became working rule 23 and a section of that file, "How the work runs"; the next thread's prompt says so.

**Acceptance criteria.**

- C1. Every criterion above is met on the final tree.
- C2. On the final tree, by the hash of its inputs: `BLOOD_NO_VERDICT_CACHE=1 blood test` and `blood test --release` from the root, `blood check`, `blood lint` with zero findings, `proof/run.sh` for `desktop`, `node`, `chrome`, `header-check`, `reads-check`, `native` and `native-asan` (this chunk changes `bridge/`, `proof/native.c` and `proof/fixture/`), `playground/build.sh`, `node playground/check.mjs`, `node playground/browser-check.mjs`, and `git diff --check`. Not run, by ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`.
- C3. One 300-second fuzz campaign over every tape-driven property (20: the 19 of Phase 2 and the controller's), as three jobs, with the hash of the Blood sources it ran on; it stands until a Blood file changes.
- C4. The implementer's injected-bug sweep covers every condition, early return, guard and fallback in the non-test code the chunk changed (Blood, C and JavaScript); every survivor has a test or a stated equivalence. The lead's and the reviewer's own injected bugs are caught or explained.
- C5. Measured in release mode and recorded in `docs/comparison.md`: a typed key with the queue never drained and with a drain after every key, against the same key before the chunk (no row moves by more than its noise; a moved row is rerun three times on both trees, alternating); `take_change`; `record`; a snapshot of the report against `encode` of it; the Wasm module's size as built here and, after the push, as served.
- C6. One full review by a fresh Neon on a frozen copy: every applicable dimension at 9 or more, no open `Critical`, `High`, `Medium` or `Low` finding, every `Suggestion` dispositioned, verdict `APPROVED`.
- C7. Checkboxes are ticked only where every part of the text is verified on Blood on macOS and on WebAssembly: P3-01, P3-02, P3-03 and P2-05 are candidates; P3-04 stays open until a Blood host has a lifecycle (P4-03); P2-11 stays open for host transactions across the real bridge.
- C8. The documents are current: `docs/persistence.md` (new), `docs/editing.md`, `docs/architecture.md`, `docs/bridge.md`, `docs/playground.md`, `docs/learnings.md`, `docs/comparison.md`, `proof/fixture/README.md`, and a new `docs/history/phase-3.md`.
- C9. The playground is built, checked and looked at in headless Chrome in dark, light and at 360 px, then pushed and confirmed live.

**Verification.** Input hashes of the final tree: Blood sources `2381bf57cf6c9c98c451b991d4951ec70964080ab2f35b7ecbd5f00a6ea6302d`, proof inputs `ea433cc81e0a8ac6a86f1f603911f30e5493b69c6bd247e64a68be3885d8986d`, playground `f264bf0d334063b5e312fc8a40b44eeab11888cf7a346aba2cf52af6cef296b5`. The baseline at `b9132bd` was not rerun: its three hashes equalled the ones the chunk before had verified (487 tests, 1,781 and 2,154 checks).

| Check | Result | Ran on |
| --- | --- | --- |
| `BLOOD_JOBS=1 BLOOD_NO_VERDICT_CACHE=1 blood test` | 534 of 534 | the final tree (the lead) |
| the same with `--release` | 534 of 534 | the final tree (the lead) |
| `blood check`, `blood lint` | clean, 0 findings | the final tree (the second remediation) |
| `proof/run.sh desktop` | pass | the final tree (the lead) |
| `proof/run.sh node`, `chrome`, `header-check`, `reads-check`, `native`, `native-asan` | pass | the tree of the testing pass; since then only `proof/desktop/main_tests.blood` changed under `proof/` and no Blood source outside tests |
| `playground/build.sh`, `node playground/check.mjs`, `node playground/browser-check.mjs` | pass; 1,949 and 2,646 checks | the final tree (the second remediation) |
| `git diff --check` | clean | the final tree |
| The page in headless Chrome, dark at 1,280 px and light at 360 px, Save tab open, a call accepted and a call refused | looked at by the lead | the final tree |

Not run, by ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`; no Docker, simulator or emulator.

A parallel whole-suite run is not a usable check on this machine while four shells of another program each use a core: the testing pass's five parallel runs failed one or two of the timing tests named "… scale …" in four of five, each of which passed alone, and the serial run passed. That is working rule 25.

**The fuzz campaign** ran twice, five minutes per property in three jobs, each time on a frozen copy. The first, beside the first review on the tree of the testing pass (`4b0b82c4…`), passed 20 of 20 properties with 48,760 cases. The first review changed four test files, among them the save property's model, so it ran again on the final sources (`2381bf57…`):

| Property | Cases | Result |
| --- | ---: | --- |
| a migration chain yields what its steps describe or changes nothing | 4,343 | pass |
| arbitrary bytes and mutated documents decode safely | 4,074 | pass |
| bridge operations match the core after each step | 2,320 | pass |
| cluster and host reads agree with a forward walk and scalar counts | 5,855 | pass |
| constructed extension values round trip with fixed canonical bytes | 2,012 | pass |
| edit sequences match IDs, text, marks and canonical JSON after each step | 476 | pass |
| escape spellings preserve every key and string in a tree | 1,557 | pass |
| member order and whitespace preserve trees and locate forbidden values | 909 | pass |
| random commands match a scalar model for availability selection marks and undo | 830 | pass |
| random composition keeps bytes in step with outside edits and one command per commit | 78 | pass |
| random history replays each retained snapshot across branches grouping and limits | 126 | pass |
| random navigation agrees with model stops and preserves every document and anchor | 254 | pass |
| random saves never report a confirmed document that differs from what the host stored | 2,107 | pass |
| random transactions agree with sequential edits check inverse redo and all mapped positions | 604 | pass |
| registry random registrations and validation agree with a JSON oracle | 554 | pass |
| replacement agrees with decode on generated, mutated and arbitrary bytes | 2,628 | pass |
| schema errors are reported exactly and only for well-formed JSON | 13,478 | pass |
| small limits accept exactly the edits whose canonical bytes fit | 517 | pass |
| small load limits count input bytes and canonical encoding never grows | 2,251 | pass |
| unrecognized content survives edits and refusals byte for byte | 327 | pass |

20 of 20 passed, 45,300 cases. Only two of them had to run again: the list of properties a change can affect (`.agent/tools/fuzz/properties.py`, written that afternoon) names "random saves …", whose model changed, and "random commands …", whose file shares a helper with a changed test file; for the other eighteen the first campaign still stood. The campaign was already running when the tool was written, so it ran all twenty; the save property ran once more by itself with the new tool, 2,036 cases in five minutes, pass.

**Injected bugs.** The page's implementer: 86 in the page's modules, 85 caught, one equivalent. The lead, on the bridge's commit while the page was built: 60 in the events, the snapshot, the controller and the bridge against the test files that name each behaviour, 59 caught; the survivor (the attempt counter's wrap to 1) got a test in the testing pass. The testing pass: 1,127 over every condition, early return, guard and fallback in the non-test code of the chunk (Blood, C and JavaScript): 1,084 caught, 42 equivalent with a reason each, one refused by the compiler. The first review: 5 against the property alone (one survivor, finding R1-02) and 90 of its own (87 caught, 2 equivalent, one survivor, finding R1-03). The two remediations: 27 in the controller and 4 on the desktop host and the bridge in the first, 9 in the controller and 12 on the page in the second, each caught by at least one test (two of the controller's cannot show in any public read and are pinned by comparing two controllers with `==`). The second review: 28 against the remediated tests and the page, all caught (one, a close warning that always says `Unsaved`, survives the property alone and fails seven table tests: suggestion R2-01).

**Measurements** (release mode, on the development Mac while four stuck shells of another program each used a core; the full tables are in `docs/comparison.md`). Of 206 rows shared with `b9132bd`, 21 moved by more than 20% in the first run; each was rerun three times on both trees, alternating, and none then rose by more than 20% (the largest 18.7%, deleting 2,500 blocks).

| What | Before (`b9132bd`) | After |
| --- | ---: | ---: |
| A typed key in the report | 1.667 µs | 1.667 µs |
| The same with the queue full (the key folds) | — | 1.625 µs |
| The same with the event taken after it | — | 1.709 µs |
| The host's whole loop: key, take, record, due | — | 1.750 µs |
| `take_change` from a full queue | — | 52 to 83 ns |
| `record`, local or host | — | 2 ns |
| A save begun and confirmed | — | 5 ns |
| A snapshot of the report, against `encode` of it | — | 107.8 µs against 108.0 µs |
| A key in a paragraph of 100,000 characters | 5.916 µs | 5.500 µs |
| On WebAssembly, in Node: a key, the event taken and the save status read, in the report | — | 23.8 µs |
| The Wasm module, built on the Mac (raw, gzip, Brotli) | 650,250 / 216,784 / 163,890 bytes | 673,175 / 224,758 / 169,623 bytes (+3.5%) |
| The Wasm module as the live page serves it (built on Linux; raw, gzip) | 665,056 / 222,595 bytes | 689,794 / 231,281 bytes (+3.7% and +3.9%) |

The testing pass reported one key in the page at 1.20 ms from the single timed key that `playground/browser-check.mjs` prints. The lead measured 200 keys per run on the old and the new build, alternating, eight rounds: medians of 1.0 to 1.1 ms before and 1.1 to 1.3 ms after on the JSON tab, 0.9 ms on the Save tab, inside the run-to-run noise of a machine at a load of 11 to 14; the first review measured the Save tab faster than the JSON tab. Typing one uninterrupted word of 100,000 keys is not linear (15.13 times the time for four times the keys): that is the accepted cost of copying each block a transaction touches (P4-11), unchanged by this chunk within 1.1%.

**Review.** Two rounds.

Round 1, a full review by a fresh Neon on a frozen copy: `CHANGES REQUIRED`. It found **no defect in any Blood or C source**. Scores from 8 to 10 (unit test quality 8 and test completeness 8; functional correctness, architecture, type safety, error handling and regression risk 10). Findings:

| ID | Severity | Finding | Outcome |
| --- | --- | --- | --- |
| R1-01 | Medium | The Save tab's live region enclosed the autosave countdown, so a screen reader re-read the summary on every key and caret move | Fixed: the region holds the status word and its meaning only |
| R1-01b | Medium (the remediation's audit of R1-01's siblings) | The status strip's last-call line had been a live region since the first playground and changed on every key | Fixed: a successful call is not announced; a refusal is, once, through one hidden region |
| R1-02 | Low | The save property's model kept the server's bytes and not the draft's, so a draft carried across a host's change passed 500 seeds; it never offered an event that skips a revision | The model rebuilt: it keeps its own record of everything the controller claims, computes status, confirmed ID, failure and deadline from it and compares with `==`; every field of the controller is listed against the assertion that notices it |
| F-03 | (raised by the remediation, decided by the lead) | The rebuilt model's deadline disagreed with a sentence of ADR-098: after a confirmation whose write missed no local edit while a host's change left the document unsaved, the maximum interval keeps its old start | Kept as built and the sentence corrected: the save that covers the host's change is due at once, and a later local edit does not postpone it; early, never late. Pinned by a test |
| R1-03 | Low | Nothing pinned the change ID that `copy` passes on the desktop host | A test for `finish` and `copy` with a host's change queued; the bridge pair was already pinned |
| R1-04 | Suggestion | Controller tests asserted private fields | Applied: restated through public calls and `==` |
| R1-05 | Suggestion | Skip the hidden Save tab's reads | Declined: one render path, and the cost is inside the noise of a key |
| R1-06 | Suggestion | `bridge/save_tests.blood` did not catch a draft call that ignores its arguments | Applied |

The remediation was Opus in two passes (the second because the first brief had asked for an audit of R1-01's siblings and not for the fix of what it found). No production Blood or C, fixture or script changed in either.

Round 2, a fresh Neon on the delta between the two frozen copies (688 lines in 14 files): **`APPROVED`**. Every finding closed, both decisions of the lead endorsed (what the page announces, and the autosave maximum kept as built with ADR-098's sentence corrected). Scores: requirements completeness 10, functional correctness 10, idiomatic Blood 9, architecture 10, type safety 10, error handling 10, maintainability 9, readability 9, unit test quality 9, test completeness 9, edge cases 9, performance 9, regression risk 10. Its own runs on the frozen copy: the serial suite 534 of 534, `blood check`, `blood lint`, the playground build and both checks (1,949 and 2,646), a probe of the live regions. Two suggestions:

| ID | Suggestion | Outcome |
| --- | --- | --- |
| R2-01 | Assert `close_warning(at)` in the save property by equality with the model's own warning | Deferred to the first brief that touches that property (P3-05 or P3-06), carried forward in the tracker; seven table tests catch the bug today |
| R2-02 | The whole-playground row of `docs/comparison.md` predates the two page fixes | Applied: 787,947 bytes (261,985 with gzip, 201,239 with Brotli) |

Nothing changed after approval but the documents.

**Checkboxes.** Ticked: **P3-01**, **P3-02**, **P3-03** and **P2-05** (a composition raises no event before its commit, on both targets). Open: **P3-04**, until a Blood host has a lifecycle to background and close (P4-03) and a draft survives a close (P3-05); **P2-11**, until the real bridge carries host transactions (AR1-08), though two sessions' events, IDs, statuses and timings are now shown isolated on WebAssembly. Both review rounds judged each of the six.

**Time.** About four hours, from 13:36 to 17:34 on 2027-01-01, with two review rounds.

| Stage | From | To | Minutes |
| --- | --- | --- | ---: |
| Design: the seventh review, probes, ADR-092 to ADR-100, the first brief | 13:36 | 13:53 | 17 |
| Implementation: six briefs (the later briefs and the criteria were written beside the first) | 13:53 | 14:53 | 60 |
| The testing pass (of it: measurements 30, whole-suite reruns 12, `--fuzz 30s` 10) | 14:54 | 15:58 | 64 |
| Review round 1, beside the first campaign (15:59 to 16:34) | 16:02 | 16:20 | 18 |
| Remediation, two passes | 16:25 | 16:55 | 30 |
| Review round 2, beside the second campaign (16:55 to 17:31) | 16:56 | 17:14 | 18 |
| Record, commit, push, the live page, the next prompt | 17:15 | 17:34 | 19 |

Writing the code was an hour of it. Between 17:05 and 17:20 the lead also answered the owner's question of that afternoon, why a chunk takes four hours, from the transcripts of five chunks, and rewrote the way of working on the owner's word ("I'll rely on your judgement"): `.agent/prompts/PROTOCOL.md`, working rules 28 to 34 and the tools in `.agent/tools/`. The next chunk is the first to run that way, with a target of two to two and a half hours.

**What the chunk taught** (recorded in `docs/learnings.md`, "How the work runs", and in working rules 23 to 34). A design that two models had reviewed was still wrong in one interleaving, a confirmation answered while a host's change waited in the queue, and a random test found it in minutes: for anything fed by more than one asynchronous source the property's model is written in the design stage (rule 24). A model that reads less than the subject holds is blind there: the first model kept the server's bytes and not the draft's. Rebuilding the model found that the code and a sentence of a decision disagreed, and the remediation stopped and said so instead of changing either, because its brief asked for that. A live region is part of a page's tests (rule 26): one had re-read a line on every key since the first playground. A remediation brief that asks for an audit gets an audit; ask for the fix (a second pass of twenty minutes). Whole-suite runs in parallel fail timing tests on a loaded machine (rule 25), and the load was four stuck shells of another program, found only when the lead looked at `ps`. And most of a chunk's four hours was verification done in series and done twice, which is what rules 28 to 34 change.


## P3-06 — Conflict detection

**Requirement.** "Conflict detection — Require atomic base-revision checks, reject stale saves, and make retries idempotent; preserve both versions for host reload, save-as-copy, or explicit resolution."

**Decisions.** ADR-101 (the host's revision is an opaque token and the controller's base), ADR-102 (a retry key per chain of attempts, and the store's four rules), ADR-103 (`rebase`, and the three exits of a conflict).

**Considered and rejected**: a `ChangeId` as the base (it means nothing after a restart or on another device, ADR-092); a digest of the bytes as the idempotency key (a retry after an edit carries other bytes and would conflict with the session's own earlier write); a key that survives a confirmation only when the revision repeats (the reviewer's correction: a store may not reuse a revision, and the controller does not rely on it); clearing a failure in `rebase` (a failure is about the write, not about the base); the server's newer version held by the controller (it is the host's: the core has no storage, ADR-083); a strict `record` loosened so that a restart may cover events still queued (see "What testing and review changed" under proof ABI 6).

**Acceptance criteria.**

- C1. The surface of ADR-101 to ADR-103 exists as written: `HostRevision` (1 to 256 bytes, tested at 256 and 257 with multi-byte text, `Eq`, no `Show`); `SaveOutcome.Confirmed(HostRevision)`; `SaveAttempt.key()`; `new`, `restart`, `unsaved`, `restart_unsaved`, `saved_as_copy` with their revisions; `base()`; `rebase`.
- C2. The base: set by `new`, `restart`, a confirmation, a copy and `rebase`; `None` only from the unsaved starts; unchanged by every failure and by `Conflicted`. The transition table of the controller reads `base()` and the attempt's key in every row.
- C3. The key: every attempt on one base has the same key and a greater id (three retries after `Error`, `Timeout` and `Interrupted`, with and without edits between); a confirmation, a copy, both restarts and a rebase to another revision start a new key; a rebase to the same revision keeps it; a refused `begin` uses up neither.
- C4. `rebase`: refused in flight with the controller equal to before; ends a conflict; leaves `confirmed`, the draft, the times and a failure alone; never arms autosave in `Failed`.
- C5. The three exits of `Conflicted`, each as a scenario with a real `EditorState`: reload, save as copy, explicit resolution followed by a `begin` that carries the new base. While the conflict stands the local document is untouched.
- C6. A refused `finish` or `saved_as_copy` leaves the controller equal to before.
- C7. **The property** ("random saves never report a confirmed document that differs from what the host stored", extended, not doubled): a model store that is a list of revisions and applies the four rules of ADR-102 with the base the controller lent; the tape chooses local edits, another device's writes (mirrored or unseen), drains, begins, reports (a lost answer whose write did or did not arrive), late and repeated deliveries of any earlier write, rebases, drafts, copies, restarts and a restart of the process from a draft record; after every step `base()`, the key, the id, the status, the confirmed ID, the failure, the deadline and the close warning **equal the model's own** (R2-01 of the last review is closed by this), a write of the attempt in flight is accepted whenever every revision after its base is this session's own of the same key (**no self-conflict**), another device's revision is replaced only when the editor holds all of it or the user chose to (**no lost version**), and `Confirmed` or an absent close warning means some revision at or after the base holds the editor's bytes. A comment lists every field of the controller against the assertion that notices it. Each rule of ADR-102 and ADR-103 broken once is caught within 1,000 seeds, and the handoff gives how often each new path is reached.
- C8. `docs/persistence.md` states the base, the four rules with the two conditions on the host (a revision never used twice; a session value fresh for every controller), retries and the three exits.

**Implementation summary.** Committed as `bc83fe4` with P3-05; the tests the rolling review asked for in `7f56ea7`. `core/save/revision.blood` holds `HostRevision` (1 to 256 bytes, `Eq`, no `Show`). `SaveController` gains two facts: `base`, the revision the next write must be conditional on, lent by `base()`, and the key of the present chain of attempts. A confirmed state always names a revision: `new(at, base)`, `restart(at, base)`, `SaveOutcome.Confirmed(HostRevision)` and `saved_as_copy(change, at, revision)` take one, and only `unsaved` and `restart_unsaved` take an `Option`. `SaveAttempt.key()` is the number of the first attempt on the present base; a retry keeps the key with a greater number, and a confirmation, a copy, either restart and a `rebase` to another revision forget it. `rebase(revision) -> bool` sets the base and ends a conflict, is refused while a write is in flight, and leaves the confirmation, the draft, the times and a failure alone. `docs/persistence.md` states the store's part: a write carries the base, a session value that is fresh for every controller, the key and the attempt number, and the store accepts it when its current revision is the base, or was made by the same session and key with a smaller number, answers success again for the same session, key and number, and refuses everything else as stale.

| Behaviour | Where it is tested |
| --- | --- |
| The base and the key in every row of the controller's transition table; retries, resets and `rebase` from no base and from a revision; refused calls leave the controller equal | `core/save/controller_tests.blood` |
| The three exits of a conflict on a real `EditorState`; failures keep the base | `core/save/failure_tests.blood`, `core/save/draft_tests.blood` |
| No sequence reports a confirmed document the store does not hold, conflicts with its own write, or replaces a version it has not seen: a model store with the four rules, another device, late and repeated deliveries, arrival apart from report, rebases, copies, restarts and reopened drafts | `core/save/property_tests.blood` ("random saves never report a confirmed document that differs from what the host stored") |
| The same across the bridge: conditional save, retry keeping its key, conflict and each exit | `bridge/save_tests.blood`, `proof/fixture/editing.script` steps 41 to 45 on three hosts |

**Outstanding issues.** The atomic comparison is the store's; the library makes a host able to do it and cannot make a store do it. The two conditions on a host (a revision is never used twice for one document; a session value is fresh for every controller) are stated in `docs/persistence.md` and carried by no type. A merge of the two versions is not offered: the exits are reload, copy and "keep mine".

## P3-05 — Local draft recovery

**Requirement.** "Local draft recovery — Persist and restore unsaved drafts across restarts through host storage hooks, scoped by account, document, and base revision with restore, save-as-copy, or discard actions."

**Decision.** ADR-104: a draft is a versioned record the core writes and reads; the host stores it.

**Considered and rejected**: three loose values a host stores as it likes (nothing could then refuse a draft written by another version of the library, or be tested across two platforms); a callback the core calls to store (the core has no storage and no callbacks, ADR-083, ADR-095); the draft keyed on a `ChangeId` (meaningless after a restart); a fixed order of the record's members (a store may re-serialize JSON); a type that makes restoring a `Foreign` draft impossible (the verdict is advice computed from values the host supplies; the host that skips it has also chosen the account).

**Acceptance criteria.**

- D1. The surface of ADR-104 exists as written: `AccountId`, `DraftScope`, `DraftRecord`, `DraftError`, `DraftVerdict`, `encode_draft`, `decode_draft`, `DraftScope.verdict`, `SaveController.draft_discarded`.
- D2. `encode_draft` writes the exact bytes of ADR-104 (a literal in a test, with values that need escaping and with all three absent) and embeds the snapshot's bytes unchanged.
- D3. `decode_draft` round-trips to an equal scope and a document equal to `load(snapshot.bytes)`, accepts the members in any order, and refuses, each with its stated error and no panic: too large at the real limit through the public function, not JSON, not an object, no `format`, another `format` (a plain document), another version, a duplicate (also spelled with escapes), an unknown, a missing or a mistyped member, an empty or oversized account, document ID or revision, trailing content, and a document that does not load. `load` of a draft record fails as a wrong format.
- D4. The verdict is a pure function with a table over account, document and base each equal, different and absent on either side.
- D5. **The restart scenario**: an editor with unsaved edits and a write that timed out is dropped with its controller; only the record and the store survive; a fresh state and controller restore it (`Current`), the status is `LocalDraft`, the close warning `DraftOnly`, the bytes equal, the base the draft's, and the first save is accepted; with a store that moved on the verdict is `Stale`, the restored draft's first save is `Conflicted`, and each of the three exits is taken. Save as copy and discard each leave the controller as ADR-104 says.
- D6. `docs/persistence.md` has "Drafts": the record, the scope, the verdict, the three actions.

**Implementation summary.** Committed as `bc83fe4` with P3-06; tests in `7f56ea7`. `core/save/draft.blood`: `encode_draft(snapshot, account, base) -> str` writes `{"format":"bloodyrichtext-draft","version":1,"account":…,"document_id":…,"base":…,"document":{…}}` in one allocation, with the snapshot's bytes embedded unchanged; `decode_draft(bytes) -> DraftRecord fails { DraftError }` checks the size (`MAX_DRAFT_BYTES`, the document limit plus 8,192), the syntax, the format, the version and the members in that order, accepts the members in any order, and loads the embedded document through `load`. `DraftScope.verdict(account, document, store)` answers `Current`, `Stale` (same account and document, another base) or `Foreign`. Restoring is four calls a host already has: `replace_document`, `set_document_id`, `restart_unsaved(at, draft_base, now)` and `draft_stored(at)`; a stale draft keeps its old base, so its first save is refused by the store and the exits of P3-06 apply. `draft_discarded()` forgets the draft. `AccountId` is the host's opaque string, like the document ID.

| Behaviour | Where it is tested |
| --- | --- |
| The exact bytes, every refusal in its order, both size edges with real sizes, each oversized member alone, one allocation with identifiers that grow sixfold, the verdict's table | `core/save/draft_tests.blood` |
| A restart: only the record and the store survive; `Current` and `Stale`; each action | `core/save/draft_tests.blood`, the save property's `reopen_draft` (a new process, and the living controller) |
| Across a real restart: one desktop process writes the record and a second restores it; Node across two `WebAssembly.Instance`s | `proof/run.sh desktop`, `proof/run.sh node` |
| The page: a record under one `sessionStorage` key, a real reload, current, stale, foreign and corrupt records | `playground/check.mjs`, `playground/browser-check.mjs` |

**Outstanding issues.** Durable storage is a host's: the proof hosts keep the record in a file and in a buffer, the page in `sessionStorage`. Format version 1 of the record is unreleased, like the document's.

## P3-07 — Read-only enforcement

**Requirement.** "Read-only enforcement — Block all editor, shortcut, API, and async host mutations in read-only or revoked sessions while letting the host independently authorize every durable write."

**Decision.** ADR-105: read-only is one switch of the policy, refused at every entry that changes the document; "revoked" is the same switch thrown while a session is open.

**Considered and rejected**: a check only in the applier (a command would then be built, its hooks run, and the history popped before the refusal); a host's update allowed in a read-only session (the requirement blocks "async host mutations"; a viewer that mirrors a document lifts the switch around its own update); a `Denied` save failure and a controller that reads the policy (the host authorizes every durable write itself: a save of edits made before the switch completes); `replace_document` and `load` refused (opening another document is not a change to this one); a status per family of calls across the bridge (one `READ_ONLY`).

**Acceptance criteria.**

- R1. The surface of ADR-105 exists as written: `Policy.set_read_only`, `is_read_only`; `ReadOnly`; the four new variants; `update_document` with its new result on `EditorState` and `Editor`.
- R2. **One table names every public function that takes a mutable `EditorState` or `Editor`** (its row count is asserted against the API): each refused one gives its exact error and leaves the snapshot's bytes, the change ID, the selection, the queue, the history depths and the pending marks as they were; each allowed one does what it does in a writable session.
- R3. All twenty-one commands are refused with `CommandError.ReadOnly`, `prepare` fails with it and `is_available` is false, with and without a selection and beside a disabled feature; `can_undo` and `can_redo` are false and the depths stay.
- R4. Revocation at each moment: during a composition (dropped, nothing of it in the document, no event), inside a typing group (closed), with pending marks (cleared), with events waiting (kept), with a selection (kept).
- R5. `update_document` refuses an equal and a different document; `replace_document` and `load` work and the session stays read-only; back to writable, every refused call works again.
- R6. A refused call emits no event.
- R7. Saving is independent: in a read-only session with unsaved edits the snapshot holds them and a controller begins and finishes a save.
- R8. Every property that drives an `EditorState` switches read-only on and off from the tape and its twin follows; the handoff gives how often a refusal is reached in each.
- R9. Each guard broken once is caught by a test, or has one line on why no test can see it.
- R10. `docs/editing.md` has "Read-only sessions".

**Implementation summary.** Committed as `0349225`; one more test and the doc comments in `f4e8306`. `Policy` gains a private flag (`set_read_only`, `is_read_only`). Refused with the state unchanged and no event, each before it looks at its arguments: `apply` and `apply_host` (`TransactionError.ReadOnly`, the first line of `apply_to_state`, the backstop under every path), `run`, `prepare` and `is_available` (`CommandError.ReadOnly`, the first check of `build_command`, before a hook runs), `undo` and `redo` (`HistoryError.ReadOnly`, before anything is popped; `can_undo` and `can_redo` are false), `begin_composition` (`CompositionError.ReadOnly`) and `update_document`, which now `fails { ReadOnly }` before it compares. `set_policy` with a read-only policy drops a composition, closes the typing group and clears the pending marks, so a read-only state never composes. Reads, `snapshot`, selection and movement, `set_policy`, `take_change`, `replace_document` and `load` stay allowed. It was built in a worktree beside P3-06 and P3-05 and merged by the lead (two of thirty-two files conflicted).

| Behaviour | Where it is tested |
| --- | --- |
| Every public function that takes a mutable state or editor (22 and 22, counted against the API): refused with its exact error and nothing changed, or allowed | `core/edit/read_only_tests.blood` |
| All 21 commands, with and without a selection, beside disabled features, before hooks; precedence of each refusal | `core/edit/read_only_tests.blood`, `core/command/policy_tests.blood` |
| Revocation during a composition, inside a typing group, with pending marks; write access restored | `core/edit/read_only_tests.blood`, `core/edit/history_tests.blood` |
| A save from a read-only session | `core/edit/read_only_tests.blood` |
| The four properties that drive a state switch the flag from the tape, with their twins | `core/edit/property_tests.blood`, `core/edit/history_property_tests.blood`, `core/command/property_tests.blood`, `core/command/compose_property_tests.blood` |
| Across the bridge: each of the five refused calls answers 22 with its outputs untouched | `bridge/status_tests.blood`, `bridge/exports_tests.blood`, step 48 and 49 of the script on three hosts |

**Outstanding issues.** "Shortcut" is verified as the command a shortcut runs, and on the page with real keys; a Blood host with shortcuts is P4-06. A paste into a read-only session is refused like any command once P3-10 builds paste.

## Proof ABI 6

The bridge's part of the chunk has no line in `requirements.md`: it is what lets the three items above be verified on WebAssembly and natively and shown on the playground.

**Decision.** ADR-106: the freeze of ADR-099 reopened once more, with its reason, and closed again at 6.

**Acceptance criteria.**

- B1. The exports of ADR-106 exist with the stated statuses; `proof/run.sh header-check` passes; `docs/bridge.md` lists them.
- B2. `proof/fixture/editing.script` gains steps for a save made conditional on a real revision, a conflict and each of its three exits, a retry that keeps its key, a draft written, checked (`Current`, `Stale`, `Foreign`) and restored into a second session, a discarded draft, and a read-only session in which every mutating verb is refused and a save still completes; the desktop program, `proof/wasm.mjs` and `proof/native.c` produce `editing-expected.json` byte for byte.
- B3. Every new argument is refused at its bounds on every host (an empty and a 257-byte revision and account, a confirmed outcome without a revision, a draft one byte too large), with nothing changed.
- B4. **Across a restart on each target**: the desktop program writes a draft record to a file in one process and restores it in a second; the Node host does the same across two instantiations of the module.
- B5. `proof/run.sh` passes for `desktop`, `node`, `chrome`, `native`, `native-asan`, `header-check` and `reads-check`.

**Implementation summary.** Committed as `f1c2ba2`, corrected by `f4e8306`. A session's controller starts unsaved with no base; the host says how the document stands with `state_save_restart(saved, has_base, base, now)`. New exports beside it: `state_save_base`, `state_save_rebase`, `state_save_draft_discard`, `state_draft_length` and `state_draft`, `draft_check` (no handle), `state_draft_restore` (atomic), `state_set_read_only` and `state_read_only`; `state_save_begin` also writes the retry key, and `state_save_finish` and `state_save_copy` take a revision. 62 exports in all. Statuses `READ_ONLY` 22, `INVALID_HOST_REVISION` 23, `INVALID_ACCOUNT_ID` 24, `DRAFT_TOO_LARGE` 800 to `DRAFT_MALFORMED` 803; verdicts 1 to 3. `proof/fixture/editing.script` grows from 40 to 49 steps and 52 verbs, and the desktop program, `proof/wasm.mjs` and `proof/native.c` still produce `editing-expected.json` byte for byte.

**What testing and review changed.** The first build let `state_save_restart` cover change events that were still queued and recorded only the rest of a folded event afterwards, a rule the brief had not asked for and the implementer added to both hosts. The rolling review built the sequence that breaks it: at a full queue a later host change folds into an earlier local entry and keeps its local origin (ADR-094), so the controller was told of a local edit that never happened, cleared a failure, armed autosave and turned a confirmed document unsaved. The rule was removed, not repaired: `state_save_restart` refuses with `SAVE_NOT_CURRENT` while events are queued, `SaveController.record` stays strict, and a Blood host drains before it restarts (`f4e8306`, ADR-106's last sentences). The same review found the controller's start time and the C host's `reject 22` unpinned.

**Outstanding issues.** The surface is frozen at 6 until the real bridge (AR1-08) unless a decision reopens it.

## The eighth architectural review, P3-06, P3-05, P3-07, proof ABI 6 and PG-06 — the chunk, reviewed item by item

The seventh chunk worked under rule 13 of the tracker, the second of Phase 3, and the first worked by `.agent/prompts/PROTOCOL.md` (working rules 28 to 34): each item reviewed while the next was built, two implementers side by side, one slim testing pass, fuzzing only what a change can reach. PG-06's entry is in the [playground history](playground.md). The eighth architectural review ran in the design stage; its outcome is in the tracker's table of reviews.

**What the design stage decided.** The three items are one subject, what a host may write and when. The controller of the last chunk carries drafts and conflicts by gaining two facts (the host's revision as the base of the next write, and the key of the present chain of attempts) and two calls (`rebase`, `draft_discarded`); a draft is a versioned record the core writes and reads and the host stores; read-only is one flag of the policy and five early refusals. Decided as ADR-101 to ADR-107. The property's model and its invariants were written and walked by hand before the first brief (rule 3 of the protocol), and the lead probed the controller's new rules with a small tape-driven test in a scratch copy. Nothing was cut from the chunk.

**Acceptance criteria.**

- X1. `blood test` and `blood test --release` (whole workspace), `blood check`, `blood lint` with zero findings; the proof targets of B5; the playground build and both checks.
- X2. Every property fuzzed for five minutes on the final Blood sources.
- X3. An injected-bug sweep over every condition, early return, guard and fallback in the non-test code the chunk changed (Blood, C, JavaScript): every survivor has a test or a one-line reason.
- X4. The engine measurements of the typing path against `.agent/measure/a265b99/`: no shared row slower by more than 20% after a rerun.
- X5. `docs/comparison.md` regenerated, with rows for drafts, conflicts and read-only.
- X6. Neon's final review: every dimension at 9 or more, no open finding, `APPROVED`.

**Verification.** Input hashes of the final tree (`430cb90`): Blood sources `d6e0350802faf5236071ffeec004439caa82172f913b8f25c61b23725dc8fb03`, proof inputs `8a748ce74e9da43e0ac04ab88bd41bab317d07bb5943f0dfacb032a632507761`, playground `a5f9c6f47cba24d447d4f8cd47fa2a8e6d669ac57b931f5d8479b212b393b92a`. The baseline at `e9fcedf` was not rerun: its three hashes equalled the ones the chunk before had verified (534 tests, 1,949 and 2,646 checks).

| Check | Result | Ran on |
| --- | --- | --- |
| `BLOOD_NO_VERDICT_CACHE=1 blood test --release` | 575 of 575 | the final tree (the lead, and the final review in its own copy) |
| `BLOOD_NO_VERDICT_CACHE=1 blood test` | 575 of 575 in the testing pass; on the final tree 574 of 575 in a parallel run beside a fuzz job, the review and another program's tests (the timing test "select all scale converts every core block to heading and code in one transaction"), whose file then passed alone, 11 of 11, with `BLOOD_JOBS=1` | the tree of the testing pass and the final tree; between them only `core/save/property_tests.blood` changed |
| `blood check`, `blood lint` | clean, 0 findings | the final tree (the lead) |
| `proof/run.sh desktop`, `node`, `chrome`, `header-check`, `reads-check`, `native`, `native-asan` | pass | the tree of the testing pass, whose proof inputs equal the final tree's, and again by the final review on the frozen copy; `reads-check` once more by the lead |
| `playground/build.sh`, `node playground/check.mjs`, `node playground/browser-check.mjs` | pass; 2,320 and 3,040 checks | the final tree (the lead, and the final review) |
| `git diff --check` | clean | the final tree |
| The page in headless Chrome: a conflict, a stored draft and the read-only switch, each in dark and light at 1,280 px and 360 px | looked at by the lead (three of the twelve pictures) | the final tree |

Not run, by ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`; no Docker, simulator or emulator.

**The fuzz campaign** ran once over every property, five minutes each, four at a time on a frozen copy, as soon as the Blood sources were still (beside the page's implementation and the testing pass), on sources `ea45f29f…`. Another program's test runs shared the machine for the whole chunk (load average 15 to 70), so the cases are about two thirds of the last chunk's:

| Property | Cases | Result |
| --- | ---: | --- |
| a migration chain yields what its steps describe or changes nothing | 3,123 | pass |
| arbitrary bytes and mutated documents decode safely | 3,354 | pass |
| bridge operations match the core after each step | 1,655 | pass |
| cluster and host reads agree with a forward walk and scalar counts | 3,170 | pass |
| constructed extension values round trip with fixed canonical bytes | 1,209 | pass |
| edit sequences match IDs, text, marks and canonical JSON after each step | 351 | pass |
| escape spellings preserve every key and string in a tree | 1,443 | pass |
| member order and whitespace preserve trees and locate forbidden values | 844 | pass |
| random commands match a scalar model for availability selection marks and undo | 489 | pass |
| random composition keeps bytes in step with outside edits and one command per commit | 58 | pass |
| random history replays each retained snapshot across branches grouping and limits | 69 | pass |
| random navigation agrees with model stops and preserves every document and anchor | 151 | pass |
| random saves never report a confirmed document that differs from what the host stored | 927 | pass |
| random transactions agree with sequential edits check inverse redo and all mapped positions | 283 | pass |
| registry random registrations and validation agree with a JSON oracle | 254 | pass |
| replacement agrees with decode on generated, mutated and arbitrary bytes | 1,589 | pass |
| schema errors are reported exactly and only for well-formed JSON | 8,284 | pass |
| small limits accept exactly the edits whose canonical bytes fit | 473 | pass |
| small load limits count input bytes and canonical encoding never grows | 1,370 | pass |
| unrecognized content survives edits and refusals byte for byte | 206 | pass |

20 of 20 passed, 29,302 cases. After it only test files changed. `properties.py` against the campaign's tree listed one property, the save property, whose own file the last fix-up changed; it ran again alone for five minutes on the final sources (`d6e03508…`): 1,454 cases, pass. The other nineteen results stand.

**The rolling reviews** (a fresh reviewer per item, on an export of the staged tree, while the next item was built) and what each found:

| Item | Findings | Closed in |
| --- | --- | --- |
| P3-06 and P3-05 in the core | No defect in the code. The save property could not draw an arrival before its report, a repeated arrival, or a restart from a draft on a living controller (Medium); three unpinned cases | `7f56ea7`, test-only, at once in a worktree |
| P3-07 in the core | No leak. The bridge's read-only statuses were unpinned (Medium); nothing showed that the refusal comes before a command's hooks (Low) | `f1c2ba2` (steered into the implementer then writing the bridge), `f4e8306` |
| Proof ABI 6 | **High**: a restart that covered queued events, and a fold sliced afterwards, told the controller of a local edit that never happened. Two unpinned statuses | `f4e8306` |
| PG-06 | **High**: a refused composition in a read-only session froze the caret and typing. Medium: a cut wrote the clipboard before the core refused. Seven unpinned behaviours. The testing pass added three defects of the simulated host | `0ae1f82` |

Both Highs were found within fifteen minutes of the item landing and fixed before the final review started, which is what the rolling review is for: the final review then found nothing.

**Injected bugs.** The lead, by exact replacement against the test files that name each behaviour: 24 in `core/save/` (22 caught, 2 equivalent), 21 in the read-only checks (all caught), 29 in the bridge (28 caught, one equivalent in code since removed). The fix-ups: 8 controller mutants against the strengthened property, 39 on the bridge (38 caught, one equivalent), 30 on the page, 4 against the read-only save property, all caught. The page's implementer: 146 (145 caught, one equivalent). The testing pass: 985 over every condition, early return, guard and fallback in the non-test code of the chunk (Blood, C and JavaScript): 933 caught, 7 refused by a compiler and retried in another form, 45 survivors of which 24 got a test or a stronger check and 21 are equivalent or unobservable, each with its reason. The final review: 71 of its own (69 caught, 2 equivalent in a test host's own assertions) and 12 against the properties alone, all caught.

**Measurements** (release mode on the development Mac; the full tables are in `docs/comparison.md`, the raw runs in `.agent/measure/cd969df/`). Of 239 native rows shared with the last chunk's saved run, 15 moved by more than 20% in the first run; each was rerun three times on both trees, alternating. One was then still slower, redoing a group of 16,000 Backspaces (4.208 against 6.208 µs); seven more alternating runs on each tree gave 3.7 to 6.6 µs on the old tree and 3.6 to 6.9 µs on the new one (medians 6.292 and 5.209), so it is the row's own spread and no shared row is slower.

| What | Note | Article | Report |
| --- | ---: | ---: | ---: |
| A typed key, before (`a265b99`) | 1.041 µs | 1.291 µs | 1.667 µs |
| A typed key, after | 0.959 µs | 1.292 µs | 1.625 µs |
| A key refused in a read-only session | 12 ns | 12 ns | 12 ns |
| A snapshot wrapped as a draft record | 0.958 µs | 9.750 µs | 104.333 µs |
| A draft record decoded | 4.083 µs | 40.667 µs | 555.583 µs |
| The verdict on a draft's scope | 7 ns | 7 ns | 7 ns |
| A save begun and confirmed with a revision | 4 ns | 5 ns | 4 ns |
| `rebase` | 5 ns | 5 ns | 5 ns |

The Wasm module is 715,879 bytes as built on the Mac (179,381 with Brotli), 6.3% more than ABI 5; the served size is in `docs/comparison.md`. A key in the page in Chrome measured between 1.0 and 3.1 ms on both the old and the new page over twelve alternating runs, by what the other program was doing at that moment; a sampling profile gave the same time in every function of both pages within 2%.

**The final review** (one round, a fresh Neon on a frozen copy of the whole chunk): `APPROVED`. Every criterion met; thirteen dimensions at 9 or 10 (maintainability, readability and performance at 9, the rest at 10); no `Critical`, `High`, `Medium` or `Low` finding. One suggestion, R1-01 (a `compositionstart` in a read-only session followed by neither `input` nor `compositionend` would leave the page's note of a refusal set until the next paint): declined, since no browser sends that sequence and the next paint clears it. The review agreed with the lead's reading of the two measurements above and said to tick P3-05, P3-06 and P3-07 and to leave P3-04 open.

**Checkboxes.** P3-05, P3-06 and P3-07 are ticked. P3-05: a draft is written by one process and restored by another on macOS (the desktop proof, through a file) and by a fresh WebAssembly instance and a reloaded browser tab; its weakest part is that durable storage is the host's by design. P3-06: the atomic check is the store's; the library makes a host able to do it, and the model store of the property and the page's simulated server apply it. P3-07: every command, transaction, composition, undo, redo and host update is refused; "shortcut" is a command on a Blood host (custom shortcuts are P4-06) and real keys in Chrome. P3-04 stays open until a Blood host has a lifecycle (P4-03); the draft that survives a close now exists.

**Time.** 17:34 to 21:30 on 2027-01-01, against a target of two to two and a half hours. Design with the eighth review 19 minutes; implementation with its rolling reviews and fix-ups 75 (five items, two of them side by side); the testing pass 99, of which 17 with the laptop asleep under a closed lid; the gate 29 (two measurements repeated, one test-only fix-up, the review itself 16); closing 14; just under four hours in all. The design, the implementation, the gate and the closing met their targets and the one review round was enough. The testing pass did not: its sweep of 985 injected bugs ran beside another program's tests, and a finished page fix waited 75 minutes for it. What the protocol changed for the next chunk is in the tracker's chain table.
