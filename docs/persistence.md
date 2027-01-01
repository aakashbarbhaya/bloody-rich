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

## Change IDs

The epoch and revision together identify a committed state within one instance until either counter wraps. Different devices or instances can produce the same pair. For a globally unique key, combine the change ID with the document ID and a unique session value supplied by the host.

A [change event](editing.md#change-events) gives the editor's revision just before the change in `base_revision`. The host tracks its persisted revision separately, for example as a database version or an ETag.

## What stays out of the bytes

The bytes contain no selection, undo or redo history, pending marks, feature policy, block ID prefix, composition or event queue. The document ID and change ID travel alongside the bytes. Loading the bytes alone restores neither ID.

## Save states

The save controller's states and transitions follow here.
