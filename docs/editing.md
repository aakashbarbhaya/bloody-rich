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

## Words and logical lines

The [word reads](../core/text/word.blood) and [line reads](../core/text/line.blood) take byte offsets in the block's own content and report the same two offset errors as the cluster reads.

A word consists of consecutive clusters whose first scalar is alphanumeric or `_`. A single straight or curly apostrophe (U+0027 or U+2019) between two such clusters joins them. Mark changes do not split a word. Each inline node other than a hard break counts as a word of its own.

- `block.next_word_end(n)` skips white space, hard breaks and other separators, then passes one word. It stops at the block end if only separators remain and returns `None` if already there.
- `block.prev_word_start(n)` does the same backward, returning `None` at 0.
- From inside a cluster, begin the search at its end going forward or its start going backward.

For example, moving forward through `foo, bar` visits offsets 3 and 8. Moving backward visits 5 and 0. In `it's 5 o’clock` there are three words. The closing quote in `'quoted'` is left for the next move. The letters of `日本語のテキスト` form one word. Hosts with a language-specific tokenizer can use its result with `state.select`.

Only an inline node whose `is_break()` is true ends a logical line. `block.line_start(n)` returns the end of the preceding break or 0. `block.line_end(n)` returns the start of the next break or the block length. With `ab`, a break and `c`, the first line spans offsets 0 to 2 and the second spans 5 to 6. Consecutive breaks enclose an empty line. A raw newline in paragraph text is white space.

`Document.to_plain_text` and `Registry.plain_text` write one LF for a break even if it carries a label. In `Block.to_text` it still occupies the three bytes of U+FFFC and counts as one host unit.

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

`check` is a dry run. Both calls edit a private working copy and validate any final selection against it. Only `apply` commits the result. A refusal leaves the original document, its ID index and its canonical bytes unchanged. `TransactionError.Step(i, cause)` counts from zero. `TransactionError.Selection(cause)` reports a bad final position after every step succeeded. Neither error includes document text. A transaction can hold thousands of steps. Removing or inserting many blocks in one transaction rebuilds the block order once, so prefer it to one transaction per block. Pass the application's [registry](extensions.md#create-and-edit-registered-content) to both calls. A step checks the registered attribute rules only for what it creates or names, as described below.

Steps use UTF-8 byte offsets on scalar boundaries. Ranges include the start and exclude the end. Empty text, an empty range and a value equal to the old one are valid after the usual checks.

| Constructor on `Step` | Effect | What undoes it |
| --- | --- | --- |
| `insert_text` | Insert at an offset. Inherit the containing run's marks, preferring the left run at a shared edge. | Delete the inserted bytes. |
| `split_block(block, offset, new_id)` | Move everything from the offset into a new text block immediately after the first. Copy its kind, language, direction and every attribute, including unrecognized names. A cut run keeps its marks on both sides. Either block can be empty. | Join the two blocks. |
| `join_block(target, source)` | Append the immediately following block's content, merge adjacent runs with equal marks and free the source ID. Keep the target's own attributes. | Split at the old target length, restoring the source ID, kind, language, direction and attributes. |
| `insert_break(block, offset)` | Insert `{"kind":"break"}` at a scalar boundary without consulting the registry. The break has no label, attributes or marks. | Delete its three bytes. |
| `delete_text` | Remove a range, including whole covered nodes. | Reinsert its clipped runs with complete marks and its nodes. |
| `add_mark`, `remove_mark` | Set or clear bold or italic on text in the range. Skip nodes and keep all other marks. | Restore the original slice, including partially marked runs. |
| `set_block_direction`, `set_block_language`, `set_block_extension` | Set a block override or extension. Pass `None` to clear it. | Restore the old value or absence. |
| `set_language`, `set_extension` | Set or clear the document's own value. An explicit null is a value. | Restore the old value or absence. |
| `insert_paragraph` | Insert an empty paragraph before the given top-level block or append with `None`. | Remove that paragraph. |
| `insert_block` | Insert a registered leaf with an optional nonempty label and attributes before a top-level block or at the end. | Remove that leaf. |
| `insert_node` | Insert an unmarked registered inline node at a scalar boundary. Map positions as for three inserted bytes. | Delete those three bytes. |
| `set_mark`, `clear_mark` | Set a registered mark with replacement attributes or clear it on text only. Join adjacent runs whose full marks now agree. | Restore the old slice. |
| `set_node_extension` | Set or clear an attribute of the registered inline node starting at the offset. | Restore the old value or absence. |
| `remove_block` | Remove a top-level block of any kind and free every ID in its subtree. | Restore the whole subtree before its next sibling, or at the end. |

The first applicable `StepError` wins.

1. Resolve the target or insertion anchor. An absent ID gives `UnknownBlock`. A nested target gives `UnrecognizedBlock`. Atomic top-level blocks permit insertion before them and removal as a whole. Only registered ones allow changes to direction, language and extension attributes. Content edits still give `UnrecognizedBlock`.
2. A named block kind, inline kind or mark must be registered in its category (`Unregistered`). A supplied label must be nonempty (`EmptyLabel`). Attribute names must be unique (`DuplicateAttribute`). A step that creates a leaf, a node or a mark checks each attribute registered for it in name order for required presence (`MissingAttribute`) and shape (`InvalidValue`). For a leaf check the kind first, then rules for every block. A step that sets or clears an attribute checks only the rule for that name. Clearing a required attribute gives `MissingAttribute`, even if it is already absent, and a value of the wrong shape gives `InvalidValue`. Changing a language or direction checks no rule.
3. A range starting past its end gives `InvertedRange`. Check the sole offset or the start followed by the end. Beyond the block gives `OffsetOutOfRange`. An interior byte gives `NotScalarBoundary`. A node setter needs the offset to find its owner, so it checks the offset and node start (`NotANode`) before registration and attributes.
4. Inserting a block with an ID already in use at any depth gives `DuplicateId`.
5. Each step must fit the canonical byte limit. Exceeding it gives `DocumentTooLarge`, even if a later step would shrink the document.

For `split_block`, resolve the text block, check the scalar offset, check the new ID for `DuplicateId` and finally check size. The block's own ID is taken. For `join_block`, resolve the target first and the source second. Each must be a top-level text block. An atomic or nested operand gives `UnrecognizedBlock`. Then `CannotJoin` means the source does not immediately follow the target, including when both IDs are the same. Use the order and IDs left by earlier steps. Size comes last. For `insert_break`, check the target, offset and size in that order.

A paragraph made by `insert_paragraph` has no attributes, so the rules for every block apply to it only after all the steps have run. If your application requires an attribute on every block, set it with `set_block_extension` in the transaction that inserts the paragraph. A paragraph that still lacks one gives `TransactionError.Step(i, MissingAttribute)`, where `i` is the step that inserted it, the lowest if there are several. A paragraph removed again is not checked. Any step's own refusal comes before this check and the final selection comes after it.

Splitting a loaded paragraph copies even attributes that violate a rule. Neither half needs to pass the rules for every block. When the same transaction inserted the paragraph with `insert_paragraph`, the deferred check also follows each successive split. The transaction reports a violation on a surviving block at the step that created it. For example, insert `a`, split it into `a` and `b`, then remove `a`. A missing required attribute on `b` fails at step 1. Restoring a joined block during undo skips this check.

`Applied.inverse` contains the inverse steps in reverse order. Private restoration steps carry the old slices or subtrees. Inverses skip registry checks so that even previously invalid or unregistered data can be restored. Adjacent runs with identical marks join on restoration. Applying the inverse returns a new inverse for redo. An inverse used on a different document still checks the target, offsets, size and every restored ID. It restores saved content at those coordinates, so use it against the result it came from.

## Mapping and editor state

[Mapping.map](../core/edit/mapping.blood) follows the steps in order. For an insertion at byte 3 of two bytes, positions before 3 stay put and later positions advance by two. At 3, `Bias.Before` stays at 3 and `Bias.After` moves to 5. Deleting a range leaves positions through the start unchanged, collapses interior positions to the start and subtracts the deleted length at and after the end. This makes a deletion followed by insertion select the side of the replacement according to bias.

Splitting `a` at byte `k` into `a` and `b` leaves earlier offsets in `a`. Later offsets `p` move to `b` at `p - k`. Exactly at `k`, `Bias.Before` stays at the end of `a` and `Bias.After` moves to the start of `b`. A caret follows the latter rule. Joining `b` back into `a` leaves every position in `a` unchanged. With either bias, an offset `p` in `b` moves to `a` at the old length of `a` plus `p`. An invalid `Before` or `After` place on the source, or an offset that would overflow, gives `None`. Later steps act on the new block and offset, so removing `b` after a split loses positions that moved there. A hard break maps like three inserted bytes.

Inserting an empty paragraph or leaf, changing marks and setting attributes preserve positions. Text edits leave other blocks and atomic carets alone. Removing a block returns `None` for every ID in its subtree, even if a later step reuses the ID. If a stale mark inverse actually replaces text with different scalar boundaries, it maps as a deletion followed by insertion so surviving positions stay valid.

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

## Selection and movement

`doc.position_order(a, b)` checks the two positions in argument order and returns `Less`, `Equal` or `Greater`. Compare block paths by the first differing index. When one path is a prefix of the other, the shorter comes first. Within a block, `Before` precedes ascending offsets and `After` comes last. `doc.selection_range(selection)` checks the anchor then the head and returns a `SelectionRange` with ordered `start` and `end`. Its `backward` flag is true only when the head precedes the anchor. A caret has equal ends. `state.selection_range()` returns `None` without a selection.

A text block runs from offset 0 to its byte length. An atomic block runs from `Before` to `After`. `doc.first_position()` and `doc.last_position()` return the outermost positions, or `None` for a document with zero blocks. [Movement](../core/edit/navigate.blood) uses logical document order even in right-to-left text. The host maps its keys to directions. For wrapped lines, vertical movement and visual order, the host computes a target from layout and calls `state.select`.

`doc.move_position(position, unit, way)` checks its starting position and returns it unchanged when there is nowhere to go.

| Motion unit | Backward | Forward |
| --- | --- | --- |
| `Cluster` | Previous cluster boundary. From the block start, the previous block's end. | Next cluster boundary. From the block end, the next block's start. |
| `Word` | Previous word start. Cross a block edge as for `Cluster`. | Next word end. Cross a block edge as for `Cluster`. |
| `Line` | Logical line start or `Before` on an atomic block. | Logical line end or `After` on an atomic block. |
| `Block` | Block start. From there, the previous block's start. | Block end. From there, the next block's end. |
| `Document` | First position. | Last position. |

On an atomic block, `Cluster` and `Word` cross the object in one step. For example, moving forward from the preceding paragraph's end visits `Before`, then `After`, then the following block's start.

Pass a `Motion` with `unit`, `way` and optional `extend` to `state.moved_selection` to preview the result. With `extend: true` the anchor stays and only the head moves. Otherwise a caret moves directly. A range collapses at its start going backward or its end going forward. For `Cluster` that completes the move. The other units then move from that edge. `state.move_selection` stores the result and returns whether the selection changed. With no selection, preview returns `None` and movement returns false. Movement never writes to the document, runs a command hook or creates a transaction.

`Selection.block(id)` spans an atomic block from `Before` to `After`. `Selection.node(id, n)` spans three bytes starting at offset `n`. Both just construct values. `select` validates their endpoints. In either direction `state.selected_object()` returns `SelectedObject.Block(id)` or `SelectedObject.Node(id, n)` only for an exact object selection. A break, a literal U+FFFC, any other text or a wider range gives `None`.

## Commands and queries

Every [command](../core/command/command.blood) has a stable `Command.Id`. Call `command.prepare(state, registry)` to obtain a transaction checked against that state. `command.is_available(state, registry)` reports whether preparation would succeed. `state.run(command, registry)` builds and applies directly. A caller can run a command without checking first.

Commands read a caret inside a cluster at its end and widen a nonempty range outward to cluster boundaries. This keeps combining sequences, conjuncts and emoji together even across mark boundaries. Each inline node counts as one cluster.

| Command | Action and resulting selection |
| --- | --- |
| `insert_text(text)` | Delete a selected range first, then insert. Leave a caret just past the new text. Empty input is refused. |
| `delete_selection()` | Delete a nonempty range and leave the caret at its start. |
| `delete_backward()`, `delete_forward()` | Delete a selected range as above. At a caret delete one preceding or following cluster and leave the caret at the deletion start. Refuse at the corresponding block edge. |
| `toggle_mark(mark)` | Remove the mark when active throughout, otherwise add it throughout. Keep the widened range in its original direction. A caret or a range containing only nodes is refused. |
| `set_mark(name, attributes)` | Set or replace a registered mark on selected text. Keep the widened range in its original direction. Refuse a caret or a range of nodes only. |
| `clear_mark(name)` | Clear a registered mark and keep the widened range in its original direction. Refuse a caret or inactive coverage. |
| `insert_node(kind, label, attributes)` | Replace the range with one registered node. Leave the caret just after it. |
| `insert_block(id, kind, label, attributes)` | Insert a registered leaf after the selected top-level block, including an atomic block. Preserve the exact selection. |

The first `CommandError` wins in this order. `NoSelection` means there is no selection. `SelectionSpansBlocks` means the ends name different blocks. `NotText` means an atomic block for a command that needs text. `NothingToChange` covers the command-specific refusals above. `Vetoed(name)` identifies the first [command hook](extensions.md#allow-or-veto-a-command) to refuse the request. `Refused` carries the transaction error. A refusal changes neither the document nor the selection.

[EditorState.mark_coverage](../core/command/query.blood) uses the same widened range. It reports `Active` for all text marked, `Mixed` for some, and `Inactive` for none. It skips nodes. A caret reports the marks typing would take, preferring the run ending there and then the run starting there. With no adjacent text, no selection, only nodes, an atomic block or a selection across blocks, the answer is `Inactive`.

`EditorState.extension_mark_coverage(name)` applies the same rules to a `Name` among the other marks. It works independently of registration and ignores differences in attributes. Passing `bold` or `italic` here always gives `Inactive`. Use `mark_coverage` for those two.
