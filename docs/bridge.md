# Bridge proof

Proof ABI **7** is frozen until the full bridge in Phase 4 (ADR-017, ADR-018, ADR-106, ADR-115). The [document format](format.md) has its own version. The [desktop program](../proof/desktop/main.blood) calls the core directly. The [JavaScript](../proof/wasm.mjs) and [C](../proof/native.c) hosts exercise the same [exports](../bridge/exports.blood).

A document handle supports the original index-based edits. A state handle supports selection, movement, commands, composition, history, host updates, feature policies, link reads, change events, saving, drafts, read-only mode, clipboard operations, HTML import and export (ADR-080, ADR-088, ADR-099, ADR-106). Only the three text reads take either kind. The bridge passes an empty [registry](extensions.md). Registered-content commands, hooks, transactions, mappings and incremental content delivery stay outside this proof. Phase 4 owns the full channel (AR1-08).

## Run from the workspace root

Use Blood 0.0.26. The runner builds offline under `dist/proof/<target>/` once the toolchain is installed, applies the [fixture edits](../proof/fixture/README.md) and checks the exact output bytes. Each host then loads the [cluster document](../proof/fixture/clusters.json), checks the [offset table](../proof/fixture/clusters-expected.json) and the unrecognized second block, and compares the saved bytes with the input (ADR-051). JavaScript also checks the UTF-16 column against its own string. A mismatch exits nonzero.

```sh
proof/run.sh desktop
proof/run.sh node
proof/run.sh chrome
proof/run.sh native
proof/run.sh native-asan
proof/run.sh header-check
proof/run.sh reads-check
```

`header-check` builds nothing. It checks which constant declarations [header.awk](../proof/header.awk) copies into the C header and which it refuses. `reads-check` builds nothing either. It tests [reads-check.awk](../proof/reads-check.awk) on small samples, then uses it to check that the [read tests](../core/reads_tests.blood) call every public read of the core.

For the restart proof, one desktop process writes a draft to `dist/proof/desktop/draft.json` and prints the committed document. A second process checks the scope, restores the file and prints the restored document. The runner compares the two outputs byte for byte. The JavaScript host keeps copies of the record and comparison bytes, then checks and restores in a fresh WebAssembly instance.

The ABI 7 proof targets are macOS arm64 with Xcode clang, Node 26.13.0 and Chrome. Wasm uses Homebrew LLD 23.1.8. The runner keeps a `BLOOD_WASM_LD` you set, otherwise uses the Homebrew linker if it is installed, otherwise lets `blood` find `wasm-ld` on `PATH`. Set the variable only when `wasm-ld` is not on `PATH` or an older one shadows it, such as the Android NDK's. The native library is a test of the C boundary. See the [platform matrix](platforms.md) for Linux, Rosetta, browser and mobile commands, prerequisites and results.

The [runner](../proof/run.sh) uses these builds. The native step generates the header alongside each library so declarations stay current. It adds the constants from [status.blood](../bridge/status.blood) inside the include guard before compiling the host.

```sh
mkdir -p dist/proof/{desktop,node,native}
blood build bloodyrichtext_desktop.main --offline --release -o dist/proof/desktop/desktop
blood build bloodyrichtext_bridge --offline --release --target wasm32-unknown-unknown \
  --emit cdylib -o dist/proof/node/bloodyrichtext.wasm
out=dist/proof/native
blood build bloodyrichtext_bridge --offline --release --emit cdylib \
  --emit-header "$out/bloodyrichtext.h" -o "$out/libbloodyrichtext.dylib"
awk -f proof/header.awk bridge/status.blood "$out/bloodyrichtext.h" > "$out/combined.h"
mv "$out/combined.h" "$out/bloodyrichtext.h"
clang -std=c11 -O2 -Wall -Wextra -Werror proof/native.c -I"$out" -L"$out" \
  -lbloodyrichtext -Wl,-rpath,@loader_path -o "$out/native"
```

## Calls

Each call returns an `int32_t` status. All pointers belong to the caller and are borrowed only during the call. Input and output lengths count bytes. Strings have no terminator and may contain NUL. Only the outcomes listed here write outputs.

| Function | Contract |
| --- | --- |
| `bloodyrichtext_abi_version(version)` | Write 7 to a `uint32_t` and return 1 (`OK`). |
| `bloodyrichtext_load(json_ptr, json_len, handle, offset)` | On success write a new nonzero `uint64_t` handle. On a decode error write only the zero-based byte offset as `uint64_t`. On status 6 write neither. |
| `bloodyrichtext_insert_text(handle, block, offset, text_ptr, text_len)` | Insert validated UTF-8. An empty insertion still checks the position. |
| `bloodyrichtext_add_mark(handle, block, start, end, mark)` | Add a mark to [start, end), preserving other marks and skipping inline nodes. |
| `bloodyrichtext_remove_mark(handle, block, start, end, mark)` | Remove a mark from [start, end), preserving other marks and skipping inline nodes. |
| `bloodyrichtext_host_offset(handle, block, offset, unit, result)` | Convert a UTF-8 byte offset to host units. |
| `bloodyrichtext_byte_offset(handle, block, units, unit, result)` | Convert a host offset to UTF-8 bytes. |
| `bloodyrichtext_cluster_boundary(handle, block, offset, direction, result)` | Find a cluster boundary in UTF-8 bytes. |
| `bloodyrichtext_save_length(handle, length)` | On success write the current canonical JSON byte count to a `uint64_t`. |
| `bloodyrichtext_save(handle, out_ptr, out_len, written)` | On success copy the canonical JSON and write the byte count to a `uint64_t`. Leave spare bytes untouched. A short or zero capacity returns 5 and changes neither output. |
| `bloodyrichtext_free(handle)` | Release the document once. Later calls with that handle, including another free, return 2. |

Handles, block indices and positions use `uint64_t`. Block indices are zero-based and address top-level blocks only. The core refuses edits inside an unrecognized block before validating offsets or ranges. Positions are UTF-8 byte offsets on scalar boundaries within that block. Count each inline node as the three UTF-8 bytes of U+FFFC, regardless of the label length. A position inside one gives status 203. Mark IDs use `uint32_t`, with `BLOODYRICHTEXT_MARK_BOLD` = 1, `BLOODYRICHTEXT_MARK_ITALIC` = 2, `BLOODYRICHTEXT_MARK_UNDERLINE` = 3, `BLOODYRICHTEXT_MARK_STRIKETHROUGH` = 4 and `BLOODYRICHTEXT_MARK_CODE` = 5. The document edits, session toggle and session coverage use the same IDs. Input pairs are `const uint8_t *` and `size_t`. The output pair is `uint8_t *` and `size_t`.

The three [text reads](editing.md#grapheme-clusters) work on unrecognized blocks too. They take a `uint64_t` offset, a `uint32_t` unit or direction and a writable `uint64_t *result`. Only success writes the result. The document stays unchanged. Prefix these constants with `BLOODYRICHTEXT_` in C.

| Selector | Values |
| --- | --- |
| Unit | `UNIT_UTF16` (1) counts UTF-16 code units. `UNIT_SCALARS` (2) counts Unicode scalars. A node counts as one in either. |
| Direction | `DIRECTION_FLOOR` (1) and `DIRECTION_CEIL` (2) include the given boundary. `DIRECTION_PREVIOUS` (3) and `DIRECTION_NEXT` (4) move strictly, staying at 0 or the block length when there is nowhere to go. |

Reads check the handle (2), unit (7) or direction (8), block index (200), then offset. Past the end gives 202. A byte inside a scalar or node, or a UTF-16 offset between surrogate halves, gives 203. A scalar boundary inside a cluster is valid. Marks leave clusters intact and inline nodes stand alone.

For document edits, check the handle first, then text encoding or mark ID, then [core edit rules](../core/model/edit.blood). Failed edits leave the document unchanged. Load follows [decoder precedence](format.md#error-precedence), including malformed JSON for invalid UTF-8 within a string and trailing content for junk after a complete value. The [decoder](../core/codec/decode.blood) specifies offsets. The proof bridge calls strict `decode`. A newer version returns 129 and an older one returns 130, each with the offset of the first digit. Neither publishes a handle. Keep the original bytes and offer an application update for a newer document.

Query the length, allocate that many bytes and call save without editing between calls. Each call encodes the current document independently. After status 5, query again. There is no retained snapshot or buffer to release.

## Editing sessions

Every function in this table starts with `bloodyrichtext_`. Each byte argument (`json`, `anchor`, `head`, `id`, `out`, `argument`, `text`, `prefix`) expands to a pointer and a byte count, in that order. The selection ID output and `out` are writable byte buffers. Handles, offsets and returned byte counts are `uint64_t`. Codes, parameters and flags are `uint32_t`. Each scalar output needs a writable pointer. Flags are 0 or 1.

State calls validate host input before borrowing the session, then check the handle, then apply [core editing rules](editing.md). The first failure wins. A refusal preserves the saved bytes and selection and leaves all outputs untouched, except the decode offset from `state_new`, `state_replace` or `state_update`. These three calls use strict `decode` without migrations. Only a decode error writes the offset.

| Function | Contract and check order |
| --- | --- |
| `state_new(json, handle, offset)` | Strict decode and publication as for `load`, with identical statuses and output rules. The new state has no selection, composition or history. |
| `state_create(handle)` | Publish a blank session with a caret at byte 0 of the empty paragraph `b-0`. As for `state_new`, a failed publication returns 6 and leaves the handle untouched. |
| `state_replace(handle, json, offset)` | Decode as for `state_new`, check the handle, then replace the document. Clear selection, pending marks, composition and history. Reset revision and origin. Keep the policy, ID prefix and history limits. |
| `state_update(handle, json, offset, changed)` | Decode as for `state_new`, check the handle, then apply a [whole-document host update](editing.md#host-updates). Refuse a read-only session (22) before comparing. Write 0 for an equal document, leaving everything intact. Otherwise write 1, keep the selection only when both endpoints remain valid, clear history and advance the revision with origin `Host`. |
| `state_revision(handle, revision, origin)` | Check the handle. Write the committed revision and the last origin code. Both start at 0. |
| `state_set_policy(handle, disabled, hidden)` | Check disabled bits, then hidden bits (19 for any unassigned bit), then the handle. Replace both masks and keep the read-only flag. |
| `state_policy(handle, disabled, hidden)` | Check the handle and write both masks, initially 0. |
| `state_link(handle, present, start, end, has_destination, length)` | Check the handle. Write five zeros without a selected link. Otherwise write 1, the label's half-open byte extent in its block, then 1 and the checked destination's byte count or two zeros for an unchecked destination. |
| `state_link_destination(handle, out, written)` | Check handle, checked destination (18), then capacity (5). Copy the complete UTF-8 destination without a terminator and write its byte count. |
| `state_free(handle)` | Release the state once, including its document and history. |
| `state_save_length(handle, length)` | As for `save_length`, using the committed document. |
| `state_save(handle, out, written)` | As for `save`, including the short buffer rule. Provisional composition text never enters the bytes. |
| `state_select(handle, anchor, anchor_place, anchor_offset, head, head_place, head_offset)` | Check anchor ID, anchor place, head ID, head place, then handle. Validate the anchor position before the head (300–305). Only a text place uses its offset. |
| `state_deselect(handle)` | Clear the selection. |
| `state_selection(handle, end, id, id_len, place, offset)` | Check end (15), handle (2), presence (11), then capacity (5). Copy the ID without a terminator, write its length, place and byte offset (0 for either atomic place). A 64-byte buffer always fits. |
| `state_move(handle, unit, way, extend, changed)` | Check unit, way, then extend (12). Move in logical order. With extend 1 keep the anchor. Write whether the selection changed, 0 without a selection. |
| `state_select_all(handle, changed)` | Select from first to last position and write whether the selection changed. |
| `state_run(handle, command, param, argument)` | Decode as below, check the handle and run the command. An engine refusal gives 22 or 400–408. |
| `state_available(handle, command, param, argument, available)` | Same decoding and handle checks. Write 1 for a command the engine would accept and 0 for one it would refuse. |
| `state_coverage(handle, mark, coverage)` | Check the mark (4) before the handle. Write coverage across selected text or the mark typing would take at a caret. |
| `state_begin_composition(handle)` | Capture the current selection. Check for read-only (22), then an open composition (500) before a missing selection (501). |
| `state_update_composition(handle, text)` | Check UTF-8 (3), handle, then open composition (502). Replace the entire provisional text. |
| `state_commit_composition(handle, changed)` | Require an open composition (502). Write whether commit applied a transaction. A refusal (503) keeps the composition open. |
| `state_cancel_composition(handle, cancelled)` | Discard provisional text and write whether a composition was open. |
| `state_composing(handle, composing)` | Write whether a composition is open. |
| `state_undo(handle, changed)`, `state_redo(handle, changed)` | Refuse when read-only (22) or during composition (600), even on an empty stack. Write 1 for playback and 0 for an empty stack. A playback error (601) clears history. |
| `state_history(handle, can_undo, can_redo)` | Write both availability flags. Both are 0 while composing or read-only. |
| `state_close_history_group(handle)` | End the current group, for example on a pause or save. |
| `state_seed_block_ids(handle, prefix)` | Validate the prefix before the handle (9). Set the prefix for generated IDs such as `web-0`. |

Block IDs are 1–64 ASCII letters, digits, underscores or hyphens. A prefix uses the same alphabet and at most 43 bytes. Invalid UTF-8 in either gives `INVALID_BLOCK_ID`. A well-formed ID missing from the document gives `POSITION_UNKNOWN_BLOCK` when the core checks the position.

| Selector | Values |
| --- | --- |
| Place | `PLACE_OFFSET` (1), `PLACE_BEFORE` (2), `PLACE_AFTER` (3) |
| Selection end | `END_ANCHOR` (1), `END_HEAD` (2) |
| Motion unit | `MOTION_CLUSTER` (1), `MOTION_WORD` (2), `MOTION_LINE` (3), `MOTION_BLOCK` (4), `MOTION_DOCUMENT` (5) |
| Way | `WAY_BACKWARD` (1), `WAY_FORWARD` (2) |
| Coverage | `COVERAGE_INACTIVE` (1), `COVERAGE_MIXED` (2), `COVERAGE_ACTIVE` (3) |

### Revision and policy

The origin codes are `ORIGIN_NONE` (0), `ORIGIN_COMMAND` (1), `ORIGIN_TRANSACTION` (2), `ORIGIN_COMPOSITION` (3), `ORIGIN_UNDO` (4), `ORIGIN_REDO` (5) and `ORIGIN_HOST` (6). A session has no direct transaction call. Compare the revision before and after each call to distinguish a new change from a previous one. Selection movement, pending marks and provisional input leave it alone. Drain events and read the save status to account for earlier unsaved edits even when the last origin is 6.

Both masks use the same bits. The [policy](editing.md#feature-policies) can hide a control independently of disabling its command. Disabled commands give `COMMAND_DISABLED` (408) after the composition check, and `state_available` reports 0. Hiding alone never blocks an edit. Extension names do not cross this bridge.

| Feature bit | Value | Feature bit | Value |
| --- | --- | --- | --- |
| `FEATURE_BOLD` | 1 | `FEATURE_QUOTE` | 128 |
| `FEATURE_ITALIC` | 2 | `FEATURE_CODE_BLOCK` | 256 |
| `FEATURE_UNDERLINE` | 4 | `FEATURE_DIVIDER` | 512 |
| `FEATURE_STRIKETHROUGH` | 8 | `FEATURE_BULLET_LIST` | 1024 |
| `FEATURE_CODE` | 16 | `FEATURE_NUMBERED_LIST` | 2048 |
| `FEATURE_LINK` | 32 | `FEATURE_TASK_LIST` | 4096 |
| `FEATURE_HEADING` | 64 | All assigned bits | 8191 |

### Read-only sessions

| Function | Contract and check order |
| --- | --- |
| `state_set_read_only(handle, read_only)` | Check the flag (13), then handle (2). Keep both feature masks. Enabling drops provisional input, closes the typing group and clears pending marks. |
| `state_read_only(handle, read_only)` | Check the handle (2), then write the flag, initially 0. |

After host input and handle checks, `state_cut`, `state_paste`, `state_run`, `state_begin_composition`, `state_undo`, `state_redo` and `state_update` return `READ_ONLY` (22) without editing, writing outputs or emitting an event. Selection and movement work. Replacement and draft restore open a document and keep the policy. `state_set_policy` changes only the masks. Saving earlier edits remains possible. The host independently authorizes each write. See [read-only sessions](editing.md#read-only-sessions).

### Change events and saving

Each session owns a [save controller](persistence.md#save-states) beside the editor state (ADR-106). `state_new`, `state_create` and successful `state_replace` start it **unsaved with no base** at time 0. For a saved sample, restart it with the revision from the store. Replacement advances the epoch, clears the document ID and waiting events, and restarts the controller, keeping the timing and attempt sequence. A refused replacement changes nothing. A host update continues the same document.

Prefix the calls with `bloodyrichtext_` and the constants with `BLOODYRICHTEXT_` in C. Times, attempt numbers, retry keys, epochs, editor revisions and counts are `uint64_t`. Use one monotonic clock in milliseconds. Flags and codes are `uint32_t`. Only `OK` writes outputs. A stale report returns `OK` with `applied` 0.

Host revisions, account IDs and document IDs are opaque UTF-8 byte pairs (pointer, length). For each optional value check the presence flag first. Require 0 with empty input for absence or 1 for presence (13 otherwise). For a present or required value check UTF-8 (3), then length of 1–256 bytes (23 for a host revision, 24 for an account, 20 for a document ID). Validate all host inputs before checking the session handle (2). A 256-byte buffer suffices for any of the three.

| Function | Contract and check order |
| --- | --- |
| `state_set_document_id(handle, present, id)` | Check the flag first. With 0 require empty input and clear the name. With 1 check UTF-8 (3), then length of 1–256 bytes (20). Any other flag or nonempty input with 0 gives 13. Check the handle and store the opaque name. |
| `state_document_id(handle, out, written, present)` | Check handle, then capacity (5). Copy the entire ID, write its byte count and 1. Without an ID leave the buffer alone and write two zeros. A 256-byte buffer always fits. |
| `state_change(handle, epoch, revision, queued)` | Write the committed change ID and the number of waiting entries, at most 64. |
| `state_take_change(handle, now, present, epoch, revision, base_revision, origin, count)` | Remove the oldest event and record it in the controller at `now` in the same borrow. Write 1 and its five fields using the origin codes above. With no event write only `present` 0. |
| `state_save_status(handle, status, failure, warning, attempt)` | Write the three codes below and the number in flight or 0. The warning already covers undrained changes. |
| `state_save_due(handle, now, due, has_due_at, due_at)` | Write whether a save is due, whether a deadline exists and that deadline (0 if absent). Zero can also be a valid deadline. |
| `state_save_timing(handle, enabled, quiet_ms, has_max, max_ms)` | Reject invalid flags, nonzero fields when disabled or a nonzero maximum without its flag (13) before the handle. Disable automatic timing or set quiet time and an optional maximum from the first unsaved edit. |
| `state_save_restart(handle, saved, has_base, base, now)` | Check `saved` (0 or 1) and require a base when saved (13). Validate the optional base, then the handle. Refuse with `SAVE_NOT_CURRENT` (702) while any event waits, changing nothing. Drain before retrying. Restart at the editor's current change ID, confirmed or unsaved. The unsaved start uses `now` for both edit times. Keep timing and the next attempt number. Retire an outstanding attempt, key, draft and trouble. |
| `state_save_base(handle, out, written, present)` | Check the handle, then capacity (5). Copy the entire base and write its byte count and 1. Without a base write both scalars as 0 and leave the buffer untouched. |
| `state_save_begin(handle, attempt, key, epoch, revision)` | Check the handle. Start a save for the committed state and write its attempt number, retry key and change ID. Refusals in order are 700–703. Drain before retrying 702. |
| `state_save_finish(handle, attempt, outcome, revision, applied)` | Check outcome (21). For confirmation validate the required host revision (3, 23). For other outcomes require zero bytes (13). Check the handle. Apply only to the matching attempt in flight. Write whether accepted. |
| `state_save_draft(handle, epoch, revision, applied)` | Record a local draft only for the controller's current change ID. Write whether accepted. |
| `state_save_copy(handle, epoch, revision, copy_revision, applied)` | Check the required host revision (3, 23), then handle. Continue as a saved copy in this epoch at or before the controller's current revision. Write whether accepted. On success the copy revision becomes the base and the host sets the new document ID separately. |
| `state_save_rebase(handle, revision, applied)` | Validate the required host revision (3, 23), then the handle. Write 0 and change nothing during a write. Otherwise set the base, end a conflict and write 1. A changed base clears the key. |
| `state_save_draft_discard(handle)` | Check the handle and clear the controller’s draft after the host deletes it. |

| Field | Codes |
| --- | --- |
| Status | `STATUS_CONFIRMED` 1, `STATUS_EDITED` 2, `STATUS_PENDING` 3, `STATUS_LOCAL_DRAFT` 4, `STATUS_FAILED` 5, `STATUS_CONFLICTED` 6 |
| Failure | `FAILURE_NONE` 0, `FAILURE_ERROR` 1, `FAILURE_TIMEOUT` 2, `FAILURE_INTERRUPTED` 3 |
| Warning | `WARNING_NONE` 0, `WARNING_DRAFT_ONLY` 1, `WARNING_UNSAVED` 2 |
| Outcome | `OUTCOME_CONFIRMED` 1, `OUTCOME_ERROR` 2, `OUTCOME_TIMEOUT` 3, `OUTCOME_INTERRUPTED` 4, `OUTCOME_CONFLICTED` 5 |

Name the document before editing. Take every event before restarting the controller. A restart covers exactly what the host has drained, so `state_save_restart` refuses while an event waits and leaves the queue readable. Opening, creating or replacing a document and restoring a draft leave the queue empty. A host change can fold into a waiting local entry at a full queue and take its local origin. The two cannot be told apart afterwards. After an editor call, take [events](editing.md#change-events) until `present` is 0, then read status and the next deadline. Drain before renaming since an event uses the current name. At capacity the newest entry absorbs subsequent changes, keeping its base revision and the latest local origin if any. A cancelled composition emits nothing. A commit that changes the document emits one event.

For an explicit save, retry or due timer, call `state_save_begin`. Read the committed bytes with `state_save_length` and `state_save` and the name with `state_document_id` before allowing any more edits. Send the bytes, `state_save_base`, a fresh session identifier per controller, key and attempt number using [the atomic store check](persistence.md#the-stores-check). A retry gets a new attempt number and retains its key across failures and further edits. Report its outcome through `state_save_finish` even on failure. Both finish and copy use the editor's change ID at report time. A host update already waiting then cannot carry that confirmation when drained.

### Drafts

A [draft](persistence.md#drafts) is a versioned byte record containing the committed snapshot, optional account and document ID, and controller base. The host owns storage. Read the length and bytes without editing or changing scope between calls. Neither read marks a draft stored. Report success separately with `state_save_draft`.

| Function | Contract and check order |
| --- | --- |
| `state_draft_length(handle, has_account, account, length)` | Validate the optional account (13, 3, 24), check the handle, then write the byte count. |
| `state_draft(handle, has_account, account, out, written)` | Same checks, then capacity (5). Copy the whole record and write its byte count. Spare bytes stay untouched. |
| `draft_check(draft, has_account, account, has_document, document, has_revision, revision, verdict)` | No handle. Validate the optional account, document ID and current store revision in order, then decode the draft. Write `VERDICT_FOREIGN` (3) for a different account or document. Otherwise write `VERDICT_CURRENT` (1) for matching bases or `VERDICT_STALE` (2). Absence matches only absence. |
| `state_draft_restore(handle, draft, now)` | Decode first, then check the handle. In one operation replace the document, set or clear its ID, restart unsaved on the draft's original base at `now` and mark the new state stored as a draft. A refusal leaves the session intact. |

Both decoders check the size, syntax, format, version and fields before loading the embedded document. A document failure gives its own decode status. Check the verdict before offering restore. Leave foreign records alone. Restoring a stale draft retains the old base so the next conditional write can detect a conflict.

### Clipboard, import and export

ABI 7 adds [nine calls](../bridge/interchange.blood) for [interchange](interchange.md) (ADR-115, ADR-116). Prefix each with `bloodyrichtext_`. Each flavour code is also its bit in the paste mask. Use `FLAVOUR_FRAGMENT` (1) for the envelope, `FLAVOUR_HTML` (2) or `FLAVOUR_TEXT` (4). A mask of 1 is how to run the fragment command. There is no new command or availability code.

Each input or output slice takes a pointer and a byte count. A null pointer and zero length work for an empty slice. Keep outputs separate from each other and the inputs. Only `OK` writes them. Byte counts returned through pointers are unsigned 64-bit numbers. The mask, flavour and presence flag are unsigned 32-bit numbers. Outputs have no terminator and spare bytes stay untouched.

Each loss record takes `LOSS_RECORD_BYTES` (52 bytes). Read thirteen unsigned 32-bit little-endian counts in [declaration order](interchange.md#loss-reports), starting at offset 0. The script spells the kinds in that same order as `script`, `embed`, `element`, `table`, `unsafe_url`, `unknown_mark`, `unknown_node`, `unknown_block`, `disabled_mark`, `disabled_link`, `disabled_block`, `disabled_extension`, `code_target`.

| Call | Checks in order and result |
| --- | --- |
| `state_copy(handle, present, fragment_len, html_len, text_len)` | Check handle, then copy the committed selection. Replace the slot and write 1 and three byte counts, or clear it and write four zeros. Works read-only and during composition. No revision or event. |
| `state_cut(handle, fragment_len, html_len, text_len)` | Check handle, then cut with an empty registry. Return command refusals unchanged. Success fills the slot, writes the three counts and deletes in one event and one history entry. |
| `state_clip(handle, flavour, out, written)` | Check one of 1, 2, 4 (25), handle, occupied slot (26), then capacity (5). Copy the whole flavour and write its length, possibly zero. |
| `state_clip_losses(handle, losses, html_losses)` | Check both record capacities (5), handle, then occupied slot (26). Write the common report and the HTML-only report. |
| `state_clip_discard(handle)` | Check handle, then clear the slot even if already empty. |
| `state_paste(handle, mask, fragment, html, text, flavour, losses)` | Check mask 0–7 (25), no bytes beside an unset bit (13), record capacity (5), then handle. Pass each set bit as present, even for empty bytes. The core chooses the flavour with an empty registry. Write its code and merged report. Command refusals apply except that a step exceeding the document limit gives 900. |
| `state_import_html(handle, html, losses)` | Check record capacity (5), read HTML (901–903), check handle, then open the fragment as a document and write the report. |
| `state_export_length(handle, flavour, length)` | Check 2 or 4 (25), then handle. Write the byte length of the whole document as HTML or plain text. |
| `state_export(handle, flavour, out, written, losses)` | Check 2 or 4 (25), record capacity (5), handle, then output capacity (5). Write the bytes, length and report, all counts zero for text. A document with no blocks writes zero bytes in either flavour. |

The session retains its last clip until successful copy or cut, explicit discard or disposal. A refusal leaves it and the session unchanged. Edits, selection changes, undo, replacement, HTML import, draft restore and policy changes all preserve it. Read all flavours and reports before discarding the slot. The host owns the system clipboard. If writing to it can fail asynchronously, copy first and delete only after a successful write with the selection and document still current.

Import uses the same replacement path as `state_replace`, even read-only. It clears selection, pending marks, composition and history, advances the epoch, resets revision and origin, clears the document name and queue and restarts saving unsaved without a base. Policy, read-only, ID prefix and history limits survive. To mark a loaded sample saved, restart with its store revision. Both export calls are reads.

### Editing script fields

The [fixture](../proof/fixture/editing.script) uses one space between fields. A scope token is one literal word, `-` for absence or `""` for present empty input. `applied`, `read_only` and `composing` are 0 or 1. Times and IDs use unsigned decimal. Steps 41–49 cover conditional saves, retries, three conflict exits, current and stale restores, read-only and revocation.

```text
restart saved|unsaved base now
base token
save attempt key epoch revision
finish attempt confirmed host_revision applied
finish attempt error|timeout|interrupted|conflicted applied
copy epoch revision copy_revision applied
rebase host_revision applied
undraft
readonly read_only
composing flag
draftwrite slot account
draftcheck slot account document store_revision current|stale|foreign
draftrestore slot now
reject status verb inputs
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
```

`draftwrite` stores bytes in the host's `local` or `original` slot. For rejection tests `large`, `plain`, `future` and `truncated` supply invalid records. `reject` checks the exact numeric status and unchanged session. Supply only inputs to `restart`, `finish`, `copy`, `rebase`, `draftwrite`, `draftcheck` or `draftrestore`. Always include the revision token for rejected `finish`. For other refusals with 22 use `run command parameter [text]`, `begin`, `undo`, `redo` or `host json`.

Steps 50–58 use the short form of `copy` to check clip presence. The four-field form still reports a saved copy. `cut` and `copy 1` keep a host copy of the bytes and reports. `copy 0` and `unclip` clear it. `offer` sets a single flavour or all three from the held clip. A paste consumes all offers even on refusal. For `clip`, `offer`, `import` and `export`, take the remaining bytes with script escapes, empty if absent. A report is `-` or a comma-separated list of nonzero `kind=count` pairs in the order above. A rejected cut, paste or import must give its exact status and leave the session unchanged.

### Commands

Both calls check the command code (14), parameter (4 for a bad mark, 17 for a bad block type, otherwise 13), argument UTF-8 (3), argument shape (16 for a rejected destination, otherwise 13), then handle (2). A malformed request to `state_available` returns a status and leaves its output untouched. Use coverage, history, composition and selection reads to refresh a toolbar. Polling availability for every button runs a dry run for each command, copying each touched block.

| Code | Name | Parameter | Argument |
| --- | --- | --- | --- |
| 1 | `COMMAND_INSERT_TEXT` | 0 | UTF-8 text. Empty text reaches the engine and can give `COMMAND_NOTHING_TO_CHANGE`. |
| 2 | `COMMAND_DELETE_SELECTION` | 0 | Empty |
| 3 | `COMMAND_DELETE_BACKWARD` | 0 | Empty |
| 4 | `COMMAND_DELETE_FORWARD` | 0 | Empty |
| 5 | `COMMAND_TOGGLE_MARK` | A mark ID from 1 to 5 | Empty |
| 6 | `COMMAND_SET_LINK` | 0 | UTF-8 destination checked by [`Href.from_str`](editing.md#links) |
| 7 | `COMMAND_REMOVE_LINK` | 0 | Empty |
| 8 | `COMMAND_CLEAR_FORMATTING` | 0 | Empty |
| 10 | `COMMAND_SPLIT_BLOCK` | 0 | Empty |
| 11 | `COMMAND_INSERT_BREAK` | 0 | Empty |
| 12 | `COMMAND_SET_BLOCK_TYPE` | Block type below | Empty |
| 13 | `COMMAND_INSERT_DIVIDER` | 0 | Empty |
| 14 | `COMMAND_INSERT_PARAGRAPH` | 0 | Empty |
| 15 | `COMMAND_INDENT` | 0 | Empty |
| 16 | `COMMAND_OUTDENT` | 0 | Empty |
| 17 | `COMMAND_TOGGLE_TASK` | 0 | Empty |
| 18 | `COMMAND_INSERT_LINK` | Destination byte length | Destination followed immediately by the label |
| 19 | `COMMAND_START_BULLET_LIST` | 0 | Empty. Convert a plain leading hyphen and space at the caret into a bullet. |

For command 18, check the command code, then reject a parameter larger than the argument length (13). Decode the destination and label as separate UTF-8 byte slices in that order (3). Splitting a scalar fails even if the whole argument is valid. Check the destination with `Href.from_str` (16), then the handle (2). An empty label reaches the engine. In JavaScript measure the destination with `TextEncoder` before concatenating the bytes.

Block type parameters are `BLOCK_PARAGRAPH` (1), `BLOCK_QUOTE` (2), `BLOCK_CODE` (3), `BLOCK_DIVIDER` (4), `BLOCK_BULLET` (5), `BLOCK_NUMBERED` (6), `BLOCK_TASK` (7) and `BLOCK_HEADING_1` through `BLOCK_HEADING_6` (11 through 16). Every unassigned value gives `INVALID_BLOCK_TYPE`. The editing script exercises conversions, Enter, Backspace, both insertions and refusals in code and on nonempty text.

The script also indents a range, changes nested items to numbered and task, toggles the task three times and leaves items by Backspace and Enter. It checks refusals for indenting the first item and toggling a paragraph. In saved JSON, read `kind`, then `attrs.indent` for list items (default 0) and `attrs.checked` for tasks (default false). For numbering, follow [the sibling traversal](editing.md#numbering-with-listcounter) over every block.

Toggle and clear formatting skip code and atomic blocks. At a caret in eligible text they update [pending marks](editing.md#pending-marks) without changing the saved bytes or creating an undo entry. The [editing script](../proof/fixture/README.md#editing-script) exercises these calls through the C and JavaScript hosts and the corresponding engine operations directly on desktop. All compare with the same canonical bytes.

The script sets a link, changes its destination at a caret, types at its trailing edge and inside its label, rejects two invalid destinations and removes a second link. A `refused` line accepts any non-`OK` status and requires unchanged saved bytes and selection. The desktop host counts a failed destination check as a refusal. Every host inserts a linked label, reads both edges and checks an unsafe stored link.

### Reading a link

`state_link` follows [`selected_link`](editing.md#links). A caret inside a grapheme cluster reads at its end. At an edge prefer the link ending there, then the link starting there. For a range, the first selected byte decides and the entire cluster-adjusted range must fit one extent. The read always returns the whole label. With no selection or no matching extent it returns `OK` and five zeros.

Only a stored destination accepted unchanged by `Href.from_str` can be copied. An unsafe link still has an editable extent. With `has_destination` set, allocate `length` bytes and call `state_link_destination` before changing the selection or document. A short buffer leaves both bytes and count untouched. Use only the returned destination for opening a link.

## Two sessions

Each session owns its document, selection, pending marks, composition, ID source, history, policy, change ID, origin, document ID, event queue, clip and save controller (ADR-085, ADR-099). Freeing one leaves the other intact. The [editing script](../proof/fixture/editing.script) frees one while the other composes. It creates a fresh second editor, checks separate names, queues, statuses and deadlines, then frees it with both saves pending and finishes the first editor’s save. Sessions and documents share the handle table. A Wasm trap invalidates the whole module instance for the host, including every session (ADR-022). Give editors separate module instances when they need independent recovery.

## Lifetime and host obligations

Both handle kinds share one `std.hot` table, with room for 1,023 live handles in total on wasm32. A call that takes the other kind of handle returns `INVALID_HANDLE`, including a mismatched free. The same lifetime and trap rules apply to both kinds (ADR-022).

Keep a handle within its library or Wasm instance and free it before unloading. A handle identifies one generation of a shared `std.hot` box. Copying the number gives no extra ownership. Serialize calls on each handle, including reads and disposal, and avoid re-entry. Native callers may hand off between threads after a call completes. Shared boxes allow this and grant exclusive access during a borrow. Thread-pinned boxes would refuse the second thread. An already borrowed handle also returns 2. Wasm runs on one thread.

On native threads, call `blood_thread_enter()` before using the library and `blood_thread_leave()` when finished. The runtime's own `blood_thread_enter()` returns 0 on success, unlike the bridge calls.

**A zero status means the call did not complete.** The bridge never returns 0 itself. A native library returns it when a call traps, and C hosts can compare against `BLOODYRICHTEXT_CALL_NOT_COMPLETED`. Read `blood_last_trap_code()` immediately on the same thread to learn why. It is nonzero after a trap and zero after the next call that completes. Do not trust any output of a call that did not complete.

In Wasm, a wrapper trap or an out-of-bounds access throws `WebAssembly.RuntimeError` instead of returning a status. The exception is the only signal: there is no trap-code query, and later calls do not clear the internal record behind `__blood_last_trap_ptr`. Passing a JavaScript `Number` for a 64-bit argument throws `TypeError` before the call enters Wasm, which is harmless.

Treat a Wasm trap as a host bug and replace the instance: save nothing from it, create a new one and reload from the last bytes saved before the trap. An instance often keeps working after one trap, and the proof checks that it does after a refused call, but two measured limits mean a host must not depend on it:

- Each trap can leak stack space in the instance. A loop of null-pointer calls broke every later call after about 7,000 traps.
- An out-of-bounds text pointer traps while the document is borrowed. That handle then returns 2 for good and cannot be freed.

The entry wrapper can trap before any status is computed. Supply non-null, aligned, writable scalar outputs even on failure paths. A null byte pointer is valid only with length zero. Keep every writable range disjoint from all other arguments, including the other scalar output. The wrappers trap on null scalar pointers, null nonempty slices, lengths that wrap the address space and overlapping arguments involving a write. The host must also supply live storage for the full range, keep input bytes immutable and grant exclusive output access throughout. Invalid addresses and concurrent memory access can crash a host.

In Wasm call `__wasm_call_ctors` once if exported. Use `blood_alloc(n, 16) >>> 0` for scratch memory, check for zero and pair each allocation with `blood_free(ptr, n)`. Pointers and lengths are wasm32 numbers. Use BigInt for 64-bit arguments and little-endian `DataView` reads for outputs. Recreate views after possible memory growth.

## Status numbers

Prefix the names below with `BLOODYRICHTEXT_` in C. Compare with `OK` rather than testing for zero or nonzero. Exhaustive matches require a decision for each new core error. The [tests](../bridge/status_tests.blood) pin the assignments. Status 6 covers a refused box allocation or a full handle table. General process or Wasm memory exhaustion remains a runtime limit.

| Number | Name | Meaning or core case |
| --- | --- | --- |
| 0 | `CALL_NOT_COMPLETED` | Reserved. The bridge never returns it |
| 1 | `OK` | Success |
| 2 | `INVALID_HANDLE` | Unknown, freed, busy or wrong kind of handle |
| 3 | `INVALID_UTF8` | Invalid text or argument bytes |
| 4 | `INVALID_MARK` | Unknown numeric mark |
| 5 | `BUFFER_TOO_SMALL` | Insufficient capacity for JSON, a block ID, a document ID, a base, a draft, a destination, a clip flavour, an export or a loss record |
| 6 | `HANDLE_UNAVAILABLE` | Could not publish the document or state |
| 7 | `INVALID_UNIT` | Unknown numeric host unit |
| 8 | `INVALID_DIRECTION` | Unknown numeric cluster direction |
| 9 | `INVALID_BLOCK_ID` | Invalid ID or prefix bytes |
| 10 | `INVALID_PLACE` | Unknown place code |
| 11 | `NO_SELECTION` | No selection to read |
| 12 | `INVALID_MOTION` | Unknown motion unit, way or extend flag |
| 13 | `INVALID_ARGUMENT` | Unexpected parameter or argument |
| 14 | `INVALID_COMMAND` | Unknown command code |
| 15 | `INVALID_END` | Unknown selection end |
| 16 | `INVALID_LINK` | `InvalidHref` from `COMMAND_SET_LINK` or `COMMAND_INSERT_LINK` |
| 17 | `INVALID_BLOCK_TYPE` | Unknown type parameter for `COMMAND_SET_BLOCK_TYPE` |
| 18 | `NO_LINK` | No link with a checked destination at the selection |
| 19 | `INVALID_FEATURE` | Unassigned bit in either policy mask |
| 20 | `INVALID_DOCUMENT_ID` | Present document ID outside 1–256 bytes |
| 21 | `INVALID_OUTCOME` | Unknown save outcome |
| 22 | `READ_ONLY` | Session is read-only |
| 23 | `INVALID_HOST_REVISION` | Host revision outside 1–256 bytes |
| 24 | `INVALID_ACCOUNT_ID` | Present account ID outside 1–256 bytes |
| 25 | `INVALID_FLAVOUR` | Unknown flavour, unsupported export flavour or invalid paste mask |
| 26 | `NO_CLIP` | No clip in this session |
| 100 | `DECODE_MALFORMED_JSON` | `MalformedJson` |
| 101 | `DECODE_LONE_SURROGATE` | `LoneSurrogate` |
| 102 | `DECODE_TRAILING_CONTENT` | `TrailingContent` |
| 103 | `DECODE_WRONG_TYPE` | `WrongType` |
| 104 | `DECODE_MISSING_MEMBER` | `MissingMember` |
| 105 | `DECODE_UNKNOWN_MEMBER` | `UnknownMember` |
| 106 | `DECODE_DUPLICATE_KEY` | `DuplicateKey` |
| 107 | `DECODE_WRONG_FORMAT` | `WrongFormat` |
| 108 | `DECODE_INVALID_VERSION` | `InvalidVersion` |
| 110 | `DECODE_INVALID_ID` | `InvalidId` |
| 111 | `DECODE_DUPLICATE_ID` | `DuplicateId` |
| 112 | `DECODE_EMPTY_OPTIONAL` | `EmptyOptional` |
| 114 | `DECODE_INVALID_NAME` | `InvalidName` |
| 115 | `DECODE_INVALID_DIRECTION` | `InvalidDirection` |
| 116 | `DECODE_INVALID_LANGUAGE` | `InvalidLanguage` |
| 117 | `DECODE_INVALID_NUMBER` | `InvalidNumber` |
| 118 | `DECODE_VALUE_TOO_DEEP` | `ValueTooDeep` |
| 121 | `DECODE_DUPLICATE_MARK` | `DuplicateMark` |
| 122 | `DECODE_MARK_ORDER` | `MarkOrder` |
| 123 | `DECODE_EMPTY_RUN` | `EmptyRun` |
| 124 | `DECODE_ADJACENT_EQUAL_MARKS` | `AdjacentEqualMarks` |
| 125 | `DECODE_DOCUMENT_TOO_LARGE` | `DocumentTooLarge` |
| 126 | `DECODE_JSON_TOO_DEEP` | `JsonTooDeep` |
| 127 | `DECODE_BLOCK_TOO_DEEP` | `BlockTooDeep` |
| 128 | `DECODE_UNEXPECTED_MEMBER` | `UnexpectedMember` |
| 129 | `DECODE_NEWER_VERSION` | `NewerVersion` |
| 130 | `DECODE_OLDER_VERSION` | `OlderVersion` |
| 131 | `DECODE_INVALID_ATTRIBUTE` | `InvalidAttribute` at the heading level, list indent or task check value |
| 132 | `DECODE_INVALID_CONTENT` | `InvalidContent` at a forbidden code mark or break |
| 200 | `EDIT_BLOCK_OUT_OF_RANGE` | `BlockOutOfRange` |
| 201 | `EDIT_DUPLICATE_ID` | `DuplicateId` |
| 202 | `EDIT_OFFSET_OUT_OF_RANGE` | `OffsetOutOfRange` |
| 203 | `EDIT_NOT_SCALAR_BOUNDARY` | `NotScalarBoundary` |
| 204 | `EDIT_INVERTED_RANGE` | `InvertedRange` |
| 205 | `EDIT_DOCUMENT_TOO_LARGE` | `DocumentTooLarge` |
| 206 | `EDIT_UNRECOGNIZED_BLOCK` | `UnrecognizedBlock` |
| 207 | `EDIT_NOT_ALLOWED` | `NotAllowed` when adding a core mark to code |
| 300 | `POSITION_UNKNOWN_BLOCK` | `PositionError.UnknownBlock` |
| 301 | `POSITION_INERT_ANCESTOR` | `PositionError.InertAncestor` |
| 302 | `POSITION_NOT_TEXT` | `PositionError.NotText` |
| 303 | `POSITION_NOT_ATOMIC` | `PositionError.NotAtomic` |
| 304 | `POSITION_OFFSET_OUT_OF_RANGE` | `PositionError.OffsetOutOfRange` |
| 305 | `POSITION_NOT_SCALAR_BOUNDARY` | `PositionError.NotScalarBoundary` |
| 400 | `COMMAND_COMPOSING` | `CommandError.Composing` |
| 401 | `COMMAND_NO_SELECTION` | `CommandError.NoSelection` |
| 402 | `COMMAND_SELECTION_SPANS_BLOCKS` | `CommandError.SelectionSpansBlocks` |
| 403 | `COMMAND_NOT_TEXT` | `CommandError.NotText` |
| 404 | `COMMAND_NOTHING_TO_CHANGE` | `CommandError.NothingToChange` |
| 405 | `COMMAND_VETOED` | `CommandError.Vetoed` |
| 406 | `COMMAND_REFUSED` | `CommandError.Refused` |
| 407 | `COMMAND_NOT_ALLOWED` | `CommandError.NotAllowed` for a forbidden mark, link or divider conversion |
| 408 | `COMMAND_DISABLED` | `CommandError.Disabled(feature)` for a feature disabled by the session policy |
| 500 | `COMPOSITION_ALREADY_COMPOSING` | `CompositionError.AlreadyComposing` |
| 501 | `COMPOSITION_NO_SELECTION` | `CompositionError.NoSelection` |
| 502 | `COMPOSITION_NOT_COMPOSING` | `CompositionError.NotComposing` |
| 503 | `COMPOSITION_REFUSED` | `CompositionError.Refused` |
| 600 | `HISTORY_COMPOSING` | `HistoryError.Composing` |
| 601 | `HISTORY_REFUSED` | `HistoryError.Refused` |
| 700 | `SAVE_PENDING` | An attempt is already in flight |
| 701 | `SAVE_CONFLICTED` | A conflict is unresolved |
| 702 | `SAVE_NOT_CURRENT` | The controller has yet to record the committed state, or an event waits at a restart |
| 703 | `SAVE_NOTHING_TO_SAVE` | The current state is confirmed |
| 800 | `DRAFT_TOO_LARGE` | More than 16 MiB plus 8192 bytes |
| 801 | `DRAFT_NOT_A_DRAFT` | Missing or wrong draft format |
| 802 | `DRAFT_UNSUPPORTED_VERSION` | Unsupported draft version |
| 803 | `DRAFT_MALFORMED` | Invalid draft syntax or fields |
| 900 | `PASTE_TOO_LARGE` | Paste input or resulting document exceeds the limit |
| 901 | `HTML_TOO_LARGE` | Import exceeds the input or document limit |
| 902 | `HTML_NOT_UTF8` | Invalid UTF-8 in HTML import |
| 903 | `HTML_TOO_DEEP` | HTML nesting exceeds the reader limit |

The proof omits hook names and nested refusal causes except for the size refusal from paste. A command exceeding the document limit still gives 406 through `state_run`.

Statuses 109 (`DECODE_UNSUPPORTED_VERSION`), 113 (`DECODE_UNKNOWN_ATTRIBUTE`), 119 (`DECODE_UNKNOWN_BLOCK`) and 120 (`DECODE_UNKNOWN_MARK`) are retired and will never be reused. The reader now keeps well-formed names it does not define.

Edit status 201 reserves the core's duplicate paragraph ID error. The document calls have no paragraph insertion operation.
