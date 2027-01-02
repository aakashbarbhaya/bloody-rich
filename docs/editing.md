# Editing

## Instances

A Blood application normally holds an [`Editor`](../core/editor/editor.blood). Move a registry into it once. The editor lends `state()` and `registry()` for reads and keeps the same registry for its lifetime. Call writes on the editor and omit the registry argument. It also offers `prepare(command)`, `is_available(command)` and `extension_mark_coverage(name)`. Other reads go through `editor.state()`.

```blood
let editor = bloodyrichtext.Editor.new(bloodyrichtext.Registry.new())
let _ = editor.run(bloodyrichtext.Command.insert_text("Hello"))?
let saved = bloodyrichtext.encode(editor.state().document())
```

Hold [`EditorState`](../core/edit/state.blood) directly when the host supplies the registry per call, as the proof bridge does. The examples below use this lower layer. Both layers have the same [lifecycle](../core/edit/lifecycle.blood). All new instances start at epoch 0 and revision 0 with no document ID, no last origin and an empty change queue.

- `Editor.new(move registry)` and `EditorState.blank()` create one empty paragraph named `b-0`, a caret at byte 0 and `b-1` as the next ID. Typing works immediately.
- `Editor.with_document(move document, move registry)` and `EditorState.new(move document)` start with the given document and no selection. A document with zero blocks stays empty.
- `load(bytes)` opens another document with the [versioned loader](../core/codec/load.blood) and returns the source version. A `LoadError` retains its offset and any migration details. Failure leaves the whole session intact, including a typing group, provisional input, epoch, document ID and waiting events.
- `replace_document(move document)` returns the old document. Replacement and successful load clear the selection, pending marks, composition and both history stacks. They advance the epoch, reset the revision to 0, clear the origin and document ID and discard all waiting events. They keep the feature policy, block ID prefix and history limits and restart the block ID search.

### Host updates

Use a host update for a change to the **same document**, such as a remote edit or a controlled component's value. Both forms work during composition and bypass command hooks. A [read-only session](#read-only-sessions) refuses both forms before checking the request.

| Effect | `apply_host(transaction, registry)` | `update_document(move document)` |
| --- | --- | --- |
| Result | `Applied` with inverse and mapping. A `TransactionError` leaves everything unchanged. | `Some(old_document)` on change, `None` on equality. Fails with `ReadOnly` even for an equal document in a read-only session. |
| No change | No steps. A supplied selection is still validated and always ignored. | Equal documents, including different JSON spellings of the same value. |
| Selection | Map in the old document's order, preserving direction. Drop if either end disappears. | Keep anchor and head if both positions are valid, otherwise clear. |
| Composition | Map its place like the selection, preserving provisional text. Drop if an end disappears. | Keep when both ends are valid and still in order, otherwise drop. |
| Pending marks | Keep only if the resulting caret is in a block that takes marks. | Same rule. Code and atomic blocks clear them. |
| History | Clear both stacks and close the group. Keep limits. | Same. |
| Block IDs | Advance past occupied IDs. | Search from zero with the current prefix. |
| Revision and origin | Advance once with `Host` for any steps, even if the bytes stay equal. | Advance once with `Host` for a different document. |

Both forms keep the epoch, document ID and waiting events. Each change adds one [event](#change-events). The no-change cases preserve every public read and the open group. A host can hand the editor's own value back after every keystroke. The whole-value check compares canonical length and block count first, then compares the documents structurally. A new value can shorten a block or put a saved offset inside a UTF-8 scalar. Either makes that position invalid.

For a host transaction a caret maps with `Before`, so an insertion exactly there stays after the caret. A range's first end maps with `After` and its last with `Before`. Insertions at either edge stay outside, even for a backward selection. If the ends cross, both become the mapped first end. A composition follows its own place even if the selection has moved.

### Which blocks changed

Within one `EditorState`, two reads of a top-level block with the same ID and the same [`Block.stamp()`](../core/model/document.blood) give equal blocks, including their children. Compare stamps for equality only, within that state. A state has 2^64 stamps to give and the promise holds within them: the counter wraps after that, which a state that commits a million times a second reaches in about 580,000 years.

A committed transaction gives a fresh stamp to each block in its working copy, even when its value ends up equal. This includes undo, redo and host edits. Other blocks keep their stamps. Selection changes, provisional input, refusals and empty transactions leave all stamps alone.

Creation, replacement, a successful load and a changed whole-document update stamp every top-level block. An equal `update_document` leaves all stamps alone. A list edit can renumber later items whose stamps stayed the same, so check the [ordinal](#numbering-with-listcounter) separately.

### Change events

Drain [change events](../core/edit/change.blood) after each call. `queued_changes()` counts waiting entries. `take_change()` removes the oldest and returns `None` when the queue is empty. Save the current document once if any event was local. This prevents a host update by itself from triggering a save back to its sender.

```blood
let local = false
while state.take_change() is .Some(event) {
    if event.is_local() { local = true }
}
if local && state.document_id() is .Some(id) {
    save(id.as_str(), state.change_id(), bloodyrichtext.encode(state.document()))
}
```

Here `save` belongs to the host. Use [`state.snapshot()`](persistence.md) to take the bytes, format version and both IDs together.

Give the document a name before editing with `state.set_document_id(.Some(bloodyrichtext.DocumentId.from_str("notes/7")?))`. The ID is opaque UTF-8 text of 1 to 256 bytes (`MAX_DOCUMENT_ID_BYTES`). An empty or longer name gives `InvalidDocumentId`. The ID never enters the saved bytes. Setting it or clearing it with `.None` changes nothing else, even during composition. **An event belongs to the current `document_id()` when taken.** Renaming first puts even earlier events under the new name. Drain before renaming, replacing or loading if those events matter.

`change_id()` returns `ChangeId { epoch, revision }`. The epoch counts successful loads and replacements. Revision 0 names the document as given. Each commit advances `revision()` once and sets `last_origin()` to its source. Both counters wrap after the largest `u64`. The pair identifies a state within one instance until wrap. For uniqueness across devices or sessions, add the document ID and a host-supplied session identifier.

An event holds numbers only. Its `base_revision` is the editor revision just before the change, distinct from any storage version the host tracks. Its `id` is the resulting change ID. Its `origin` identifies the source and its `count` starts at 1. Keep the result of the editing call separately if you need its inverse or mapping.

| Call | Event origin |
| --- | --- |
| `run` with steps | `Command` |
| `apply` with steps, including byte-preserving steps | `Transaction` |
| `commit_composition` with steps | `Composition` |
| `undo` or `redo` with an entry | `Undo` or `Redo` |
| `apply_host` with steps or `update_document` with a different value | `Host` |
| `select`, `move_selection`, `select_all`, pending marks at a caret, any transaction without steps | None |
| `begin_composition`, `update_composition`, `cancel_composition`, empty commit | None |
| Refusal, empty undo or redo, equal `update_document` | None |
| `set_policy`, `set_history_limits`, `seed_block_ids`, `clear_history`, `close_history_group`, `set_document_id` | None |
| `load`, `replace_document` | None |

At 64 waiting entries (`MAX_QUEUED_CHANGES`), each further change folds into the newest entry. The older 63 stay intact. The newest keeps its base revision, takes the latest ID and increments its count up to the largest `u64`. Beyond that point the count stays saturated while the ID continues to advance. Its origin is the most recent local origin, or `Host` if all changes came from the host. So `event.is_local()` remains true through a later host update. Taking an entry makes room for the next change to stand alone.

### Disposal and isolation

Drop an editor to dispose of it. Blood ownership makes a later call a compile error, so there is no `dispose` function. A bridge host frees the session handle with `state_free`. Instances share nothing because the core has no global that changes. Each editor owns its state, history, registry and command hooks. Dropping one leaves the others untouched.

`EditorState` has no `==`. Compare `document()` and `selection()` to check that undo restored the content and caret. To check a refusal, also compare `pending_marks()`, `composition()`, `next_block_id()`, both history depths, the limits, `policy()`, `change_id()` (epoch and revision), `last_origin()`, `document_id()` and the waiting events in order. Drain copies made with `to_owned()` to compare the queues without consuming the originals.

## Core block types

Use [`Block.block_type`](../core/model/block.blood) to read `Some(BlockType)` for a recognized kind or `None` for any other kind. The variants are `Paragraph`, `Heading(HeadingLevel)`, `Quote`, `Code`, `Bullet`, `Numbered`, `Task` and `Divider`. The corresponding `Block.Kind` constants are `PARAGRAPH`, `HEADING`, `QUOTE`, `CODE`, `BULLET`, `NUMBERED`, `TASK` and `DIVIDER`. A multi-paragraph quotation uses consecutive quotes.

`HeadingLevel.new(n)` accepts a `u8` from 1 through 6 and otherwise fails with `InvalidHeadingLevel`. Read the number with `level.get()`. Only a heading returns `Some(level)` from `block.heading_level()`. Its `level` remains in the sorted attribute list and readable with `opaque_attribute`. On any other kind that name has no meaning to the reader. Extension setters require dotted names, so only a type change can set a heading's level.

[`BlockType.is_list()`](../core/model/list.blood) recognizes `Bullet`, `Numbered` and `Task`. Consecutive items are siblings. `Indent.new(level)` accepts a `u8` from 0 to `MAX_INDENT` (8). Larger values give `InvalidIndent`. Read the level with `block.indent().get()`. Zero means the top level and is also the answer for every other kind. `block.is_checked()` is true only for a checked task. The stored attributes remain readable in the sorted attribute list. An opaque `indent` or `checked` on a kind that does not define it has no effect on these reads.

## Numbering with ListCounter

Create one `ListCounter.new()` for each sequence of siblings. Feed every block from `doc.blocks()` to `counter.next(block)` in order, including blocks that have no number. Rendering and export can use the same single pass. Nothing is written to the document.

- A numbered item at level `n` increments that level's count, clears all deeper counts and returns `Some(count)`. Counts start at zero and saturate at the maximum `u64`.
- A bullet or task clears its own level and all deeper levels. A block of any other kind clears all nine counts. Both return `None`.
- Shallower counts survive nested lists. A skipped level needs no placeholder. An item at a previously unused level starts at 1, even at the start of the document.

Here `n`, `b`, `t` and `p` mean numbered, bullet, task and paragraph. Parentheses give the level when above zero. A dash means `None`.

| Siblings | Ordinals |
| --- | --- |
| `n n n` | 1 2 3 |
| `n n(1) n(1) n` | 1 1 2 2 |
| `n b n` | 1 – 1 |
| `n b(1) n` | 1 – 2 |
| `n p n` | 1 – 1 |
| `n(2) n n(2)` | 1 1 1 |
| `n n(1) n(2) n(1) n(2)` | 1 1 1 2 1 |
| `n t(1) n(1)` | 1 – 1 |
| `n divider n` | 1 – 1 |
| `n unknown n` | 1 – 1 |
| `n(1) n(3) n(1)` | 1 1 2 |
| `n(1) x n(1) n(1)` for any other kind `x` at level 0 | 1 – 1 2 |

## Positions

A [`Position`](../core/edit/position.blood) holds a `BlockId` and a place in that block. Inserting or removing other blocks can change the block's path without changing the position. The constructors only build the value. Call `doc.check_position(position)` to check it against the current document.

- `Position.text(id, n)` places the caret at UTF-8 byte offset `n` in a recognized text block (paragraph, heading, quote, code or list item). Both 0 and `block.text_len()` are valid. Offsets must fall on Unicode scalar boundaries. Each inline node occupies the three bytes of U+FFFC, regardless of its label.
- `Position.before(id)` places the caret immediately before an atomic block.
- `Position.after(id)` places it immediately after an atomic block.

A divider is atomic. Every kind the core does not recognize is also atomic, even if it has content or a registry entry. A caret cannot enter its descendants.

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
- `block.word_at(n)` returns the byte range of the word containing the scalar to the right of this offset. An internal apostrophe belongs to the word. An inline chip counts as one word. A separator, a break and the block end give `None`. A double click on punctuation can therefore select just the clicked cluster.
- From inside a cluster, begin the search at its end going forward or its start going backward.

For example, moving forward through `foo, bar` visits offsets 3 and 8. Moving backward visits 5 and 0. In `it's 5 o’clock` there are three words. The closing quote in `'quoted'` is left for the next move. The letters of `日本語のテキスト` form one word. Hosts with a language-specific tokenizer can use its result with `state.select`.

In code only LF (U+000A) ends a logical line. Elsewhere only a node whose `is_break()` is true ends one. `block.line_start(n)` returns the end of the preceding break or 0. `block.line_end(n)` returns the start of the next break or the block length. With `ab`, a break and `c`, the first line spans offsets 0 to 2 and the second spans 5 to 6. Consecutive breaks enclose an empty line. A raw newline in paragraph text is white space.

`Document.to_plain_text`, `Fragment.to_plain_text` and `Registry.plain_text` give each text block its text, preserving code whitespace including LF. A divider contributes `---`. All three reads write one LF for a break even if it carries a label. In `Block.to_text` it still occupies the three bytes of U+FFFC and counts as one host unit.

## Host offsets

[Host offsets](../core/text/offsets.blood) count from the start of one block (ADR-050). Blood already uses UTF-8 bytes. Use `HostUnit.Utf16` for JavaScript strings or `HostUnit.Scalars` for hosts that count Unicode code points. A node takes one unit in either system, regardless of its label. A scalar above U+FFFF takes two UTF-16 units.

- `block.host_len(unit)` counts the whole block.
- `block.to_host_offset(n, unit)` converts a byte offset with the same refusals as the cluster reads.
- `block.from_host_offset(n, unit)` returns the byte offset. It refuses an offset past the host length with `OutOfRange` and a position between surrogate halves with `NotScalarBoundary`.

The conversions are inverses at scalar boundaries, including ones inside a cluster. Each walks the prefix up to the requested offset with constant extra space. For a caret, convert to bytes first and then choose a cluster boundary.

## Steps and transactions

A [step](../core/edit/step.blood) describes one change. Build a [transaction](../core/edit/transaction.blood) with `Transaction.new()` and append steps with `push`. Each step sees the result of the preceding steps. For example, you can insert a paragraph and immediately address it by ID. The examples on this page form one sequence in a Blood test or a function that propagates the errors.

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
| `add_mark`, `remove_mark` | Set or clear bold, italic, underline, strikethrough or code on text in the range. Skip nodes and keep all other marks. | Restore the original slice, including partially marked runs. |
| `set_link(block, start, end, href)` | Set the checked destination on text in the exact range. Keep other link attributes. Skip nodes and join equal neighbours. | Restore the old slice, including any unsafe destination. |
| `remove_link(block, start, end)` | Remove the whole link mark on text in the exact range. Skip nodes and join equal neighbours. | Restore the old slice. |
| `clear_formatting(block, start, end)` | Remove all five plain core marks and clearable registered marks on text in the range. Keep nodes, `link`, unregistered marks and protected registered marks. Join equal neighbours. | Restore the original slice. |
| `set_block_direction`, `set_block_language`, `set_block_extension` | Set a block override or extension. Pass `None` to clear it. | Restore the old value or absence. |
| `set_language`, `set_extension` | Set or clear the document's own value. An explicit null is a value. | Restore the old value or absence. |
| `set_block_type(block, to)` | Change a top-level core block in place. An identical type, including level, succeeds unchanged. | Restore the previous type, any displaced attributes and any converted content. |
| `set_indent(block, indent)` | Set a list item's level directly. Zero removes `indent`. | Set the old level. |
| `set_checked(block, checked)` | Set a task's `checked` to `true` or remove it for `false`. | Set the old check state. |
| `insert_core_block(id, kind, before)` | Insert an empty block of that type, including a heading's level, before a top-level block or at the end with `None`. | Remove the block. |
| `insert_paragraph` | Shorthand for `insert_core_block` with `Paragraph`. | Remove that paragraph. |
| `insert_block` | Insert a registered leaf with an optional nonempty label and attributes before a top-level block or at the end. | Remove that leaf. |
| `insert_node` | Insert an unmarked registered inline node at a scalar boundary. Map positions as for three inserted bytes. | Delete those three bytes. |
| `set_mark`, `clear_mark` | Set a registered mark with replacement attributes or clear it on text only. Join adjacent runs whose full marks now agree. | Restore the old slice. |
| `set_node_extension` | Set or clear an attribute of the registered inline node starting at the offset. | Restore the old value or absence. |
| `remove_block` | Remove a top-level block of any kind and free every ID in its subtree. | Restore the whole subtree before its next sibling, or at the end. |

A type change keeps the ID, language, direction and other attributes. An attribute that only some kinds define (`level`, `indent` or `checked`) is written or removed only when such a kind is on either side of the change. Becoming a heading writes the chosen `level`, replacing even an opaque value. Leaving a heading removes it. Between two kinds other than headings an opaque `level` stays. Between paragraphs, headings, quotes and list items, content stays byte-identical. Only a block with no content can become a divider (`NotAllowed` otherwise). A divider becomes an empty text block.

| Type change | List attributes |
| --- | --- |
| Between list kinds | Keep `indent`. An identical task keeps its check state. |
| Into a list from another kind | Start at the top level, replacing even an opaque `indent` with absence. |
| Out of a list | Remove `indent`. |
| Into a task from any other kind | Start open, replacing even an opaque `checked` with absence. |
| Out of a task | Remove `checked`. |
| Between kinds that do not define the attribute | Keep an opaque `indent` or `checked`. |

Undo restores displaced opaque values exactly. A step that sets the existing level or check succeeds unchanged. Both list attribute steps leave positions unchanged. They require a recognized top-level block (`UnknownBlock` for a missing ID, `UnrecognizedBlock` for a nested or unrecognized block). A recognized block of the wrong kind gives `NotAllowed`. The split step copies both attributes, so both halves of a checked task are checked until the Enter command changes one.

Entering code changes each `break` into an unmarked LF, removes the five plain core marks and `link` from text and merges adjacent equal runs. All other marks and nodes survive. Leaving code changes each LF into a bare break, keeping all other scalars and the marks on the text on each side. Undo restores the original slice, including decorated breaks, literal newlines and any removed marks.

The first applicable `StepError` wins.

1. Resolve the target or insertion anchor. An absent ID gives `UnknownBlock`. A nested target gives `UnrecognizedBlock`. Atomic top-level blocks permit insertion before them and removal as a whole. Dividers and registered blocks allow changes to direction, language and extension attributes. A type change requires a recognized kind. Content edits still give `UnrecognizedBlock`.
2. An extension block kind, inline kind or mark must be registered in its category (`Unregistered`). A supplied label must be nonempty (`EmptyLabel`). Attribute names must be unique (`DuplicateAttribute`). A step that creates a leaf, a node or a mark checks each attribute registered for it in name order for required presence (`MissingAttribute`) and shape (`InvalidValue`). For a leaf check the kind first, then rules for every block. A step that sets or clears an attribute checks only the rule for that name. Clearing a required attribute gives `MissingAttribute`, even if it is already absent, and a value of the wrong shape gives `InvalidValue`. Changing a language or direction checks no rule.
3. A range starting past its end gives `InvertedRange`. Check the sole offset or the start followed by the end. Beyond the block gives `OffsetOutOfRange`. An interior byte gives `NotScalarBoundary`. A node setter needs the offset to find its owner, so it checks the offset and node start (`NotANode`) before registration and attributes.
4. Inserting a block with an ID already in use at any depth gives `DuplicateId`.
5. Each step must fit the canonical byte limit. Exceeding it gives `DocumentTooLarge`, even if a later step would shrink the document.

For `split_block`, resolve the text block, check the scalar offset, check the new ID for `DuplicateId` and finally check size. The block's own ID is taken. For `join_block`, resolve the target first and the source second. Each must be a top-level text block. An atomic or nested operand gives `UnrecognizedBlock`. Then `CannotJoin` means the source does not immediately follow the target, including when both IDs are the same. Use the order and IDs left by earlier steps. Joining code to another kind in either order gives `NotAllowed`. Size comes last. A split in code makes two code blocks. A join between list items keeps the first item’s kind, level and check state, even across different levels.

Code refuses `add_mark`, `set_link`, `insert_break` and any explicit insertion or saved slice that would introduce a core mark on text or a break. The step error is `NotAllowed`. A mark addition checks the offsets first. The other prohibited operations check the code rule on resolving the target. Removing a core mark or link and clearing formatting have no effect there. The index-addressed model edits also work on every text kind and adding a core mark to code gives `EditError.NotAllowed`.

A block made by `insert_core_block` or `insert_paragraph` starts without extension attributes. The rules for every block apply to it after all the steps have run. Changing an existing block’s type does not create a new block. If your application requires an attribute on every block, set it with `set_block_extension` in the transaction that inserts the block. A block that still lacks one gives `TransactionError.Step(i, MissingAttribute)`, where `i` is the step that inserted it, the lowest if there are several. A block removed again is not checked. Any step's own refusal comes before this check and the final selection comes after it.

Splitting a loaded text block copies even attributes that violate a rule. Neither half needs to pass the rules for every block. When the same transaction inserted that block with either constructor, the deferred check also follows each successive split. The transaction reports a violation on a surviving block at the step that created it. For example, insert `a`, split it into `a` and `b`, then remove `a`. A missing required attribute on `b` fails at step 1. Restoring a joined block during undo skips this check.

`Applied.inverse` contains the inverse steps in reverse order. Private restoration steps carry the old slices or subtrees. Inverses skip registry checks so that even previously invalid or unregistered data can be restored. Adjacent runs with identical marks join on restoration. Applying the inverse returns a new inverse for redo. An inverse used on a different document still checks the target, offsets, size and every restored ID. It restores saved content at those coordinates, so use it against the result it came from.

## Mapping and editor state

[Mapping.map](../core/edit/mapping.blood) follows the steps in order. For an insertion at byte 3 of two bytes, positions before 3 stay put and later positions advance by two. At 3, `Bias.Before` stays at 3 and `Bias.After` moves to 5. Deleting a range leaves positions through the start unchanged, collapses interior positions to the start and subtracts the deleted length at and after the end. This makes a deletion followed by insertion select the side of the replacement according to bias.

Splitting `a` at byte `k` into `a` and `b` leaves earlier offsets in `a`. Later offsets `p` move to `b` at `p - k`. Exactly at `k`, `Bias.Before` stays at the end of `a` and `Bias.After` moves to the start of `b`. A caret follows the latter rule under `state.apply` and the former under `state.apply_host`. Joining `b` back into `a` leaves every position in `a` unchanged. With either bias, an offset `p` in `b` moves to `a` at the old length of `a` plus `p`. An invalid `Before` or `After` place on the source, or an offset that would overflow, gives `None`. Later steps act on the new block and offset, so removing `b` after a split loses positions that moved there. A hard break maps like three inserted bytes.

Changing among paragraph, quote, heading and list kinds preserves positions. For each break converted to LF subtract two bytes from every offset after it. For each LF converted to a break add two instead. Both biases keep a position on its original side of each replacement. Offset 0 becomes `After` on conversion to a divider. Both `Before` and `After` become offset 0 on conversion from a divider.

Inserting an empty block, changing marks and setting attributes preserve positions. Text edits leave other blocks and atomic carets alone. Removing a block returns `None` for every ID in its subtree, even if a later step reuses the ID. If a stale mark inverse actually replaces text with different scalar boundaries, it maps as a deletion followed by insertion so surviving positions stay valid.

A [selection](../core/edit/state.blood) has an anchor and a head in that order. They may span blocks. Equal positions give a collapsed selection, also built with `Selection.caret`. `EditorState.new(move document)` starts without a selection. [`EditorState.blank()`](#instances) starts with a caret. `select` checks the anchor, then the head, before changing anything. Pass `None` to clear it.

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

`tx.set_selection(.Some(selection))` sets the selection in the result, even for a transaction with zero steps. Otherwise `state.apply` maps both ends with `After` and clears the selection if either disappears. Its inverse restores the previous selection, including absence. Steps advance the [revision](#change-events) once. A refused transaction preserves the whole state. `doc.apply` only validates the supplied selection and returns an inverse without one.

### Block IDs

The [ID source](../core/edit/ids.blood) belongs to the state. It starts with prefix `b` and a decimal counter at zero. `state.next_block_id()` returns the first free candidate from the current counter, for example `b-0`, `b-1` or `b-2`. It skips IDs anywhere in the tree, even inside atomic blocks. Reading or preparing twice reserves nothing. Creation, seeding and every successful application advance past taken IDs. Applying an inverse can free an ID without winding back the counter. If the last possible `u64` suffix is taken, the search continues at zero and still skips occupied IDs.

`state.seed_block_ids(prefix)` restarts the search at zero with a host-supplied prefix. Use distinct prefixes for different devices. The prefix must be 1 to 43 ASCII letters, digits, underscores or hyphens. This leaves room for a hyphen and all 20 digits of the counter. A bad prefix gives `InvalidBlockId` and leaves the state unchanged. Registered block insertion still takes a caller-supplied ID.

## Undo and redo

A new state starts with empty [history](../core/edit/history.blood). Each successful `state.apply`, `state.run` or `state.commit_composition` with at least one step records one undo entry or joins an open group. A new edit clears redo. Applying `Applied.inverse` by hand through `state.apply` counts as an ordinary new edit. A refusal changes nothing. A transaction with no steps, including Backspace when it only selects an object, leaves both stacks in place.

`state.undo(registry)` restores the document and selection before the first edit in the entry. `state.redo(registry)` restores them after the last edit. Both restore the original anchor and head, including their direction or the absence of a selection, wherever the caret moved in between. They return `Some(mapping)` for positions carried through the change and `None` on an empty stack. The block ID counter stays advanced. A group of adjacent keys plays back as one step. Its mapping carries every position exactly as the mappings of the single keys would in sequence. Use `can_undo()` and `can_redo()` to enable controls and `undo_depth()` and `redo_depth()` to count entries.

While composing, both controls are disabled and both operations fail with `HistoryError.Composing`, even on empty stacks. Provisional updates and cancellation never enter history. If a stored transaction fails, `HistoryError.Refused(cause)` reports a core defect. Both stacks are cleared and the document and selection stay intact.

```blood
state.clear_history()
let _ = state.run(bloodyrichtext.Command.insert_text("!"), registry)?
let _ = state.run(bloodyrichtext.Command.insert_text("?"), registry)?
assert state.undo_depth() == 1
assert state.undo(registry)?.is_some()
assert state.document().to_plain_text() == "ab"
assert state.can_redo()
assert state.redo(registry)?.is_some()
assert state.document().to_plain_text() == "ab!?"
assert state.undo(registry)?.is_some()
```

### Grouping keys

Typing one grapheme cluster at a text caret joins consecutive typing at the caret the last key left. A committed composition of one cluster follows the same rule. White space belongs to the preceding word. A non-space cluster after white space starts a new entry. The first scalar of each cluster determines white space. Backspace and Delete each group successive deletions of one cluster or inline node in the same direction. A change of direction or of the pending marks starts another entry.

For example, start just before `!`. Type `h`, `e`, `y`, two spaces, `y`, `o`, `u`. Press Backspace three times, then Delete once. The bar below marks the caret. Undo walks up the table and redo walks down it.

| Entry | Result |
| --- | --- |
| Start | <code>│!</code> |
| First word and spaces | <code>hey&nbsp;&nbsp;│!</code> |
| Second word | <code>hey&nbsp;&nbsp;you│!</code> |
| Three Backspaces | <code>hey&nbsp;&nbsp;│!</code> |
| Delete | <code>hey&nbsp;&nbsp;│</code> |

In code a single LF typed at a caret, including Enter and Shift+Enter, counts as typing white space. All other edits stand alone, including a hard break, split, join, type change, block insertion or removal, range replacement, mark, several clusters and every direct `apply`. Undo, redo and an actual selection change through `select`, `move_selection`, `select_all` or a zero-step transaction close a group. Call `state.close_history_group()` on a pause, blur or save. The core has no clock.

### Limits and reset

`state.history_limits()` returns the current `HistoryLimits`. The default is 100 entries and 33,554,432 bytes (twice the document limit) across both stacks together. `state.set_history_limits(limits)` trims immediately. Zero for either field disables history.

Count 64 bytes per entry, 64 per stored step and the content held by that step:

- A stored insertion or a run in a restored slice counts its UTF-8 text bytes plus the canonical encoded length of each mark other than the five plain core marks, attributes included. Every run counts its own marks, even when neighbours carry the same one. The five flags, commas between marks and the `marks` wrapper count nothing.
- An inline node counts its whole canonical encoded length, with its label, attributes and marks.
- A type change counts the encoded length of each displaced attribute value. Converted content counts as a restored slice. List steps count one byte for an indent, four for a check and zero for absence.
- A removed block counts its whole canonical encoded length, with its subtree. A joined block counts that of its emptied shell.
- An extension value counts its canonical encoded length, a language its tag and two quotes, and a direction five bytes. An absent value counts zero.
- IDs, names, offsets and saved selections are covered by the fixed 64 bytes.

For example, deleting one byte marked `{"kind":"x.big","attrs":{"x.v":"0123456789"}}` weighs 64 + 64 + 1 + 45 = 174. These weights are independent of the platform. Moving an entry between stacks can change its weight because the inverse holds different content. A group's entry holds one step per key until it is first played back. From then on it holds one step on either stack, unless its keys did not touch.

Whenever either bound is exceeded, drop the oldest undo entry first. Once undo is empty, drop the redo entry farthest from the present, the one that would be redone last. Even the newest entry is discarded if it alone exceeds the bound.

`state.clear_history()` forgets both stacks and closes the group. `state.replace_document(move document)` returns the old document and starts the new one without a selection, pending marks, composition or history. Like a successful `load`, it advances the epoch, resets the revision to zero and clears the origin, document ID and change queue. It keeps the limits and the block ID prefix and finds a free ID in the new document. [Host updates](#host-updates) continue the current revision sequence.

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

### Select all and delete everything

`state.select_all()` sets the anchor to the first position and the head to the last. It returns true only if the selection changed. Like movement, a changed selection closes the current history group. In one empty paragraph the result is a caret at 0, so `delete_selection()` gives `NothingToChange`.

Deleting everything leaves a caret at 0 in one empty text block. Keep the first block when it takes text, otherwise the last if it takes text. A surviving text block keeps its ID, type and attributes. With two atomic ends, use a fresh paragraph even if there were paragraphs between them. A new one saves as `{"id":"b-0","kind":"paragraph"}` with its assigned ID. There is no content or placeholder text. The host can draw a placeholder.

A document with zero blocks is valid and saves with `"blocks":[]`. It has no position, `select_all()` returns false and every command that passes the [feature policy](#feature-policies) gives `NoSelection`. To start editing, apply a transaction with `Step.insert_paragraph` and a selection at offset 0 in that paragraph.

## Composition

An input method can show several candidates before the user accepts one. The [composition](../core/edit/composition.blood) holds the current candidate and the place it would replace. A new state has none. `state.composition()` lends it as `Some(value)` or returns `None`. Read `value.start()`, `value.end()` and `value.text()` to draw it. The document and its canonical bytes never include provisional text. Saving during composition writes only committed content.

- `state.begin_composition()` takes the current selection in document order and widens it to whole clusters. A caret inside a cluster goes to its end. The selection itself stays put. The initial text is empty. The first applicable `CompositionError` is `ReadOnly`, then `AlreadyComposing`, then `NoSelection`.
- `state.update_composition(text)` copies the entire candidate, including empty text and raw line terminators. Only commit checks the document size limit. Updating or committing without a composition gives `NotComposing`.
- `state.cancel_composition()` discards the candidate and returns true, or false when there was none. It preserves the current selection.
- [`state.commit_composition(registry)`](../core/command/compose.blood) ends the composition and returns `Some(applied)` for one transaction. Nonempty text acts exactly like `insert_text(text)` at the saved place, including replacement across blocks, conversion of line terminators to LF in code or hard breaks elsewhere and creation of a paragraph at an atomic caret. Empty text acts like `delete_selection()`. At a caret or a gap covering nothing, empty text ends the composition with `None` and leaves the selection alone.
- `state.commit_composition_isolated(registry)` uses the same replacement and validation, but a successful edit gets its own undo entry. The Mac view uses this method for accepted input. A veto or empty edit preserves the preceding typing group.

Commit runs the hooks for `InsertText` or `DeleteSelection` with the corresponding command and the original state, including the live selection and composition. A veto or transaction error gives `CompositionError.Refused(cause)` with the command error. The entire state stays intact. The host can update and try again or cancel. A successful transaction leaves the usual command caret. Its inverse restores the document and the selection held just before commit.

```blood
state.select(.Some(bloodyrichtext.Selection.caret(bloodyrichtext.Position.text(id, 1))))?
let saved = bloodyrichtext.encode(state.document())
state.begin_composition()?
state.update_composition("k")?
state.update_composition("か")?
assert state.composition() is .Some(value) && value.text() == "か"
assert bloodyrichtext.encode(state.document()) == saved
let committed = state.commit_composition(registry)?
assert state.composition().is_none()
assert state.document().to_plain_text() == "aかb"
if committed is .Some(done) {
    let _ = state.apply(done.inverse, registry)?
}
assert bloodyrichtext.encode(state.document()) == saved
```

### While composing

`prepare` and `run` refuse every command with `CommandError.Composing` before checking the selection or running hooks. `is_available` returns false. Commit or cancel first. The host may still call `select`, `move_selection` and `select_all`. Even clearing the selection leaves the composition in place.

An outside transaction can still use `state.apply`. On success a caret maps once with `After`. For [`state.apply_host`](#host-updates) it maps with `Before`. A range maps its start with `After` and its end with `Before`, excluding insertions right at either edge. If the ends cross, both become the mapped start. If either required position disappears, the state drops the composition. Check `state.composition()` after applying the transaction. Commit reads the mapped place with the usual cluster rounding if the text around it has changed.

### Drawing provisional text inline

Core offsets always address committed content. In the host's UTF-16 coordinates, let `s` and `e` be the start and end and `n` the candidate's UTF-16 length. Use `to_host_offset` with `.Utf16` for text offsets. For a range across blocks, first put both ends in one host coordinate system that counts any separators the host displays. Hide `[s, e)` and draw the candidate at `s`. Earlier offsets stay unchanged. A committed offset `p >= e` on the trailing side displays at `s + n + (p - e)`. At a caret this is `p + n`. For example, replacing three units at `[2, 5)` with 😀 (two units) displays offset 7 at 6. The host owns the caret inside the candidate, at `s + k` for its local UTF-16 offset `k`.

## Feature policies

A [`Policy`](../core/edit/policy.blood) belongs to the instance. Four decisions stay separate (ADR-086).

| Decision | Who makes it |
| --- | --- |
| Edit permission | The core refuses a command when the feature it names is disabled. Buttons and shortcuts that issue the same command get the same answer. |
| Control visibility | The host reads the hidden set. The core stores it and never uses it to decide an edit. Hiding a control changes only the answer to `shows`. |
| Rendering | The host chooses how to draw the document. Coverage, link spans, block types, levels, list numbers, task checks, plain text and registry labels remain available. |
| Data preservation | There is no switch. Loading, continuing an edit and saving keep the same data under every policy. The policy stays out of the saved bytes. |

New instances use `Policy.new()`, which permits and shows everything. Call `disable` or `enable` for permission and `hide` or `show` for visibility. Repeating a setting has no further effect. To change just one setting, start from `state.policy().to_owned()` and pass the result to `state.set_policy(move policy)` or `editor.set_policy(move policy)`.

```blood
let policy = bloodyrichtext.Policy.new()
policy.hide(.Mark(.Bold))
policy.disable(.Link)
editor.set_policy(move policy)
let current = editor.state().policy()
assert current.permits(.Mark(.Bold)) && !current.shows(.Mark(.Bold))
assert !current.permits(.Link) && current.shows(.Link)
```

For a toolbar, use `!state.policy().is_read_only() && state.policy().permits(feature)` for enabled and `state.policy().shows(feature)` for shown. Neither needs a dry run. Use `command.is_available(state, registry)` when the control also needs to reflect the current selection, composition, hooks and transaction checks.

### Which feature a command names

[`command.feature()`](../core/command/policy.blood) uses only the command and its arguments. A command with no named feature passes the feature check.

| Command | Feature |
| --- | --- |
| `toggle_mark(m)` | `Mark(m)` for `Bold`, `Italic`, `Underline`, `Strikethrough` or inline `Code` |
| `set_link(href)`, `insert_link(href, label)` | `Link` |
| `set_block_type(t)` | The target feature. All six heading levels name `Heading`. Quote, code and divider name `Quote`, `CodeBlock` and `Divider`. Bullet, numbered and task items name `BulletList`, `NumberedList` and `TaskList`. A paragraph names none. |
| `insert_divider()` | `Divider` |
| `start_bullet_list()` | `BulletList` |
| `toggle_task()` | `TaskList`, whether checking or reopening |
| `set_mark`, `insert_node`, `insert_block` | [`Extension(name)`](extensions.md#disabling-a-registered-name) for the supplied mark name or kind |
| `insert_text`, `insert_fragment`, `delete_selection`, `delete_backward`, `delete_forward`, `split_block`, `insert_break`, `insert_paragraph` | None |
| `clear_formatting`, `remove_link`, `clear_mark`, `indent`, `outdent` | None |

Disabling bold blocks both directions of its toggle, including on bold text and at a caret with pending marks. Use `clear_formatting` for removal. A disabled heading cannot change level, but it can become a paragraph. A numbered item can become a bullet whenever the policy permits `BulletList`, even with `NumberedList` disabled.

### Continuation and playback

Continuation means an edit derives formatting or structure from existing content. It follows the ordinary editing rules.

- With bold disabled, typing `X` between the letters of **ab** gives **aXb**. Retyping after deletion or Enter still takes the pending marks. Replacing a linked word keeps the first selected text's link and formatting.
- With lists disabled, Enter between `a` and `b` in a checked task leaves a checked item containing `a` and an open item containing `b` at the same level. Tab and Shift+Tab still change indentation. Empty items still follow the [exit rules](#enter-and-backspace-by-block-type).
- Remove a link, then disable links. Undo restores the linked text and its destination. Redo removes the link again. Both operations leave links disabled.

Setting a writable policy preserves the document, selection, pending marks, provisional input, history including the open group, next ID, revision and origin. Direct transactions, host updates, document replacement, loading, undo, redo and composition commits bypass the feature check. All keep the instance's policy.

Disabling all features in a writable session still allows plain editing. The [fragment command](interchange.md#the-one-command) applies the policy to incoming content. It drops disabled marks, keeps link text and converts disabled text block types to paragraphs (ADR-087). Use `command.losses(state)` to preview the changes.

## Read-only sessions

New sessions are writable. To revoke write access, take `state.policy().to_owned()`, call `policy.set_read_only(true)` and install it with `state.set_policy(move policy)`. Read the switch with `state.policy().is_read_only()`. It leaves feature permissions and visibility alone.

Installing a read-only policy drops any provisional input, closes the open history group and clears pending marks. It keeps the document, selection, history entries and waiting events. A refusal changes nothing and emits no event. These checks come before argument checks, feature checks and hooks.

| Call | Result while read-only |
| --- | --- |
| `apply`, `apply_host` | `TransactionError.ReadOnly`, including empty and selection-only transactions. Use `select` to set the selection. |
| `prepare`, `run` | `CommandError.ReadOnly` for every command, including shortcuts. `is_available` returns false. |
| `cut`, `paste` | `CommandError.ReadOnly` before building or decoding a clip. `copy_selection` remains available. |
| `undo`, `redo` | `HistoryError.ReadOnly`. Both availability reads return false. The depths still count the entries. |
| `begin_composition` | `CompositionError.ReadOnly`. There is no composition to update or commit, so both give `NotComposing`. Cancellation returns false. |
| `update_document` | `ReadOnly`, even for the current value. |

All reads, including `snapshot`, still work. So do `select`, `move_selection`, `select_all`, `set_policy`, `set_document_id`, `take_change`, `clear_history`, `close_history_group`, `set_history_limits` and `seed_block_ids`. Both `replace_document` and `load` open another document and keep the policy. A failed load leaves the session intact.

To resume editing, install the policy with `set_read_only(false)`. A host that mirrors a live document can do this just for its own [update](#host-updates). Restore the read-only policy before handling other input, including when the update fails.

Saving is independent. The host can drain waiting events and save a snapshot of edits committed before revocation. The save controller never checks the policy. The host authorizes and performs every durable write.

## Commands and queries

Every [command](../core/command/command.blood) has a stable `Command.Id`. Call `command.prepare(state, registry)` to obtain a transaction checked against that state. `command.is_available(state, registry)` reports whether preparation would succeed. `state.run(command, registry)` builds and applies directly. A caller can run a command without checking first.

Commands read a caret inside a cluster at its end and widen a nonempty range outward to cluster boundaries. This keeps combining sequences, conjuncts and emoji together even across mark boundaries. Each inline node counts as one cluster.

### Replacing a range

The [range builder](../core/command/range.blood) takes the ordered selection and builds the deletion once for all replacements. Write `T(p,s)` for byte offset `s` in a text block, `B(x)` for `Before` and `A(x)` for `After` an atomic block. A caret removes nothing. In one block, `T(p,s)..T(p,e)` deletes the bytes from `s` up to `e` and leaves `T(p,s)`. Selecting `B(x)..A(x)` removes the whole block and leaves the gap described below.

Across blocks, take the first block's part, then remove each intervening block in document order, including its entire subtree. Take the last block's part next. Finally, if both ends take text, join the last onto the first. If exactly one is code, convert the second to the first’s type before joining, in the same transaction. Backspace and Delete use this rule too. The resulting block keeps the first block's ID and attributes. Undo restores both blocks exactly. Two non-code text blocks join directly even when their types differ.

| Start | First block |
| --- | --- |
| `T(p,s)` | Delete from `s` to the end if any bytes remain. |
| `B(p)` | Remove `p`. |
| `A(p)` | Keep `p`. |

| End | Last block |
| --- | --- |
| `T(q,e)` | Delete from 0 to `e` if `e > 0`. |
| `A(q)` | Remove `q`. |
| `B(q)` | Keep `q`. |

Use the first applicable site for the result.

1. A text start leaves `T(p,s)`.
2. A text end leaves `T(q,0)`.
3. A surviving first atomic block leaves `A(p)`.
4. A surviving last atomic block leaves `B(q)`.
5. When both ends are gone, use the first position after the gap, otherwise the last position before it. If neither exists the document is empty.

With no block between, `A(p)..B(q)`, `T(p,len)..B(q)` and `A(p)..T(q,0)` cover nothing. A deletion gives `NothingToChange`. An insertion still uses the site. By contrast, `T(p,len)..T(q,0)` covers the block boundary and joins the blocks.

### Marks across blocks

The five plain marks are `Bold`, `Italic`, `Underline`, `Strikethrough` and `Code`. Any combination is valid. A mark command works on the text runs touched by the widened selection. It skips code, atomic blocks and inline nodes, including marks on the nodes. Only the selected portions of eligible text blocks contribute.

A toggle removes a mark only when every eligible run carries it. Otherwise it adds the mark everywhere. Toggle, set, clear and clear formatting each produce one step per eligible block with selected text, in document order, in a single undo entry. Clearing formatting keeps `link`, unregistered marks and registered marks with `clearable: false`. Text outside the selection keeps every mark.

### Links

A [link](../core/command/link.blood) has a label in the document text and a destination in the mark's `href` attribute. Hosts pass a checked [`Href`](../core/model/link.blood) to commands. `Href.from_str` trims ASCII tab, LF, form feed, CR and space from both ends. `Href.as_str()` lends the remaining spelling, including case. There is no percent decoding, other normalization or separate length limit.

Apply the following checks in order. `InvalidHref` carries only the reason.

| Input after trimming | Result |
| --- | --- |
| Empty | `Empty` |
| Any Unicode white space, C0 or C1 control, U+007F or backslash | `ForbiddenCharacter` |
| A colon before any `/`, `?` or `#` | Check the scheme before the colon. Require an ASCII letter followed by zero or more ASCII letters, digits, `+`, `-` or `.`. Otherwise give `Malformed`. Compare without regard to ASCII case. |
| Scheme `http` or `https` | Require `//` and at least one character before the next `/`, `?`, `#` or the end. An empty or missing authority gives `Malformed`. |
| Scheme `mailto` or `tel` | Require at least one character after the colon, else `Malformed`. |
| Any other scheme | `SchemeNotAllowed` |
| No scheme | Accept `#`, `?`, `./`, `../` or one `/` at the start. A leading `//` gives `Malformed`. Any other start gives `MissingScheme`. |

For example, `/wiki/File:X` is relative, `example.com` lacks a scheme and `javascript:alert(1)` has a disallowed scheme.

A link's extent is the longest sequence of adjacent text runs in one block with the same entire `link` mark, including all extra attributes. Bold within a label keeps one extent. An inline node, even a hard break, ends it.

- `Document.link_at(position)` checks the position as `check_position` does. Atomic places give `None`. Inside a text run use its link. At a boundary prefer the link ending there, then the one starting there. The position is not widened to its cluster.
- `EditorState.selected_link()` gives `None` without a selection. It reads the same command range as `set_link` and `remove_link`. A caret inside a cluster therefore reads at the cluster's end, and a caret on a cluster boundary gives what `link_at` gives there. A nonempty command range must fit inside one extent, edges included. Where two links touch, the first selected byte decides which one can contain the range.

Both reads return a `LinkSpan` with block ID and half-open byte offsets when a link exists. Its `destination` is `Some(href)` only if `Href.from_str` accepts the stored string unchanged, including at its ends. Otherwise the span still identifies the label for editing, with `destination: None`. A host may open only the checked destination. Raw attributes from `Marks.opaque()` are document data. Loading, saving and editing the label preserve even an unsafe string.

`Command.set_link` and `Command.remove_link` widen the command range to the outer edges of any links it overlaps. Selecting two letters of a link therefore targets the whole label. A caret targets the extent at the command position. At the boundary of two different links a caret targets the left link, while a range starting there leaves the left link alone. Each command applies one step per eligible block with selected text, preserving the label, skipping nodes and clearing pending marks. An unlinked caret or a range without text gives `NothingToChange`, as does removal without a link. An entirely atomic range gives `NotText`. A range whose only text blocks are code gives `NotAllowed`.

`Command.insert_link` replaces the ordinary command range without widening to link edges. Each text piece takes the marks of `insert_text` with a fresh link carrying only the supplied `href`. Line terminators become unmarked breaks. An atomic site gets a paragraph. An insertion site in code gives `NotAllowed` before an empty label gives `NothingToChange`. Each link command makes one undo entry.

With a bold linked `cat`, typing `s` after the `t` continues bold outside the link. Typing before the `c` also stays outside it. Inserting or replacing text inside `cat` keeps the destination. Deleting the `t` and typing it again keeps the link through pending marks. Clearing formatting removes bold and leaves the link.

### What typed text takes

In code, strip all six core marks from the computed set, even when the replacement starts just before formatted text in another block. A command replacing a nonempty range copies the complete mark set of the first text run touched, in document order, even when the selection starts in an atomic block. Replacing a bold word therefore keeps it bold. Replacing a word bold only in its second half takes the plain first half's marks. A range containing no text uses the caret rule at its start.

At a caret use the pending set if present. Otherwise use the first matching row. An atomic caret starts a paragraph with no inherited marks.

| Caret in a text block | Marks for typing |
| --- | --- |
| Strictly inside a run | All its marks. |
| A run ends here | That run's marks, subject to the edge rule below. |
| Only hard breaks separate the caret from the preceding run | That run's marks, with the same edge rule. |
| A run starts here | Its inclusive marks only. |
| Anywhere else | None. |

Bold, italic, underline, strikethrough and unregistered marks continue at an edge. The exceptions are `code`, `link` and registered marks with `inclusive: false`. Keep one of these only when the run starting at the caret also carries the equal mark, including its attributes. Typing after bold code continues bold and leaves code. Typing before code at the start of a block stays outside it. Typing between bold linked text and plain text with the same link continues both bold and the link. Two different destinations end the link.

Every nonempty piece of one insertion, including a composition commit, takes the same marks across converted line terminators. Breaks and inserted nodes carry none. Commands supply explicit marks in one text step when ordinary inheritance differs, when replacing a range and after a converted break. The public `Step.insert_text` keeps its original left-first inheritance.

### Pending marks

`state.pending_marks()` lends the complete set chosen for typing. `Some` with an empty set means type plain text. `None` means follow the caret rule. Pending marks stay outside the document, saved bytes and history. They are never set in code. A change closes the open group.

- A caret toggle starts with what typing would take and flips one mark. Clear formatting at a caret removes the clearable marks from the same source. Both keep the selection, run hooks and apply zero steps. Preparation and availability leave the state alone. Only a successful command updates the pending set.
- Outside code a deletion sets the marks of the first text it removes. Deleting only a node or block, selecting an object or joining text blocks clears them.
- Outside code Enter and Shift+Enter keep an existing pending set. Otherwise they choose only the inclusive marks that typing would take before the edit, including for a replacement.
- Typing at a caret and a nonempty composition commit use and retain pending marks. Beginning, updating or cancelling a composition, clearing history, an unchanged selection and an empty transaction without a selection keep them too.
- A selection change through `select`, `move_selection` or `select_all` clears them. So do an outside `apply` with steps or a selection, other commands, undo, redo and `replace_document`. A refusal leaves them untouched.

### Commands

The [clipboard calls](interchange.md#the-clipboard) use these same commands. `copy_selection` is a read. A cut runs `delete_selection` and a paste runs `insert_fragment`, each with the usual hooks, history and change event.

A text, break or node insertion at an atomic site first makes a paragraph with the next free ID. At `B(x)` it goes before `x`, at `A(x)` before the next surviving block or at the end. An empty document after deletion takes a paragraph at the end. A command that creates a bare paragraph can fail with `Refused(Step(i, MissingAttribute))` if the registry requires an attribute on every block.

| Command | Steps | Selection afterwards |
| --- | --- | --- |
| `set_block_type(to)` | Visit both endpoint blocks and all blocks between in document order. Skip unrecognized and already matching blocks. Apply one step per change as one undo entry. | Map the original selection, keeping its direction. Clear pending marks. |
| `indent()` (Tab) | Move eligible list items one level deeper. | Unchanged. Clear pending marks. |
| `outdent()` (Shift+Tab) | Move list items one level toward the top. | Unchanged. Clear pending marks. |
| `start_bullet_list()` | At a caret directly after an unmarked initial hyphen and space in a paragraph or heading, remove the prefix and change the block to a bullet. Other text stays in place. Hosts opt in after typing so Undo restores the literal input. | Map the caret to byte zero. Clear pending marks. |
| `toggle_task()` | Check all tasks, or reopen all if every task is checked. | Unchanged. Clear pending marks. |
| `insert_divider()` | Convert the empty text block at a collapsed caret, keeping its ID. Otherwise insert a fresh divider after the ordered range's last block, even an atomic one. Keep all selected content. | Caret at `After` on the divider. |
| `insert_paragraph()` | Insert a fresh paragraph after the ordered range's last block without deleting anything. Use it to leave code by keyboard. | Caret at 0 in the new paragraph. |
| `insert_text(text)` | Replace the range with text and line endings appropriate to the target. Empty input gives `NothingToChange` even over a range. | Caret after all pieces and breaks. |
| `insert_fragment(fragment)` | Apply the policy, then replace the range with the [fragment](interchange.md#where-the-pieces-go). | Caret after the last inserted content, before any joined tail. |
| `insert_node(kind, label, attributes)` | Replace the range with an unmarked registered node. | Caret three bytes after the insertion point. |
| `insert_break()` (Shift+Enter) | Replace the range with LF in code or a bare hard break elsewhere. | Advance one byte in code and three elsewhere. |
| `split_block()` (Enter) | Delete the range and use the [Enter rules](#enter-and-backspace-by-block-type). | After the LF in code, otherwise at 0 in the resulting block. |
| `delete_selection()` | Delete the range. Refuse if no steps result. Create a paragraph if no block survives. | Caret at the site or at 0 in the new paragraph. |
| `delete_backward()`, `delete_forward()` | Delete a range as above. At a caret use the table below. | As above or as in the table. |
| `toggle_mark(mark)` | Remove an active mark, otherwise add it throughout. At a caret flip the pending mark. | Widened range in the original direction or unchanged caret. |
| `set_link(href)` | Set the destination over the [widened link range](#links), keeping other link attributes. | Widened range in the original direction. |
| `remove_link()` | Remove links over the same range. | Widened range in the original direction. |
| `insert_link(href, label)` | Replace the command range with a linked label. | Caret after the label. |
| `clear_formatting()` | Clear plain core and clearable registered marks on selected text. At a caret clear them for typing. | Widened range in the original direction or unchanged caret. |
| `set_mark(name, attributes)` | Set or replace a registered mark. Refuse a caret or a range with only nodes. | Widened range in the original direction. |
| `clear_mark(name)` | Remove a registered mark. Refuse a caret or inactive coverage. | Widened range in the original direction. |
| `insert_block(id, kind, label, attributes)` | Insert a registered leaf after the selected top-level block, including an atomic one. | Exact original selection. |

In code, typing and committed composition convert CR LF together, a lone LF or CR, U+2028 and U+2029 into one LF each. Every other byte stays intact, including tabs, repeated spaces and blank lines. No edit normalizes stored text around the insertion. Elsewhere `Command.insert_text` converts CR LF together, a lone LF or CR, U+2028 and U+2029 into one `insert_break` step each. Only nonempty pieces between them produce `insert_text` steps. Count the UTF-8 bytes of those pieces plus three per break for the caret. `Step.insert_text` itself preserves raw scalars.

```blood
state.select(.Some(bloodyrichtext.Selection.caret(bloodyrichtext.Position.text(id, 1))))?
state.seed_block_ids("desk")?
let next = state.next_block_id()
assert next.as_str() == "desk-0"
let _ = state.run(bloodyrichtext.Command.split_block(), registry)?
assert state.document().to_plain_text() == "a\nb"
assert state.select_all()
let _ = state.run(bloodyrichtext.Command.insert_text("x\r\ny"), registry)?
assert state.document().to_plain_text() == "x\ny"
let _ = state.run(bloodyrichtext.Command.insert_break(), registry)?
assert state.selection() is .Some(s) && s.head.at == .Offset(8)
```

### Lists and tasks

The three [list commands](../core/command/list.blood) include both endpoint blocks and every block between, even when the range ends at offset 0. A caret selects only its own block. Each success is one transaction and one undo entry. Both offsets and the selection direction stay unchanged.

- `indent` needs another list item immediately before the first selected item. The first item must be below level 8 and no deeper than its predecessor. Otherwise the entire command stops. When allowed, every selected list item gains one level, except items already at 8. Skip intervening blocks of other kinds.
- `outdent` moves each selected item above level 0 up one level. Top-level items stay in the list. Neither command moves unselected descendants, even when this leaves a gap in the levels.
- `toggle_task` skips other kinds. If any selected task is open, check all of them. Otherwise reopen all of them.

After the [shared checks](#refusals-and-coverage), a range without a list item (without a task for `toggle_task`) gives `NotText`. A blocked indent or an outdent with no item above level 0 gives `NothingToChange`. To leave the list use Enter in an empty item or Backspace at its start.

### Enter and Backspace by block type

Enter uses the block and caret left after deleting a range. Backspace here starts with a collapsed caret. At offset 0 it first demotes a heading, quote, code block or list item in place, even in the first block of a document. Once it becomes a paragraph the next press follows the paragraph rule.

| Block | Enter | Backspace at the start |
| --- | --- | --- |
| Paragraph | Split. Both halves keep the attributes. | Use the neighbour rules below. |
| Heading | At the end, including empty, split and turn the new half into a paragraph without a level. Otherwise both halves keep the level. | Become a paragraph. |
| Quote | An empty quote becomes a paragraph in place. Otherwise split into two quotes. | Become a paragraph. |
| Code | Insert LF, as for Shift+Enter. | Become a paragraph, turning LF into breaks. |
| Bullet, numbered item or open task | On empty, outdent one level or become a paragraph at level 0. Otherwise split and keep kind and level on both halves. | Outdent one level or become a paragraph at level 0. |
| Checked task | On empty, follow the same exit rule. Otherwise split at the same level and reopen the empty half, or the second half when neither is empty. | Outdent one level, keeping the check. At level 0 become a paragraph and remove the check. |
| Divider | At either outside caret, insert a paragraph there. | At `Before` use the previous neighbour. At `After` select the divider. Backspace again removes it. |

### Backspace and Delete at a caret

Read each column at the edge named for that key. “Stop” means `NothingToChange`. Selecting a block leaves `Selection.block(x)` with zero steps. This is an available command, calls hooks and leaves the object ready for removal on a second press.

| Caret or neighbour | Backspace | Delete |
| --- | --- | --- |
| Cluster or node in that direction | Remove the preceding unit and move to its start. | Remove the following unit and stay. |
| At the start of a paragraph or end of any text block, no neighbour | Stop. | Stop. |
| Text neighbour `q` | If `q` is an empty paragraph, remove it and stay at `T(p,0)`. Otherwise join `p` onto `q` and use the old end of `q`. | If `p` is an empty paragraph and `q` is outside code, remove `p` and use `T(q,0)`. Otherwise join `q` onto `p` and stay at the old end of `p`. |
| Atomic neighbour `x` | If `p` is empty, remove it and use `A(x)`. Otherwise select `x`. | If `p` is empty, remove it and use `B(x)`. Otherwise select `x`. |
| `A(x)` | Select `x`. | Select the next atomic block if adjacent. Remove an adjacent empty text block and stay. Otherwise stop. |
| `B(x)` | Select the previous atomic block if adjacent. Remove an adjacent empty text block and stay. Otherwise stop. | Select `x`. |

### Refusals and coverage

The first applicable `CommandError` wins for `prepare` and `run`. Any refusal makes `is_available` false and preserves the entire state. The [feature policy](#feature-policies) check runs before any selection read or hook.

| Order | Error | When it applies |
| --- | --- | --- |
| 1 | `ReadOnly` | The session is [read-only](#read-only-sessions). |
| 2 | `Composing` | A composition is in progress. |
| 3 | `Disabled(feature)` | The command names a disabled feature. |
| 4 | `NoSelection` | The state has no selection. |
| 5 | `SelectionSpansBlocks` | Only `insert_block`, when the ends name different blocks. |
| 6 | `NotText` | No suitable block, such as no recognized block for conversion or no text block for formatting. |
| 7 | `NotAllowed` | For example, all text blocks are code for a mark or link change, or conversion to a divider would discard content. |
| 8 | `NothingToChange` | For example, all recognized blocks already match the target, no eligible text is selected, or the mark to clear is absent. |
| 9 | `Vetoed(name)` | The first matching [hook](extensions.md#allow-or-veto-a-command) to veto the command. |
| 10 | `Refused(cause)` | The transaction fails its checks. |

[EditorState.mark_coverage](../core/command/query.blood) uses the same widened range across blocks. It reports `Active` for all eligible text marked, `Mixed` for some and `Inactive` for none. With no selection, a range without eligible text, a code caret or an atomic caret, the answer is `Inactive`. A text caret reports pending marks or what typing would take.

`EditorState.extension_mark_coverage(name, registry)` applies the same rules to a `Name` among the other marks. It includes unregistered marks. A range compares names alone. At a caret the registry and equality of attributes matter for the edge rule. Passing a plain core name always gives `Inactive` here. Use `mark_coverage` for those five.
