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
| Bloody Rich Text (Wasm) | Model, JSON codec, Unicode segmentation and proof bridge | 306.9 KB | 93.9 KB | 73.5 KB |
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
| Load JSON | 10.4 µs | 49.4 µs | 8.67 µs | 43.0 µs |
| Save JSON | 5.87 µs | 5.04 µs | 1.83 µs | 1.62 µs |
| Type 60 characters, per key | 1.09 µs | 3.18 µs | 1.62 µs | 20.4 µs |
| Delete a word backwards | not behind the bridge yet | 85.6 µs | 17.4 µs | 472.0 µs |
| Bold a sentence and clear | 3.46 µs | 45.2 µs | 11.0 µs | 244.1 µs |
| Split and rejoin | not behind the bridge yet | 69.8 µs | 9.46 µs | 223.6 µs |
| Paste 500 words | not behind the bridge yet | 76.8 µs | 16.7 µs | 256.3 µs |
| Select all and delete | not behind the bridge yet | 55.8 µs | 5.29 µs | 275.8 µs |
| Undo deletion | not behind the bridge yet | 7.25 µs | 2.42 µs | 101.7 µs |
| Undo 200 typed characters | not behind the bridge yet | 7.50 µs | 4.08 µs | 1.18 ms |

This short note uses paragraphs, bold and italic in all four engines. Our bridge does less work because it skips selection and history.

### article (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 45.3 µs | 470.0 µs | 79.8 µs | 325.4 µs |
| Save JSON | 25.3 µs | 70.0 µs | 37.3 µs | 9.04 µs |
| Type 60 characters, per key | 1.02 µs | 13.5 µs | 1.64 µs | 19.9 µs |
| Delete a word backwards | not behind the bridge yet | 161.9 µs | 15.3 µs | 434.1 µs |
| Bold a sentence and clear | 3.33 µs | 72.2 µs | 14.0 µs | 239.7 µs |
| Split and rejoin | not behind the bridge yet | 105.0 µs | 13.4 µs | 211.9 µs |
| Paste 500 words | not behind the bridge yet | 96.2 µs | 19.4 µs | 241.7 µs |
| Select all and delete | not behind the bridge yet | 436.3 µs | 6.42 µs | 696.9 µs |
| Undo deletion | not behind the bridge yet | 19.0 µs | 3.13 µs | 649.1 µs |
| Undo 200 typed characters | not behind the bridge yet | 29.7 µs | 5.21 µs | 1.16 ms |

Bloody Rich Text keeps bold and italic, shows headings and list items as paragraphs and keeps only the text of links. Its bridge skips selection and history.

### report (25,000 words, 400 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 499.0 µs | 5.43 ms | 898.2 µs | 4.11 ms |
| Save JSON | 248.3 µs | 861.9 µs | 422.8 µs | 108.2 µs |
| Type 60 characters, per key | 0.92 µs | 41.6 µs | 2.36 µs | 28.5 µs |
| Delete a word backwards | not behind the bridge yet | 341.7 µs | 27.0 µs | 540.2 µs |
| Bold a sentence and clear | 3.75 µs | 155.6 µs | 37.6 µs | 284.5 µs |
| Split and rejoin | not behind the bridge yet | 211.5 µs | 46.7 µs | 276.0 µs |
| Paste 500 words | not behind the bridge yet | 152.8 µs | 51.8 µs | 291.8 µs |
| Select all and delete | not behind the bridge yet | 4.62 ms | 11.1 µs | 6.79 ms |
| Undo deletion | not behind the bridge yet | 51.3 µs | 11.0 µs | 7.46 ms |
| Undo 200 typed characters | not behind the bridge yet | 89.3 µs | 9.92 µs | 1.19 ms |

Bloody Rich Text keeps bold and italic, shows headings and list items as paragraphs and keeps only the text of links. Its bridge skips selection and history.

### multilingual (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 57.9 µs | 495.3 µs | 87.3 µs | 342.7 µs |
| Save JSON | 29.7 µs | 91.7 µs | 56.2 µs | 30.3 µs |
| Type 60 characters, per key | 0.87 µs | 13.1 µs | 1.21 µs | 20.0 µs |
| Delete a word backwards | not behind the bridge yet | 143.2 µs | 11.6 µs | 448.1 µs |
| Bold a sentence and clear | 2.92 µs | 70.1 µs | 9.54 µs | 238.0 µs |
| Split and rejoin | not behind the bridge yet | 95.7 µs | 9.42 µs | 213.5 µs |
| Paste 500 words | not behind the bridge yet | 87.9 µs | 12.8 µs | 243.1 µs |
| Select all and delete | not behind the bridge yet | 394.3 µs | 4.46 µs | 690.8 µs |
| Undo deletion | not behind the bridge yet | 19.2 µs | 2.50 µs | 598.2 µs |
| Undo 200 typed characters | not behind the bridge yet | 30.9 µs | 3.79 µs | 1.15 ms |

Bloody Rich Text keeps bold and italic, shows headings and list items as paragraphs and keeps only the text of links. Its bridge skips selection and history. Latin, Devanagari, Arabic, Chinese, Thai and emoji share these paragraphs.

### Stress test — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| 10,000 × 100 characters · Load JSON | 6.46 ms | 46.88 ms | 5.22 ms | 30.91 ms |
| 10,000 × 100 characters · Save JSON | 2.42 ms | 8.03 ms | 1.18 ms | 706.9 µs |
| 10,000 × 100 characters · Insert one character | 15.1 µs | 952.7 µs | 41.0 µs | 237.2 µs |
| 1 × 100,000 characters · Insert one character | 5.04 µs | 92.2 µs | 5.42 µs | 23.5 µs |
| 1 × 100,000 characters · Bold 1,000 characters and clear | 13.7 µs | 33.4 µs | 10.6 µs | 176.4 µs |

These extremes use identical short paragraphs or one very long paragraph. They show what happens at unusual sizes. Our bridge still skips selection and history.

CMP-02 in Phase 4 will measure whole-editor keystroke latency in a browser.

### Bloody Rich Text natively

Native release build on macOS arm64, Blood 0.0.26, 2027-01-01. These measurements use the core directly, without WebAssembly, a browser or drawing. Each cell gives the median and p95 in the row’s units. The last two rows also show an archived build of `470192e` on this Mac.

The note, article and report use the same words, paragraph boundaries and editing positions as above. The core represents bold and italic. A typing sample averages 60 key commands. Undoing the 200 characters includes every undo needed to remove the burst, since word boundaries create groups. The page goes in as one transaction. The scale cases below those three documents are synthetic.

| Action | Unit | A | B | C |
| --- | --- | ---: | ---: | ---: |
| **Median / p95** | | Note | Article | Report |
| Type a sentence, per key | µs | 0.83 / 0.83 | 0.96 / 0.96 | 1.17 / 1.18 |
| Delete “garden” with six Backspaces | µs | 6.08 / 6.21 | 7.13 / 7.33 | 8.67 / 8.79 |
| Bold a sentence and clear | µs | 2.46 / 2.50 | 2.92 / 3.00 | 3.54 / 3.63 |
| Enter then Backspace | µs | 2.92 / 2.96 | 3.71 / 3.83 | 10.42 / 10.54 |
| Insert 500 words in eight paragraphs | µs | 6.71 / 6.79 | 7.88 / 8.08 | 11.21 / 11.29 |
| Select all and delete | µs | 2.79 / 2.83 | 22.33 / 22.63 | 333.00 / 334.92 |
| Undo deletion | µs | 1.79 / 1.83 | 17.33 / 17.63 | 284.04 / 298.79 |
| Undo 200 typed characters | µs | 29.21 / 29.50 | 32.17 / 32.58 | 34.13 / 34.50 |
| Move by word through one paragraph | µs | 6.88 / 6.92 | 12.67 / 12.71 | 16.71 / 16.75 |
| Move by cluster into the next block | µs | 0.08 / 0.13 | 0.21 / 0.21 | 0.29 / 0.29 |
| **Paragraphs** | | 2,500 | 5,000 | 10,000 |
| Create state with consecutive IDs | ms | 0.03 / 0.03 | 0.05 / 0.05 | 0.10 / 0.10 |
| Select all and delete | ms | 1.61 / 1.61 | 3.29 / 3.30 | 6.83 / 6.86 |
| Undo | ms | 1.67 / 1.68 | 3.57 / 3.59 | 7.32 / 7.51 |
| Redo | ms | 1.30 / 1.32 | 2.68 / 2.70 | 5.55 / 5.60 |
| Split 1,000 blocks | ms | 1.29 / 1.33 | 1.30 / 1.41 | 1.39 / 1.40 |
| Join 1,000 pairs | ms | 1.03 / 1.05 | 1.03 / 1.03 | 1.09 / 1.10 |
| **Keys in a 20,000-character paragraph** | | 1,000 | 4,000 | 16,000 |
| Undo typing | ms | 0.01 / 0.01 | 0.03 / 0.03 | 0.12 / 0.19 |
| Redo typing | ms | 0.01 / 0.01 | 0.01 / 0.01 | 0.01 / 0.01 |
| Undo backspace | ms | 0.06 / 0.06 | 0.25 / 0.25 | 1.00 / 1.10 |
| Redo backspace | ms | 0.01 / 0.01 | 0.00 / 0.00 | 0.00 / 0.01 |
| Undo delete | ms | 0.06 / 0.06 | 0.25 / 0.26 | 0.97 / 1.00 |
| Redo delete | ms | 0.01 / 0.01 | 0.00 / 0.00 | 0.00 / 0.01 |
| **Family emoji deleted** | | 1,000 | 2,000 | 4,000 |
| Undo backspace | ms | 0.11 / 0.11 | 0.21 / 0.21 | 0.43 / 0.45 |
| Undo delete | ms | 0.10 / 0.10 | 0.21 / 0.21 | 0.43 / 0.43 |
| **Characters** | | 25,000 | 50,000 | 100,000 |
| Next word end, one run | µs | 117.42 / 120.50 | 233.38 / 236.25 | 461.25 / 469.88 |
| Previous word start, one run | µs | 120.67 / 120.79 | 230.63 / 242.04 | 461.96 / 488.88 |
| Next word end, 1,000 runs | µs | 118.21 / 118.42 | 230.67 / 233.33 | 455.96 / 461.58 |
| Previous word start, 1,000 runs | µs | 122.04 / 122.25 | 238.21 / 243.13 | 470.33 / 478.21 |
| Split one paragraph | µs | 4.25 / 4.50 | 9.00 / 9.08 | 15.08 / 15.17 |
| Rejoin it | µs | 2.92 / 3.08 | 7.00 / 7.17 | 6.96 / 7.00 |
| Type one word, whole group | ms | 22.85 / 23.13 | 57.36 / 58.98 | 372.29 / 377.08 |
| Undo that group | ms | 0.19 / 0.32 | 0.68 / 0.79 | 2.47 / 2.60 |
| **Isolated edits** | | 5,000 | 10,000 | 20,000 |
| Record at depth 10,000 | ms | 2.68 / 2.69 | 5.38 / 5.49 | 11.07 / 11.13 |
| **One key in 100,000 characters** | | History on | Limits zero | — |
| Type one character | µs | 5.38 / 5.50 | 5.21 / 5.25 | — |
| **Middle of 10,000 paragraphs** | | Enter | Backspace | — |
| One command | µs | 110.58 / 111.33 | 72.88 / 73.46 | — |
| **Read and load** | | Current | 470192e | — |
| Previous cluster at 100,000 bytes in 1,000 runs | µs | 6.59 / 6.62 | 18.12 / 18.25 | — |
| Decode just under 16 MiB | ms | 76.05 / 76.98 | 78.24 / 79.17 | — |

These rows stand in for “not behind the bridge yet” and cannot be compared directly with the web rows because the commands run natively with selection and history. The two `470192e` cells were measured the same day from an archive of that commit.

All three realistic documents stayed below 1 ms per measured action; the slowest was selecting all of the report and deleting it, at 0.33 ms.

Undo plays a run of typing or deleting back as one merged step. Undoing 16,000 typed keys took 0.12 ms. Undoing 16,000 Backspace or Delete presses took about 1 ms, most of it joining and freeing the 16,000 saved pieces, and grew 16 times for 16 times the keys. Redoing any of them took 0.01 ms or less.

Typing one very long word grows faster than the number of keys: 23, 57 and 372 ms for 25,000, 50,000 and 100,000 keys, which is 0.9, 1.1 and 3.7 µs per key. Every key copies the paragraph it types into, a known cost planned for a later item (P4-11). Undoing that word also grows faster than its keys (13 times for 4 times the keys) and took 2.5 ms at the largest size. One key in a paragraph of 100,000 characters cost 5.4 µs with the history on and 5.2 µs with it off, a difference inside the noise.

For four times the paragraphs, select-all deletion, its undo and its redo grew 4.2 to 4.4 times. Splitting or joining a fixed 1,000 pairs changed by at most 8%. For four times the characters, word scans grew 3.8 to 3.9 times, one split 3.5 times and one rejoin 2.4 times. Recording isolated edits grew 4.1 times for four times the edits. Three sizes show observed growth on this machine and cannot establish asymptotic complexity.

## Features

Checked 2027-01-01 against [Phases 1–4](../requirements.md). Our column follows the checkboxes, so **no** means the whole requirement is still open. **Partly** in our column means the engine's part is built and tested and the rest waits for a later phase: movement between the wrapped lines of a view for selection and navigation, and save events for provisional input. For example, the engine can now type, delete across paragraphs, split, join and undo, while the complete set of marks is still open. Safe load validation also stays open until the views are covered.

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
| P2-03 Selection and navigation | partly | partly[^q] | partly[^pm] | partly[^tc] | partly[^l] | partly[^s] |
| P2-04 Basic text editing | yes | partly[^q] | partly[^pc] | partly[^tc] | plugin[^lp] | partly[^s] |
| P2-05 Keep provisional input separate from saved edits | partly | not checked | not checked | not checked | not checked | not checked |
| P2-06 Core inline marks | no | partly[^qf] | partly[^pc] | plugin[^tp] | partly[^lp] | partly[^sn] |
| P2-07 Links | no | partly[^qf] | plugin[^pc] | plugin[^tp] | plugin[^lp] | partly[^sn] |
| P2-08 Paragraphs, headings, quotes, code blocks and dividers | no | partly[^qf] | plugin[^pc] | plugin[^tp] | partly[^lp] | partly[^sn] |
| P2-09 Lists and tasks | no | partly[^qf] | partly[^pc] | plugin[^tp] | plugin[^lp] | not checked |
| P2-10 Undo and redo | yes | yes[^qh] | plugin[^pc] | plugin[^tp] | plugin[^lh] | plugin[^sh] |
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

The other editors already offer ways to edit on the web. Our engine can now edit and undo, but it has no view yet, so a person cannot use it as a complete editor.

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
compare/run.sh engine
```

Each command prints Markdown. Use `all` for both web measurements and `engine` for the native table. The latter needs Blood 0.0.26 and Node 26 alone. It saves `engine.json` and uses 21 samples for reads and decode. For edits it takes the last 21 individual action times after at least three warm-ups, excluding resets and checks. Packages for the web measurements install with scripts disabled beside `size.json` and `model.json` in `${BLOODYRICHTEXT_COMPARE_HOME:-${TMPDIR:-/tmp}/bloodyrichtext-compare}`. Choose a dedicated folder outside the checkout. The [harness](../compare/README.md) stays out of the editor and playground and gates nothing. The lead refreshes the numbers after each chunk of work.
