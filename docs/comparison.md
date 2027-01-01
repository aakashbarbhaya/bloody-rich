# Comparison with other web editors

The [playground](playground.md) edits through WebAssembly ABI 4. The size table separates the reusable engine from the playground download. The speed tables exclude rendering. The [feature table](#features) describes the capabilities tested.

Measured 2027-01-01 with Node v26.13.0 on darwin arm64. Blood 0.0.26 built the playground and native benchmarks on this Mac. The earlier release measurements use a clean export of `769e7a8`. The current measurements are of `18ad182`.

## Size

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
| Bloody Rich Text (Wasm) | Model, codec, Unicode, commands, history and proof bridge | 650.3 KB | 216.8 KB | 163.9 KB |
| Bloody Rich Text (JS) | bridge.mjs and status.mjs | 9.7 KB | 3.3 KB | 2.9 KB |

A page using Bloody Rich Text needs both rows. The rows include commands and undo history and exclude the playground view and toolbar. The Wasm row is the macOS arm64 build made on this Mac; the live page serves the workflow’s Linux build, which is 665.1 KB (222.6 KB as GitHub Pages sends it with gzip).

The other browser entries include editing and history. Quill uses Snow, Lexical runs without React, and TipTap includes ProseMirror. Slate supplies the editing primitives and leaves formatting and list behavior to the app. Slate-core is an alternative without the view. CSS, fonts and app controls are excluded.

### Playground download before and after ABI 4

| Files | Build | Raw bytes | gzip bytes | Brotli bytes |
| --- | --- | ---: | ---: | ---: |
| Wasm | 769e7a8 | 620,021 | 208,239 | 157,627 |
| Wasm | current | 650,250 | 216,784 | 163,890 |
| Whole playground | 769e7a8 | 690,779 | 232,042 | 177,682 |
| Whole playground | current | 745,077 | 247,698 | 190,088 |

These macOS arm64 builds include the module, HTML, icon, CSS, unbundled JavaScript and samples. Each file was compressed separately. The totals exclude HTTP headers, caching and network latency.

The live page uses the workflow’s Linux build. At `769e7a8` it served 633,786 bytes of Wasm (210,242 with gzip), about 2% more raw bytes than the 620,021-byte Mac build. At `18ad182` it serves 665,056 bytes (222,595 with gzip as GitHub Pages sends it), 2.3% more raw bytes than the 650,250-byte Mac build. Every other file of the live page is byte for byte the local build. Both served sizes were measured from the live page after the push.

## Speed

A fixed seed generates each document. The report approximates 50 pages. The multilingual case mixes scripts in the surrounding text and the sentence being formatted. Each of the four main typing trials enters the same 60 English characters.

Engine packages include prosemirror-model 1.26.0, prosemirror-state 1.4.4, prosemirror-transform 1.14.0, prosemirror-history 1.5.3, prosemirror-schema-basic 1.2.5, prosemirror-schema-list 1.6.1, lexical 0.54.0, @lexical/headless 0.54.0, @lexical/history 0.54.0, @lexical/list 0.54.0, @lexical/link 0.54.0, @lexical/rich-text 0.54.0, slate 0.148.6, slate-history 0.148.5.

Medians of 31 samples after 12 warm-ups per document and engine. A microsecond (µs) is one thousandth of a millisecond. Small differences (about 20% or less) can be noise.

Quill needs a page. TipTap uses ProseMirror. All four engines track selections and history. Bloody Rich Text calls the editing state through WebAssembly ABI 4.

The engines load their own JSON and save it again. Bloody Rich Text takes UTF-8 bytes and validates them, ProseMirror checks its schema, Lexical parses and sets state, and Slate normalizes the parsed document.

Word counts use spaces, including in mixed scripts. Each text block, heading or list item counts once. Six backward deletions remove “garden”. ProseMirror and headless Lexical use explicit one-letter ranges. Slate uses its character command. Bloody Rich Text pastes eight paragraphs with eight insertions and seven splits because newlines create hard breaks. The other engines paste them in one operation. Undo includes every group needed to restore the original text, including the history reads between groups for Bloody Rich Text. Middle positions are prepared before timing. Checks of the saved content run outside the timer.

### note (150 words, 3 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 8.04 µs | 50.4 µs | 8.13 µs | 45.0 µs |
| Save JSON | 8.33 µs | 5.25 µs | 1.79 µs | 1.54 µs |
| Type 60 characters, per key | 3.48 µs | 3.29 µs | 1.52 µs | 20.8 µs |
| Delete a word backwards | 23.6 µs | 87.2 µs | 16.2 µs | 489.7 µs |
| Bold a sentence and clear | 12.1 µs | 43.7 µs | 12.0 µs | 247.7 µs |
| Split and rejoin | 15.2 µs | 74.7 µs | 9.33 µs | 228.0 µs |
| Paste 500 words | 96.5 µs | 73.2 µs | 16.0 µs | 258.0 µs |
| Select all and delete | 13.9 µs | 58.3 µs | 5.96 µs | 275.0 µs |
| Undo deletion | 10.0 µs | 8.08 µs | 2.46 µs | 102.8 µs |
| Undo 200 typed characters | 130.4 µs | 8.50 µs | 4.04 µs | 1.19 ms |

This short note uses paragraphs, bold and italic in all four engines. These medians exclude rendering and input events.

### article (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 55.0 µs | 489.0 µs | 80.8 µs | 345.4 µs |
| Save JSON | 27.3 µs | 71.1 µs | 36.2 µs | 9.21 µs |
| Type 60 characters, per key | 3.18 µs | 12.3 µs | 1.51 µs | 21.3 µs |
| Delete a word backwards | 20.9 µs | 153.9 µs | 15.0 µs | 468.5 µs |
| Bold a sentence and clear | 11.2 µs | 71.9 µs | 16.5 µs | 249.2 µs |
| Split and rejoin | 15.8 µs | 101.5 µs | 15.5 µs | 225.4 µs |
| Paste 500 words | 93.5 µs | 92.3 µs | 20.2 µs | 249.6 µs |
| Select all and delete | 52.2 µs | 433.3 µs | 6.25 µs | 765.7 µs |
| Undo deletion | 45.0 µs | 18.7 µs | 3.33 µs | 658.3 µs |
| Undo 200 typed characters | 116.7 µs | 31.2 µs | 4.88 µs | 1.19 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.

### report (25,000 words, 400 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 662.3 µs | 5.51 ms | 916.8 µs | 4.20 ms |
| Save JSON | 293.2 µs | 863.7 µs | 433.3 µs | 108.9 µs |
| Type 60 characters, per key | 3.60 µs | 41.5 µs | 2.45 µs | 29.5 µs |
| Delete a word backwards | 24.7 µs | 341.5 µs | 28.2 µs | 553.8 µs |
| Bold a sentence and clear | 15.0 µs | 158.7 µs | 37.5 µs | 293.3 µs |
| Split and rejoin | 37.2 µs | 214.5 µs | 47.0 µs | 284.4 µs |
| Paste 500 words | 152.5 µs | 152.4 µs | 50.3 µs | 299.2 µs |
| Select all and delete | 498.3 µs | 4.59 ms | 12.0 µs | 6.77 ms |
| Undo deletion | 437.7 µs | 51.8 µs | 12.1 µs | 7.50 ms |
| Undo 200 typed characters | 116.2 µs | 90.1 µs | 9.83 µs | 1.20 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.

### multilingual (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 74.3 µs | 486.5 µs | 89.2 µs | 347.2 µs |
| Save JSON | 32.2 µs | 90.6 µs | 57.6 µs | 30.7 µs |
| Type 60 characters, per key | 3.14 µs | 12.5 µs | 1.26 µs | 20.2 µs |
| Delete a word backwards | 20.6 µs | 140.7 µs | 12.0 µs | 448.9 µs |
| Bold a sentence and clear | 11.0 µs | 73.4 µs | 11.8 µs | 236.5 µs |
| Split and rejoin | 14.9 µs | 97.8 µs | 10.7 µs | 212.5 µs |
| Paste 500 words | 88.9 µs | 87.5 µs | 14.9 µs | 241.9 µs |
| Select all and delete | 48.4 µs | 391.1 µs | 5.17 µs | 684.5 µs |
| Undo deletion | 40.4 µs | 18.5 µs | 2.71 µs | 623.6 µs |
| Undo 200 typed characters | 110.9 µs | 29.8 µs | 4.21 µs | 1.16 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access. Latin, Devanagari, Arabic, Chinese, Thai and emoji share these paragraphs.

### Stress test — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| 10,000 × 100 characters · Load JSON | 6.71 ms | 47.17 ms | 5.20 ms | 31.08 ms |
| 10,000 × 100 characters · Save JSON | 2.46 ms | 8.27 ms | 1.18 ms | 721.5 µs |
| 10,000 × 100 characters · Insert one character | 29.2 µs | 978.7 µs | 61.6 µs | 245.7 µs |
| 1 × 100,000 characters · Insert one character | 8.83 µs | 92.0 µs | 11.6 µs | 24.8 µs |
| 1 × 100,000 characters · Bold 1,000 characters and clear | 19.6 µs | 45.0 µs | 21.8 µs | 186.5 µs |

These extremes use identical short paragraphs or one very long paragraph. They show what happens at unusual sizes. They exclude layout and painting.

CMP-02 in Phase 4 will measure whole-editor keystroke latency in a browser.

### Bloody Rich Text natively

Native release build on macOS arm64, Blood 0.0.26. Each cell gives the median and p95. Group headers identify the three inputs. All timings exclude rendering. The native stories preserve the earlier paragraph, bold and italic baseline. They use the words and edit positions of the web stories. The web adapter also represents headings, lists and links.

Setup applies extra formatting or block kinds outside the timer. The three-paragraph note gains eight items for the ten-item indent and outdent trials. Bulk indent has one extra parent. The report toolbar trial selects all text. The caret and sentence trials use 100,000 characters in 1,000 alternating runs. Each toolbar trial times five mark coverage reads, one selected-link read and thirteen permission checks together. The refusal timer averages 128 calls per sample. The host insertion drops either zero or 100 undo entries. Whole-document updates receive a prepared copy and include its disposal on equality. For a change, the caller drops the returned document outside the timer.

| Action | Unit | A | B | C |
| --- | --- | ---: | ---: | ---: |
| **Median / p95** | | Note | Article | Report |
| Type a sentence, per key | µs | 0.96 / 1.00 | 1.20 / 1.20 | 1.49 / 1.50 |
| Delete “garden” with six Backspaces | µs | 6.58 / 6.71 | 7.75 / 20.13 | 9.25 / 9.33 |
| Bold a sentence and clear | µs | 2.67 / 2.75 | 3.37 / 3.54 | 4.29 / 5.04 |
| Enter then Backspace | µs | 3.17 / 3.33 | 4.25 / 4.38 | 11.04 / 11.50 |
| Insert 500 words in eight paragraphs | µs | 7.00 / 7.08 | 8.38 / 10.58 | 11.58 / 11.63 |
| Select all and delete | µs | 3.04 / 3.13 | 22.33 / 22.67 | 326.58 / 338.92 |
| Undo deletion | µs | 1.92 / 2.04 | 18.21 / 18.46 | 278.83 / 295.38 |
| Undo 200 typed characters | µs | 30.83 / 31.50 | 33.17 / 34.46 | 35.58 / 36.00 |
| Move by word through one paragraph | µs | 7.25 / 7.29 | 13.17 / 13.25 | 16.33 / 16.42 |
| Move by cluster into the next block | µs | 0.13 / 0.13 | 0.21 / 0.21 | 0.33 / 0.33 |
| **Paragraphs** | | 2,500 | 5,000 | 10,000 |
| Create state with consecutive IDs | ms | 0.029 / 0.031 | 0.057 / 0.061 | 0.116 / 0.119 |
| Select all and delete | ms | 1.655 / 1.755 | 3.341 / 3.684 | 6.840 / 7.019 |
| Undo | ms | 1.677 / 1.727 | 3.477 / 3.645 | 7.492 / 7.662 |
| Redo | ms | 1.330 / 1.514 | 2.761 / 2.879 | 5.719 / 5.964 |
| Split 1,000 blocks | ms | 1.374 / 1.410 | 1.380 / 1.799 | 1.494 / 1.560 |
| Join 1,000 pairs | ms | 1.062 / 1.175 | 1.068 / 1.215 | 1.130 / 1.272 |
| **Keys in a 20,000-character paragraph** | | 1,000 | 4,000 | 16,000 |
| Undo typing | ms | 0.013 / 0.015 | 0.034 / 0.039 | 0.117 / 0.134 |
| Redo typing | ms | 0.006 / 0.006 | 0.006 / 0.007 | 0.008 / 0.012 |
| Undo backspace | ms | 0.018 / 0.019 | 0.065 / 0.076 | 0.241 / 0.245 |
| Redo backspace | ms | 0.006 / 0.007 | 0.003 / 0.003 | 0.003 / 0.005 |
| Undo delete | ms | 0.021 / 0.022 | 0.064 / 0.066 | 0.242 / 0.245 |
| Redo delete | ms | 0.007 / 0.010 | 0.003 / 0.004 | 0.003 / 0.004 |
| **Family emoji deleted** | | 1,000 | 2,000 | 4,000 |
| Undo backspace | ms | 0.032 / 0.032 | 0.066 / 0.069 | 0.129 / 0.133 |
| Undo delete | ms | 0.032 / 0.033 | 0.063 / 0.065 | 0.127 / 0.134 |
| **Characters** | | 25,000 | 50,000 | 100,000 |
| Next word end, one run | µs | 115.42 / 117.58 | 230.67 / 237.67 | 462.50 / 475.54 |
| Previous word start, one run | µs | 120.67 / 123.42 | 230.75 / 243.88 | 464.54 / 484.08 |
| Next word end, 1,000 runs | µs | 122.00 / 122.08 | 238.21 / 242.29 | 471.50 / 476.54 |
| Previous word start, 1,000 runs | µs | 122.04 / 122.17 | 230.88 / 233.79 | 471.17 / 472.71 |
| Split one paragraph | µs | 4.38 / 4.50 | 9.42 / 9.63 | 15.63 / 15.83 |
| Rejoin it | µs | 2.92 / 3.04 | 7.00 / 7.21 | 6.75 / 6.83 |
| Type one word, whole group | ms | 24.795 / 25.256 | 62.941 / 63.643 | 364.328 / 368.350 |
| Undo that group | ms | 0.176 / 0.199 | 0.517 / 0.557 | 1.590 / 1.658 |
| **Isolated edits** | | 5,000 | 10,000 | 20,000 |
| Record at depth 10,000 | ms | 2.724 / 2.739 | 5.456 / 5.531 | 11.087 / 11.253 |
| **One key in 100,000 characters** | | History on | Limits zero | — |
| Type one character | µs | 5.25 / 5.29 | 5.75 / 6.13 | — |
| **Middle of 10,000 paragraphs** | | Enter | Backspace | — |
| One command | µs | 111.25 / 112.33 | 73.71 / 77.21 | — |
| **Read and load** | | Current | — | — |
| Previous cluster at 100,000 bytes in 1,000 runs | µs | 6.89 / 6.93 | — | — |
| Decode just under 16 MiB | ms | 81.840 / 88.932 | — | — |
| Encode just under 16 MiB | ms | 16.311 / 16.619 | — | — |
| **Formatting and lists** | | Note | Article | Report |
| Toggle at a caret and type one key | µs | 1.54 / 1.58 | 2.08 / 2.13 | 2.75 / 2.88 |
| Type at the trailing edge of a link | µs | 1.75 / 1.83 | 2.04 / 2.08 | 2.46 / 2.50 |
| Toggle bold on a sentence | µs | 1.29 / 1.33 | 1.63 / 1.67 | 2.17 / 2.21 |
| Toggle underline on all text | µs | 2.79 / 2.83 | 32.33 / 32.63 | 473.00 / 478.17 |
| Clear formatting on a sentence | µs | 1.71 / 1.75 | 2.13 / 2.25 | 2.63 / 2.71 |
| Clear formatting on all text | µs | 3.58 / 3.63 | 41.67 / 43.79 | 596.79 / 603.79 |
| Set link on a sentence | µs | 1.88 / 3.13 | 2.33 / 2.38 | 2.92 / 2.96 |
| Remove link on a sentence | µs | 2.42 / 2.58 | 2.79 / 3.00 | 3.46 / 3.50 |
| One heading and back | µs | 1.75 / 1.88 | 2.21 / 2.25 | 2.75 / 2.83 |
| One code block and back | µs | 6.33 / 6.63 | 8.58 / 8.75 | 9.00 / 9.17 |
| Convert all blocks to numbered items | µs | 1.71 / 1.88 | 18.33 / 18.67 | 269.25 / 270.29 |
| Enter at end of heading | µs | 1.92 / 2.04 | 2.58 / 2.71 | 6.63 / 6.71 |
| Indent ten items | µs | 4.42 / 4.50 | 6.63 / 6.88 | 8.08 / 8.21 |
| Outdent ten items | µs | 5.13 / 17.88 | 7.42 / 11.25 | 8.71 / 8.88 |
| Check a task | µs | 0.92 / 0.96 | 1.13 / 1.21 | 1.54 / 1.58 |
| Number the whole list | µs | 0.33 / 0.33 | 2.54 / 2.58 | 43.33 / 44.75 |
| **Selected blocks** | | 2,500 | 5,000 | 10,000 |
| Toggle underline | ms | 1.926 / 2.412 | 3.801 / 4.139 | 8.745 / 9.753 |
| Read underline coverage | ms | 0.146 / 0.201 | 0.294 / 0.413 | 0.592 / 0.630 |
| Convert to headings | ms | 1.566 / 1.819 | 3.248 / 3.531 | 7.029 / 7.706 |
| Convert to code | ms | 2.358 / 3.513 | 4.840 / 5.182 | 10.793 / 12.015 |
| Undo conversion to code | ms | 1.921 / 2.126 | 4.085 / 4.768 | 8.654 / 9.660 |
| Indent selected items | ms | 1.520 / 1.661 | 3.260 / 3.884 | 6.541 / 6.930 |
| Number all items | ms | 0.151 / 0.178 | 0.304 / 0.361 | 0.612 / 0.761 |
| Enter in middle item (measured again, see below) | µs | 32.29 / 33.17 | 47.71 / 60.71 | 113.00 / 136.04 |
| Backspace at start of middle item | µs | 1.67 / 1.79 | 1.79 / 2.21 | 1.96 / 2.79 |
| **One key in 100,000 characters** | | Pending bold | Link edge | — |
| Type one character | µs | 15.71 / 15.92 | 18.96 / 19.13 | — |
| **Toolbar reads** | | Caret | Selection | Whole report |
| Five coverages, selected link and 13 permissions | µs | 68.29 / 68.71 | 115.71 / 116.17 | 81.29 / 81.54 |
| **Instances and policies** | | Note | Article | Report |
| Type one key via EditorState.run | µs | 1.00 / 1.04 | 1.25 / 1.29 | 1.75 / 1.83 |
| Type one key via Editor.run | µs | 0.96 / 1.04 | 1.21 / 1.25 | 1.58 / 1.63 |
| Type with all core features disabled | µs | 0.96 / 1.04 | 1.25 / 1.29 | 1.67 / 1.79 |
| Refuse a disabled bold toggle | µs | 0.01 / 0.01 | 0.01 / 0.01 | 0.01 / 0.01 |
| **Host insertion in report** | | Empty history | 100 entries | — |
| Insert one character via apply_host | µs | 1.13 / 1.21 | 4.21 / 4.33 | — |
| **Whole value** | | Report | 10,000 paragraphs | — |
| Update with an equal value | µs | 55.54 / 56.08 | 823.21 / 876.50 | — |
| Update with a change in the last paragraph | µs | 22.67 / 22.96 | 348.42 / 357.38 | — |
| **Lifecycle** | | Blank | Load report | — |
| Create or load an EditorState | µs | 0.21 / 0.25 | 426.88 / 432.00 | — |

The native key and toolbar trials stayed below 1 ms. In a 100,000-character paragraph, one character took 5.25 µs plain, 15.71 µs with pending bold and 18.96 µs at a link edge. The combined toolbar reads peaked at a median of 115.71 µs over a selection. Chrome measured 1.00 ms for one key in the Release checklist sample including the view. One browser observation cannot establish a latency distribution.

The editor forwarder showed no measurable added cost on the three inputs. With every core feature disabled, typing still took 0.96–1.67 µs. The median cost of a refused bold toggle was 14 ns per call in all three batched trials. A host insertion took 1.13 µs on the report with no history and 4.21 µs when it also dropped 100 entries. Both used the ordinary transaction applier.

For 10,000 paragraphs the equal update took 823.21 µs and the last-paragraph change took 348.42 µs. Both values had the same encoded length and block count as the original. The equal case disposes of the incoming document inside the call. The changed case returns the old document for disposal afterwards. These rows measure different ownership costs as well as comparison.

Typing one uninterrupted word took 14.69 times as long for four times as many keys, rising from 24.795 ms for 25,000 to 364.328 ms for 100,000. Every key copies its growing paragraph. Undo of that group grew 9.02 times to 1.590 ms. The undo timer excludes typing and includes releasing the recorded steps.

From 2,500 to 10,000 blocks, median select-all deletion grew 4.13×, undo 4.47× and redo 4.30×. Underline toggle grew 4.54×, coverage 4.05×, heading conversion 4.49×, code conversion 4.58×, undo of code conversion 4.50×, indent 4.30× and numbering 4.05×. Enter in a middle list item grew 3.50× in the later measurement described below. The smaller increases above fourfold include a one-run word-end read at 4.01×, grouped emoji Backspace undo at 4.11× and isolated edits at depth 10,000 at 4.07×. These are observed ratios over three sizes. They cannot establish a complexity bound.

The native paste row builds and applies one transaction. The web adapter makes fifteen calls. Native timings exclude view updates, JavaScript and host data transfer.

#### Shared native measurements

These medians come from separate runs on the same Mac. The earlier toolbar reads exclude the thirteen new permission checks.

| Action | Unit | 769e7a8 | Now | Change |
| --- | --- | ---: | ---: | ---: |
| Decode near 16 MiB | ms | 79.049 | 81.840 | +3.5% |
| Encode near 16 MiB | ms | 16.589 | 16.311 | -1.7% |
| Key in 100,000 characters | µs | 5.292 | 5.250 | -0.8% |
| Key with pending bold | µs | 16.000 | 15.708 | -1.8% |
| Key at a link edge | µs | 20.083 | 18.958 | -5.6% |
| Report key | µs | 1.583 | 1.750 | +10.5% |
| Report caret toggle then key | µs | 2.792 | 2.750 | -1.5% |
| Report Enter then Backspace | µs | 11.084 | 11.042 | -0.4% |
| Report select all and delete | ms | 0.333 | 0.327 | -1.8% |
| Undo 16,000 keys | ms | 0.131 | 0.117 | -10.7% |
| Toolbar at a caret | µs | 74.083 | 68.292 | -7.8% |
| Toolbar over a sentence | µs | 119.250 | 115.708 | -3.0% |
| Toolbar over the report | µs | 79.291 | 81.292 | +2.5% |
| Enter in a list of 10,000 items (measured again) | µs | 110.959 | 113.000 | +1.8% |

The report key moved by 0.167 µs. No shared native median rose by more than 20%.

The whole run first gave 154.958 µs for Enter in a list of 10,000 items, 39.7% above the earlier 110.959 µs, with a p95 of 303.875 µs. That one benchmark was then run three times on a clean export of `769e7a8` and three times on the current core, alternating: 112.209, 112.167 and 112.042 µs before, and 109.958, 111.917 and 111.875 µs now, with the same number of allocations. So the first value was noise of that run and the code did not get slower. The three list sizes were measured again afterwards, three runs each, and the tables above give the middle run for each size (the three medians were 25.58, 32.29 and 33.29 µs for 2,500 items, 47.08, 47.71 and 51.08 µs for 5,000, and 110.67, 113.00 and 113.33 µs for 10,000). Other programs were using four of this Mac’s eight cores during these runs, so differences of a few microseconds between runs say nothing about the code.

## Features

Checked 2027-01-01 against [Phases 1–4](../requirements.md). The engine column records what works in this build. **Partly** includes features that still need host support, such as opening checked links, navigation across wrapped lines in a production view and save events for provisional input. The playground now includes block and list controls, task checkboxes, a link dialog, feature switches and a session inspector.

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
| P2-06 Core inline marks | yes | partly[^qf] | partly[^pc] | plugin[^tp] | partly[^lp] | partly[^sn] |
| P2-07 Links | partly | partly[^qf] | plugin[^pc] | plugin[^tp] | plugin[^lp] | partly[^sn] |
| P2-08 Paragraphs, headings, quotes, code blocks and dividers | yes | partly[^qf] | plugin[^pc] | plugin[^tp] | partly[^lp] | partly[^sn] |
| P2-09 Lists and tasks | yes | partly[^qf] | partly[^pc] | plugin[^tp] | plugin[^lp] | not checked |
| P2-10 Undo and redo | yes | yes[^qh] | plugin[^pc] | plugin[^tp] | plugin[^lh] | plugin[^sh] |
| P2-11 Independent editors, controlled updates and disposal | partly | partly[^q] | partly[^pv] | partly[^t] | partly[^l] | partly[^sv] |
| P2-12 Independent controls for UI, permissions and stored data | partly | partly[^qf] | not checked | partly[^tu] | partly[^lv] | not checked |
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

The table records individual capabilities. On macOS, Blood tests cover independent editors, registries, transaction mapping and whole-document host updates. WebAssembly verifies creation, strict replacement, controlled whole-document updates, revision and origin, interleaved sessions and freeing a handle. The proof ABI omits the registry, direct host transactions and the version-aware load API.

Permission and visibility checks are independent. The playground exercises disabled and hidden shortcuts while keeping existing formatting. Paste filtering waits for P3-10. The playground can create, edit, remove and open checked links. A default product interface for links waits for P4-06.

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

Each command prints Markdown. Use `all` for both web measurements and `engine` for the native table. The latter needs Blood 0.0.26 and Node 26 alone. It saves `engine.json` and uses 21 samples for word and cluster reads, decoding and encoding. For commands and toolbar reads it takes the last 21 individual action times after at least three warm-ups, excluding resets and checks. Packages for the web measurements install with scripts disabled beside `size.json` and `model.json` in `${BLOODYRICHTEXT_COMPARE_HOME:-${TMPDIR:-/tmp}/bloodyrichtext-compare}`. Choose a dedicated folder outside the checkout. The [harness](../compare/README.md) stays out of the editor and playground and gates nothing. For the native baseline, use the archived tree and shared entry points described in the harness guide.
