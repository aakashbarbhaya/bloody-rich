# Editing

## Positions

A [`Position`](../core/edit/position.blood) holds a `BlockId` and a place in that block. Inserting or removing other blocks can change the block's path without changing the position. The constructors only build the value. Call `doc.check_position(position)` to check it against the current document.

- `Position.text(id, n)` places the caret at UTF-8 byte offset `n` in a recognized text block (currently a paragraph). Both 0 and `block.text_len()` are valid. Offsets must fall on Unicode scalar boundaries. Each inline node occupies the three bytes of U+FFFC, regardless of its label.
- `Position.before(id)` places the caret immediately before an atomic block.
- `Position.after(id)` places it immediately after an atomic block.

Every kind the core does not recognize is atomic, even if it has content or a registry entry. A caret cannot enter its descendants.

The check reports the first applicable `PositionError` in this order.

1. `UnknownBlock` if the ID is absent.
2. `InertAncestor` if an ancestor is atomic.
3. `NotText` for an offset on an atomic block, or `NotAtomic` for either outside caret on a text block.
4. `OffsetOutOfRange` for an offset past the end.
5. `NotScalarBoundary` for an offset inside a scalar, including either interior byte of an inline node.

## Finding a block

The document searches its [ID index](../core/model/index.blood) in logarithmic time. `doc.block(id)` lends the block and `doc.block_path(id)` returns its current zero-based path. For example, `[2, 0]` means the first child of the third top-level block. Both return `None` for an absent ID. `doc.contains_id(id)` includes descendants. Only a top-level block has a `doc.block_index(id)` for the model edits.

## Grapheme clusters

A scalar boundary can be inside a character. For example, in `e` followed by U+0301 the byte offsets are 0, 1 and 3. A caret moving by character skips 1. The [cluster reads](../core/text/cluster.blood) work on any block's own content, including unrecognized blocks. They leave position validation and the model's scalar-exact range edits unchanged.

A text segment contains all adjacent text runs between inline nodes or block ends. Each segment follows Unicode extended grapheme boundaries (UAX #29, ADR-049). A mark may start in the middle of a cluster without breaking it. Every inline node is a cluster on its own, even before a combining mark. A literal U+FFFC in a run follows the ordinary text rules.

| Read at byte offset `n` | At a cluster boundary | Inside a cluster |
| --- | --- | --- |
| `block.is_cluster_boundary(n)` | true | false |
| `block.cluster_floor(n)` | `n` | start |
| `block.cluster_ceil(n)` | `n` | end |
| `block.prev_cluster(n)` | previous boundary, or `None` at 0 | start |
| `block.next_cluster(n)` | next boundary, or `None` at the block end | end |

An empty block has one boundary at 0. All five reads fail with `OffsetError.OutOfRange` past `block.text_len()` and `OffsetError.NotScalarBoundary` inside a UTF-8 scalar or either interior byte of a node.

## Host offsets

[Host offsets](../core/text/offsets.blood) count from the start of one block (ADR-050). Blood already uses UTF-8 bytes. Use `HostUnit.Utf16` for JavaScript strings or `HostUnit.Scalars` for hosts that count Unicode code points. A node takes one unit in either system, regardless of its label. A scalar above U+FFFF takes two UTF-16 units.

- `block.host_len(unit)` counts the whole block.
- `block.to_host_offset(n, unit)` converts a byte offset with the same refusals as the cluster reads.
- `block.from_host_offset(n, unit)` returns the byte offset. It refuses an offset past the host length with `OutOfRange` and a position between surrogate halves with `NotScalarBoundary`.

The conversions are inverses at scalar boundaries, including ones inside a cluster. Each walks the prefix up to the requested offset with constant extra space. For a caret, convert to bytes first and then choose a cluster boundary.

## Steps and transactions

A [step](../core/edit/step.blood) describes one change. Build a [transaction](../core/edit/transaction.blood) with `Transaction.new()` and append steps with `push`. Each step sees the result of the preceding steps. For example, you can insert a paragraph and immediately address it by ID. These two examples form one sequence in a Blood test or a function that propagates the errors.

```blood
let id = bloodyrichtext.BlockId.from_str("p")?
let registry = bloodyrichtext.Registry.new()
let tx = bloodyrichtext.Transaction.new()
tx.push(bloodyrichtext.Step.insert_paragraph(id, .None))
tx.push(bloodyrichtext.Step.insert_text(id, 0, "ab"))
let doc = bloodyrichtext.Document.new()
tx.check(doc, registry)?
let applied = doc.apply(tx, registry)?
let inverse = move applied.inverse
let mapping = move applied.mapping
assert mapping.map(bloodyrichtext.Position.text(id, 0), .After) == .Some(bloodyrichtext.Position.text(id, 2))
assert inverse.len() == 2
```

`check` is a dry run. Both calls edit a private working copy and validate any final selection against it. Only `apply` commits the result. A refusal leaves the original document, its ID index and its canonical bytes unchanged. `TransactionError.Step(i, cause)` counts from zero. `TransactionError.Selection(cause)` reports a bad final position after every step succeeded. Neither error includes document text. Pass the application's registry even for core steps, which use only the model rules.

Steps use UTF-8 byte offsets on scalar boundaries. Ranges include the start and exclude the end. Empty text, an empty range and a value equal to the old one are valid after the usual checks.

| Constructor on `Step` | Effect | What undoes it |
| --- | --- | --- |
| `insert_text` | Insert at an offset. Inherit the containing run's marks, preferring the left run at a shared edge. | Delete the inserted bytes. |
| `delete_text` | Remove a range, including whole covered nodes. | Reinsert its clipped runs with complete marks and its nodes. |
| `add_mark`, `remove_mark` | Set or clear bold or italic on text in the range. Skip nodes and keep all other marks. | Restore the original slice, including partially marked runs. |
| `set_block_direction`, `set_block_language`, `set_block_extension` | Set a block override or extension. Pass `None` to clear it. | Restore the old value or absence. |
| `set_language`, `set_extension` | Set or clear the document's own value. An explicit null is a value. | Restore the old value or absence. |
| `insert_paragraph` | Insert an empty paragraph before the given top-level block or append with `None`. | Remove that paragraph. |
| `remove_block` | Remove a top-level block of any kind and free every ID in its subtree. | Restore the whole subtree before its next sibling, or at the end. |

The first applicable `StepError` wins.

1. Resolve the target or insertion anchor in the current working copy. An absent ID gives `UnknownBlock`. A nested target gives `UnrecognizedBlock`. A top-level unrecognized block permits insertion before it and removal as a whole. Editing inside it gives `UnrecognizedBlock`.
2. Insertion rejects an ID already present at any depth with `DuplicateId`. A range rejects a start past its end with `InvertedRange`.
3. Check the sole offset, or the start followed by the end. Beyond the block gives `OffsetOutOfRange`. An interior byte gives `NotScalarBoundary`.
4. Each step must fit the canonical byte limit. Exceeding it gives `DocumentTooLarge`, even if a later step would shrink the document.

`Applied.inverse` contains the inverse steps in reverse order. Private restoration steps carry the old slices or subtrees. Adjacent runs with identical marks join on restoration. Applying the inverse returns a new inverse for redo. An inverse used on a different document still checks the target, offsets, size and every restored ID. It restores saved content at those coordinates, so use it against the result it came from.

## Mapping and editor state

[Mapping.map](../core/edit/mapping.blood) follows the steps in order. For an insertion at byte 3 of two bytes, positions before 3 stay put and later positions advance by two. At 3, `Bias.Before` stays at 3 and `Bias.After` moves to 5. Deleting a range leaves positions through the start unchanged, collapses interior positions to the start and subtracts the deleted length at and after the end. This makes a deletion followed by insertion select the side of the replacement according to bias.

Block insertion, mark edits and attribute changes preserve positions. Text edits leave other blocks and atomic carets alone. Removing a block returns `None` for every ID in its subtree, even if a later step reuses the ID. If a stale mark inverse actually replaces text with different scalar boundaries, it maps as a deletion followed by insertion so surviving positions stay valid.

A [selection](../core/edit/state.blood) has an anchor and a head in that order. They may span blocks. Equal positions give a collapsed selection, also built with `Selection.caret`. A new `EditorState` owns its document and starts without a selection. `select` checks the anchor, then the head, before changing anything. Pass `None` to clear it.

```blood
let pos = bloodyrichtext.Position.text(id, 2)
let state = bloodyrichtext.EditorState.new(move doc)
state.select(.Some(bloodyrichtext.Selection.caret(pos)))?
let command = bloodyrichtext.Command.delete_backward()
if command.is_available(state, registry) {
    let result = state.run(command, registry)?
    assert state.document().to_plain_text() == "a"
    let _ = state.apply(result.inverse, registry)?
}
```

`tx.set_selection(.Some(selection))` sets the selection in the result, even for a transaction with zero steps. Otherwise `state.apply` maps both ends with `After` and clears the selection if either disappears. Its inverse restores the previous selection, including absence. A refused transaction preserves the whole state. `doc.apply` only validates the supplied selection and returns an inverse without one.

## Commands and queries

Every [command](../core/command/command.blood) has a stable `Command.Id`. Call `command.prepare(state, registry)` to obtain a transaction checked against that state. `command.is_available(state, registry)` reports whether preparation would succeed. `state.run(command, registry)` builds and applies directly. A caller can run a command without checking first.

Commands read a caret inside a cluster at its end and widen a nonempty range outward to cluster boundaries. This keeps combining sequences, conjuncts and emoji together even across mark boundaries. Each inline node counts as one cluster.

| Command | Action and resulting selection |
| --- | --- |
| `insert_text(text)` | Delete a selected range first, then insert. Leave a caret just past the new text. Empty input is refused. |
| `delete_selection()` | Delete a nonempty range and leave the caret at its start. |
| `delete_backward()`, `delete_forward()` | Delete a selected range as above. At a caret delete one preceding or following cluster and leave the caret at the deletion start. Refuse at the corresponding block edge. |
| `toggle_mark(mark)` | Remove the mark when active throughout, otherwise add it throughout. Keep the widened range in its original direction. A caret or a range containing only nodes is refused. |

The first `CommandError` wins in this order. `NoSelection` means there is no selection. `SelectionSpansBlocks` means the ends name different blocks. `NotText` means an atomic block. `NothingToChange` covers the command-specific refusals above. `Refused` carries the transaction error. A refusal changes neither the document nor the selection.

[EditorState.mark_coverage](../core/command/query.blood) uses the same widened range. It reports `Active` for all text marked, `Mixed` for some, and `Inactive` for none. It skips nodes. A caret reports the marks typing would take, preferring the run ending there and then the run starting there. With no adjacent text, no selection, only nodes, an atomic block or a selection across blocks, the answer is `Inactive`.
