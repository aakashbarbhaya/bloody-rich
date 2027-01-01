# Bridge fixture

Start with [input.json](input.json). Apply the first five edits to block 0 in order.
All positions are UTF-8 byte offsets in the text **at that step**.

1. Insert `中` at 5, between `é` and `🌍`.
2. Add italic to [3, 12), splitting the bold run around `é中🌍`.
3. Remove bold from [8, 12), leaving the globe italic.
4. Add bold to [15, 20). The mention spans [15, 18) and stays unchanged. Only the space and `f` gain bold.
5. Try adding italic to [16, 20). Require `NotScalarBoundary` (203).
6. Try inserting `中` at offset 0 of block 3. Require `UnrecognizedBlock` (206).

Keep the core marks `link` and `underline` on all four fragments of the original bold text.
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

## Editing script

Start with [editing.json](editing.json) in a fresh state. Run [editing.script](editing.script) through the core on desktop or through [proof ABI 3](../../docs/bridge.md#editing-sessions) in JavaScript and C. Compare the saved bytes with [editing-expected.json](editing-expected.json), with no final newline.

The script is UTF-8, one operation per line. Skip empty lines and lines beginning with `#`. Separate fields with one ASCII space. The optional text in `run`, `refused` and `update` takes the rest of the line, including spaces. A second space after the parameter therefore inserts a leading space. Decode `\n` as LF and `\\` as one backslash. Other characters stay literal. Omitting text gives empty bytes. Fail on an unknown operation, a malformed field, unexpected status or failed assertion.

```text
seed <prefix>
select <id> <o|b|a> <offset> <id> <o|b|a> <offset>
deselect
move <cluster|word|line|block|document> <backward|forward> <0|1>
all
run <command> <param> [argument]
refused <command> <param> [argument]
begin
update [text]
commit
cancel
undo
redo
close
expect <id> <o|b|a> <offset> <id> <o|b|a> <offset>
```

`select` sets the anchor then head. `expect` checks both ends in that order. Use `o` for a UTF-8 byte offset, `b` for before an atomic block and `a` for after it. Write 0 for either atomic offset. `move` takes an extend flag, with 1 keeping the anchor. `all` selects the document. `close` ends a history group. `begin`, `update`, `commit` and `cancel` drive composition.

`run` requires success. `refused` requires a refusal for any reason (any status other than `OK` on the bridge, including `INVALID_LINK` 16, or any error including `InvalidHref` on desktop), identical saved bytes and an identical selection, including absence. Use unsigned decimal numbers. The commands are `insert_text`, `delete_selection`, `delete_backward`, `delete_forward`, `toggle_mark`, `set_link`, `remove_link`, `clear_formatting`, `split_block` and `insert_break`. `insert_text` takes text. `set_link` (6) takes a destination. `remove_link` (7) takes no argument. Only `toggle_mark` takes a nonzero parameter, 1 for bold, 2 for italic, 3 for underline, 4 for strikethrough or 5 for code. Clear formatting is command 8 with parameter 0 and no argument.

1. Seed IDs with `web` and type a word in `p1`. In `p2` type `é` after the flag. A cluster move and Backspace cross the whole family emoji, from byte 12 to 37 and back.
2. Check both sides of `x1`. Replace from inside `p1` to inside `p3`, removing `p2` and the entire unrecognized leaf and joining the ends.
3. Split at byte 4, check the generated ID `web-0`, type in it and join with Backspace at its start.
4. Toggle bold over a range and then a subrange. Insert one hard break explicitly and another through `a\nb`.
5. Update a composition twice and cancel it. Commit the next candidate after a refused command. The first candidate stays out of the saved bytes.
6. Close the group, type and split. Undo three times to the caret before commit. Redo once to restore only the commit.
7. Move by word and document with and without extension, checking both ends after each move. Deselect, select all and require empty insertion to leave the range and bytes alone.
8. Split off ` end` as `web-2`. Combine underline, strikethrough and code across both paragraphs.
9. Toggle code at its trailing edge. Type `a`, `b` and a no-break space (U+00A0, two UTF-8 bytes). One undo must take the caret from byte 6 back to byte 2.
10. Type `!` at that edge to leave code and `+` after `Good` to continue bold. Replace the middle of `days` with `AY`. Clear formatting backwards across the split, leaving formatted text on both sides.
11. Link `Good` to `/first`. At byte 2 change the whole link to `https://example.org/café`. Type `!` after the label and `o` inside it. Only `Goood` stays linked and the following `!+` stays bold.
12. Refuse `javascript:alert(1)` and `example.com` without changing the caret or bytes. Link `nd` in `web-2` and remove the link from byte 4. The selection covers bytes 3 to 5.

From the workspace root, `blood test -k 'core derives'` checks both expected documents. After deliberately extending the script, regenerate its output through the desktop core and inspect the change before running the proofs.

```sh
mkdir -p dist/proof/desktop
blood run bloodyrichtext_desktop.main -- proof/fixture/input.json dist/proof/desktop/saved.json \
  proof/fixture/clusters.json proof/fixture/clusters-expected.json \
  proof/fixture/editing.json proof/fixture/editing.script proof/fixture/editing-expected.json
```
