# Persistence

The host application owns the database, authorization, synchronization and every decision to write. The library writes nothing anywhere. The document ID is the host's own string. The library never generates or interprets it. It travels alongside a saved document and inside a draft record.

## Snapshots

Call [`state.snapshot()`](../core/edit/snapshot.blood) or `editor.state().snapshot()` at any time. The read cannot fail and changes nothing. During [composition](editing.md#composition) it captures the committed document and its change ID. Once you commit an insertion, the snapshot includes the new text and the next revision.

| Field | Value |
| --- | --- |
| `bytes` | The canonical UTF-8 JSON string from `encode(state.document())`. |
| `format_version` | `FORMAT_VERSION`, the version written in these bytes. |
| `change` | The `ChangeId` of the committed state these bytes describe. |
| `document_id` | An owned copy of the host's `DocumentId`, or `None`. |

## Guarantees

On every platform, `load(snapshot.bytes)` returns an equal document with `source_version` equal to `snapshot.format_version`. The [document format](format.md) preserves unknown blocks, inline nodes, marks, attributes and extension data. Equal documents produce identical bytes. A snapshot never includes provisional text or editing session data. Taking one leaves waiting events in the queue.

[Loading](architecture.md#load-safety) an older readable version migrates it and reports the original version. The next snapshot uses the writer's version. Today [version 1](format.md#versions) is the only readable version. A failed load returns a typed `LoadError` and leaves the input bytes and the entire editor unchanged.

## Saving and reloading

Use the host's key to store the bytes. Send the [conditional write](#the-stores-check) with the snapshot. Keep its attempt until the answer arrives. A save covers the snapshot even if editing continues during the write.

To reopen a saved document in a live editor, fetch the bytes and their revision together. Validate the ID first. A successful load clears the old ID, advances the epoch and resets the revision to zero. Name the document again before restarting the save controller.

```blood
let id = bloodyrichtext.DocumentId.from_str(key)?
let source_version = state.load(bytes)?
state.set_document_id(.Some(move id))
controller.restart(state.change_id(), move revision)
```

## Across the bridge

[Proof ABI 6](bridge.md#change-events-and-saving) gives every session a controller. Opening, creating or replacing a document leaves it unsaved with no base. Name it with `state_set_document_id`. For bytes loaded from a store, call `state_save_restart` with both flags set and the revision fetched with those bytes. For a new document, restart unsaved at the host's clock time so debounce starts then. The call refuses with `SAVE_NOT_CURRENT` while change events wait.

`state_take_change` removes and records one event. Drain before `state_save_begin`. Keep its attempt, key and change ID together. Before more editing, read the base with `state_save_base`, the name with `state_document_id` and the committed bytes with `state_save_length` and `state_save`. The same snapshot outside a write gets its change ID from `state_change`. Serialize all these reads with editing.

Apply [the store's check](#the-stores-check) and report the result with `state_save_finish`. Include the new revision only for success. Read status, failure, close warning and active attempt with `state_save_status`. Set timing with `state_save_timing` and query it with `state_save_due`. For a conflict, reload and restart, switch with `state_save_copy` and the copy's revision, or explicitly resolve with `state_save_rebase`.

Read a [draft record](bridge.md#drafts) with `state_draft_length` and `state_draft`. Report successful storage with `state_save_draft`. Before offering restore, call `draft_check` with the account, document ID and current store revision. `state_draft_restore` restores the record and its original base together. Report deletion with `state_save_draft_discard`. The host owns storage and authorizes each write independently of [read-only mode](bridge.md#read-only-sessions).

## Change IDs

The epoch and revision together identify a committed state within one instance until either counter wraps. Different devices or instances can produce the same pair. For a globally unique key, combine the change ID with the document ID and a unique session value supplied by the host.

A [change event](editing.md#change-events) gives the editor's revision just before the change in `base_revision`. The host tracks its persisted revision separately, for example as a database version or an ETag.

## What stays out of the bytes

The document bytes contain no selection, undo or redo history, pending marks, feature policy, block ID prefix, composition or event queue. The document ID and change ID travel alongside the bytes. Loading the bytes alone restores neither ID.

## Save states

Keep one [`SaveController`](../core/save/controller.blood) beside each editor. Feed it change events, time and write results. It never reads the document.

The **base** is the revision the host read from the store. A [`HostRevision`](../core/save/revision.blood) holds 1 to 256 UTF-8 bytes, such as a database version or an ETag. The core compares it for equality. `controller.base()` lends it. An absent base means the store must still have no document.

Use the editor's `state.change_id()` for `at`.

| Starting point | Call |
| --- | --- |
| Opened a saved document | `SaveController.new(at, revision)` |
| Created a document | `SaveController.unsaved(at, .None, now)` |
| Restored a draft | `SaveController.unsaved(at, draft_base, now)` |
| Replaced the document in an existing editor | `controller.restart(at, revision)` or `controller.restart_unsaved(at, base, now)` |

**Drain changes first.** Take and record every waiting event before calling `restart` or `restart_unsaved` on a living document. After `load`, `replace_document` or a restored draft the queue is already empty. At a full queue a later host change can fold into a waiting local event and take its origin. A controller restarted before the drain would read that event as a new local edit or refuse it as a gap.

A new controller starts with explicit saves. An unsaved start sets both edit times to `now`. Both restarts keep the timing policy and the next attempt number. They retire any outstanding attempt and clear the retry key, draft and trouble. A confirmed write sets the base to the revision the store returned. A switch to a saved copy sets it to the copy's revision.

`current()` names the last state recorded. `confirmed()` and `draft()` name the last states known saved and stored locally. Either can be absent or older than the current state. `status()` returns the first match.

1. **Pending** while a write is in flight.
2. **Conflicted** while a conflict stands.
3. **Failed** after an unsuccessful write. `failure()` gives its reason.
4. **Confirmed** when the current state is saved.
5. **LocalDraft** when a local draft holds the current state.
6. **Edited** otherwise.

Drain events in order with `record(event, now)` before starting a save. A gap, replay or wrong epoch returns false without changing the controller. Stop and reconcile a gap. A folded event counts as local if any part was local.

A host change carries a current confirmation forward only when made after the report. Suppose a write starts for B, then the host applies H and leaves H queued. If success arrives before H drains, the write still saved only B. Draining H leaves B+H **Edited**. A draft and a write in flight always refer to their original bytes.

When the host incorporates a store update, call `rebase(revision)` with that revision. It returns false without changing anything during a write. The base stays fixed for that write. Reconcile the result before following a newer revision. Leaving an old base in place can cause a conflict on the next save.

## The store's check

Send the base, session, `attempt.key()`, `attempt.id()` and snapshot bytes together. The host must meet two conditions.

- **Never use a revision twice for one document.** A content hash repeats when A changes to B and back to A. A late write based on the first A can then overwrite the second. A constant gives up conflict detection altogether.
- **Use a fresh session value for every new controller**, including after a crash. A user or device ID can repeat. Two controllers can both start at key 1 and attempt 1.

Authorize each write. Check the current revision and update the record **atomically**, in this order. On either acceptance, store the bytes and `(session, key, id)` together under a fresh revision and return that revision.

1. Accept if the current revision equals the base, including when both are absent.
2. Otherwise accept if the current revision was written by the same session and key with a smaller attempt ID. The previous answer may have been lost.
3. Otherwise, for the same session, key and ID, return the current revision without writing again. This is a repeated delivery.
4. Otherwise refuse the stale write. Report `.Conflicted` and keep both versions.

### Attempts and retries

`begin(at)` refuses, in order, with `Pending`, `Conflicted`, `NotCurrent` or `NothingToSave`. A refusal consumes no number. A successful call captures the current change and starts one write. IDs start at 1 and wrap from the largest `u64` to 1. The key is the first attempt's ID and stays the same on retry, even after more typing. The store orders attempt IDs numerically. Retire the controller and use a fresh session before reusing an ID after wrap.

Report `finish(attempt, outcome, state.change_id())` in the same session. The controller returns false for a stale attempt or a different epoch and changes nothing. Events can still be queued. `.Confirmed(revision)` covers only `attempt.change()` and clears the key. A later edit can leave another save due immediately.

Use `.Failed(.Error)` for a write error, `.Failed(.Timeout)` for an expired deadline and `.Failed(.Interrupted)` when suspension or closing means the answer will never arrive. Keep the attempt pending if the answer is still expected. No outcome edits the document.

**Retry** by draining and calling `begin` again. Each failure keeps the base and key. A new local edit clears a failure and starts both deadlines again. Rebasing preserves a failure and clears the key only when the revision changes.

### Explicit and debounced saves

Supply milliseconds from one monotonic host clock. With `set_timing(.None)` only an explicit request starts a write. With timing enabled, only **Edited** and **LocalDraft** have a deadline. `due_at()` is the earlier of the last local edit plus `quiet_ms` and, if supplied, the first unsaved edit plus `max_ms`. Both sums saturate at the largest `u64`. Zero means immediately. `due(now)` is true at and after that time.

A confirmation moves the start of the maximum interval to the first local edit the write missed. If it missed none and a host change leaves the document unsaved, the interval keeps its start. The save that covers the host change can be due at once. A local edit that follows moves only the quiet deadline.

Here the host wakes the loop after editing, Save or Retry, a timer firing or a write result. It serializes the drain, start and snapshot with editing. Its writer keeps the attempt and sends its key and ID. It returns the attempt with the outcome. The host replaces its timer each turn and cancels it for `None`.

```blood
let session = host.fresh_session()
let controller = bloodyrichtext.SaveController.new(state.change_id(), move revision)
controller.set_timing(.Some(bloodyrichtext.SaveTiming { quiet_ms: 500, max_ms: .Some(5000) }))
while host.next_event() is .Some(event) {
    let now = host.now_ms()
    if event.result is .Some((attempt, outcome)) {
        let _ = controller.finish(attempt, outcome.clone(), state.change_id())
    }
    while state.take_change() is .Some(change) {
        if !controller.record(change, now) { return host.reconcile() }
    }
    if event.explicit || controller.due(now) {
        match try controller.begin(state.change_id()) {
            .Ok(attempt) => {
                let snapshot = state.snapshot()
                host.start_write(session, attempt, controller.base().cloned(), move snapshot)
            }
            .Err(reason) => host.refused(reason)
        }
    }
    host.set_timer(controller.due_at())
    host.show(controller.status(), controller.failure())
}
```

## Resolving a conflict

A refused write leaves the local document in the editor and the other version in the store. Fetch the other bytes and their revision together. Keep both until the user chooses. A conflict survives edits and blocks `begin`. These are the three ways out.

**Reload** the store's version. Name the document again after loading.

```blood
let _ = state.load(theirs)?
state.set_document_id(.Some(move id))
controller.restart(state.change_id(), move their_revision)
```

**Save as copy** under a new identity. Drain before taking the snapshot. If the host continues with the copy, report its revision and change the document ID. A switch retires any pending attempt and clears the trouble and draft. Edits after the snapshot still need saving. If the host stays on the original, leave its controller alone.

```blood
let snapshot = state.snapshot()
let (copy_id, revision) = host.create_copy(snapshot.bytes)?
if controller.saved_as_copy(snapshot.change, state.change_id(), move revision) {
    state.set_document_id(.Some(move copy_id))
}
```

Both change IDs must belong to the current epoch. If the copied change is ahead of the controller, drain and report again. A refused report changes nothing.

**Keep the local document or a merge** after the user has seen the other version. Apply any merge and drain its changes. Rebase to the exact revision the user reviewed, then save conditionally again. If the store moved meanwhile, the check protects the newer version too.

```blood
if controller.rebase(move their_revision) {
    let attempt = controller.begin(state.change_id())?
    host.start_write(session, attempt, controller.base().cloned(), state.snapshot())
}
```

Rebasing ends the conflict without confirming anything. It preserves the draft, edit times and any failure. The usual status and deadline rules apply immediately.

## Drafts

Before closing, read `close_warning(state.change_id())`, even with events queued. `None` means the state is confirmed, `DraftOnly` means a local draft holds it and `Unsaved` means neither holds it. A pending write gives no assurance that closing is safe.

On suspension or at any other time, take a snapshot and [encode one draft record](../core/save/draft.blood). During composition it includes only committed content. Store it outside the editor. Here `account` is an optional borrowed `AccountId`. The document ID comes from the snapshot.

```blood
let snapshot = state.snapshot()
let bytes = bloodyrichtext.encode_draft(snapshot, account, controller.base())
host.store_draft(bytes)?
let accepted = controller.draft_stored(snapshot.change)
```

Report the draft only after storage succeeds. The controller accepts it in any status if the change matches `current()`. If the report is already behind, store a newer snapshot. Drain waiting events before reporting a snapshot ahead of the controller.

```json
{"format":"bloodyrichtext-draft","version":1,"account":"a","document_id":"notes","base":"r1","document":{"format":"bloodyrichtext","version":1,"blocks":[]}}
```

The three scope fields are opaque UTF-8 strings of 1 to 256 bytes each. An absent value is JSON `null`. The document is the snapshot's exact JSON value. The record holds no attempt, session or change ID.

Read the record with `decode_draft(bytes)`. It checks the byte limit (`MAX_DOCUMENT_BYTES + 8192`), JSON, format and draft version, then requires the six fields exactly once in any order. It passes the inner document to `load`, including its migrations. `source_version` refers to that document. A plain document gives `NotADraft`. A draft passed to `load` gives `WrongFormat` within the document size limit.

Before offering a draft, call `draft.scope.verdict(account, state.document_id(), store)` with the store's **present** revision. Absence matches only absence.

| Verdict | Meaning | What the host does |
| --- | --- | --- |
| `Foreign` | Account or document differs | Neither offer nor delete it. |
| `Current` | Both match and the base matches the store | Offer restore, save as copy or discard. |
| `Stale` | Both match but the base differs | Explain that the store changed before offering the same choices. |

Even a write from this session that reached the store just before a crash can make the draft **Stale**. The restarted process cannot assume the write was its own.

**Restore** with the draft's original base. A new process uses a fresh session and controller. In a live editor use `restart_unsaved(at, move draft.scope.base, now)` instead.

```blood
let _ = state.replace_document(move draft.document)
state.set_document_id(move draft.scope.document)
let at = state.change_id()
let controller = bloodyrichtext.SaveController.unsaved(at, move draft.scope.base, now)
let accepted = controller.draft_stored(at)
```

The status is **LocalDraft** and the close warning is `DraftOnly`. Saving a stale draft against its old base gives a conflict and the same three choices above.

**Save as copy** by storing `encode(draft.document)` under a new identity. To open the copy, replace the document, set its new ID and call `restart(state.change_id(), move copy_revision)`. The original stays in the store.

**Discard** by deleting the selected record from host storage. Call `controller.draft_discarded()` when deleting the controller's draft, including after a confirmed save. Check the account, document ID and exact stored record before deleting it. Renaming a document can change the scope of a draft without advancing the change ID. A late confirmation must leave that draft and any newer edits alone.
