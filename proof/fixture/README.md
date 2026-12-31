# Bridge fixture

Start with [input.json](input.json). Apply the first three edits to block 0 in order.
All positions are UTF-8 byte offsets in the text **at that step**.

1. Insert `中` at 5, between `é` and `🌍`.
2. Add italic to [3, 12), splitting the bold run around `é中🌍`.
3. Remove bold from [8, 12), leaving the globe italic.
4. Try inserting `中` at offset 0 of block 3. Require `UnrecognizedBlock` (206).

Keep the poll, both children, and the opaque attributes on the document and
title intact. Keep the final `e` and combining acute accent separate. Compare the saved
bytes with [expected.json](expected.json), including the absence of a final
newline. From the workspace root, `blood test -k 'core derives'` checks the
file against the desktop program's edits and the core encoder.
