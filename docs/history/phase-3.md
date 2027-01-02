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

## The fragment and the one command that inserts it

P3-09 and P3-10 both need a piece of a document that is not a document, and ADR-087 had scheduled one command that inserts it. This part has no line of its own in `requirements.md`; it is the base of the two entries after it and carries the paste half of P2-12 ("disabling a feature blocks … paste").

**Decisions.** ADR-108 (the fragment: a validated document and two flags, fresh IDs on insertion, unknown content carried untouched), ADR-109 (its stored form, a versioned envelope, and the one invariant: every core link in a fragment passes `Href`), ADR-110 (the one command, rules R1 to R4, and `conform`, which downgrades by the policy), ADR-111 (the loss report, thirteen counts and never text, and plain text with labels).

**Considered and rejected**: a `Document` as the fragment (a document has attributes of its own and no open ends); block IDs that travel into the target (two blocks in two documents would share one identity that a host keys anchors on); renumbering a copied fragment `f1…fn` for canonical bytes (renumbering can push a document at the size limit past it); a registry check inside decoding or paste (it would break the lossless round trip of unknown and legacy content; `Registry.validate_fragment` is the opt-in check); merging an open end into the target's tail (the first draft: it turned the last block of a cut back into the wrong type; the slice's block wins on the right, as in ProseMirror's replace); plain text taken from a code fragment pasted into code (its unknown marks and nodes would be lost); a report that names what was lost (ADR-020: counts by kind only); dropping `Transaction.issued` from equality (two transactions that leave different ID sources are not equal).

**Acceptance criteria.**

- F1. `Loss`, `LOSSES`, `LossReport`, `Fragment`, `Sanitized`, `FragmentError`, `encode_fragment`, `decode_fragment`, `Fragment.from_plain_text`, `Fragment.to_plain_text`, `Registry.validate_fragment` and the three constants exist with the names of ADR-108, ADR-109 and ADR-111; a second package uses each.
- F2. The report counts every kind alone and together, saturates and never wraps, holds no text, and `keeps_text` is false exactly for `Script`, `Embed` and `DisabledExtension`.
- F3. `encode_fragment` writes the exact bytes of ADR-109, and `decode_fragment(encode_fragment(f)) == f` with an empty report for an empty fragment, an open run, whole blocks of every core type and unknown marks, nodes, blocks and attributes, byte for byte.
- F4. Every refusal of the envelope has its exact error, one row each: the size before parsing at the real limit and one byte past it; malformed JSON; not a fragment (a draft record, a bare document); another version; each member missing, twice, of the wrong type; an extra member; document-level attributes; an open flag its end block cannot carry; a document that fails to load with its `LoadError`. Members in any order are accepted, and the format and the version are judged before a malformed rest.
- F5. **Every core link in a fragment passes `Href`**: each kind of failing destination loses the mark, keeps the text and the other marks and counts one `UnsafeUrl` per link extent; a safe link keeps its other attributes; the rule reaches inline nodes and the inside of unrecognized blocks; runs left with equal marks are merged and the result passes the invariant checker.
- F6. Plain text: one U+000A between blocks, a hard break U+000A, the labels of an inline node and an unrecognized block as before, **a divider `---`**; the same walk for a document, a fragment and a registry; no other expectation of an existing test moves.
- F7. `from_plain_text` makes one paragraph per line for each terminator and their mixes, an empty fragment for empty text, both ends open, and `TooLarge` at the real limit; `from_plain_text(t).to_plain_text()` is `t` with its terminators as U+000A.
- F8. Nothing mutates its source; every new public read is in `core/reads_tests.blood`; a scale test bounds `from_plain_text` and `seal`.

- C1. `Command.insert_fragment`, `Command.Id.InsertFragment`, `Fragment.conform`, `EditorState.selection_fragment` exist as briefed; the command names no feature.
- C2. R1 to R4 of ADR-110, one table row per case: a gap before, after and between atomic blocks and an empty document; a code target with a code fragment (unknown marks and nodes kept), a rich fragment, a divider and an unrecognized block; an inline fragment at the start, middle and end of each core text type; every combination of open and closed ends at offset 0, in the middle and at the end; an empty paragraph, an empty heading and an empty list item as the target; content crossing the code line in both directions with the caret measured after the conversion; a selection within one block, across blocks and over atomic blocks deleted first, with every decision read after the deletion.
- C3. One transaction: one inverse that restores the exact bytes and the selection, one change event of origin `Command` with the revision advanced by one, a history entry of its own, pending marks cleared, fresh unique IDs for every inserted block and every nested child, and the ID source advanced.
- C4. Refused with the state, the queue and the history unchanged: `ReadOnly` first, `Composing`, `NoSelection`, `NothingToChange` (an empty fragment, also over a selection; a fragment the policy empties; an insertion with no effect), `Refused(Step(_, DocumentTooLarge))` at the real limit, and `conform`'s `TooLarge`.
- C5. `conform` is pure and idempotent and drops exactly what the policy disables, one row per feature and kind of content, counted by kind; the inside of an unrecognized block is untouched; hiding a feature changes nothing; `run` cannot insert a disabled feature.
- C6. `selection_fragment`: open exactly where an end is a text offset; `None` for a collapsed selection and for a range that covers nothing; unknown content copied byte for byte; a stored unsafe link stripped and counted; the document unchanged.
- C7. **Cut then paste in place** restores every block's kind, attributes, text and marks for a range whose two ends are text offsets when the caret's block after the cut is not code and the range holds no stored link that fails the check (a copy strips it, ADR-109), and for a selection of atomic blocks whose neighbour after the cut is not an empty text block or a code block (a table of ranges, and the command property). The four places where it is not an inverse are each pinned by a test and written in `docs/interchange.md`: an atomic block cut from beside an empty text block (R3c puts it in that block's place), content pasted into a code block (R2 makes it that block's text, with no line added at a closed end), a marked U+000A of an unselected code tail that a join across the code line turns into a hard break, and a cut that joins a base character and a combining mark into one cluster (the caret then stands on a cluster boundary, not where the cut content was; the testing pass found it).
- C8. The command property places a drawn fragment by a model of R1 to R4 under a drawn policy and checks undo; every property that drives an `EditorState` and draws commands draws this one.
- C9. `insert_fragment` is in the table of `core/edit/read_only_tests.blood` if it adds a public function that takes `mut state`; the count is asserted by the command in that file.

**Implementation summary.** Committed as `bceaf5d` (the fragment, the envelope, the report, plain text) and `f5a2856` (the command, `conform`, the selection's fragment); corrected by `43c7b4c` and `831b3f5`. `core/fragment/` holds `Fragment` (private fields; `blocks`, `open_start`, `open_end`, `to_plain_text`, `from_plain_text`), its one private constructor `seal`, `encode_fragment` and `decode_fragment` with `FragmentError`, and `Loss`, `LOSSES` and `LossReport`. `seal` walks every run and inline node, inside unrecognized blocks too, and removes a core link whose stored destination the link read would refuse; the test is one function, `destination` in `core/model/link.blood`, shared with the link read and the HTML writer. `core/command/fragment.blood` holds `selection_fragment`, the placement by R1 to R4, and the fresh IDs from a local cursor over the state's ID source; `core/command/conform.blood` holds `Fragment.conform(policy)`. The command is one transaction with one inverse, one change event and a history group of its own. Plain text gained one label: a divider is `---`.

| Behaviour | Where it is tested |
| --- | --- |
| The envelope's exact bytes, its round trip with unknown content, every refusal in its order | `core/fragment/envelope_tests.blood` |
| Every kind of failing link destination, in runs, in inline nodes and inside unrecognized blocks; a padded destination; merged runs | `core/fragment/fragment_tests.blood` |
| The report: each kind alone and together, saturation, `keeps_text` | `core/fragment/report_tests.blood` |
| Plain text: separators, labels, the divider, each line terminator and their mixes, the size limit | `core/plain_text_tests.blood`, `core/fragment/fragment_tests.blood` |
| R1 to R4 by table; one inverse, one event, fresh IDs; every refusal with nothing changed | `core/command/fragment_tests.blood` |
| `conform`: one row per feature and kind of content, idempotence, the inside of an unrecognized block untouched | `core/command/conform_tests.blood`, `core/command/policy_matrix_tests.blood` |
| Cut then paste in place over every pair of ends of small documents; the four documented exceptions | `core/command/fragment_tests.blood` |
| A drawn fragment placed by an independent model of R1 to R4 under a drawn policy, with undo | `core/command/property_tests.blood` (and drawn by the compose, history and save properties) |
| Scale: 200,000 short lines built and 20,000 failing links removed in linear time | `core/fragment/fragment_tests.blood` |

**What testing and review changed.** The first build of `seal` judged a destination with `Href.from_str`, which trims: a destination padded with white space stayed in the fragment although the link read refuses it. The item's review found it within ten minutes (High); the fix made the three judges of a destination one function. The review of the command found a loss counted twice for the marks of a dropped extension node and two of the exceptions to cut-then-paste unpinned. The testing pass found the fourth exception (a cut that joins a base character and a combining mark). A transaction that splits a block and joins the new half away consumed an ID that undo re-creates: `Transaction.issued` remembers the cursor so that the ID is never handed out again.

**Outstanding issues.** `Command.losses` is a preview without a registry: it still counts `CodeTarget` for a paste that a hook then vetoes. A marked U+000A of a code tail loses an extension mark at a join across the code line, as it has since Phase 2 (ADR-077).

## P3-08 — Sanitization, and P3-09 — HTML and plain text

**Requirements.** "Sanitization — Enforce allowlists for elements, styles, URLs, and embeds on paste, import, render, and export; strip scripts and unsafe URLs while keeping unknown data inert." "HTML and plain text — Import/export a defined HTML subset and extract plain text with block separators and non-text labels; report skipped or flattened items without mutating the source document."

**Decision.** ADR-112: one tolerant reader whose allowlists are sorted tables and which can build only core blocks and marks, so there is no separate sanitizing pass that could be skipped; one writer that emits only what the reader accepts. ADR-109's `seal` is the backstop for links. The two items are one entry because they are one piece of code: nothing unsanitized is importable.

**Considered and rejected**: a general HTML parser with a sanitizer behind it (two passes, and the second can be forgotten); the adoption agency and foster parenting (marks are what the open stack says; scheduled with office-markup cleanup for P5-08); removing a raw NUL (removal glues two halves of a tag together; it becomes U+FFFD); `head` as a neutral container (Word writes XML text there); storing attributes (they are scanned and never kept, so there is no attribute bound to exceed); a hash table for names (ADR-021: sorted tables and binary search); a round trip promised for "every fragment of core vocabulary" (the first wording; the implementer stopped twice on it, and the domain is now written out exactly); an export cut at a size limit (it is never cut; importing one past 16 MiB is `TooLarge`).

**Acceptance criteria.**

- H1. `import_html`, `export_html`, `Document.to_html`, `Exported`, `HtmlError` and the two constants exist as briefed.
- H2. The tokenizer: every construct of ADR-112 by table (tags in any case, attributes quoted with either quote or not, duplicate and valueless attributes, comments of every malformed shape, doctype, CDATA, processing instructions, void and self-closing elements, raw-text elements closed and unclosed, a tag or a reference cut off at the end of input), and no input traps.
- H3. Character references: decimal and hexadecimal at their boundaries (NUL, surrogates, past U+10FFFF, 0x80 to 0x9F), all 253 named references against a generated table and ten written out by hand, an unknown name and a missing semicolon left literal; a raw NUL is U+FFFD.
- H4. Each allowlisted element and style maps as ADR-112 says, one row each, including Google Docs's `<b style="font-weight:normal">`, a list directly inside a list, `li` holding `p`, a task's checkbox, `dir` and `lang` in any case, nested `a`, and white space in normal flow, under `pre` and under each allowlisted `white-space`.
- H5. **Nothing outside the allowlist comes through**: scripts, styles and every raw-text element with their content; every embed with its subtree; `head`; event-handler and other attributes; a nested `template`; each unsafe URL scheme with its case and white-space variants and references inside the attribute. Each is counted by kind, and the count never holds text.
- H6. Bounds as typed errors at their real values and one past: input bytes, open elements, the result's size; nothing is truncated.
- H7. The writer emits only what the reader accepts and escapes text and attribute values (a table of text that looks like markup, in text and in an `href`); a stored unsafe link, an unrecognized mark, node and block are written as ADR-112 says and counted; the source is unchanged.
- H8. **The round trip is a property**: for a generated fragment in the writer's domain (ADR-112), `import_html(export_html(f))` has the blocks of `f` and an empty report; for generated tag soup the import never traps, every link passes `Href`, every block is core vocabulary, the invariant checker passes and importing the export of an import gives the same blocks.
- H9. Linear: a scale test over input size, over nesting at the depth limit and over many unclosed elements.

**Implementation summary.** Committed as `0286e56`; corrected by `9414f20`, `9fea32c` and `0a11c23`. `core/html/` has eight source files and names nothing above the fragment: `token.blood` (tags, attributes, comments, raw text), `reference.blood` and the generated `entities.blood` (253 named references, the C1 map), `allowlist.blood` (elements, styles, void, raw-text and embed tables), `build.blood` and `import.blood` (an iterative tree builder with an explicit stack of at most 256 open elements), `skip.blood` (one bounded stack of what a browser would have open inside skipped content), `export.blood`. **The reader never shows more than a browser**, meaning Chrome parsing the same bytes as a document with scripting off or on: text or a link that either parse keeps in raw text, in a `template` or inside a dropped element does not reach a fragment. The rule is held by differential testing (about eleven million generated inputs; the generators are kept in `.agent/tools/html-oracle/`), not by proof. `import_html(bytes) -> Sanitized fails { HtmlError }` refuses input over 16 MiB before parsing, input that is not UTF-8, more than 256 open elements and a result over the format's limit; it never truncates. Scripts, styles and the other raw-text elements go with their content; every embed goes with its subtree; a table becomes one paragraph per cell; any other element loses its tag and keeps its text; each is counted by kind. `export_html(fragment) -> Exported { html, report }` and `Document.to_html()` write one element per block and marks in one fixed order, and escape text and attribute values. **"Render"** is a view's and waits for Phase 4: what exists for it is that the link read gives a destination only when it passes `Href`, and that unknown content is a label.

| Behaviour | Where it is tested |
| --- | --- |
| The tokenizer's constructs by table; input cut off at every point; no trap | `core/html/token_tests.blood` |
| Character references at their boundaries, all 253 names against the generated table | `core/html/reference_tests.blood` |
| Each allowlisted element and style; Google Docs's wrapper; lists in lists; a task's checkbox and its barriers | `core/html/allowlist_tests.blood`, `core/html/style_tests.blood`, `core/html/list_tests.blood` |
| Nothing outside the allowlist comes through: scripts, raw text, embeds, `head`, attributes, every unsafe scheme with its variants | `core/html/sanitize_tests.blood` |
| White space in normal flow, under `pre` and under each allowlisted `white-space` | `core/html/whitespace_tests.blood` |
| Each bound at its value and one past | `core/html/bounds_tests.blood` |
| The writer: escaping, mark order, lists, `hr` attributes, marked breaks, unsafe and unknown content counted | `core/html/export_tests.blood` |
| The round trip in the writer's domain, and tag soup that stays in the subset | `core/html/property_tests.blood` |
| Linear time over input size, nesting, unclosed elements and repeated unclosed script comments | `core/html/scale_tests.blood` |

**What testing and review changed.** The item's review attacked the reader with mutation-XSS shapes, split and entity-encoded schemes and hostile attributes and found no leak of markup or of an unsafe link. It found two Mediums of another kind: a task's checkbox was claimed across a heading, a `pre`, a quote or a list inside the item, and the writer trimmed a destination where `seal` did not. The fix-up's audit of the siblings then found script source coming through as plain text in three shapes (after a nested `<!--<script>`, after an end tag with `>` in a quoted attribute, and CDATA inside skipped SVG), and fixed the head skip and the `--!>` comment ending. That fix-up's comment search ran to the end of the input at every `<!--` inside raw text; the testing pass found the quadratic time (64,000 copies of `<script><!--</script>` did not finish in 30 seconds) and fixed it with a scale row. **The final review then found two leaks in the same fix-up's code**, which no independent reviewer had read: `</head>` inside a `template` ended the head skip, and a dropped element opened in the head was forgotten at `<body>` (High); `<svg><title>` was read as raw text, so script source after it came through as a bold link (Medium), against the documents' own claim. The fix replaced the four variables that tracked skipping with one stack of what a browser has open, and checked the reader against headless Chrome's parser on 6.8 million generated tag sequences: the old reader showed something Chrome hides on about 30,000 of them, from seven distinct causes, the new one on none. **The second round broke the new stack twice**, where that check had not looked: with scripting on a `noscript` is raw text and ends at the first `</noscript`, even inside a comment or an attribute (the check had used `DOMParser`, which has scripting off), and a `frameset` after a NUL or white space still replaced the body in Chrome while the reader, asking its own document, read on. A `noscript` is now left only by the end tag at the first `</noscript` after it, and a `frameset` ends the read. **The third round broke what that fix had added**, both times between two stretches of skipped content: a table opened inside a skipped `head`, `svg` or `math` was forgotten when the skip ended, and an early stop kept a link over a blank that a `frameset` further on would have removed. Every way out of a skip now passes one place that hands the open tables over, and whenever the read ends early what was read is discarded unless it holds a character a browser certainly counts as content. The lead's first wording of that test was false for references the reader leaves undecoded (`&Tab;`), which the remediator found with the oracle before applying it; the remediator also found the end of the input inside a `noscript` by itself. In all three rounds every input was deliberately malformed markup that showed allowlisted text or a checked link; none produced anything outside the allowlist, an unsafe URL, a panic or more than linear time, and the ordinary pages the reviewers fed it (49) kept their content.

**Outstanding issues.** The reader can show less than a browser, never more: where it cannot tell what a browser has open inside skipped content it drops the rest of the input; a `frameset` ends the read; an early stop discards what was read when no certain content came before it; and twelve shapes of valid or nearly valid HTML lose what follows them (`docs/interchange.md`, "Skipped content"). The report does not tell any of this apart from a dropped element. The rule itself is as good as the inputs it was checked with: whoever changes `core/html/skip.blood` runs the kept generators against Chrome in both modes. The adoption agency and office-markup cleanup are P5-08. HTML nested deeper than 256 open elements, or skipped content deeper than 256 stack entries, is refused whole.

## P3-10 — Clipboard

**Requirement.** "Clipboard — Support copy, cut, paste, and plain-text paste as atomic transactions; prefer validated editor fragments, then sanitized HTML, then plain text; failed cuts leave source intact."

**Decision.** ADR-113: three calls on the state, and the core has no clipboard: the host hands over the flavours it has and gets back the transaction.

**Considered and rejected**: three paste calls that the host orders (every host would then choose its own preference); retrying a refused paste with a poorer flavour (it would hide a read-only session or a full document behind a worse result); an error for a flavour that does not validate (a clipboard is written by any program; the flavour is skipped); `copy` as the name (Blood reserves it: `copy_selection`).

**Acceptance criteria.**

- K1. `Clip`, `Cut`, `Pasted`, `Flavour`, `EditorState.copy_selection`, `cut`, `paste` and the three `Editor` forwarders exist as briefed (Blood reserves the method name `copy`).
- K2. `copy_selection` returns three flavours of one fragment (the envelope decodes to the selection's fragment, the HTML imports to its blocks for core vocabulary, the text is its plain text), `None` for nothing selected, works in a read-only session and during a composition, and changes nothing (bytes, selection, revision, queue, history).
- K3. `cut` is one transaction equal to `delete_selection` with the clip of the state before it; a refused cut (read-only, composing, nothing selected) returns no clip and changes nothing.
- K4. `paste` uses the first flavour that validates and has something to insert: a table over present, absent, invalid and empty flavours in every combination, with `flavour` and the merged report; with none usable `NothingToChange`, or `Refused(Step(0, DocumentTooLarge))` when a present flavour was refused for its size.
- K5. `ReadOnly`, `Composing` and `NoSelection` are answered before any flavour is decoded (a read-only paste of garbage is `ReadOnly`); a refusal of the engine is final and no poorer flavour is tried (a fragment too large with a small text beside it is refused).
- K6. A paste under a policy downgrades and reports (P2-12's paste half on Blood on macOS): each feature disabled in turn with a fragment and an HTML flavour that uses it.
- K7. `cut` and `paste` are rows of the read-only table with the asserted count; `copy_selection` is in the reads inventory; the command, compose and save properties draw copy, cut and paste.

**Implementation summary.** Committed as `95e8c03`; corrected by `831b3f5`. `core/clipboard/clipboard.blood`: `EditorState.copy_selection() -> Option<Clip>` gives the envelope, the HTML and the plain text of one fragment with two reports, and is a read. `cut(registry)` builds the clip, then runs `delete_selection` as one transaction; a refused cut returns no clip. `paste(fragment, html, text, registry)` answers `ReadOnly`, `Composing` and `NoSelection` before it decodes anything, then uses the first flavour that validates and has something to insert, and returns which one with the merged report. With nothing usable it is `NothingToChange`, or `Refused(Step(0, DocumentTooLarge))` when a flavour that was present was refused for its size. `Editor` forwards all three.

| Behaviour | Where it is tested |
| --- | --- |
| The three flavours of one copy agree; copy is a read in every state | `core/clipboard/clipboard_tests.blood`, `core/reads_tests.blood` |
| Cut equals `delete_selection` with the clip of the state before it; a refused cut changes nothing | `core/clipboard/clipboard_tests.blood` |
| The choice of flavour over present, absent, invalid, empty and too large, in all 125 combinations | `core/clipboard/clipboard_tests.blood` |
| The early refusals before any decoding; a refusal of the engine is final | `core/clipboard/clipboard_tests.blood`, `core/edit/read_only_tests.blood` |
| A paste under a policy: each feature disabled in turn, by envelope and by HTML | `core/clipboard/clipboard_tests.blood` |
| Copy, cut and paste drawn by the command, compose and save properties | `core/command/property_tests.blood`, `core/command/compose_property_tests.blood`, `core/save/property_tests.blood` |

**What testing and review changed.** The item's review caught all fifteen of its injected bugs and found the preview of a paste into code counting a loss when nothing is inserted, and a model in the property that could stop the test instead of comparing. The lead added the size refusal: a paste of 20 MiB that did nothing gave `NothingToChange`, and a host could not say why.

**Outstanding issues.** The three calls do not cross the bridge yet (proof ABI 7, next chunk), so the page still pastes plain text only. A Blood host with a system clipboard is P4-03.

## The ninth architectural review, P3-08, P3-09 and P3-10 in the core — the chunk, cut to the core on purpose

The eighth chunk worked under rule 13 of the tracker, the third of Phase 3, and the second worked by `.agent/prompts/PROTOCOL.md`. The ninth architectural review ran in the design stage; its outcome is in the tracker's table of reviews. **The chunk took its approved first cut in the design stage (ADR-114)**: the three items are built and verified in the core on Blood on macOS, with one scratch WebAssembly build; the bridge calls (proof ABI 7) and the page's part follow in the next chunk with P3-11, and no checkbox was ticked.

**What the design stage decided.** The three items are one subject, content that comes from outside the editor, and they share two things the core did not have: a fragment and one command that inserts it. Decided as ADR-108 to ADR-114. The HTML reader is the largest single piece of Phase 3, so the cut was taken before any code. Four briefs: the fragment first; then the command and the HTML reader side by side (the reader in a worktree); then the clipboard calls.

**Acceptance criteria.**

- X1. `blood test` and `blood test --release` from the root, `blood check`, `blood lint` with zero findings, `proof/run.sh` for `desktop`, `node`, `chrome`, `header-check` and `reads-check` pass on the final tree (`native` and `native-asan` only if `bridge/`, `proof/native.c` or `proof/fixture/` changed); the playground build and both checks pass unchanged.
- X2. Every property has a five-minute fuzz result on sources it still stands for.
- X3. A scratch WebAssembly build runs `import_html`, `export_html` and a paste under Node, and the module's growth is measured and recorded.
- X4. `compare/run.sh engine` shows no shared row slower by more than 20% after repetition; the comparison gains measured rows for HTML import and export, a paste and a copy, and the feature table rows for sanitization, HTML and the clipboard.
- X5. `docs/interchange.md`, `docs/architecture.md`, `docs/editing.md`, `docs/learnings.md` and `docs/comparison.md` describe what was built; no checkbox is ticked (ADR-114).

**Verification.** Input hashes of the final tree (`6eb84b3`): Blood sources `88b5752cd2425e70cff56c7b2dbd4b99e297494a3360e9dc14d3146d5a452cf9`, proof inputs `8a748ce74e9da43e0ac04ab88bd41bab317d07bb5943f0dfacb032a632507761`, playground `a5f9c6f47cba24d447d4f8cd47fa2a8e6d669ac57b931f5d8479b212b393b92a`. The last two equal the chunk's base: no file under `bridge/`, `proof/` or `playground/` changed. The baseline at `c6afd89` was not rerun: its three hashes equalled the ones the chunk before had verified (575 tests, 2,320 and 3,040 checks).

| Check | Result | Ran on |
| --- | --- | --- |
| `BLOOD_NO_VERDICT_CACHE=1 blood test --release` | 728 of 728 | the final tree (the lead, the remediator and the reviewer, each in its own copy) |
| `BLOOD_NO_VERDICT_CACHE=1 blood test` | 728 of 728, in a parallel run beside the campaign and the review | the final tree (the lead) |
| `blood check`, `blood lint` | clean, 0 findings | the final tree |
| `proof/run.sh desktop`, `node`, `chrome`, `header-check`, `reads-check` | pass | the final tree |
| `playground/build.sh`, `node playground/check.mjs`, `node playground/browser-check.mjs` | pass; 2,320 and 3,040 checks; the module is 735,954 bytes | the final tree |
| `BLOOD_JOBS=1 BLOOD_NO_VERDICT_CACHE=1 blood test core/html/scale_tests.blood` | 10 of 10, the slowest 10.9 s of the 30 a test may take in debug mode | the final tree (the remediator) |
| `git diff --check` | clean | the final tree |
| The page in headless Chrome with the new module, dark and light at 1,280 px and at a narrow width | looked at by the lead on the tree of the first review round; the page's own files and the module's size are unchanged since | the tree of round 1 |

On the trees of the earlier review rounds the same suites ran with 705, 715, 718 and 724 tests. Four times one timing test named "… scale …" in `core/edit/scale_tests.blood` (a file the chunk did not touch) failed in a parallel run beside a campaign, a review and Chrome, and each time its file passed alone with `BLOOD_JOBS=1`; on the final tree none failed. One scale test of the chunk's own did fail for a reason: the first fix-up of the reader's skipping added five rows to "HTML scale for mixed markup, repeated deep trees and unmatched tags", which in debug mode went from 18 seconds past the limit of 30 (in release mode from 3 to 4, so nothing had become slower). Its rows are now spread over several tests, none removed or resized, and the scale file runs in debug mode in the brief of whoever adds a row.

Not run, by ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`; no Docker, simulator or emulator. `native` and `native-asan` were not run: nothing under `bridge/`, `proof/native.c` or `proof/fixture/` changed.

**The fuzz campaign** ran over every property, five minutes each, five at a time on a frozen copy, and ran again in full after each change to non-test Blood: five times in all (on the sources of the testing pass, then four properties after the sweep's tests, then all 21 on each of the three trees the reader's fixes produced). Every run passed. The HTML property is new, which makes 21; these are the cases on the final sources (`88b5752c…`):

| Property | Cases | Result |
| --- | ---: | --- |
| a migration chain yields what its steps describe or changes nothing | 3,603 | pass |
| arbitrary bytes and mutated documents decode safely | 4,781 | pass |
| bridge operations match the core after each step | 2,220 | pass |
| cluster and host reads agree with a forward walk and scalar counts | 6,941 | pass |
| constructed extension values round trip with fixed canonical bytes | 1,789 | pass |
| edit sequences match IDs, text, marks and canonical JSON after each step | 747 | pass |
| escape spellings preserve every key and string in a tree | 1,827 | pass |
| HTML random core fragments round trip and arbitrary tag soup stays in the subset | 7,132 | pass |
| member order and whitespace preserve trees and locate forbidden values | 1,044 | pass |
| random commands match a scalar model for availability selection marks and undo | 983 | pass |
| random composition keeps bytes in step with outside edits and one command per commit | 60 | pass |
| random history replays each retained snapshot across branches grouping and limits | 196 | pass |
| random navigation agrees with model stops and preserves every document and anchor | 320 | pass |
| random saves never report a confirmed document that differs from what the host stored | 1,284 | pass |
| random transactions agree with sequential edits check inverse redo and all mapped positions | 439 | pass |
| registry random registrations and validation agree with a JSON oracle | 542 | pass |
| replacement agrees with decode on generated, mutated and arbitrary bytes | 2,285 | pass |
| schema errors are reported exactly and only for well-formed JSON | 12,944 | pass |
| small limits accept exactly the edits whose canonical bytes fit | 737 | pass |
| small load limits count input bytes and canonical encoding never grows | 2,009 | pass |
| unrecognized content survives edits and refusals byte for byte | 257 | pass |

21 of 21 passed, 52,140 cases.

**The rolling reviews** (a fresh reviewer per item, on an export of the staged tree, while the next item was built) and what each found:

| Item | Findings | Closed in |
| --- | --- | --- |
| The fragment | **High**: `seal` kept a link whose destination was padded with white space, which `Href.from_str` trims and the link read refuses. Two untested cases | `43c7b4c`, at once in a worktree |
| The command | No High or Medium. A loss counted twice for the marks of a dropped extension node; two exceptions to cut-then-paste unpinned; the property did not draw cut and paste. One finding declined (`Transaction.issued` stays part of equality, ADR-110) | `95e8c03` (steered into the implementer then writing the clipboard calls) |
| HTML | No leak of markup or of an unsafe link. Two Mediums: a task's checkbox claimed across a heading, `pre`, quote or list inside the item; the writer trimmed a destination where `seal` did not. The fix-up's audit found script source coming through as plain text in three shapes | `9414f20` |
| The clipboard | Four Lows: a loss previewed for a paste that inserts nothing; a model that could stop the test; a fragment cloned where it could be moved; and the lead's own: a paste too large to read answered `NothingToChange` | `831b3f5` |

The testing pass found two more (and the final review, below, what the HTML fix-up had let through): a fourth place where cut then paste is not an inverse (pinned, ADR-110 and criterion C7 reworded), and a quadratic search that the HTML fix-up itself had added to the raw-text scan (`9fea32c`).

**Injected bugs.** The implementers: 105 of 105 on the fragment, 150 of 157 on the command (7 equivalent), 430 of 435 on HTML (5 equivalent or unreachable), 72 of 72 on the clipboard. The lead, by exact replacement: 17 of 18 on the command (one equivalent), 12 of 16 on the tokenizer (one refused by the compiler, three survivors turned into tests). The four item reviews: 58 of 64, every survivor turned into a test. **The sweep of the whole chunk ran as its own delegate** from a frozen export, two workers, beside the campaign and the testing pass: 770 mutants over 1,227 sites (all 124 sites of the code the fix-ups changed last and 405 security-bearing or central sites in full; one in three of the other 698, which the implementers had swept in full), 722 caught, 7 refused by the compiler and retried in another form, 40 survivors that each got a test, 8 equivalent with a reason each, no defect in non-test code; 31 minutes. The final review's four rounds injected 65, 40, 34 and 20 bugs of their own and caught 65, 39, 34 and 19; the one real survivor (a condition for a `template` in `html_table_escapes`) got its row, the other is equivalent (it can only hide more). The remediator of the reader's fixes: 229 of 230, 47 of 48 and 18 of 19, each survivor equivalent or a cost in time only; its runner with 68 of them is kept with the oracle tools.

**Measurements** (release mode on the development Mac; the full tables are in `docs/comparison.md`, the raw runs in `.agent/measure/831b3f5/`). Of 260 native rows shared with the last chunk's saved run, 32 moved by more than 20% in a first run taken beside the campaign at a load average of 6 to 23; after three alternating pairs on both trees on a quieter machine no shared median is more than 20% slower.

| What | Note | Article | Report |
| --- | ---: | ---: | ---: |
| A typed key, before (`cd969df`) | 0.959 µs | 1.292 µs | 1.625 µs |
| A typed key, after | 1.000 µs | 1.292 µs | 1.750 µs |
| The document's own HTML imported | 8.08 µs | 107.38 µs | 1,390.54 µs |
| The document exported as HTML | 2.17 µs | 39.50 µs | 548.67 µs |

A copy of the whole report in all three flavours takes 856 µs and of one word 1.2 µs; a word pasted into the article 3.2 µs by envelope, 2.3 µs by HTML and 2.0 µs by text; the article pasted whole into a blank editor 92 µs; about 100 KiB of hostile HTML imported in 1.1 ms. After the reader's later fixes the interchange rows were measured once more on the final tree (`6eb84b3`, a quiet machine, `.agent/measure/6eb84b3/`): the report imported in 1,304 µs and exported in 517 µs, the hostile page in 1.12 ms, so the skip stack cost nothing measurable. Export grew 253 times for 167 times the words between the note and the report, so the same report was exported 1, 4 and 16 times over: 1.287, 5.145 and 23.423 ms, linear with a cache effect at the largest size.

**WebAssembly, as a probe.** A scratch bridge package exported `import_html`, `export_html`, a paste by each flavour and a copy; under Node the module's answers matched Blood on macOS byte for byte (455 bytes for hostile and ordinary HTML, the thirteen loss counts, an export and its re-import, the three lengths of a copy). The module with proof ABI 6 is now 735,954 bytes on the Mac (it was 715,879: the core grew under the existing exports; 185,329 with Brotli); with the HTML reader and writer reachable it is 831,754 (95,800 more) and with paste and copy 851,011 (19,257 more). The probe is not the proof: ABI 7 and the fixture's script are the next chunk's.

**The final review took four rounds, all on the HTML reader's rule.** Everything else in the chunk was approved as built in round 1 (the fragment, the command, the clipboard, the writer, the bounds, the measurements): no finding outside `core/html/`'s skipping in any round.

| Round | Reviewer | Verdict | Findings | Fixed by |
| --- | --- | --- | --- | --- |
| 1 | fresh, the whole chunk | `CHANGES REQUIRED`, scores 8 to 10 | R1-01 High: two ways out of a skipped `head`. R1-02 Medium: `<svg><title>` read as raw text, so script source came through as a bold link. R1-03 Low: a sentence of ADR-110. Two suggestions, accepted as tests | one bounded stack of what a browser has open (`core/html/skip.blood`), checked against Chrome's `DOMParser` on 6.8 million inputs |
| 2 | fresh, the delta | `CHANGES REQUIRED`, 8 to 10 | R2-01 High: `noscript` with scripting on. R2-02 High: `frameset` after a NUL or white space. R2-03, R2-04 Low: two valid shapes that lost what follows; one surviving injected bug. One suggestion, accepted | `noscript` left only at the first `</noscript`; a `frameset` ends the read; an open-table count; both oracles, 2.8 million more inputs |
| 3 | fresh, the delta | `CHANGES REQUIRED`, 8 to 10 | R3-01 High: a table opened inside skipped content forgotten at the skip's end. R3-02 High: an early stop before a `frameset` kept a link over a blank. R3-03 Low: `dialog` closes a `p`; one row of the document's table wrong | one exit from a skip; every early stop discards what was read unless certain content came first; the reviewers' generators run with the remediator's own |
| 4 | the reviewer of round 3, the delta | **`APPROVED`**, 9 to 10 | none; 260,982 inputs of its own in both modes with no leak | |

What the findings were, plainly: on deliberately malformed markup the reader showed text or a link that Chrome hides. What it showed was allowlisted text and links that had passed `Href` every time; no round produced an element, attribute or URL outside the allowlist, a panic, or more than linear time, and ordinary pages were not affected. They were rated High because ADR-112 states the rule without exception, and each was fixed.

**The lead's ruling after round 3** (`PROTOCOL.md`, Stage D: three rounds that do not converge). Each fresh reviewer wrote a new generator and found inputs in what the fix before had added; a space of malformed HTML has no end, so a fresh generator per round would never stop. Ruled: every finding is fixed and none is argued down; each is generalised to its class before the fix; the remediator runs every generator that exists; and the deciding round goes to the reviewer who found the last findings, with its own inputs. The gate did not move: that reviewer's `APPROVED`, every dimension at 9 or more, no open finding. ADR-112 now says what the rule is checked against (Chrome's document parse with scripting off and on) and that it is held by differential testing over about eleven million generated inputs, not by proof; the generators are kept in `.agent/tools/html-oracle/`.

Final scores: readability and edge case coverage 9 (the second because the rule is tested, not proved), the other eleven dimensions 10. Commit messages were drafted by the reviewers; the lead shortened them.

**Checkboxes.** None is ticked (ADR-114). P3-09 and P3-10 and the paste half of P2-12 are verified on Blood on macOS and wait for WebAssembly (proof ABI 7 and the page, next chunk). P3-08 waits for the same and, for "render", for a Blood view (P4-03).

**Time.** 21:22 on 2027-01-01 to 02:58 on 2027-01-02, against a target of two to two and a half hours: five hours and 36 minutes. Design with the ninth review 28 minutes; implementation with four rolling reviews and three fix-ups 70 (four briefs, two of them side by side); the testing pass 46, with its sweep as a separate delegate (31 minutes for 770 injected bugs, beside the campaign); the gate three hours (review rounds of 19, 18, 21 and 7 minutes; remediations of 44, 37 and 22; the campaign run again three times beside them); closing 31 (18 of them waiting for the last campaign). Up to the gate the chunk was at two hours and two minutes. The three hours after it went into one file, `core/html/skip.blood`, and trace back to one omission: the fix-up of the HTML reader after its rolling review changed non-test code and was reviewed by nobody before the final review. What the protocol changed for the next chunk is in the tracker's chain table.

## Proof ABI 7

The bridge's part of the chunk has no line in `requirements.md`: it is what lets P3-08, P3-09 and P3-10 be verified on WebAssembly and natively and shown on the playground. ADR-114 had scheduled it when the chunk before cut itself to the core.

**Decisions.** ADR-115: the freeze of ADR-106 reopened once more, with its reason, and closed again at 7. ADR-116: an import can be opened as a document (`Fragment.into_document`), the chunk's one line of non-test code in the core.

**Considered and rejected**: a fragment handle across the bridge (a Wasm instance has 1,023 handles and a fragment would be one more thing a host can leak; it crosses as the bytes of its envelope, which is what a clipboard holds); a stateless copy that fills three caller buffers (the clip would be computed twice, three times for a cut, and a cut would have to check five capacities before the engine's own refusals); a cut that is undone when the clipboard write fails afterwards (it costs the redo stack and two events, and the text if the history is limited); flavour codes 1, 2 and 3 (a caller who passed a flavour as a mask would offer the other two); emptying the slot when the document is replaced (a clip is content, not a position in a document); an HTML import as a paste into a blank session (the first block would lose its direction and language without a count in any report); `PASTE_TOO_LARGE` from `state_run` (it would change a status frozen since ABI 4).

**Acceptance criteria.**

- A1. `abi_version` answers 7 and the WebAssembly module exports 71 functions named `bloodyrichtext_*` (`proof/run.sh node` counts the 71 and names the nine new ones in `proof/wasm.mjs`; `proof/run.sh header-check` pins the statuses 25, 26 and 900 to 903).
- A2. `state_copy`, `state_cut`, `state_clip`, `state_clip_losses`, `state_clip_discard`, `state_paste`, `state_import_html`, `state_export_length` and `state_export` each answer in the documented check order; with two arguments wrong the earlier status wins; only `OK` writes outputs.
- A3. The clip slot changes only by `state_copy` (`OK`), `state_cut` (`OK`), `state_clip_discard` and `state_free`: it is unchanged by a refused cut, an edit, a selection change, undo, `state_replace`, `state_import_html`, `state_draft_restore` and a policy change, and a `state_copy` with a caret empties it.
- A4. `state_paste` gives, for each of the eight masks, the flavour, report and saved bytes of the core's `paste` called with the same options; it is `PASTE_TOO_LARGE` (900) for an oversized only flavour of each kind and for a paste that overflows a document near the real limit, with the session unchanged, while `state_run` still answers 406.
- A5. `state_import_html` leaves the session equal in every observable to `state_replace` with the same document (saved bytes, selection, revision, origin, queue, save status, base, policy, read-only), keeps `dir` and `lang` on every block (a paste into a blank session loses the first block's), works in a read-only session, and changes nothing on 901, 902 and 903.
- A6. `Fragment.into_document` returns the document whose canonical bytes are the `document` member of the fragment's envelope; a paste of the same HTML into a blank session is shown to lose the first block's `dir`.
- A7. A loss record is 52 bytes, thirteen little-endian 32-bit counts in the order of `LOSSES`, tested with a different count in every kind and at 4,294,967,295.
- A8. The fixture's script gains steps 50 to 57 (copy; cut and paste back; each flavour and the best of several; the policy downgrading a paste; into code; refusals read-only, composing, without a selection and with nothing usable; import; export) and the desktop program, `proof/wasm.mjs` and `proof/native.c` still produce `editing-expected.json` byte for byte; each host fails the script on one wrong value in any field of any new verb, naming the line.
- A9. Each bridge host checks at its own bounds: HTML that is not UTF-8 and HTML of 16 MiB and one byte for import and as a paste's only flavour, an envelope over its limit, a mask of 8, bytes beside an unset bit, flavours 0, 3 and 8, a 51-byte loss buffer, short outputs, outputs of no bytes through a null pointer, `NO_CLIP` in its three situations, a wrong-kind and a freed handle for every new call, and untouched outputs on every refusal (`native-asan` clean).
- A10. `blood check`, `blood lint` (no finding), the whole suite in debug and release, `proof/run.sh` for `header-check`, `reads-check`, `desktop`, `node`, `chrome`, `native` and `native-asan` pass; `docs/bridge.md`, `docs/interchange.md` and `proof/fixture/README.md` describe the surface as built.

**Implementation summary.** Committed as `7e14292`; tests added by `7339e47` and `de93436`. `bridge/interchange.blood` holds the nine exports (62 become 71): `state_copy` and `state_cut` answer three lengths and keep the clip in the session's one slot (`clip: Option<Clip>` in `bridge/session.blood`); `state_clip` reads one flavour of it, `state_clip_losses` its two reports, `state_clip_discard` empties it; `state_paste` takes a mask and up to three byte strings and answers the flavour the core used and the merged report; `state_import_html` opens HTML as the session's document through the same replacement path as `state_replace` (`install_document`, split out of `set_document`); `state_export_length` and `state_export` give the document as HTML or plain text with the writer's report. A flavour's code is its bit in the mask (fragment 1, HTML 2, text 4). A loss report crosses as 52 bytes. Statuses `INVALID_FLAVOUR` 25, `NO_CLIP` 26, `PASTE_TOO_LARGE` 900, `HTML_TOO_LARGE` 901, `HTML_NOT_UTF8` 902, `HTML_TOO_DEEP` 903. In the core, `Fragment.into_document(move fragment) -> Document`. `proof/fixture/editing.script` grows from 49 to 57 steps (58 with the sweep's) and ends by restoring the original draft, so `editing-expected.json` did not change; the desktop program, `proof/wasm.mjs` and `proof/native.c` answer every step byte for byte, and `proof/run.sh` breaks one value of every new verb on each host to see the script fail at that line. The WebAssembly module is 872,527 bytes on the Mac (735,954 with ABI 6); after the 16 MiB checks its linear memory stood at 85,065,728 bytes.

| Behaviour | Where it is tested |
| --- | --- |
| Each export's check order, two wrong arguments, untouched outputs on every refusal | `bridge/interchange_tests.blood` |
| The slot: the four calls that change it and the eight that do not | `bridge/interchange_tests.blood`; step 51 of the script |
| The eight masks against the core's `paste`; 900 from each flavour and from a full document; 406 still from `state_run` | `bridge/interchange_tests.blood` |
| The import against `state_replace`, effect by effect; `dir` and `lang` kept where a paste loses the first block's | `bridge/interchange_tests.blood`, `core/fragment/fragment_tests.blood`; step 56 |
| The 52-byte record with a different count in every kind, and every neighbouring pair swapped on each host | `bridge/interchange_tests.blood`; steps 50, 53, 56 and 57 |
| Each host stops at the right check when the bridge makes one mistake (a refused cut that empties the slot, a status swapped for its neighbour, an output written on a refusal) | `checkFaults` in `proof/wasm.mjs`; the `-DFAULTY_BRIDGE` build of `proof/native.c` with the table in `proof/run.sh` |
| Each host at its own bounds: 16 MiB and one byte, not UTF-8, depth, mask 8, flavours 0, 3 and 8, a 51-byte buffer, null outputs, a wrong-kind and a freed handle | `proof/desktop/main.blood`, `proof/wasm.mjs`, `proof/native.c` (`native-asan`) |

**What testing and review changed.** The implementer stopped after three minutes on two mistakes of the brief, none in code: a refusal list named flavour 4, which is valid, for 3; and the count of functions that take `mut state` came from a pattern anchored at a line start, which `blood map --sig` indents (the count is 24, and 24 forwarders on `Editor`). The rolling review found no defect in the bridge and four missing tests: a refused cut that must keep an earlier clip, a paste refused in a read-only session through each mask, the loss record's order (every fixture row counted 1 in every kind, so two neighbouring counts swapped passed on the WebAssembly and C hosts), and an import's refusals beside a full queue. The fix-up (`7339e47`, tests only) closed them and corrected the decision itself: ADR-116 had said a paste into a blank session loses the first and the last block's direction and language; the test that pins it shows only the first does. **The sweep** (its own delegate on a frozen export; 1,089 single replacements in the bridge, the desktop program and the two script hosts) found no defect and a pattern: of 308 first survivors most were a check deleted from a host, which a correct bridge still passes. So since `de93436` **both script hosts also run against a bridge with one mistake at a time** and must stop at the check meant to find it (89 mistakes in `checkFaults` of `proof/wasm.mjs`; 96 in a second build of `proof/native.c` with `-DFAULTY_BRIDGE`, run by `proof/run.sh native`); the script gained step 58 (a paste that falls back from an unreadable envelope to HTML and then to text, an empty text between two dividers), `proof/run.sh` thirteen more broken script lines, and `proof/wasm.mjs` the inventory of the module's 71 exported functions with the nine new names (criterion A1 had named the header check for that, which pins only the statuses; the testing pass noticed). The tests now catch 1,037 of the 1,089; 51 give the same verdict for a stated reason and one is declined (`memcmp` of no bytes through a null pointer in the C host, which the address sanitizer does not report).

**Outstanding issues.** The surface is frozen at 7 until the real bridge (AR1-08), which inherits the slot's question (a clip as a value the host holds), a registry that cannot cross (cut and paste run with an empty one, ADR-080) and whole-document JSON for every save. `state_export_length` renders the whole export to measure it, so a host that asks the length and then exports pays the writer twice (0.5 ms for the report). A load or an import of 16 MiB left the module's memory at about 81 MiB; what a phone tolerates is P4-11's.

## P3-11 — End-to-end core fuzzing

**Requirement.** "End-to-end core fuzzing — Fuzz edit, undo/redo, HTML/clipboard import, and export sequences against bounds limits."

**Decision.** ADR-118: one session property without a model of content, a native test at the real size limit, and one long run.

**Considered and rejected**: a model of content (it would be the subject again, and the command property already is that model for one command); extending the command property (one command per case is what makes its model exact); the save controller and draft records inside the session (not in the requirement's text; the save property models them against a store, and the session has none); pressing the 16 MiB bound in the fuzzer (its VM stops a case at 64 MiB of allocation and the run then counts as refused, not failed); asserting that an import keeps everything a browser shows (ADR-112) or that cut then paste is an inverse (ADR-110's four exceptions).

**Acceptance criteria.**

- F1. `core/session_property_tests.blood` holds the property "random sessions of edits, history, clipboard and HTML stay valid within every bound" and the native test "sessions at the real size limit refuse whole and keep every bound", both calling one session function.
- F2. A session draws every action of the brief's twelve kinds and checks the eight invariants I1 to I8 after every action, as ADR-118 and the brief word them after the tenth review.
- F3. A tally over 1,000 seeds shows every action kind applied and refused, every `Command.Id` applied, a paste by each flavour applied and skipped, the queue at 64 with a folded host change, an eviction by each history limit, `TooDeep`, a fragment refused for depth, a veto, a refused load, and from the native test `DocumentTooLarge` from an edit and a paste by each flavour, and an undo and a redo that succeed within a few bytes of the limit.
- F4. Each of the ten injected bugs of the brief is caught within 1,000 seeds with the invariant that caught it, or has a stated reason.
- F5. The property passes 3,000 seeds in release mode, runs in the fuzzer's VM without a refusal, passes five minutes in the campaign and thirty minutes once on the final tree, with the cases recorded; the native test stays under 20 seconds in debug mode.
- F6. A defect the property finds is fixed in the engine with a regression test, or recorded with its reason; the invariant is not weakened for it.

**Implementation summary.** Committed as `f928ddb`, rewritten by `46a1539` after its review and corrected by `9efa830`. One test file, `core/session_property_tests.blood`, and no non-test code. A session starts from a generated document, a policy, history limits and a registry with a veto, and draws actions: a selection, any command, a transaction, a composition (begun, updated, committed, cancelled), undo and redo, copy, cut, a paste of any mix of flavours (from the session's own clipboard, generated tag soup, damaged envelopes, inputs at a bound), an HTML import and export, a policy or read-only change, a host update, a replacement, a load, and a drain of the event queue or none. **After every action**: the document passes the invariant checker and every bound; a failed call leaves every observable as it was; the revision and the waiting events move together and by at most one; the flavours of one clip agree; an export re-imports to a fragment that exports to itself; a bound is answered by its own typed error in the engine's order; an applied paste with an empty report leaves the pasted text in the document; and at the end, where nothing was evicted, undoing everything returns to the bytes at which the history was last cleared and redoing what was undone returns to the end. Since the rewrite each effect builds the expected reads from the ones before and compares the whole value, and the one refusal of each command is worked out before the call from the inputs and the reads. The native test runs the same session function on a document padded to within a few hundred bytes of 16 MiB, and measures what an edit costs on a small twin document so that it can leave exactly that room and then one byte less.

| Behaviour | Where it is tested |
| --- | --- |
| The eight invariants after every action of a random session, under small limits | the property (five minutes in every campaign; thirty once) |
| `DocumentTooLarge` from an edit, a paste by each flavour and a preview, to the byte; undo and redo at the limit | the native test |
| What a session draws: every action kind applied and refused, every `Command.Id`, each flavour, the queue at 64, both history limits, the depth limits, a veto | the tally over 1,000 seeds (the file's header says how to print it) |

**What testing and review changed.** The implementer stopped after three minutes on three invariants of the brief that were false for a correct engine: a redo restores a document the engine accepted, so it can never be too large; the closing check must redo exactly the entries its own undoing undid, since a session can end with a redo stack of its own; and `HistoryLimits.depth` bounds both stacks together. All three went into ADR-118 (the design review had already corrected five others). The property as first built caught the ten bugs its brief listed. **The rolling review then planted eighteen bugs of its own in the engine and seven passed 1,000 seeds**: the observation left out three pieces of state, three effects were allowed to differ "somewhere", and four refusals were asserted only as "it failed". No defect of the engine was behind any of them. The rewrite (`46a1539`, the file grew from 775 to 1,813 lines) names what may change for every effect and the one error for every refusal; it catches the reviewer's eighteen (rerun by the lead against the committed file: sixteen fail within 1,000 seeds and the other two in the native test at the real limit), the brief's ten and 28 more of the remediator's own. Seven size checks cannot be seen to fail alone, because each has a second check behind it (widen both and the test fails); they are listed in `docs/learnings.md`. Checking an unchanged document only once made a case in the VM twice as fast. **A native sweep of 100,000 seeds then failed at seed 25,475**, and a wider one at seed 300,013: the engine had refused a command with another error than the property predicted. Both times the engine was right and the prediction wrong (`insert_link` over whole blocks when the gap leaves the caret in a code block is `NotAllowed`; a paste of one empty block, open at its start and closed at its end, at the end of a text block is `NothingToChange`), and 3,000 seeds, five minutes of fuzzing and the reviewer's eighteen bugs had not drawn either. `9efa830` corrects the two predictions, each still one exact error, adds a named test of twelve rows, and the property passes seeds 0 to 399,999. The remediator also compared the predictor with `Command.prepare` over every pair of positions in about 850 small documents and every fragment of one or two blocks under 32 policies: clean.

**Outstanding issues.** No defect of the engine was found by the property, its review, the campaign or the long run. The save controller and drafts are outside it by decision (ADR-118). The fuzzer's VM runs it at about 1.3 cases a second (2,355 in thirty minutes) against about 160 to 200 natively, and the two wrong predictions were found at native seeds 25,475 and 300,013: a native sweep of several hundred thousand seeds (`--seeds <start>:<count>`, release, four copies side by side, about ten minutes) is the search that reaches a rare case, and the campaign the one that follows coverage.

## The tenth architectural review, proof ABI 7, PG-07 and P3-11 — the chunk that closed Phase 3

The ninth chunk worked under rule 13 of the tracker, the fourth of Phase 3, and the third worked by `.agent/prompts/PROTOCOL.md`. The tenth architectural review ran in the design stage and closed the phase; its outcome is in the tracker's table of reviews. The chunk took no cut: the bridge, the page and the end-to-end property were all built, and it carried what the chunk before had built in the core to WebAssembly and to the page. PG-07's entry is in the [playground history](playground.md).

**What the design stage decided.** ADR-115 to ADR-119. The bridge and the session property share no file, so they were built side by side (the property in a worktree), and the page after the bridge. Because the last three reviews had each missed a gap between two calls that answer one question, the design listed for every new export which core function answers it and what a host may call between two of them, and the session property's invariants were part of the design: the review corrected five of eight before anything was built.

**Acceptance criteria.**

- C1. Every criterion of proof ABI 7, PG-07 and P3-11 is met and every applicable review dimension is at 9 or more; the reviewer says `APPROVED`.
- C2. The 22 properties each pass five minutes on sources their result stands for.
- C3. `docs/comparison.md` is regenerated: the served size of the module with the reader in it, and a paste of an article's HTML in Chrome as a measured row of the page.
- C4. Checkboxes by ADR-119: P3-09, P3-10 and P3-11 ticked if verified on both targets; P3-08 and P2-12 open with their reasons.
- C5. `docs/learnings.md` holds what this thread learned; the tenth review's row is in the table; Phase 3 is closed in the tracker.

**Verification.** Input hashes of the final tree (`c20fca8`): Blood sources `772e7e960fe870df334e6f6b0f22a253d87599c37470fe76e120b25de9f71410`, proof inputs `055081daebeebeb1a050c522396a259d55ff146832bd6d1e3bdc7d58c3695800`, playground `31a49bb594356f059cea3d687de33adc14c69fddf2a2eadc095e80d27305c818`. The baseline at `874464d` was not rerun: its three hashes equalled the ones the chunk before had verified (728 tests, 2,320 and 3,040 checks).

| Check | Result | Ran on |
| --- | --- | --- |
| `BLOOD_NO_VERDICT_CACHE=1 blood test --release` | 756 of 756 | the final Blood sources (the lead and the remediator, each in its own copy) |
| `BLOOD_NO_VERDICT_CACHE=1 blood test` | 756 of 756 in 225 s | the final Blood sources (the lead) |
| `blood check`, `blood lint` | clean, 0 findings | the final Blood sources |
| `proof/run.sh header-check`, `reads-check`, `desktop`, `node`, `chrome`, `native`, `native-asan` | pass; `native` also builds the C host against a bridge with one mistake at a time (96) and `node` and `chrome` run `checkFaults` (89) | the final Blood sources and proof inputs |
| `playground/build.sh`, `node playground/check.mjs`, `node playground/browser-check.mjs` | pass; 2,674 and 4,101 checks (the Chrome run in 49 s); the module is 872,527 bytes | the final tree (the lead, the remediator and the reviewer of round 3) |
| `blood test --release core/session_property_tests.blood -k 'random sessions of edits' --seeds 0:400000` | pass (four copies of 100,000, the remediator) | the final session file |
| `git diff --check 874464d` | clean | the final tree |
| The page in headless Chrome, dark and light at 1,280 px and at 360 px | looked at by the lead | the final tree |

The suite grew from 728 to 756 tests (22 of them properties). Once, in a run beside three fuzz jobs, the release suite answered 755 of 756: the timing test "history scale adds a bounded cost to each key of a long word and undoes it as one entry" (12.9 ms against a bound of 12.0, in a file the chunk did not touch) passed alone three times with `BLOOD_JOBS=1`, and the whole suite then passed.

Not run, by ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`; no Docker, simulator or emulator.

**The fuzz campaign** ran over all 22 properties once, five minutes each, four at a time on a frozen copy, as soon as the Blood sources were still (tree `f928ddb`); after each later change only what `properties.py` listed ran again (three properties after the session property's rewrite, three after the bridge sweep's tests). Non-test Blood did not change after the first campaign. Every run passed. These are the cases each property's standing result has:

| Property | Cases | Result |
| --- | ---: | --- |
| a migration chain yields what its steps describe or changes nothing | 3,799 | pass |
| arbitrary bytes and mutated documents decode safely | 3,882 | pass |
| bridge operations match the core after each step | 2,532 | pass |
| cluster and host reads agree with a forward walk and scalar counts | 4,853 | pass |
| constructed extension values round trip with fixed canonical bytes | 1,654 | pass |
| edit sequences match IDs, text, marks and canonical JSON after each step | 675 | pass |
| escape spellings preserve every key and string in a tree | 2,075 | pass |
| HTML random core fragments round trip and arbitrary tag soup stays in the subset | 6,261 | pass |
| member order and whitespace preserve trees and locate forbidden values | 1,223 | pass |
| random commands match a scalar model for availability selection marks and undo | 741 | pass |
| random composition keeps bytes in step with outside edits and one command per commit | 59 | pass |
| random history replays each retained snapshot across branches grouping and limits | 179 | pass |
| random navigation agrees with model stops and preserves every document and anchor | 274 | pass |
| random saves never report a confirmed document that differs from what the host stored | 1,213 | pass |
| random sessions of edits, history, clipboard and HTML stay valid within every bound | 2,355 (thirty minutes) | pass |
| random transactions agree with sequential edits check inverse redo and all mapped positions | 446 | pass |
| registry random registrations and validation agree with a JSON oracle | 426 | pass |
| replacement agrees with decode on generated, mutated and arbitrary bytes | 2,045 | pass |
| schema errors are reported exactly and only for well-formed JSON | 10,098 | pass |
| small limits accept exactly the edits whose canonical bytes fit | 478 | pass |
| small load limits count input bytes and canonical encoding never grows | 1,933 | pass |
| unrecognized content survives edits and refusals byte for byte | 242 | pass |

22 of 22 passed, 47,443 cases. The session property is new, which makes 22; its five-minute runs had 420 cases as first built and 251 after the rewrite, and **its thirty-minute run (criterion F5) ran twice**: 1,893 cases on the rewritten file, and 2,355 on the file as it stands after the two predictions were corrected. Neither long run drew the two rare cases; the native sweep did (P3-11's entry).

**The rolling reviews** (a fresh reviewer per item, on an export of the staged tree, while the next item was built) and what each found:

| Item | Findings | Closed in |
| --- | --- | --- |
| Proof ABI 7 | No defect. Two Mediums and two Lows, all missing tests: a refused cut keeping an earlier clip, a read-only paste through each mask, the loss record's order, an import's refusals beside a full queue | `7339e47`, at once in a worktree |
| P3-11 | No defect of the engine. Three Mediums and two Lows on the strength of the property: seven of the reviewer's eighteen planted bugs passed 1,000 seeds | `46a1539` (rewrite), then `9efa830` after the native sweep |
| PG-07 | One Medium: a plain-paste flag that outlived its key press. Two Lows | `7943743` |
| PG-07's fix-up | Two Lows (a stale refusal line, two behaviours without a check) and a flaky check | `6adfadd`, read by the lead and named for direct review |

None of the four saw the deferred cut's defect: it needs the selection to leave the editor while a promise is pending, and only the sweep, breaking the comparison that should have noticed, showed that nothing did.

**Injected bugs.** The lead, by exact replacement in the bridge: 30 of 31 (one equivalent). The session property: the ten of its brief, then 18 of the reviewer's 18 and 28 of the remediator's after the rewrite. **The two sweeps ran as their own delegates** on frozen exports. The bridge and the three proof hosts: 1,089 single replacements, 777 caught by the tests as they were, 260 by tests the sweep added, 51 with the same verdict for a stated reason, one declined; no defect. A provider's content filter stopped that delegate four cases before its handoff; its log was on disk and the remediator finished it. The page's clipboard, import and export code: 493 replacements, 386 caught as they were, 97 by new checks, 10 equivalent, **and one defect found** (the final review, below). The remediator of that defect then listed the page's 98 focusable elements and broke its guard 55 ways: 47 caught, 8 that change nothing, each with its reason. The final review planted 32 bugs of its own in round 1 (31 caught; the survivor was its finding R1-02), broke the page's guard 24 ways in round 2 (19 caught; the five survivors were its two findings) and 33 ways in round 3 (29 caught; two of the four survivors are not breaks of the guard, and two are the reorderings of R3-02).

**Measurements** (the full tables are in `docs/comparison.md`, the raw runs in `.agent/measure/6adfadd/`). The chunk changed one line of non-test Blood that no key passes through, so the engine rows were not measured again. The module is 872,527 bytes on the Mac (735,954 with proof ABI 6; 297,564 with gzip, 223,609 with Brotli) and 893,410 bytes as served (306,459 with gzip); the page's files total 1,014,030 bytes. In headless Chrome a paste of an article's HTML (13,950 bytes) takes 0.29 ms in the core's call, four times the article 1.08 ms and sixteen times 4.23 ms; a paste of the report 3.39 ms. After a 16 MiB HTML import the module's memory stands at 1,042 pages (17 when fresh), after 4 MiB at 274. One page check printed a key at 1.80 ms; six alternating pairs of the key probe on this page and the base's gave medians of 1.1 to 1.3 ms against 1.2 to 2.2: no regression.

**The final review.** Three rounds, the second and third on one function of the page. Everything else in the chunk was approved as built in round 1 (the bridge, the three proof hosts with their fault-injected runs, the session property, the page's paste, copy, import and export, the documents): no finding outside `cutAfterWrite()` and its checks in any round.

| Round | Reviewer | Verdict | Findings | Fixed by |
| --- | --- | --- | --- | --- |
| 1 | fresh, the whole chunk | `CHANGES REQUIRED`, scores 8 to 10 | R1-01 Medium: a cut without a clipboard event deleted the copied text after the person had left the editor (the page's sweep had found it twenty minutes earlier). R1-02 Low: the retry of the clipboard write without the custom type had no check. R1-03 Suggestion: criterion A1 named the wrong check for the list of exports | `3f386ee`: the browser's own selection must still be the copied range and no other control may have the focus; R1-02 by the sweep's checks (`cf9072c`); A1 reworded |
| 2 | fresh, the delta | `CHANGES REQUIRED`, 9 to 10 | R2-01 Low: a control inside the editor (a task's checkbox) passed the focus rule. R2-02 Low: three conditions of the guard could be removed without a check noticing. R2-03 Suggestion: a stale "60-second" in `docs/playground.md` | `c20fca8`: the active element is the editor itself, an ancestor of it or nothing; a check for each of the page's 98 focusable elements and for every single break of the guard (55) |
| 3 | fresh, the delta | **`APPROVED`**, 9 to 10 | none above Suggestion. R3-01: a refused deferred deletion repaints where it could keep the row (no check pins it; nothing is lost). R3-02: two reorderings the remediator called equivalent can be told apart by an extra line in the Calls log | R3-01 goes to the next item that touches the page's checks; R3-02 needs no change (the order as built is the right one) |

What the findings were, plainly: in a corner most people never reach (a cut from the browser's menu on a device without a clipboard event, then a click elsewhere within the moment the clipboard takes), the page deleted text the person was no longer looking at. The text was on the clipboard and one undo brought it back. No round found anything in the engine, the bridge or the sanitizer.

Final scores: requirements completeness, architecture, maintainability, readability, performance and regression risk 9 (the first because the served size and the checkboxes are recorded after the push); the other seven dimensions 10. The reviewer of round 3 drafted the commit message for the measurement harness (`4d28348`).

**Checkboxes.** **P3-09, P3-10 and P3-11 are ticked** (ADR-119; each reviewer was asked for the weakest part of each and all three rounds agreed). P3-09: the reader and the writer are verified on Blood on macOS by the core's tests and the desktop proof, and on WebAssembly by the script's steps on both hosts and by the page's Load tab. P3-10: copy, cut, paste and plain-text paste are the core's three calls, driven by the desktop proof on Blood on macOS (as P3-07's "shortcut" was accepted as a command; a Blood host with a system clipboard is P4-03's and adds a caller, not a rule) and by real clipboard events in Chrome. P3-11: the session property, its native test at the real limit, five and thirty minutes of fuzzing and 400,000 native seeds. **P3-08 stays open**: its text says "render", and neither target has a view of the library's yet (the playground's renderer is the page's own); it waits for P4-03. **P2-12 stays open** with its paste half done on both targets (a disabled feature downgrades a paste: step 53 and the Policy tab); hiding a button on a Blood host is P4-06's.

**Time.** 02:52 to 07:02 on 2027-01-02, against a target of two to two and a half hours: four hours and ten minutes. Design with the tenth review 17 minutes to the first launch (every brief written by minute 26); implementation with four rolling reviews and four fix-ups 73 (three items, two of them side by side; both builders stopped on mistakes of their briefs after three minutes and were continued in their own threads five minutes later); the testing pass 25, with the first campaign beside the builders. Up to there the chunk was at an hour and a half. Then three things ran long, side by side: the native seed sweep found the property's two wrong predictions (23 minutes to find and fix, and the thirty-minute run again); the bridge's sweep took 87 minutes with a provider's filter stopping its delegate near the end; and the page's sweep took 103. The freeze for the review came at two hours and 31 minutes, before the page's sweep had handed off, and that sweep's one defect then cost the gate 89 minutes (rounds of 26, 10 and 15 minutes; remediations of 9 and 28) instead of one round. Closing 10 minutes. What the protocol changed for the next chunk is in the tracker's chain table.
