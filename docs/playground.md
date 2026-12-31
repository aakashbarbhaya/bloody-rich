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

Try **Read-only poll**. The box shows the kind, the label if the block has one, its text and its children. Only top-level paragraphs accept a caret or selection. Insert text into the paragraph below the poll and check that the saved poll is intact. **Paragraph with children** and **Blocks too deep** show the two block refusals.

Try **Mention and link**. The chip shows `@Zoë`, or the node kind when the writer supplies no label. The paragraph contains one U+FFFC per chip, so crossing the mention moves from byte 5 to byte 8. Insert text on either side or select across it and apply bold. The node stays intact. The link and underline have no styling or controls. Inspect the saved JSON to see their names and attributes on each text fragment.

Try **Line breaks**. The return mark starts a new line within the address. Two in a row leave a blank line. Select the first mark to see bytes 13–16 and look for `{"kind":"break"}` in the saved JSON. Even a break with a label takes one UTF-16 unit, like a chip. Raw line terminators in paragraph text display as spaces.

Try **Hard clusters**. Select the family emoji to see bytes 7–32, then move the caret across the flags, combining marks and Devanagari conjunct. The core converts both ends of a selection from UTF-16 to UTF-8. The chip occupies one UTF-16 unit, even beside a combining mark.

Under **Refused loads**, try **Newer version** (2) and **Older version** (0). The strict reader reports `DECODE_NEWER_VERSION` or `DECODE_OLDER_VERSION` at byte 41 and leaves the current document in place. The proof bridge has no [registry](extensions.md) call yet, so the page cannot register extensions or validate a document against them.

## Keep it current

Bring the page up to date after every work item, in the same change or the one after. When the bridge gains a call, the page gains the control for it, and the notice at the top that lists what a visitor can and cannot do yet is checked against [bridge/exports.blood](../bridge/exports.blood). Status names and numbers are generated from [bridge/status.blood](../bridge/status.blood) by the build and are never typed by hand. Look at the page in a browser, in light and dark and at a narrow width, before calling a change done.

## Publishing

[The workflow](../.github/workflows/playground.yml) builds the page on every push to `main` in the same pinned image and toolchain as the [Linux proof](../proof/linux/Dockerfile), runs `check.mjs`, and deploys `dist/playground/` with GitHub Pages. The page is served under `/bloody-rich-text/`, so every address in it is relative.

## Limits of the page

- The browser moves the caret. Edits use the proof bridge’s byte-range calls. Transactions, commands, queries and the registry have no bridge calls yet (AR1-08). PG-02 will expose editor state and commands. The core already moves and extends a selection by character, word, logical line or block, types across paragraphs, splits with Enter, joins with Backspace and supports composition and undo. The page cannot call those operations yet.
- A document too large to show in full is cut in the view and in the JSON preview, with a notice. Block and chip labels share the view limit. A clipped chip still occupies one U+FFFC and shows its kind if no label fits. Copy still copies the complete saved document.
- The insert field is a single line; line breaks in pasted text are dropped.
- After a WebAssembly trap the page replaces the instance and restores the last saved document (ADR-022).
