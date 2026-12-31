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
