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
newline.

From the workspace root, `blood test -k 'core derives'` checks the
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

Start with [editing.json](editing.json) in session `a`. Run [editing.script](editing.script) through `Editor` on desktop or through [proof ABI 7](../../docs/bridge.md#editing-sessions) in JavaScript and C. Compare the saved bytes of `a` with [editing-expected.json](editing-expected.json), with no final newline.

The script is UTF-8, one operation per line. Skip empty lines and lines beginning with `#`. Separate fields with one ASCII space. The final text, destination, JSON or byte argument takes the rest of the line, including spaces. A second space after the parameter therefore inserts a leading space. Decode `\n` as LF and `\\` as one backslash. Other characters stay literal. Omitting optional command or composition text gives empty bytes. Double a JSON backslash in the script so the JSON decoder still sees it. Fail on an unknown operation, a malformed field, unexpected status or failed assertion.

```text
session <a|b>
create b
free
gone
saved <json>
replace <json>
host <0|1> <json>
rejected <replace|host> <bytes>
revision <n> <none|command|transaction|composition|undo|redo|host>
docid [text]
docids [text]
change <epoch> <revision> <queued>
event <now> <epoch> <revision> <base> <origin> <count>
drain <n> <now>
noevent <now>
status <confirmed|edited|pending|draft|failed|conflicted> <none|error|timeout|interrupted> <none|draft|unsaved> <attempt|0>
timing off
timing <quiet> <max|->
due <now> <0|1> <due_at|->
save <attempt> <key> <epoch> <revision>
nosave <pending|conflicted|notcurrent|nothing>
finish <attempt> confirmed <host_revision> <0|1>
finish <attempt> <error|timeout|interrupted|conflicted> <0|1>
draft <epoch> <revision> <0|1>
copy <epoch> <revision> <copy_revision> <0|1>
restart <saved|unsaved> <base|-> <now>
base <revision|->
rebase <revision> <0|1>
undraft
draftwrite <slot> <account|->
draftcheck <slot> <account|-> <document|-> <store_revision|-> <current|stale|foreign>
draftrestore <slot> <now>
readonly <0|1>
composing <0|1>
reject <status> <verb> <inputs>
copy <0|1>
cut
clip <fragment|html|text> [bytes]
cliplosses <report> <html_report>
unclip
offer <fragment|html|text> [bytes]
offer clip
paste <fragment|html|text> <report>
import <report> [html]
export <html|text> <report> [bytes]
reject <status> <cut|paste>
reject <status> import [html]
policy <disabled mask> <hidden mask>
policies <disabled mask> <hidden mask>
link <start> <end> [destination]
nolink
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

`session` switches the current editor. The first switch to `b` creates a blank editor. Every other operation uses the current editor. `free` releases it and switches to the other one. `gone` requires the freed slot to be empty on desktop and both save length and a command to return `INVALID_HANDLE` on the bridge. Switching to a freed editor or ending with `a` freed fails. After freeing `b`, only `create b` creates and selects a fresh blank editor in that slot.

`saved` compares the exact committed bytes. `replace` opens another document, using `Editor.load` on desktop and strict decode on the bridge. `host` updates the current document and checks whether it changed (1) or stayed equal (0). `rejected` requires the named operation to fail and preserve saved bytes, both selection ends or their absence, revision, origin, queue length and policy. `revision` checks the last change. `policy` sets both [feature masks](../../docs/bridge.md#revision-and-policy) as unsigned decimal numbers. `policies` checks both.

`docid` sets the opaque name to the remaining text. Omit the text to clear it. `docids` requires that name or its absence. `change` checks the current change ID and waiting entry count. `event` takes the oldest entry, records it with the [save controller](../../docs/bridge.md#change-events-and-saving) and checks every field using the origin names of `revision`. `drain` takes exactly the requested number, checking that each continues the previous entry. `noevent` tries to take one and requires none.

`status` checks status, failure, close warning and the attempt in flight (0 if absent). Times use monotonic milliseconds supplied by the script. `timing` disables debounce or sets the quiet period and optional maximum. `due` checks both the due flag and the deadline, using `-` for none.

`save` begins a write and checks its number, retry key and change ID. `nosave` requires the named refusal and unchanged status. `finish` reports an attempt's outcome. `draft` reports a stored local draft and the four-field `copy` a switch to a saved copy. The last field on each report checks whether the controller accepted it.

See [the ABI 7 script fields](../../docs/bridge.md#editing-script-fields) for scope tokens, slots and exact rejection checks. `restart` states how the document stands in the store and needs an empty event queue (702 otherwise). `base` checks its revision and `rebase` reports a reviewed revision. `draftwrite` stores bytes independently of the controller. `draftcheck` compares their scope and `draftrestore` opens the stored document. `undraft` reports deletion. `readonly` sets and reads the switch and `composing` checks the current composition flag.

The short `copy` checks whether a clip exists. It and `cut` replace the host’s held clip. The bridge hosts read each flavour at its exact length after trying one byte short, read both reports and discard the session slot. `clip` checks exact bytes, `cliplosses` checks the common and HTML-only reports and `unclip` drops the held clip. `offer` sets one flavour, including empty bytes, or copies all three from the held clip. `paste` checks the chosen flavour and merged report and clears the offer even on refusal. `import` opens a document and checks its report. `export` checks bytes, report and unchanged session. A report is `-` or comma-separated `kind=count` pairs in [loss order](../../docs/bridge.md#clipboard-import-and-export), omitting zeros. The final bytes may be absent.

`link` checks a whole extent in UTF-8 bytes. Supply the exact checked destination or omit it to require an extent without one. Both bridge hosts check that a buffer one byte short leaves the destination bytes and count untouched, then read with exactly enough space. `nolink` requires no extent. For `run insert_link <n> <destination><label>` (command 18), count the destination's UTF-8 bytes in `n`. The label starts at that byte with no separator.

`select` sets the anchor then head. `expect` checks both ends in that order. Use `o` for a UTF-8 byte offset, `b` for before an atomic block and `a` for after it. Write 0 for either atomic offset. `move` takes an extend flag, with 1 keeping the anchor. `all` selects the document. `close` ends a history group. `begin`, `update`, `commit` and `cancel` drive composition.

`run` requires success. `refused` requires a refusal for any reason (any status other than `OK` on the bridge, including `INVALID_LINK` 16, or any error including `InvalidHref` on desktop), identical saved bytes and an identical selection, including absence. The hosts also compare revision, origin, queue length and policy. An unknown command on a `refused` line fails the script. Desktop, Node and native C check that separately. Use unsigned decimal numbers. The commands are `insert_text`, `delete_selection`, `delete_backward`, `delete_forward`, `toggle_mark`, `set_link`, `insert_link`, `remove_link`, `clear_formatting`, `split_block`, `insert_break`, `set_block_type`, `insert_divider`, `insert_paragraph`, `indent`, `outdent`, `toggle_task` and `start_bullet_list` (19, parameter 0, no argument). `insert_text` takes text. `set_link` (6) takes a destination. `remove_link` (7) takes no argument. For `toggle_mark` use 1 for bold, 2 for italic, 3 for underline, 4 for strikethrough or 5 for code. Clear formatting is command 8 with parameter 0 and no argument. For `set_block_type` (12), use 1 for paragraph, 2 for quote, 3 for code, 4 for divider, 5 for bullet, 6 for numbered, 7 for task or 11 through 16 for headings 1 through 6. Use parameter 0 for `insert_divider` (13), `insert_paragraph` (14), `indent` (15), `outdent` (16) and `toggle_task` (17). All six block commands take no argument.

In the loss reports of steps 50, 53, 56 and 57 no two kinds that occur have the same count. Keep it that way: two equal neighbours hide a pair swapped in the 52-byte record.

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
13. Create `web-3` and type bold text with a hard break. Refuse conversion to a divider. Convert through heading 1, heading 6, quote and code. The caret moves from 11 to 9 as the break becomes LF. Refuse a bold toggle. Return to paragraph at offset 11 with an unmarked break and plain text.
14. Enter at the end of a heading and type `Body` in `web-4`. Enter in an empty quote keeps `web-5` and changes it to a paragraph.
15. Enter between `x` and `y` in code and type two spaces and `z`. Leave by inserting a paragraph. Type `Tail`, make it a heading and use Backspace at 0 to return it to a paragraph.
16. Turn an empty paragraph into divider `web-8`. Move across it both ways. Insert another after `Tail`, then select and remove that second divider with two Backspaces.
17. Turn three paragraphs into bullets. Refuse indent on the first. Enter and typing add a fourth bullet, `Finish`.
18. Indent the second and third together with a backwards selection. Indent the third again, then outdent it once. Keep both at level 1 when changing the second to numbered and the third to task.
19. Check, reopen and check `Review` again. Enter adds an open task. Indent `Finish`, then press Backspace twice at its start to return it to paragraph. Refuse a task toggle there.
20. Type `Publish` in the open task and split at its end. Enter outdents the empty item, then Enter again makes it a paragraph without changing its ID. Refuse a task toggle there.
21. Exercise Delete with and without a selection, undoing its edit. Move by logical line and block through code and into `Tail`. Delete the backwards selection and undo. Toggle and clear italic, visit headings 2 through 5 and return to paragraph. Refuse invalid parameters and an extra argument. Insert a literal backslash followed by `n`, check the two-byte advance and undo.
22. Starting at revision 101, type, undo, redo, cancel one composition and commit another. Check each origin. Moving the caret and cancelling leave the revision alone.
23. Read the unsafe link on the `e` in `web-2`, originally in `p3`. Insert `Go now` with the six-byte destination `/café` in `web-4`. Type inside the label, read both edges and a backward range, then refuse a disallowed scheme and an excessive destination length.
24. Check the entire saved document before handing it back with text added to `web-5` and `web-15` removed. Keep the caret in `web-7` through the update, empty undo and equal update. Remove its block and require typing to fail without a selection. Reject malformed host JSON.
25. Disable bold and hide italic. Reject a newer document and duplicate block IDs. Refuse the bold toggle on bold and plain text. Apply italic to ` new`, continue bold inside `Goood` and clear it on `!+`.
26. Disable tasks, refuse a toggle and split `Review` into checked and open tasks. Disable headings, convert `web-3` to a paragraph and refuse conversion back.
27. Create `b`, check its blank save and caret, seed with `local`, type `Two`, split, set a separate policy and undo. Between changes move the caret in `a`. Check the other editor's selection, revision, origin and policy at each switch.
28. Replace the document in `b` and check the reset revision and retained policy. Begin composing `月` in `a`, check and free `b` and verify disposal. Commit the pending text in `a` at revision 115.
29. Session `a` has 115 changes in 64 entries. Check the first, drain 62 and require the folded 52 changes from revision 63 through 115 to have composition origin.
30. Type a key, undo, redo and apply a host update. Check one event for each and none for an equal update, movement, selection, refusal or policy change.
31. Check for no event during two compositions or after cancelling the first. Commit the second and require exactly one composition event.
32. Name `a` and a fresh `b` with non-ASCII IDs. A host update keeps the ID in `b`, replacement clears it and advances the epoch, and the first save confirms `a`.
33. Refuse a redundant save, then type and check the close warning before taking the event. Refuse a premature save, begin after draining, refuse a concurrent save and confirm.
34. Edit during a pending write. Its confirmation leaves the newer edit unsaved.
35. Check identical bytes after a write error, retry, time out and ignore late answers. Type to clear the failure, then report an interruption.
36. Reject a stale draft and store the current draft. The failure still shows with a draft-only warning until a successful retry.
37. A host update after confirmation carries that confirmation. Queue another host update before reporting success and require a warning immediately and an edited status after draining.
38. A conflict blocks saving and survives another key. Continue as a copy of the older revision, name the copy and save the newer edit.
39. With timing off require no deadline. Enable a quiet period and maximum, check both deadlines just before and at expiry, then disable timing.
40. Interleave two sessions with separate events, names, deadlines and attempts. Store a draft in `a`, free `b` during the two saves and confirm `a` at revision 133.
41. Keep the original fixture in a slot. On a short document, restart saved. Type, refuse a restart while the event waits, drain and restart unsaved on the same base. Reject a rebase while writing, confirm with another revision and check the next key.
42. Fail three attempts with an error, a timeout and an interruption. Edit between retries and check the key and base.
43. Keep both versions during a conflict. Rebase on the reviewed revision and confirm under a new key.
44. Resolve another conflict by reloading and naming the server revision.
45. Continue with a saved copy and check its base.
46. After a timeout write a draft. Check current, stale and foreign scopes and malformed records. Restore in a new session, confirm, discard and edit again.
47. Restore the stale record, conflict on its old base and resolve by rebasing.
48. Revoke writes. Check every mutation refusal, navigate, save earlier edits and open another document. Restore write access and type.
49. Revoke during composition, check the document and empty queue, then restore the original fixture.
50. Copy across a heading and paragraph. Verify safe and unsafe links, a caret, provisional text and separate HTML losses (one unrecognized mark, two inline nodes and three blocks).
51. Cut, check the join and event, paste the held fragment back, check the fresh ID and undo both edits.
52. Offer each flavour alone and all together. Fall back past newer envelopes, script-only HTML and empty input.
53. Disable bold, links and headings. Compare the downgraded HTML and fragment pastes, each with three bold runs, two links and one heading.
54. Paste two marked paragraphs as two lines in code.
55. Check exact cut and paste refusals for read-only, composition, missing selection, a caret and unusable offers.
56. Open HTML while read-only. Check five losses, the direction and language of the first, a middle and the last paragraph, the IDs and the same reset as replacement. Refuse 257 nested elements. Paste the same HTML over a blank paragraph, where only the first paragraph loses its direction and language.
57. Export unknown content, labels and a divider. An unrecognized mark counts on each run and an unrecognized block once with all its children. Reopen the HTML, check stable output and empty exports, then restore the original fixture for the final byte comparison.
58. In `b`, open HTML with a timer set, copy and cut it, then offer the clip with an unreadable fragment and with empty HTML, so that the paste falls back to HTML and then to text. Copy an empty text between two dividers and return to `a`.

After the script the JavaScript and native hosts run their clipboard, import and export checks against a bridge with one mistake at a time, such as a refused cut that empties the slot. Each mistake must stop the host at the check that is meant to find it. The list is in `checkFaults` in [wasm.mjs](../wasm.mjs) and, for a second build of the C host with `-DFAULTY_BRIDGE`, in the `faulty_` functions in [native.c](../native.c) and the table at the end of [run.sh](../run.sh). Only `proof/run.sh native` runs the second build. A new check of a refusal needs a mistake that only it notices.

From the workspace root, `blood test -k 'core derives'` checks both expected documents. After deliberately extending the script, regenerate its output through the desktop core and inspect the change before running the proofs.

```sh
mkdir -p dist/proof/desktop
blood run bloodyrichtext_desktop.main -- proof/fixture/input.json dist/proof/desktop/saved.json \
  proof/fixture/clusters.json proof/fixture/clusters-expected.json \
  proof/fixture/editing.json proof/fixture/editing.script proof/fixture/editing-expected.json
```
