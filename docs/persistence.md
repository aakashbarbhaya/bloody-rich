# Persistence

The host application owns the database, authorization, synchronization and every decision to write. The library writes nothing anywhere. The document ID is the host's own string. The library never generates, interprets or saves it.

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

Use the host's key to store the bytes. Remember which change the write saved, even if the editor has moved on by the time it finishes. Here `store` and `remember_saved` belong to the host.

```blood
let snapshot = state.snapshot()
store(key, snapshot.bytes)?
remember_saved(key, snapshot.change)
```

To reopen a saved document in a live editor, validate the ID first. A successful load clears the old ID, advances the epoch and resets the revision to zero. Name the document again before restarting the save controller.

```blood
let id = bloodyrichtext.DocumentId.from_str(key)?
let source_version = state.load(bytes)?
state.set_document_id(.Some(move id))
controller.restart(state.change_id())
```

## Across the bridge

[Proof ABI 5](bridge.md#change-events-and-saving) reads a snapshot with `state_save_length` and `state_save` for the versioned bytes, `state_change` for the change ID and `state_document_id` for the host name. Serialize these reads with editing. Use `state_set_document_id` to name a document after opening or replacing it.

Each session owns its controller. `state_take_change` removes and records one event. Drain before `state_save_begin`, then take the snapshot before editing again. Report the attempt with `state_save_finish`, a stored draft with `state_save_draft` or a switch to a copy with `state_save_copy`. Read status, failure, close warning and the active attempt with `state_save_status`. Set timing with `state_save_timing` and read both timer answers with `state_save_due`.

## Change IDs

The epoch and revision together identify a committed state within one instance until either counter wraps. Different devices or instances can produce the same pair. For a globally unique key, combine the change ID with the document ID and a unique session value supplied by the host.

A [change event](editing.md#change-events) gives the editor's revision just before the change in `base_revision`. The host tracks its persisted revision separately, for example as a database version or an ETag.

## What stays out of the bytes

The bytes contain no selection, undo or redo history, pending marks, feature policy, block ID prefix, composition or event queue. The document ID and change ID travel alongside the bytes. Loading the bytes alone restores neither ID.

## Save states

Keep one [`SaveController`](../core/save/controller.blood) beside each editor. The host feeds it change events and write results. It never reads the document. Start with `new(state.change_id())` for a saved document or `unsaved(state.change_id(), now)` for one that still needs its first save.

`current()` names the last state recorded. `confirmed()` and `draft()` name the states known to be saved durably and stored locally, respectively. Either can be absent or older than `current()`. The controller also keeps the attempt in flight, any outstanding failure or conflict, the next attempt number, the timing policy and the edit times used for deadlines.

`status()` returns the first match in this order.

1. **Pending** while a write is in flight.
2. **Conflicted** while a conflict stands.
3. **Failed** after an unsuccessful write. `failure()` gives its reason and returns `None` in all other states.
4. **Confirmed** when the current state is saved.
5. **LocalDraft** when a local draft holds the current state.
6. **Edited** otherwise.

In the table, `at` is the editor's `state.change_id()` at the time of the call. A refusal or a `false` return leaves the controller unchanged.

| Input | Requires | Changes | Returns |
| --- | --- | --- | --- |
| `new(at)` | The host has saved `at` | Starts confirmed, with explicit saves | A controller |
| `unsaved(at, now)` | The host needs to save `at` | Starts edited, with both edit times at `now` and explicit saves | A controller |
| `restart(at)` | A saved document has replaced the old one | Resets as for `new`, keeping timing and attempt numbering | Nothing |
| `restart_unsaved(at, now)` | An unsaved document has replaced the old one | Resets as for `unsaved`, keeping timing and attempt numbering | Nothing |
| `set_timing(timing)` | Any status | Sets or disables debounce, preserving edit times | Nothing |
| `record(event, now)` | Same epoch and a base revision equal to the current revision | Advances the current ID. A local edit updates the timers and clears a failure. A host change carries a current confirmation only if its base revision is at least the revision remembered at confirmation. | Whether accepted |
| `begin(change)` | In order, no attempt, no conflict, current ID, still needs saving | Starts a numbered attempt and clears a failure | An attempt or `Pending`, `Conflicted`, `NotCurrent`, `NothingToSave` |
| `finish(attempt, outcome, at)` | The exact attempt in flight and `at` in the current epoch | Ends the attempt. On confirmation, saves the attempt's captured ID as confirmed and remembers the greater of `at.revision` and the current revision. Otherwise records a failure or conflict. | Whether accepted |
| `draft_stored(change)` | Current ID | Records a local draft in any status | Whether accepted |
| `saved_as_copy(change, at)` | Both IDs in the current epoch and `change.revision` at or before the current revision | Confirms `change` and remembers the greater of `at.revision` and the current revision. Clears the attempt, failure, conflict and draft. Keeps edit times. | Whether accepted |

Five rules keep the host and controller in step.

1. Drain in order before `begin`. You can report a write result or a switch to a copy with events still queued. Pass `state.change_id()` as the last argument to `finish` and `saved_as_copy` when you report. A folded event counts as local if any part was local. A gap, replay or wrong epoch fails `record`. Stop and reconcile a gap. After a successful load or replacement, restart the controller explicitly.
2. A host change carries a confirmation only if the previous state was confirmed and the change was made after the report. Suppose the host starts writing B, then applies a change H to the editor and leaves H queued. If the host reports success before draining H, the write still saved only B, so draining H must leave B+H **Edited**. For a folded event the first change determines the base revision. Drafts and outstanding writes keep their original bytes.
3. Keep the attempt with its write. A stale report has no effect. Confirmation covers only `attempt.change()`, so a later change can leave another save due immediately.
4. The next local edit clears a failure and starts both deadlines again. A conflict survives edits and blocks retry until the host restarts or continues under a new identity.
5. Start one save at a time. Attempt numbers start at 1 and survive restarts. They wrap from the largest `u64` to 1. Match results within the same session.

### Explicit and debounced saves

Supply milliseconds from one monotonic host clock. With `set_timing(.None)` only an explicit request starts a write. With timing enabled, `due_at()` is the earlier of the last local edit plus `quiet_ms` and, if supplied, the first unsaved edit plus `max_ms`. Both sums saturate at the largest `u64`. Zero means immediately. A confirmation moves the start of the maximum interval to the first local edit the write missed. If it missed none and a host change leaves the document unsaved, the interval keeps its start, because the document has not been current on the server since then. The save that covers the host change can be due at once, and a local edit that follows moves only the quiet deadline. Only **Edited** and **LocalDraft** have a deadline. `due(now)` is true at and after that time.

Here the host wakes the loop after an editor call, an explicit Save or Retry, a timer firing or a write result. It serializes the drain, start and snapshot with editing. Its asynchronous writer returns the attempt with the outcome, including on failure. The host replaces its timer after each turn and cancels it for `None`.

```blood
let controller = bloodyrichtext.SaveController.new(state.change_id())
controller.set_timing(.Some(bloodyrichtext.SaveTiming { quiet_ms: 500, max_ms: .Some(5000) }))
while host.next_event() is .Some(event) {
    let now = host.now_ms()
    if event.result is .Some((attempt, outcome)) {
        let _ = controller.finish(attempt, outcome, state.change_id())
    }
    while state.take_change() is .Some(change) {
        if !controller.record(change, now) { return host.reconcile() }
    }
    if event.explicit || controller.due(now) {
        match try controller.begin(state.change_id()) {
            .Ok(attempt) => {
                let snapshot = state.snapshot()
                host.start_write(attempt, move snapshot)
            }
            .Err(reason) => host.refused(reason)
        }
    }
    host.set_timer(controller.due_at())
    host.show(controller.status(), controller.failure())
}
```

## When saving fails or the application stops

No outcome changes the document. Call `finish(attempt, outcome, state.change_id())` with `.Failed(.Error)` for a write error, `.Failed(.Timeout)` for an expired deadline or `.Conflicted` for a storage conflict. A timeout can leave the actual write result unknown. If backgrounding, navigation or closing means the answer will never arrive, report `.Failed(.Interrupted)`. If the host will still receive the result, keep the attempt pending.

**Retry** by calling `begin(state.change_id())` after draining. The new attempt covers the latest edits. A late answer to the earlier attempt is stale.

**Save as copy** by storing `state.snapshot()` under a new identity. If the host continues as the copy, call `saved_as_copy(snapshot.change, state.change_id())`. If the snapshot is ahead of the controller in the same epoch, drain and report the copy again. On acceptance, update the document ID. Any changes already queued behind the snapshot remain unsaved when drained. If the host stays on the original, leave the controller alone.

**Before closing**, check `close_warning(state.change_id())` even if events are still queued. `None` means that state is confirmed, `DraftOnly` means only a local draft holds it and `Unsaved` means neither holds it. A pending write gives no assurance that closing is safe.

**On suspension**, `state.snapshot()` is the synchronous hook for a best-effort host write in any status. During composition it captures only committed content. After storing a local draft, report `draft_stored(snapshot.change)`. The host must keep the bytes outside the editor to survive shutdown. Restoring a draft after a restart is P3-05. A host that loads draft bytes can start with `unsaved` until the durable save succeeds.
