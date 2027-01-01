# Playground

A static page that shows what the core can do today, in a browser, at <https://aakashbarbhaya.github.io/bloody-rich-text/>. It loads the core as WebAssembly through the [proof ABI](bridge.md) and adds nothing of its own: the document shown and the JSON beside it both come from the bytes the core saves. It has no dependencies, makes no requests to other sites and stores nothing.

## Run it

Use Blood 0.0.26, from the workspace root.

```sh
playground/build.sh                 # builds dist/playground/
node playground/check.mjs           # tests the modules against the built WebAssembly
node playground/browser-check.mjs   # drives headless Chrome: interaction, styles, security policy
node playground/serve.mjs           # serves the build on a loopback port and prints the address
```

`browser-check.mjs` needs Chrome and takes 10 to 20 seconds. Set `CHROME_BIN` if Chrome is not in its usual place. Its time ceilings suit a developer machine, so it is a local check.

## Type in the document

Load a sample or paste document JSON into **Load document** and choose **Load**. A successful load replaces the editing session and its undo history. A refusal highlights the offending character in the source and leaves the current document and history intact. **Copy JSON** copies the complete canonical bytes, including attributes the page does not understand. Reloading the page discards your work.

Click to place the caret. Drag, double-click, triple-click or Shift+click to select. The position line shows the core’s anchor and head in that order, with block IDs and UTF-8 byte offsets. A divider or unknown block has two positions, **Before** and **After**. A selected box is outlined. Typing beside one creates a paragraph. Selecting the whole box and typing replaces it.

The five formatting buttons show what the next character will take at a caret. A dashed button means part of a selection has that mark. Code blocks refuse formatting. The status line shows the last operation and the [bridge result](bridge.md#status-numbers), including ordinary refusals such as Backspace at the start of the document.

### Keyboard

Mod means Command on macOS and Control elsewhere. Hold Shift with a movement key to extend the selection.

| Key or action | Result |
| --- | --- |
| Type or paste | Replace the selection with plain text. Each line ending becomes a hard break, or LF in code. |
| Input method | The browser displays candidates. Cancel to keep the saved bytes unchanged or commit to make one undo step. |
| Enter | Split the block. At the end of a heading start a paragraph. In code insert LF. In an empty quote or top-level list item return to a paragraph. An empty nested item moves up one level. |
| Shift+Enter | Insert a hard break or LF in code. |
| Mod+Enter | Add a paragraph after the selection, including after a code block. |
| Backspace, Delete | Delete a range or one cluster. At a block boundary the core can join text, demote a block or select an atomic block for a second press. See [the rules by type](editing.md#enter-and-backspace-by-block-type). |
| Word or line deletion | With a caret, extend by one word or to the logical line boundary, then delete. A hard break or LF in code delimits a logical line. With a range, delete just that range. |
| Cut | Copy plain text, including chip labels and line breaks, and delete the selection. |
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

### Samples to try

| Document | Try this |
| --- | --- |
| Bold and italic | Select the whole postcard. Toggle a mixed mark, then undo. |
| Plain text | Type a word in the blank paragraph and undo it in one step. |
| Languages and RTL | Move left through Arabic and watch the byte offset increase. |
| Extension attributes | Edit the caption and inspect the preserved gallery data. |
| Poll and reply | Type in the reply. Move back across the poll, select the box and delete it. Undo restores its children. |
| Mention and link | Move across @Zoë from byte 5 to 8. Apply bold across it and check the chip’s own marks stay intact. |
| Line breaks | Select the return mark after Café du Pont at bytes 13–16. Two consecutive breaks leave a blank line. |
| Hard clusters | Move across the family emoji from byte 7 to 32, then try the flags, conjunct and combining mark beside a chip. |
| Five marks | Inspect all five together. Toggle one at a caret, then type. |
| Stored links | Hover over both labels to inspect the stored destinations. Neither opens. Type at a link’s trailing edge to leave it. |
| Headings and quote | Compare all six levels. Press Enter at a heading’s end, then move across the divider to the quote. |
| Code block | Inspect tabs, blank lines and the empty last line. Use Mod+Enter to leave code. |
| Nested lists | Check the second number after the nested bullets and tasks. Outdent a task, then indent it again. |
| Empty document | Try typing. There is no position in a zero-block document. Load Plain text to resume editing. |

Under **Refused loads**, try malformed JSON, a newer or older version, a duplicate ID, a paragraph with children, excessive block or JSON nesting, a heading without a level, bold in code, zero indent, a false task check or a link without an href. Each shows its status and zero-based byte offset. For example, both version errors point to byte 41. Omit zero indent and an unchecked task’s check attribute. See the [format rules](format.md).

## Keep it current

Bring the page up to date after every work item, in the same change or the one after. When the bridge gains a call, the page gains the control for it, and the notice at the top that lists what a visitor can and cannot do yet is checked against [bridge/exports.blood](../bridge/exports.blood). Status names and numbers are generated from [bridge/status.blood](../bridge/status.blood) by the build and are never typed by hand. Look at the page in a browser, in light and dark and at a narrow width, before calling a change done.

## Publishing

[The workflow](../.github/workflows/playground.yml) builds the page on every push to `main` in the same pinned image and toolchain as the [Linux proof](../proof/linux/Dockerfile), runs `check.mjs`, and deploys `dist/playground/` with GitHub Pages. The page is served under `/bloody-rich-text/`, so every address in it is relative.

## Limits of the page

- The page uses the [proof ABI 3](bridge.md#editing-sessions) state calls. It renders the committed document from a full save. Selection and history are session state and stay out of the JSON. The browser owns provisional text only while an input method is composing.
- The block menu, list buttons, link dialog and clickable task boxes are planned for PG-03. Stored links can contain unsafe destinations. The bridge does not expose the checked link read needed to open one. The page derives [numbering](editing.md#numbering-with-listcounter) and plain text for cut from the saved blocks.
- Paste takes only plain text. Drag and drop, rich paste and [extension registration](extensions.md) are unavailable. Unsupported input types are cancelled and named in the status line.
- The view and JSON preview show only the beginning of a large document. Block and chip labels share the view limit. A clipped chip still occupies one U+FFFC and shows its kind if no label fits. The position line flags an endpoint outside the preview. Typing still uses the real selection. Visual movement needs a rendered position. Copy JSON always copies the full document.
- After a WebAssembly trap the page replaces the instance and restores the last saved bytes (ADR-022). The selection and undo history are lost. Click in the document to start again.
