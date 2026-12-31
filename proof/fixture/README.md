# Bridge fixture

Start with [input.json](input.json). Apply the first five edits to block 0 in order.
All positions are UTF-8 byte offsets in the text **at that step**.

1. Insert `中` at 5, between `é` and `🌍`.
2. Add italic to [3, 12), splitting the bold run around `é中🌍`.
3. Remove bold from [8, 12), leaving the globe italic.
4. Add bold to [15, 20). The mention spans [15, 18) and stays unchanged. Only the space and `f` gain bold.
5. Try adding italic to [16, 20). Require `NotScalarBoundary` (203).
6. Try inserting `中` at offset 0 of block 3. Require `UnrecognizedBlock` (206).

Keep `link` and `underline` on all four fragments of the original bold text.
Keep the poll, both children, and the opaque attributes on the document and
title intact. Keep the final `e` and combining acute accent separate. Compare the saved
bytes with [expected.json](expected.json), including the absence of a final
newline. From the workspace root, `blood test -k 'core derives'` checks the
file against the desktop program's edits and the core encoder.

## Cluster reads

After the edit script, load [clusters.json](clusters.json). Block 0 has a bold boundary at byte 8 inside the family emoji (4–29). The regional indicators form a pair and a single (30–38 and 38–42). The node (75–78) and the following accent (78–80) stand alone. CR and LF form one cluster (82–84).

[clusters-expected.json](clusters-expected.json) contains eight numbers per row in this order.

| Byte | UTF-16 | Scalar | Floor | Ceiling | Previous | Next | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 8 | 5 | 4 | 4 | 29 | 4 | 29 | 1 |

The first 35 rows cover every scalar boundary. Check both conversions in both directions and all four cluster answers in bytes. Previous and next stay at the block ends. The final two rows pair invalid byte offsets (2 inside the accent and 76 inside the node) with independent invalid UTF-16 offsets (4 and 7 inside surrogate pairs). Check status 203 and untouched outputs. The remaining zero columns are unused.

The table was calculated independently with JavaScript string lengths, scalar iteration, `TextEncoder` and `Intl.Segmenter` on the text on either side of the node, forcing both node boundaries. The Wasm host checks the UTF-16 column again against the paragraph with U+FFFC for the node. Also read the unrecognized second block, then save and compare with the original bytes including the absence of a final newline.
