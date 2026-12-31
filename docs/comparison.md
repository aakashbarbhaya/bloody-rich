# Comparison with other web editors

Bloody Rich Text is still a document engine. It has no editing view or toolbar yet. The size and speed figures will change as those arrive. The [feature table](#features) tracks which parts of the editor are ready.

Measured 2027-01-01 with Node v26.13.0 on darwin arm64. The machine was an Apple silicon Mac. The playground was built with Blood 0.0.26.

## Size

The benchmark uses small browser setups for paragraphs, bold and italic text, lists and undo history. The columns show the code before and after compression.

### Download size of production builds

esbuild 0.28.2, minified browser modules, production conditions and NODE_ENV, gzip -9 and Node’s default Brotli quality. 1 KB = 1,000 bytes.

| Editor | Packages and versions or contents | Minified or compiled | gzip | Brotli |
| --- | --- | ---: | ---: | ---: |
| Quill | quill 2.0.3 | 205.0 KB | 59.8 KB | 51.8 KB |
| ProseMirror | commands 1.7.3, history 1.5.3, inputrules 1.7.0, keymap 1.2.3, model 1.26.0, schema-basic 1.2.5, schema-list 1.6.1, state 1.4.4, transform 1.14.0, view 1.46.0 | 224.5 KB | 70.2 KB | 61.6 KB |
| Lexical | lexical 0.54.0, @lexical/rich-text 0.54.0, @lexical/history 0.54.0, @lexical/list 0.54.0, @lexical/link 0.54.0 | 279.0 KB | 90.4 KB | 77.4 KB |
| TipTap | @tiptap/core 3.35.4, @tiptap/starter-kit 3.35.4 | 399.1 KB | 126.7 KB | 108.6 KB |
| Slate | slate 0.148.6, slate-history 0.148.5, slate-react 0.148.2, react 19.3.1, react-dom 19.3.1 | 494.7 KB | 145.6 KB | 121.4 KB |
| Slate-core | slate 0.148.6, slate-history 0.148.5 | 147.3 KB | 39.1 KB | 30.7 KB |
| Bloody Rich Text (Wasm) | Model, JSON codec, Unicode segmentation and proof bridge | 306.9 KB | 94.0 KB | 73.6 KB |
| Bloody Rich Text (JS) | bridge.mjs and status.mjs | 3.0 KB | 1.4 KB | 1.2 KB |

A page using Bloody Rich Text needs both rows. Its release build leaves out the command and undo engine, and it has no view or controls yet.

The other browser entries include editing and history. Quill uses Snow, Lexical runs without React, and TipTap includes ProseMirror. Slate supplies the editing primitives and leaves formatting and list behavior to the app. Slate-core is an alternative without the view. CSS, fonts and app controls are excluded.

## Speed

A fixed seed generates the documents from a word list. The report approximates 50 pages. The multilingual case mixes scripts in the surrounding text and the sentence we format. All four typing tests use the same 60 English characters.

Engine packages include prosemirror-model 1.26.0, prosemirror-state 1.4.4, prosemirror-transform 1.14.0, prosemirror-history 1.5.3, prosemirror-schema-basic 1.2.5, prosemirror-schema-list 1.6.1, lexical 0.54.0, @lexical/headless 0.54.0, @lexical/history 0.54.0, @lexical/list 0.54.0, @lexical/link 0.54.0, @lexical/rich-text 0.54.0, slate 0.148.6, slate-history 0.148.5.

Medians of 31 samples after 12 warm-ups per document and engine. A microsecond (µs) is one thousandth of a millisecond. Small differences (about 20% or less) can be noise.

Quill needs a page. TipTap uses ProseMirror. The three JavaScript engines track selections and history. Bloody Rich Text changes the model through its Wasm bridge without either.

The engines load their own JSON and save it again. Bloody Rich Text takes UTF-8 bytes and validates them, ProseMirror checks its schema, Lexical parses and sets state, and Slate normalizes the parsed document.

Word counts use spaces, including in mixed scripts. Each text block, heading or list item counts once. Six backward deletions remove “garden”. ProseMirror and headless Lexical use explicit one-letter ranges. Slate uses its character command. Paste inserts eight plain paragraphs from memory. Undo measures the reversal alone. Middle positions are prepared before timing. Checks of the saved content run outside the timer.

### note (150 words, 3 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 12.2 µs | 53.6 µs | 7.96 µs | 42.5 µs |
| Save JSON | 10.3 µs | 5.25 µs | 2.12 µs | 1.54 µs |
| Type 60 characters, per key | 2.57 µs | 3.17 µs | 1.47 µs | 21.0 µs |
| Delete a word backwards | not behind the bridge yet | 94.1 µs | 14.8 µs | 488.5 µs |
| Bold a sentence and clear | 6.83 µs | 44.2 µs | 11.0 µs | 247.8 µs |
| Split and rejoin | not behind the bridge yet | 68.6 µs | 9.04 µs | 225.8 µs |
| Paste 500 words | not behind the bridge yet | 73.4 µs | 14.5 µs | 258.0 µs |
| Select all and delete | not behind the bridge yet | 59.1 µs | 5.17 µs | 278.9 µs |
| Undo deletion | not behind the bridge yet | 7.37 µs | 2.25 µs | 103.7 µs |
| Undo 200 typed characters | not behind the bridge yet | 7.92 µs | 3.67 µs | 1.18 ms |

This short note uses paragraphs, bold and italic in all four engines. Our bridge does less work because it skips selection and history.

### article (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 44.3 µs | 471.6 µs | 78.2 µs | 344.0 µs |
| Save JSON | 23.0 µs | 69.0 µs | 37.6 µs | 8.96 µs |
| Type 60 characters, per key | 1.01 µs | 16.1 µs | 1.49 µs | 20.9 µs |
| Delete a word backwards | not behind the bridge yet | 154.9 µs | 14.5 µs | 477.5 µs |
| Bold a sentence and clear | 3.25 µs | 72.8 µs | 14.2 µs | 251.0 µs |
| Split and rejoin | not behind the bridge yet | 104.5 µs | 13.1 µs | 228.6 µs |
| Paste 500 words | not behind the bridge yet | 95.5 µs | 20.1 µs | 249.3 µs |
| Select all and delete | not behind the bridge yet | 444.9 µs | 6.33 µs | 766.4 µs |
| Undo deletion | not behind the bridge yet | 19.5 µs | 3.04 µs | 655.0 µs |
| Undo 200 typed characters | not behind the bridge yet | 29.8 µs | 4.67 µs | 1.16 ms |

Bloody Rich Text keeps bold and italic, shows headings and list items as paragraphs and keeps only the text of links. Its bridge skips selection and history.

### report (25,000 words, 400 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 504.6 µs | 5.41 ms | 905.7 µs | 4.16 ms |
| Save JSON | 249.5 µs | 871.7 µs | 426.7 µs | 108.3 µs |
| Type 60 characters, per key | 0.93 µs | 41.6 µs | 2.41 µs | 29.0 µs |
| Delete a word backwards | not behind the bridge yet | 340.3 µs | 27.3 µs | 539.0 µs |
| Bold a sentence and clear | 3.92 µs | 160.2 µs | 40.1 µs | 295.9 µs |
| Split and rejoin | not behind the bridge yet | 212.0 µs | 46.2 µs | 274.5 µs |
| Paste 500 words | not behind the bridge yet | 147.5 µs | 50.8 µs | 290.1 µs |
| Select all and delete | not behind the bridge yet | 4.60 ms | 12.3 µs | 6.63 ms |
| Undo deletion | not behind the bridge yet | 50.6 µs | 11.3 µs | 7.45 ms |
| Undo 200 typed characters | not behind the bridge yet | 90.7 µs | 9.87 µs | 1.20 ms |

Bloody Rich Text keeps bold and italic, shows headings and list items as paragraphs and keeps only the text of links. Its bridge skips selection and history.

### multilingual (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 58.9 µs | 497.4 µs | 86.6 µs | 355.7 µs |
| Save JSON | 27.7 µs | 89.9 µs | 56.4 µs | 30.9 µs |
| Type 60 characters, per key | 0.88 µs | 13.2 µs | 1.20 µs | 21.0 µs |
| Delete a word backwards | not behind the bridge yet | 141.3 µs | 11.0 µs | 469.5 µs |
| Bold a sentence and clear | 2.92 µs | 70.9 µs | 9.75 µs | 246.6 µs |
| Split and rejoin | not behind the bridge yet | 97.5 µs | 9.04 µs | 223.6 µs |
| Paste 500 words | not behind the bridge yet | 90.0 µs | 11.6 µs | 247.1 µs |
| Select all and delete | not behind the bridge yet | 395.2 µs | 4.21 µs | 720.7 µs |
| Undo deletion | not behind the bridge yet | 18.7 µs | 2.50 µs | 624.4 µs |
| Undo 200 typed characters | not behind the bridge yet | 31.2 µs | 3.58 µs | 1.17 ms |

Bloody Rich Text keeps bold and italic, shows headings and list items as paragraphs and keeps only the text of links. Its bridge skips selection and history. Latin, Devanagari, Arabic, Chinese, Thai and emoji share these paragraphs.

### Stress test — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| 10,000 × 100 characters · Load JSON | 6.61 ms | 47.54 ms | 5.11 ms | 31.40 ms |
| 10,000 × 100 characters · Save JSON | 2.43 ms | 8.15 ms | 1.22 ms | 708.3 µs |
| 10,000 × 100 characters · Insert one character | 15.1 µs | 965.1 µs | 43.9 µs | 248.0 µs |
| 1 × 100,000 characters · Insert one character | 5.42 µs | 88.2 µs | 5.42 µs | 24.8 µs |
| 1 × 100,000 characters · Bold 1,000 characters and clear | 14.2 µs | 31.6 µs | 10.4 µs | 179.7 µs |

These extremes use identical short paragraphs or one very long paragraph. They show what happens at unusual sizes. Our bridge still skips selection and history.

CMP-02 in Phase 4 will measure whole-editor keystroke latency in a browser.

Two runs produced identical sizes. Two typing medians moved by more than 20% from the first run. ProseMirror was 21% faster on the note and Lexical took 25% longer on the article. The second run also includes building the paste fragment in ProseMirror and Slate, as Lexical already did. Treat small gaps as noise. These times cannot tell you when a letter will appear on screen.

### Bloody Rich Text natively

Release mode on the same Mac, with `blood bench`, not through WebAssembly:

| Operation | Median |
| --- | ---: |
| Type one character into a paragraph of 100,000 characters, as a command with its undo record | 6.2 µs |
| The model edit alone | 3.3 µs |
| The same command in a paragraph of 100,000 inline objects | 3.6 ms |
| Find a block by ID among 10,000 | 0.2 µs |
| Next or previous grapheme cluster in 100,000 characters (one run; 1,000 runs) | 0.01 µs; 7 to 11 µs |
| Convert a UTF-16 offset to a byte offset at the end of 100,000 characters (ASCII; mixed scripts) | 1 µs; 17 to 46 µs |
| Remove all of 10,000 blocks in one transaction; undo it | 4.9 ms; 6.7 ms |
| Insert one block in the middle of 10,000 | 0.19 ms |
| Load and validate a document just under 16 MiB | 80 ms |

The native measurements include commands that the web bridge cannot yet call. They come from a separate benchmark.

## Features

Checked 2027-01-01 against [Phases 1–4](../requirements.md). Our column follows the checkboxes, so **no** means the whole requirement is still open. **In progress** follows the [tracker](../IMPLEMENTATION_PROGRESS.md). For example, we can insert text and apply bold today. Basic editing and the complete set of marks are still open. Safe load validation also stays open until selection and the views are covered.

For peers, **yes** means the named capability is documented, **partly** means only part of the requirement was confirmed, and **plugin** points to an official add-on for the capability. **Not checked** means there was too little evidence to rate it. A plugin or a documented example does not establish every edge case in our requirements. The numbers identify the matching requirements. Build, bridge, test-only and publishing tasks are omitted.

| Capability | Bloody Rich Text | Quill | ProseMirror | TipTap | Lexical | Slate |
| --- | --- | --- | --- | --- | --- | --- |
| P1-01 Headless document engine | yes | no[^q] | yes[^pm] | partly[^t] | plugin[^lh] | yes[^s] |
| P1-02 Versioned document schema | yes | partly[^q] | partly[^pm] | partly[^t] | partly[^lj] | partly[^sn] |
| P1-04 Safe load validation | no | not checked | partly[^pm] | partly[^t] | not checked | partly[^sn] |
| P1-05 Document size and structure limits | yes | not checked | not checked | not checked | not checked | not checked |
| P1-06 Preserve unknown content | yes | not checked | not checked | not checked | not checked | not checked |
| P1-07 Version and migration handling | yes | not checked | not checked | not checked | not checked | not checked |
| P1-08 Register custom content and commands | yes | partly[^q] | partly[^pm] | partly[^t] | partly[^l] | partly[^s] |
| P2-01 UTF-8 offsets and whole-character movement and deletion | yes | not checked | not checked | not checked | not checked | not checked |
| P2-02 Transactions, commands and state queries | yes | partly[^q] | partly[^pm] | partly[^tc] | partly[^l] | partly[^s] |
| P2-03 Selection and navigation | in progress | partly[^q] | partly[^pm] | partly[^tc] | partly[^l] | partly[^s] |
| P2-04 Basic text editing | in progress | partly[^q] | partly[^pc] | partly[^tc] | plugin[^lp] | partly[^s] |
| P2-05 Keep provisional input separate from saved edits | in progress | not checked | not checked | not checked | not checked | not checked |
| P2-06 Core inline marks | no | partly[^qf] | partly[^pc] | plugin[^tp] | partly[^lp] | partly[^sn] |
| P2-07 Links | no | partly[^qf] | plugin[^pc] | plugin[^tp] | plugin[^lp] | partly[^sn] |
| P2-08 Paragraphs, headings, quotes, code blocks and dividers | no | partly[^qf] | plugin[^pc] | plugin[^tp] | partly[^lp] | partly[^sn] |
| P2-09 Lists and tasks | no | partly[^qf] | partly[^pc] | plugin[^tp] | plugin[^lp] | not checked |
| P2-10 Undo and redo | in progress | yes[^qh] | plugin[^pc] | plugin[^tp] | plugin[^lh] | plugin[^sh] |
| P2-11 Independent editors, controlled updates and disposal | no | partly[^q] | partly[^pv] | partly[^t] | partly[^l] | partly[^sv] |
| P2-12 Independent controls for UI, permissions and stored data | no | partly[^qf] | not checked | partly[^tu] | partly[^lv] | not checked |
| P3-01 Lossless storage and reload | no | partly[^q] | partly[^pm] | partly[^t] | partly[^lj] | partly[^sn] |
| P3-02 Committed change events | no | partly[^q] | partly[^pv] | partly[^t] | partly[^l] | partly[^sv] |
| P3-03 Save lifecycle states | no | not checked | not checked | not checked | not checked | not checked |
| P3-04 Protect edits on save failure or suspension | no | not checked | not checked | not checked | not checked | not checked |
| P3-05 Local draft recovery | no | not checked | not checked | not checked | not checked | partly[^sn] |
| P3-06 Conflict detection and safe retries | no | not checked | not checked | not checked | not checked | not checked |
| P3-07 Read-only enforcement | no | partly[^qu] | partly[^pv] | partly[^tu] | partly[^lv] | partly[^sv] |
| P3-08 Sanitize imported and exported content | no | not checked | not checked | not checked | not checked | not checked |
| P3-09 HTML and plain text | no | partly[^qc] | partly[^pm] | partly[^t] | plugin[^lj] | partly[^sn] |
| P3-10 Clipboard | no | partly[^qc] | partly[^pv] | partly[^t] | plugin[^lj] | partly[^sv] |
| P4-02 Headless JavaScript and TypeScript host controls | no | not checked | partly[^pm] | partly[^tc] | plugin[^lh] | partly[^s] |
| P4-03 Editable views on desktop, web and mobile | no | partly[^qu] | partly[^pv] | partly[^tu] | partly[^lv] | partly[^sv] |
| P4-04 IME and mobile input | no | partly[^qu] | partly[^pv] | not checked | partly[^lv] | partly[^sv] |
| P4-05 Bidirectional text | no | partly[^qf] | not checked | partly[^tu] | partly[^lv] | not checked |
| P4-06 Default controls, themes and shortcuts | no | partly[^qu] | partly[^pc] | partly[^tu] | partly[^lv] | partly[^sv] |
| P4-07 Accessibility | no | not checked | not checked | not checked | partly[^lv] | not checked |
| P4-08 Offline operation and privacy by default | no | not checked | not checked | not checked | not checked | not checked |
| P4-10 Same editing behavior across platforms | no | not checked | not checked | not checked | not checked | not checked |
| P4-11 Input and opening time on reference devices | no | not checked | not checked | not checked | not checked | not checked |
| P4-12 Save and reopen across desktop, web and mobile | no | not checked | not checked | not checked | not checked | not checked |
| P4-13 Preserve formatting, IDs and custom content across devices | no | not checked | not checked | not checked | not checked | not checked |
| P4-14 Backward compatibility | no | not checked | not checked | not checked | not checked | not checked |

The other editors already offer ways to edit on the web and undo changes. Our engine can read and change documents, but a person cannot yet use it as a complete editor.

The sources below describe web capabilities. For instance, a read-only view can stop typing without blocking programmatic edits. Composition events show that an editor can detect input in progress. They do not establish how it saves that input. Slate’s custom formats and draft example require application code. Device parity and host storage guarantees need separate evidence.

[^q]: Quill’s [API](https://quilljs.com/docs/api), [Delta format](https://quilljs.com/docs/delta) and [customization](https://quilljs.com/docs/customization). Quill requires a DOM container. A Delta describes content and changes.
[^qf]: Quill [formats](https://quilljs.com/docs/formats) and [toolbar](https://quilljs.com/docs/modules/toolbar) cover direction, styles and checklist controls. Hiding a control is separate from allowing a format.
[^qh]: Quill’s [history module](https://quilljs.com/docs/modules/history) groups nearby changes and provides undo, redo and clear.
[^qc]: Quill’s [clipboard matchers](https://quilljs.com/docs/modules/clipboard) and [API](https://quilljs.com/docs/api) for text and HTML.
[^qu]: Quill [configuration](https://quilljs.com/docs/configuration), [keyboard](https://quilljs.com/docs/modules/keyboard) and the composition events in `quill`.
[^pm]: ProseMirror’s [document](https://raw.githubusercontent.com/ProseMirror/website/master/markdown/guide/doc.md), [schema](https://raw.githubusercontent.com/ProseMirror/website/master/markdown/guide/schema.md) and [state](https://raw.githubusercontent.com/ProseMirror/website/master/markdown/guide/state.md) guides, plus the public API documentation in `prosemirror-model` and `prosemirror-state` for schema checks, JSON, DOM parsing, transactions and selection.
[^pc]: `prosemirror-commands` documents splitting, joining, selecting all and base key bindings. `prosemirror-schema-basic` defines marks, links and blocks. `prosemirror-schema-list` adds list commands and `prosemirror-history` adds undo and redo.
[^pv]: ProseMirror’s [view guide](https://raw.githubusercontent.com/ProseMirror/website/master/markdown/guide/view.md) and `prosemirror-view` API documentation for editing, composition, clipboard handling, transaction dispatch and disposal.
[^t]: TipTap’s [ProseMirror integration](https://tiptap.dev/docs/editor/core-concepts/prosemirror), [schema](https://tiptap.dev/docs/editor/core-concepts/schema), [events](https://tiptap.dev/docs/editor/api/events), [persistence](https://tiptap.dev/docs/editor/core-concepts/persistence) and `@tiptap/core` methods for JSON, text, HTML and disposal.
[^tc]: TipTap [commands](https://tiptap.dev/docs/editor/api/commands), [select all](https://tiptap.dev/docs/editor/api/commands/selection/select-all), [node selection](https://tiptap.dev/docs/editor/api/commands/selection/set-node-selection) and `@tiptap/core` state queries.
[^tp]: TipTap [StarterKit](https://tiptap.dev/docs/editor/extensions/functionality/starterkit), [links](https://tiptap.dev/docs/editor/extensions/marks/link), [task lists](https://tiptap.dev/docs/editor/extensions/nodes/task-list) and [undo and redo](https://tiptap.dev/docs/editor/extensions/functionality/undo-redo). Tasks need separate extensions.
[^tu]: TipTap [editor](https://tiptap.dev/docs/editor/api/editor), [styling](https://tiptap.dev/docs/editor/getting-started/style-editor), [shortcuts](https://tiptap.dev/docs/editor/core-concepts/keyboard-shortcuts) and `@tiptap/core` options for editability and text direction.
[^l]: Lexical [nodes](https://lexical.dev/docs/concepts/nodes), [commands](https://lexical.dev/docs/concepts/commands), [selections](https://lexical.dev/docs/concepts/selection), [editor state](https://lexical.dev/docs/concepts/editor-state) and [update listeners](https://lexical.dev/docs/concepts/listeners).
[^lh]: Lexical’s [headless package](https://lexical.dev/docs/packages/lexical-headless) and [history package](https://lexical.dev/docs/packages/lexical-history).
[^lj]: Lexical [serialization](https://lexical.dev/docs/serialization/) covers node JSON, `@lexical/html` and `@lexical/clipboard`.
[^lp]: Lexical [rich text](https://lexical.dev/docs/packages/lexical-rich-text), [links](https://lexical.dev/docs/api/modules/lexical_link) and [lists](https://lexical.dev/docs/api/modules/lexical_list), including the check-list command in `@lexical/list`.
[^lv]: Lexical [web editor](https://lexical.dev/docs/intro), [read-only mode](https://lexical.dev/docs/concepts/read-only), [keyboard accessibility](https://lexical.dev/docs/concepts/keyboard-accessibility) and the `lexical` APIs for direction and composition.
[^s]: Slate [editor](https://docs.slatejs.org/api/nodes/editor), [transforms](https://docs.slatejs.org/api/transforms), [locations](https://docs.slatejs.org/concepts/03-locations), [commands](https://docs.slatejs.org/concepts/06-commands) and [plugins](https://docs.slatejs.org/concepts/08-plugins).
[^sn]: Slate [nodes](https://docs.slatejs.org/concepts/02-nodes), [normalization](https://docs.slatejs.org/concepts/11-normalizing), [custom formatting](https://docs.slatejs.org/walkthroughs/04-applying-custom-formatting), [serialization](https://docs.slatejs.org/concepts/10-serializing) and [host storage example](https://docs.slatejs.org/walkthroughs/06-saving-to-a-database).
[^sh]: [Slate history](https://docs.slatejs.org/libraries/slate-history/history-editor) documents undo, redo and grouping operations into batches.
[^sv]: Slate React’s [provider](https://docs.slatejs.org/libraries/slate-react/slate), [editable view](https://docs.slatejs.org/libraries/slate-react/editable), [ReactEditor](https://docs.slatejs.org/libraries/slate-react/react-editor) and [custom key handlers](https://docs.slatejs.org/walkthroughs/05-executing-commands).

## How to repeat the measurements

Use Node 26 and npm. Build the playground once with `playground/build.sh` from the repository root. Rebuild it whenever the core or bridge changes.

```sh
compare/run.sh size
compare/run.sh model
compare/run.sh all
```

Each command prints Markdown. The last runs both measurements. Packages install with scripts disabled beside `size.json` and `model.json` in `${BLOODYRICHTEXT_COMPARE_HOME:-${TMPDIR:-/tmp}/bloodyrichtext-compare}`. Choose a dedicated folder outside the checkout. The [harness](../compare/README.md) stays out of the editor and playground and gates nothing. The lead refreshes the numbers after each chunk of work.
