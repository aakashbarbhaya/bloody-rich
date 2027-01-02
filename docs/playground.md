# Playground

The [public demo](https://aakashbarbhaya.github.io/bloody-rich-text/) opens with an editable postcard, a left-aligned formatting toolbar and a short feature overview. Select a word and press Bold, or place the caret in the Kamo River link and press Link. Reloading resets the postcard. The demo runs the Blood core locally as WebAssembly through the [proof ABI](bridge.md).

Type a hyphen and Space at the start of a paragraph or heading to start a bullet list. Undo once to keep the literal hyphen and space. Paste, composed input and code stay literal.

**Output** shows the saved JSON as you edit. Switch to HTML to see the exported markup. Copy takes the full source in the selected format, without preview line breaks or highlighting. Collapse Output to hide the source. **Export HTML** always downloads the latest committed HTML in a UTF-8 file, even with the panel closed or JSON selected.

The local server also serves `/tools.html` for engineering checks. It uses the same editor with samples, position information, a save simulator and a tabbed inspector. The inspector reports the proof ABI version and WebAssembly size. The static build omits the sections marked `<!-- tools -->` from the public page.

## Run it

Use Blood 0.0.26, from the workspace root.

```sh
playground/build.sh                 # builds dist/playground/
node playground/check.mjs           # tests the modules against the built WebAssembly
node playground/browser-check.mjs   # drives headless Chrome: interaction, styles, security policy
node playground/serve.mjs           # serves the build on a loopback port and prints the address
```

`browser-check.mjs` needs Chrome and has a 180-second timeout. Set `CHROME_BIN` if Chrome is not in its usual place. Its time ceilings suit a developer machine, so it is a local check.

## Local engineering controls

Open `/tools.html` on the loopback server for the controls described below. One draft can survive a reload in the same tab.

### Type in the document

Choose **Samples** in the toolbar or paste document JSON into **Load** in the inspector. Reloading opens the first sample. Look in **Save** for a draft from before the reload.

Click to place the caret. Drag, double-click, triple-click or Shift+click to select. The position line shows the core’s anchor and head in that order, with block IDs and UTF-8 byte offsets. A divider or unknown block has two positions, **Before** and **After**. A selected box is outlined. Typing beside one creates a paragraph. Selecting the whole box and typing replaces it.

The five formatting buttons show what the next character will take at a caret. A dashed button means part of a selection has that mark. Code blocks refuse formatting. The status strip shows the revision, the origin of the last committed change, the last operation and its [bridge result](bridge.md#status-numbers). The page announces a refusal once, a loss report once and the save status when it changes. An ordinary success and the autosave countdown are silent. Expand **Keyboard shortcuts** for a reminder.

Use the block menu for paragraphs, six heading levels, quotes and code. **Mixed** means the selected blocks differ or the menu cannot offer their type, such as a list item, divider or unknown block. **Divider** inserts a rule. **Bullet**, **Numbered** and **Task** apply a list type to every touched block. Press the active list button again for paragraphs. **Indent** and **Outdent** change depth. Click a task box or press Space with the box focused to toggle it. Focus returns to that box, with the caret at the start of its text.

**Link** opens a dialog. At a caret enter the destination and label. With text selected enter just the destination. Inside a link you can change the address or remove the link. Only a destination the core returns as safe gets an **Open** link to a new tab. An unsafe stored link can still be edited or removed. A refused save keeps the dialog open with the status name. Escape cancels.

## Clipboard

Select text or whole blocks and copy or cut. The page writes the [editor fragment, HTML and plain text](interchange.md#the-clipboard) together. At a caret, copy leaves the clipboard alone. A refused cut keeps the selection and clipboard intact. When the browser asks to cut without a writable clipboard event, the page copies first. It deletes only after the browser accepts the write, and only if the document is unchanged, the browser’s own selection is still the range that was copied and the focus is on the document itself or on nothing. Otherwise the text stays. A button, a field, a scrolling panel or a task’s checkbox in the document stops the cut when it has the focus. A browser permission prompt does not. An open composition or link dialog at that moment also stops the deletion.

Paste into the document. The core tries the editor fragment, HTML and plain text in that order. The strip names the flavour used and counts what was skipped or changed. For example, a table becomes paragraphs and an image is skipped. Paste as plain text to offer only text. That choice covers the paste of the same key press and no later one. A cut or paste makes one undo step. The editor ignores clipboard events during composition. In other fields the browser handles them.

## Inspector

Use Left, Right, Home and End on the tab row to switch panels. The panels scroll internally on wide screens.

- **JSON** opens first. It formats the saved bytes for reading. **Copy JSON** copies the complete canonical bytes, including attributes the page does not understand.
- **State** shows the anchor and head, block type, coverage of each mark, the selected link’s byte range and whether it can open, revision, origin, change ID, document ID, undo and redo availability, composition and both policy masks.
- **Calls** shows the newest 100 attempts to change the session, newest first, with running numbers, arguments and status names and numbers. Clipboard, import and export entries show available or chosen flavours, byte lengths and loss counts. They omit the content. For a document ID, Calls shows only its presence flag and UTF-8 byte count, even on refusal. **Clear** empties this log and leaves the last call in the status strip.
- **Load** accepts a document in the [saved format](format.md). **Replace** resets history, revision, selection and the log, then places the caret at the first position if there is one. Choosing a document sample does the same. **Update as host** keeps both selection endpoints when valid and clears the selection otherwise. An active composition continues only while its endpoints stay valid and in order. If the update removes its position, State shows that composition ended and the page accepts new input. A changed document clears history and advances the revision with origin **host**. An equal document reports **unchanged** and preserves history. Both buttons keep the session policy. A decode refusal highlights the offending character and leaves the current document and history intact.
- **Policy** sets **Enabled** and **Shown** independently for each of the thirteen features. Disable a feature to refuse commands that name it, including shortcuts. Hide it to remove its controls while keeping shortcuts working. Both settings preserve existing content. For example, hiding tasks keeps a read-only marker. Turn on **Read-only session** to refuse edits, including shortcuts, undo, redo and host updates. This drops any unfinished composition. A refused cut leaves the clipboard alone. Selection, copy, replacing the document and saving earlier edits still work. See [feature policies](editing.md#feature-policies).
- **Save** shows the [save controller](persistence.md#save-states), the close warning, the next deadline and the newest 100 committed changes. Set a document ID, choose a result and delay, then use **Save now** or enable **Autosave**. Type during a save to see why a confirmation can leave the document **EDITED**. Try **Interrupt** and **Retry**. Watch the base revision and the retry key during a write.

### HTML in Load

Paste source into the **HTML** box or choose **Travel page**, **Packing tasks** or **Right-to-left paragraph** under **HTML** in Samples. These samples fill the box and leave the editor alone.

- **Open as document** reads the [HTML](interchange.md#html) and starts a saved document as Replace does, even in a read-only session. It keeps the first paragraph’s direction and language. The JSON box keeps what you typed, and the JSON tab shows the new document. A refusal beside the box leaves the document in place. Either box’s refusal goes once the document changes, since it says the document is unchanged.
- **Paste at the selection** inserts the HTML at the editor’s last selection under the current policy. A pasted paragraph can continue the target block and take its direction and language.
- **Export** shows the whole document as HTML source or plain text. The field updates while Load is open. Look above it for the writer’s losses, for example an unrecognized mark removed from HTML. **Copy** copies the source or text. Export leaves the document and revision unchanged.

### Simulated server

Opening a sample or replacing a document starts it saved at a new revision. **Save now** sends the committed bytes with the controller’s base. A successful write advances the server’s revision. With **times out**, the write arrives but its confirmation is late. Retry with **succeeds**, with or without editing first. The [server’s check](persistence.md#the-stores-check) recognizes the same key and accepts the retry.

Choose **Another device saves** to add “Edited elsewhere.” on the server. If the core would refuse the longer document, that text replaces it. Edit locally and save. The **conflicts** plan also makes another device save before your write arrives. The server refuses the stale write and keeps both versions available until you choose an exit.

- **Reload the server’s version** opens the other text and resets selection and history.
- **Save as a copy** keeps your edits under a new ID. The original stays on the server under its old ID and revision until reload. Set that ID again and save to see a conflict with it.
- **Keep mine** adopts the server revision as the new base, then saves your text over that version. Another change during the delay can cause another conflict.

### One draft per tab

**Store draft** writes the [core’s record](persistence.md#drafts) for account `demo` to `sessionStorage` under `bloodyrichtext.draft`. Hiding or leaving the page also stores unsaved edits synchronously. Storage can be disabled or full. A refusal leaves the previous record and the controller’s draft unchanged.

Reload and open **Save**. The simulated server starts again with the sample and uses a matching draft’s revision counter when available. To see a stale draft, choose **Another device saves** before restoring. **Restore** opens the draft on its original base, so saving a stale draft will conflict. **Save as a copy** opens a saved copy with a new ID. **Discard** deletes the record. A successful save removes the draft it covers. It leaves newer edits and a draft under another ID alone.

A draft for another account or document is left alone. If you set a document ID before storing, set that ID again to check the draft against it. A record the core cannot read shows the refusal name and offers only **Discard**.

## Keyboard

Mod means Command on macOS and Control elsewhere. Hold Shift with a movement key to extend the selection.

| Key or action | Result |
| --- | --- |
| Type | Replace the selection with text. Each line ending becomes a hard break, or LF in code. |
| Mod+C, Mod+X | Copy or cut the selection in three flavours. |
| Mod+V | Paste the first usable flavour the core finds. |
| Mod+Shift+V | Paste plain text. Each line becomes a paragraph, or a line in code. |
| Input method | The browser displays candidates. Cancel to keep the saved bytes unchanged or commit to make one undo step. |
| Enter | Split the block. At the end of a heading start a paragraph. In code insert LF. In an empty quote or top-level list item return to a paragraph. An empty nested item moves up one level. |
| Shift+Enter | Insert a hard break or LF in code. |
| Mod+Enter | Toggle tasks in the selection. With no tasks, add a paragraph after the selection, including after a code block. |
| Mod+K | Open the link dialog. |
| Mod+Alt+1 through 6 | Apply a heading level. |
| Backspace, Delete | Delete a range or one cluster. At a block boundary the core can join text, demote a block or select an atomic block for a second press. See [the rules by type](editing.md#enter-and-backspace-by-block-type). |
| Word or line deletion | With a caret, extend by one word or to the logical line boundary, then delete. A hard break or LF in code delimits a logical line. With a range, delete just that range. |
| Tab, Shift+Tab | Indent or outdent list items. The first item needs a preceding item to indent. With Ctrl, Alt or Cmd held the key stays with the browser. |
| Escape, then Tab | Leave the editor. |
| Mod+B, Mod+I, Mod+U, Mod+Shift+X, Mod+E | Toggle bold, italic, underline, strikethrough or inline code. |
| Mod+Z | Undo. Consecutive letters form one undo step. |
| Mod+Shift+Z or Ctrl+Y | Redo. |
| Mod+A | Select the entire document. |
| Left, Right | Move one cluster. Left moves forward in a right-to-left block. |
| Option+Left or Right on macOS, Ctrl+Left or Right elsewhere | Move by word. |
| Cmd+Left or Right on macOS | Move to the left or right end of the visual line, as Home and End do. |
| Mod+Up or Down, Ctrl+Home or End | Move to the start or end of the document. |
| Up, Down, Home, End, PageUp, PageDown | Use the browser’s visual lines and page height, then store the result in the core. |

## Samples to try

| Document | Try this |
| --- | --- |
| Bold and italic | Select the whole postcard. Toggle a mixed mark, then undo. |
| Release checklist | Check a task, compare the safe and unsafe links in the dialog, then inspect State and Calls. |
| Plain text | Type a word in the blank paragraph and undo it in one step. |
| Languages and RTL | Move left through Arabic and watch the byte offset increase. |
| Extension attributes | Edit the caption and inspect the preserved gallery data. |
| Poll and reply | Type in the reply. Move back across the poll, select the box and delete it. Undo restores its children. |
| Mention and link | Move across @Zoë from byte 5 to 8. Apply bold across it and check the chip’s own marks stay intact. |
| Line breaks | Select the return mark after Café du Pont at bytes 13–16. Two consecutive breaks leave a blank line. |
| Hard clusters | Move across the family emoji from byte 7 to 32, then try the flags, conjunct and combining mark beside a chip. |
| Five marks | Inspect all five together. Toggle one at a caret, then type. |
| Stored links | Hover over both labels to inspect the stored destinations. Use Link to see which one can open. Type at a link’s trailing edge to leave it. |
| Headings and quote | Compare all six levels. Press Enter at a heading’s end, then move across the divider to the quote. |
| Code block | Inspect tabs, blank lines and the empty last line. Use Mod+Enter to leave code. |
| Nested lists | Check the second number after the nested bullets and tasks. Outdent a task, then indent it again. |
| Empty document | Try typing. There is no position in a zero-block document. Load Plain text to resume editing. |

Under **Refused loads**, try malformed JSON, a newer or older version, a duplicate ID, a paragraph with children, excessive block or JSON nesting, a heading without a level, bold in code, zero indent, a false task check or a link without an href. Each shows its status and zero-based byte offset. For example, both version errors point to byte 45. Omit zero indent and an unchecked task’s check attribute. See the [format rules](format.md).

## Keep it current

Bring the page up to date after every work item, in the same change or the one after. When the bridge gains a call, add its control to the local engineering page. Keep the public page focused on editing and check its feature descriptions against [bridge/exports.blood](../bridge/exports.blood). Status names and numbers are generated from [bridge/status.blood](../bridge/status.blood) by the build and are never typed by hand. Look at the page in a browser, in both light and dark at 1,280 px and 360 px, before calling a change done.

## Publishing

[The workflow](../.github/workflows/playground.yml) builds the page on every push to `main` in the same pinned image and toolchain as the [Linux proof](../proof/linux/Dockerfile), runs `check.mjs`, and deploys `dist/playground/` with GitHub Pages. The page is served under `/bloody-rich-text/`, so every address in it is relative.

## Limits of the page

- The page uses the [proof ABI 7](bridge.md#editing-sessions) state calls. It renders the committed document from a full save. Selection and history are session state and stay out of the JSON. The browser owns provisional text only while an input method is composing.
- Only the draft survives a reload. The server lives in page memory. No save sends a request. The browser can warn before closing with unsaved edits or only a draft. Leaving interrupts a pending save. Closing the tab ends its storage session.
- Stored link labels are inert in the document. Only the dialog can offer a checked destination. The page derives [numbering](editing.md#numbering-with-listcounter) from the saved blocks.
- Drag and drop and [extension registration](extensions.md) are unavailable. The policy controls only built-in features, so the page cannot show losses from disabling an extension. Unsupported input types are cancelled and named in the status line.
- What one input event tells the next holds for the rest of its task. In Chrome a key’s own `paste`, `cut` and `beforeinput` arrive in that task, measured with keys sent through DevTools. A host that delivers them in a later task would apply a handled key twice. Headless Chrome cannot show that.
- The view and JSON preview show only the beginning of a large document. Block and chip labels share the view limit. A clipped chip still occupies one U+FFFC and shows its kind if no label fits. The position line flags an endpoint outside the preview. Typing still uses the real selection. Visual movement needs a rendered position. Copy JSON always copies the full document.
- After a WebAssembly trap the page replaces the instance and restores the last saved bytes and the last policy it read (ADR-022). The selection and undo history are lost. Click in the document to start again.
