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
