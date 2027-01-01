# Comparison with other web editors

The [playground](playground.md) edits through WebAssembly ABI 5. The size table separates the reusable engine from the playground download. The speed tables exclude rendering. The [feature table](#features) describes the capabilities tested.

Measured 2027-01-01 with Node v26.13.0 on darwin arm64. Blood 0.0.26 built the native benchmarks and playground on this Mac. The baseline is a clean export of `b9132bd`. The current tree includes the save controller, proof ABI 5 and the Save tab.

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
| Bloody Rich Text (Wasm) | Model, codec, Unicode, commands, history and proof bridge | 673.2 KB | 224.8 KB | 169.6 KB |
| Bloody Rich Text (JS) | bridge.mjs and status.mjs | 11.8 KB | 4.0 KB | 3.5 KB |

A page using Bloody Rich Text needs both rows. The rows include commands and undo history and exclude the playground view and toolbar.

The other browser entries include editing and history. Quill uses Snow, Lexical runs without React, and TipTap includes ProseMirror. Slate supplies the editing primitives and leaves formatting and list behavior to the app. Slate-core is an alternative without the view. CSS, fonts and app controls are excluded.

### Playground download before and after ABI 5

| Files | Mac build | Raw bytes | gzip bytes | Brotli bytes |
| --- | --- | ---: | ---: | ---: |
| Wasm | b9132bd | 650,250 | 216,784 | 163,890 |
| Wasm | ABI 5 | 673,175 | 224,758 | 169,623 |
| Whole playground | b9132bd | 745,077 | 247,698 | 190,088 |
| Whole playground | ABI 5 | 787,947 | 261,985 | 201,239 |

These macOS arm64 totals include the module, HTML, icon, CSS, unbundled JavaScript and samples. Each file was compressed separately. The totals exclude HTTP headers, caching and network latency.

The workflow builds on Linux. The live page at `18ad182` served a 665,056-byte module (222,595 bytes with gzip). At `a265b99`, with ABI 5, it serves 689,794 bytes (231,281 with gzip), 3.7% and 3.9% more.

## Speed

A fixed seed generates each document. The report approximates 50 pages. The multilingual case mixes scripts in the surrounding text and the sentence being formatted. Each of the four main typing trials enters the same 60 English characters.

Engine packages include prosemirror-model 1.26.0, prosemirror-state 1.4.4, prosemirror-transform 1.14.0, prosemirror-history 1.5.3, prosemirror-schema-basic 1.2.5, prosemirror-schema-list 1.6.1, lexical 0.54.0, @lexical/headless 0.54.0, @lexical/history 0.54.0, @lexical/list 0.54.0, @lexical/link 0.54.0, @lexical/rich-text 0.54.0, slate 0.148.6, slate-history 0.148.5.

Medians of 31 samples after 12 warm-ups per document and engine. A microsecond (µs) is one thousandth of a millisecond. Small differences (about 20% or less) can be noise.

Quill needs a page. TipTap uses ProseMirror. All four engines track selections and history. Bloody Rich Text calls the editing state through WebAssembly ABI 5. Only its adapter measures taking a change and reading save status after one key. A dash means that trial was omitted.

The engines load their own JSON and save it again. Bloody Rich Text takes UTF-8 bytes and validates them, ProseMirror checks its schema, Lexical parses and sets state, and Slate normalizes the parsed document.

Word counts use spaces, including in mixed scripts. Each text block, heading or list item counts once. Six backward deletions remove “garden”. ProseMirror and headless Lexical use explicit one-letter ranges. Slate uses its character command. Bloody Rich Text pastes eight paragraphs with eight insertions and seven splits because newlines create hard breaks. The other engines paste them in one operation. Undo includes every group needed to restore the original text, including the history reads between groups for Bloody Rich Text. Middle positions are prepared before timing. Checks of the saved content run outside the timer.

### note (150 words, 3 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 13.3 µs | 84.9 µs | 12.5 µs | 63.3 µs |
| Save JSON | 6.33 µs | 6.21 µs | 2.21 µs | 2.17 µs |
| Type 60 characters, per key | 3.84 µs | 3.53 µs | 1.91 µs | 29.9 µs |
| Type one key, take event and read save status | 11.3 µs | — | — | — |
| Delete a word backwards | 26.8 µs | 116.1 µs | 20.1 µs | 593.5 µs |
| Bold a sentence and clear | 16.5 µs | 60.9 µs | 20.4 µs | 279.2 µs |
| Split and rejoin | 23.3 µs | 90.0 µs | 16.3 µs | 258.4 µs |
| Paste 500 words | 109.5 µs | 82.2 µs | 27.8 µs | 290.1 µs |
| Select all and delete | 20.0 µs | 65.1 µs | 9.25 µs | 314.0 µs |
| Undo deletion | 14.6 µs | 11.3 µs | 3.75 µs | 113.7 µs |
| Undo 200 typed characters | 150.1 µs | 16.0 µs | 6.21 µs | 1.62 ms |

This short note uses paragraphs, bold and italic in all four engines. These medians exclude rendering and input events.

### article (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 84.0 µs | 541.8 µs | 87.1 µs | 379.8 µs |
| Save JSON | 31.1 µs | 73.7 µs | 40.5 µs | 10.2 µs |
| Type 60 characters, per key | 3.90 µs | 13.3 µs | 1.74 µs | 34.8 µs |
| Type one key, take event and read save status | 15.3 µs | — | — | — |
| Delete a word backwards | 28.3 µs | 178.3 µs | 20.1 µs | 551.3 µs |
| Bold a sentence and clear | 21.8 µs | 86.5 µs | 32.2 µs | 310.9 µs |
| Split and rejoin | 40.9 µs | 124.2 µs | 24.1 µs | 305.9 µs |
| Paste 500 words | 133.2 µs | 108.6 µs | 35.7 µs | 293.6 µs |
| Select all and delete | 69.1 µs | 487.4 µs | 11.2 µs | 943.3 µs |
| Undo deletion | 58.9 µs | 23.2 µs | 6.46 µs | 747.8 µs |
| Undo 200 typed characters | 156.5 µs | 40.3 µs | 6.79 µs | 1.55 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.

### report (25,000 words, 400 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 779.8 µs | 9.34 ms | 1.34 ms | 5.52 ms |
| Save JSON | 320.2 µs | 1.02 ms | 484.5 µs | 118.3 µs |
| Type 60 characters, per key | 4.15 µs | 56.0 µs | 2.89 µs | 33.6 µs |
| Type one key, take event and read save status | 23.8 µs | — | — | — |
| Delete a word backwards | 36.9 µs | 388.4 µs | 45.1 µs | 642.8 µs |
| Bold a sentence and clear | 48.2 µs | 325.9 µs | 81.0 µs | 406.3 µs |
| Split and rejoin | 79.3 µs | 405.9 µs | 94.1 µs | 425.2 µs |
| Paste 500 words | 181.7 µs | 226.0 µs | 77.7 µs | 378.5 µs |
| Select all and delete | 541.8 µs | 7.07 ms | 35.4 µs | 8.35 ms |
| Undo deletion | 479.5 µs | 120.9 µs | 16.9 µs | 9.10 ms |
| Undo 200 typed characters | 155.1 µs | 200.7 µs | 44.1 µs | 1.56 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.

### multilingual (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 75.3 µs | 556.2 µs | 90.6 µs | 405.7 µs |
| Save JSON | 32.0 µs | 97.4 µs | 58.3 µs | 34.5 µs |
| Type 60 characters, per key | 3.25 µs | 14.0 µs | 1.29 µs | 25.1 µs |
| Type one key, take event and read save status | 8.17 µs | — | — | — |
| Delete a word backwards | 21.6 µs | 170.1 µs | 12.0 µs | 532.9 µs |
| Bold a sentence and clear | 12.2 µs | 91.6 µs | 12.3 µs | 286.2 µs |
| Split and rejoin | 16.2 µs | 123.5 µs | 11.6 µs | 246.8 µs |
| Paste 500 words | 92.7 µs | 98.2 µs | 15.8 µs | 268.2 µs |
| Select all and delete | 49.4 µs | 422.1 µs | 6.08 µs | 948.0 µs |
| Undo deletion | 43.2 µs | 22.9 µs | 3.17 µs | 669.0 µs |
| Undo 200 typed characters | 117.2 µs | 37.1 µs | 4.75 µs | 1.32 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access. Latin, Devanagari, Arabic, Chinese, Thai and emoji share these paragraphs.

### Stress test — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| 10,000 × 100 characters · Load JSON | 7.58 ms | 49.38 ms | 5.29 ms | 32.56 ms |
| 10,000 × 100 characters · Save JSON | 2.75 ms | 8.40 ms | 1.18 ms | 721.6 µs |
| 10,000 × 100 characters · Insert one character | 41.2 µs | 977.5 µs | 46.6 µs | 254.8 µs |
| 10,000 × 100 characters · Type one key, take event and read save status | 36.7 µs | — | — | — |
| 1 × 100,000 characters · Insert one character | 9.38 µs | 92.2 µs | 5.67 µs | 26.3 µs |
| 1 × 100,000 characters · Type one key, take event and read save status | 11.8 µs | — | — | — |
| 1 × 100,000 characters · Bold 1,000 characters and clear | 21.5 µs | 35.3 µs | 11.6 µs | 199.2 µs |

These extremes use identical short paragraphs or one very long paragraph. They show what happens at unusual sizes. They exclude layout and painting.

CMP-02 in Phase 4 will measure whole-editor keystroke latency in a browser.

### Bloody Rich Text natively

Native release build on macOS arm64, Blood 0.0.26. Each cell gives the median and p95. Group headers identify the three inputs. All timings exclude rendering. The native stories preserve the earlier paragraph, bold and italic baseline. They use the words and edit positions of the web stories. The web adapter also represents headings, lists and links.

Setup applies extra formatting or block kinds outside the timer. The three-paragraph note gains eight items for the ten-item indent and outdent trials. Bulk indent has one extra parent. The report toolbar trial selects all text. The caret and sentence trials use 100,000 characters in 1,000 alternating runs. Each toolbar trial times five mark coverage reads, one selected-link read and thirteen permission checks together. The refusal timer averages 128 calls per sample. The host insertion drops either zero or 100 undo entries. Whole-document updates receive a prepared copy and include its disposal on equality. For a change, the caller drops the returned document outside the timer.

The full-queue key follows 32 insert/delete pairs and a history clear, with the original text and caret restored. The drain and host-loop trials start with an empty queue. A take sample averages eight independent full queues. Controller-only samples average 128 prepared controllers. The host loop includes checking the deadline. Snapshot and encode use the same document, with no host ID. Their timers exclude disposal.

| Action | Unit | A | B | C |
| --- | --- | ---: | ---: | ---: |
| **Median / p95** | | Note | Article | Report |
| Type a sentence, per key | µs | 0.95 / 1.04 | 1.21 / 2.45 | 1.46 / 1.50 |
| Delete “garden” with six Backspaces | µs | 6.50 / 6.75 | 7.96 / 8.33 | 9.71 / 9.75 |
| Bold a sentence and clear | µs | 2.79 / 2.83 | 3.33 / 3.38 | 4.25 / 4.38 |
| Enter then Backspace | µs | 3.17 / 3.25 | 4.38 / 34.42 | 11.08 / 11.29 |
| Insert 500 words in eight paragraphs | µs | 6.92 / 7.00 | 8.50 / 23.46 | 11.58 / 11.83 |
| Select all and delete | µs | 3.00 / 3.04 | 22.88 / 79.00 | 334.25 / 346.50 |
| Undo deletion | µs | 1.92 / 2.00 | 18.58 / 18.75 | 289.83 / 298.96 |
| Undo 200 typed characters | µs | 31.21 / 69.21 | 33.71 / 34.38 | 36.71 / 38.08 |
| Move by word through one paragraph | µs | 7.33 / 7.42 | 13.38 / 13.46 | 16.50 / 16.58 |
| Move by cluster into the next block | µs | 0.13 / 0.13 | 0.21 / 0.21 | 0.33 / 0.33 |
| **Paragraphs** | | 2,500 | 5,000 | 10,000 |
| Create state with consecutive IDs | ms | 0.029 / 0.029 | 0.058 / 0.067 | 0.117 / 0.124 |
| Select all and delete | ms | 1.938 / 2.140 | 3.302 / 3.387 | 6.868 / 7.164 |
| Undo | ms | 1.766 / 1.787 | 3.574 / 3.702 | 7.544 / 7.718 |
| Redo | ms | 1.305 / 1.355 | 2.682 / 2.759 | 5.641 / 5.748 |
| Split 1,000 blocks | ms | 1.362 / 1.441 | 1.389 / 1.755 | 1.460 / 1.553 |
| Join 1,000 pairs | ms | 1.058 / 1.135 | 1.049 / 1.167 | 1.129 / 1.454 |
| **Keys in a 20,000-character paragraph** | | 1,000 | 4,000 | 16,000 |
| Undo typing | ms | 0.013 / 0.016 | 0.038 / 0.061 | 0.131 / 0.142 |
| Redo typing | ms | 0.005 / 0.006 | 0.007 / 0.009 | 0.011 / 0.015 |
| Undo backspace | ms | 0.020 / 0.041 | 0.066 / 0.070 | 0.246 / 0.403 |
| Redo backspace | ms | 0.007 / 0.007 | 0.003 / 0.004 | 0.004 / 0.006 |
| Undo delete | ms | 0.022 / 0.034 | 0.063 / 0.069 | 0.239 / 0.246 |
| Redo delete | ms | 0.007 / 0.011 | 0.003 / 0.005 | 0.004 / 0.005 |
| **Family emoji deleted** | | 1,000 | 2,000 | 4,000 |
| Undo backspace | ms | 0.032 / 0.036 | 0.066 / 0.070 | 0.132 / 0.141 |
| Undo delete | ms | 0.033 / 0.035 | 0.065 / 0.068 | 0.141 / 0.168 |
| **Characters** | | 25,000 | 50,000 | 100,000 |
| Next word end, one run | µs | 118.33 / 169.13 | 235.00 / 235.79 | 471.75 / 476.21 |
| Previous word start, one run | µs | 120.71 / 121.21 | 241.33 / 244.25 | 477.92 / 504.92 |
| Next word end, 1,000 runs | µs | 121.96 / 122.33 | 238.96 / 241.79 | 471.58 / 1044.25 |
| Previous word start, 1,000 runs | µs | 122.17 / 124.17 | 238.50 / 241.67 | 476.17 / 484.13 |
| Split one paragraph | µs | 4.50 / 4.71 | 9.29 / 9.42 | 15.71 / 15.83 |
| Rejoin it | µs | 2.92 / 3.13 | 6.46 / 6.71 | 7.13 / 7.29 |
| Type one word, whole group | ms | 25.174 / 26.672 | 63.495 / 67.049 | 380.895 / 401.869 |
| Undo that group | ms | 0.212 / 0.252 | 0.588 / 0.802 | 1.663 / 1.957 |
| **Isolated edits** | | 5,000 | 10,000 | 20,000 |
| Record at depth 10,000 | ms | 2.796 / 2.946 | 5.597 / 5.731 | 11.518 / 12.226 |
| **One key in 100,000 characters** | | History on | Limits zero | — |
| Type one character | µs | 5.50 / 5.63 | 5.25 / 5.33 | — |
| **Middle of 10,000 paragraphs** | | Enter | Backspace | — |
| One command | µs | 113.00 / 128.54 | 76.42 / 81.42 | — |
| **Read and load** | | Current | — | — |
| Previous cluster at 100,000 bytes in 1,000 runs | µs | 6.60 / 6.82 | — | — |
| Decode just under 16 MiB | ms | 80.930 / 83.801 | — | — |
| Encode just under 16 MiB | ms | 17.666 / 17.956 | — | — |
| **Formatting and lists** | | Note | Article | Report |
| Toggle at a caret and type one key | µs | 1.58 / 14.92 | 2.08 / 2.54 | 2.83 / 2.92 |
| Type at the trailing edge of a link | µs | 1.75 / 1.79 | 1.96 / 2.08 | 2.46 / 2.50 |
| Toggle bold on a sentence | µs | 1.25 / 1.29 | 1.67 / 1.96 | 2.13 / 2.17 |
| Toggle underline on all text | µs | 2.75 / 2.75 | 31.96 / 32.63 | 453.42 / 465.92 |
| Clear formatting on a sentence | µs | 1.71 / 1.88 | 2.08 / 2.29 | 2.58 / 2.75 |
| Clear formatting on all text | µs | 3.58 / 3.63 | 41.63 / 42.08 | 594.58 / 633.63 |
| Set link on a sentence | µs | 1.83 / 1.92 | 2.33 / 2.38 | 2.88 / 2.96 |
| Remove link on a sentence | µs | 2.38 / 2.46 | 2.92 / 3.00 | 3.50 / 3.58 |
| One heading and back | µs | 1.71 / 1.79 | 2.21 / 2.29 | 2.92 / 4.88 |
| One code block and back | µs | 5.54 / 5.63 | 7.58 / 7.67 | 8.21 / 8.75 |
| Convert all blocks to numbered items | µs | 1.71 / 1.83 | 17.75 / 17.92 | 264.92 / 278.33 |
| Enter at end of heading | µs | 1.92 / 1.96 | 2.54 / 2.71 | 6.67 / 6.79 |
| Indent ten items | µs | 4.46 / 4.75 | 6.46 / 6.63 | 7.92 / 8.25 |
| Outdent ten items | µs | 4.96 / 5.08 | 7.17 / 7.50 | 8.25 / 9.29 |
| Check a task | µs | 0.92 / 1.00 | 1.17 / 1.25 | 1.63 / 5.04 |
| Number the whole list | µs | 0.29 / 0.33 | 2.63 / 2.67 | 44.08 / 44.25 |
| **Selected blocks** | | 2,500 | 5,000 | 10,000 |
| Toggle underline | ms | 1.855 / 2.197 | 4.159 / 6.468 | 8.380 / 8.784 |
| Read underline coverage | ms | 0.148 / 0.159 | 0.306 / 0.777 | 0.599 / 0.663 |
| Convert to headings | ms | 1.610 / 1.724 | 3.269 / 3.274 | 7.057 / 7.155 |
| Convert to code | ms | 2.337 / 2.738 | 4.878 / 8.488 | 10.233 / 28.164 |
| Undo conversion to code | ms | 1.966 / 2.348 | 4.081 / 4.315 | 8.562 / 8.885 |
| Indent selected items | ms | 1.506 / 1.918 | 3.246 / 4.175 | 7.197 / 11.884 |
| Number all items | ms | 0.147 / 0.157 | 0.290 / 0.305 | 0.604 / 0.731 |
| Enter in middle item | µs | 33.17 / 40.71 | 47.96 / 49.08 | 121.67 / 244.71 |
| Backspace at start of middle item | µs | 1.71 / 4.71 | 1.83 / 3.71 | 2.13 / 5.04 |
| **One key in 100,000 characters** | | Pending bold | Link edge | — |
| Type one character | µs | 16.00 / 16.13 | 20.38 / 20.63 | — |
| **Toolbar reads** | | Caret | Selection | Whole report |
| Five coverages, selected link and 13 permissions | µs | 70.58 / 89.21 | 112.21 / 115.88 | 84.33 / 84.88 |
| **Instances and policies** | | Note | Article | Report |
| Type one key via EditorState.run | µs | 1.04 / 1.13 | 1.29 / 1.33 | 1.67 / 2.29 |
| Type one key via Editor.run | µs | 1.00 / 1.00 | 1.25 / 1.29 | 1.58 / 1.75 |
| Type with all core features disabled | µs | 1.00 / 1.04 | 1.29 / 1.33 | 1.71 / 1.79 |
| Refuse a disabled bold toggle | µs | 0.01 / 0.01 | 0.01 / 0.01 | 0.01 / 0.02 |
| **Host insertion in report** | | Empty history | 100 entries | — |
| Insert one character via apply_host | µs | 1.13 / 1.21 | 4.21 / 4.33 | — |
| **Whole value** | | Report | 10,000 paragraphs | — |
| Update with an equal value | µs | 56.38 / 59.54 | 846.08 / 914.25 | — |
| Update with a change in the last paragraph | µs | 22.75 / 23.42 | 346.00 / 366.88 | — |
| **Lifecycle** | | Blank | Load report | — |
| Create or load an EditorState | µs | 0.25 / 0.29 | 422.25 / 453.25 | — |
| **Change events and saving** | | Note | Article | Report |
| Type a key, full queue left undrained | µs | 0.96 / 1.00 | 1.29 / 4.79 | 1.63 / 1.71 |
| Type a key and take its event | µs | 1.04 / 1.08 | 1.33 / 1.38 | 1.71 / 1.83 |
| Run, take, record and check due | µs | 1.04 / 1.08 | 1.33 / 1.38 | 1.75 / 1.88 |
| Take one event from a full queue | ns | 52 / 52 | 78 / 177 | 83 / 83 |
| Record a local event | ns | 2 / 3 | 2 / 3 | 2 / 3 |
| Record a host event | ns | 2 / 2 | 2 / 5 | 2 / 3 |
| Begin and confirm a save | ns | 5 / 5 | 5 / 5 | 5 / 5 |
| Read status | ns | 3 / 3 | 3 / 3 | 3 / 4 |
| Read close warning | ns | 2 / 3 | 2 / 3 | 2 / 3 |
| Snapshot without a document ID | µs | 0.83 / 0.83 | 9.42 / 9.63 | 107.79 / 107.96 |
| Encode the same document | µs | 0.88 / 1.00 | 9.33 / 9.46 | 108.04 / 141.88 |

Typing a single uninterrupted word took 15.13× as long for four times as many keys, rising from 25.174 ms for 25,000 keys to 380.895 ms for 100,000. Each key copies the growing paragraph. Undo of the group rose 7.86×, from 0.212 to 1.663 ms, including the release of the recorded steps. The 100,000-key typing time was within 1.1% of the earlier build in the alternating runs.

Other observed increases above fourfold for four times the input were bulk indent (4.78×), underline toggle (4.52×), heading and code conversion (4.38× each), undo of code conversion (4.35×), redo and undo of select-all deletion (4.32× and 4.27×), undo of emoji Delete and Backspace (4.25× and 4.18×), isolated edits at depth 10,000 (4.12×), list numbering (4.10×) and underline coverage (4.05×). Creating the state grew 4.00× and select-all deletion grew 3.54×. These are observed ratios over three sizes. Small differences from fourfold cannot establish an algorithmic growth rate.

A key in 100,000 characters took 5.50 µs plain, 16.00 µs with pending bold and 20.38 µs at a link edge. Toolbar reads ranged from 70.58 to 112.21 µs. All were below 1 ms. Chrome measured one Release checklist key including the view at **1.20 ms**. This exceeds 1 ms in that browser observation. A single key gives no distribution.

In the report, a full-queue key took 1.625 µs, a key with an immediate drain 1.709 µs and the host loop 1.750 µs. The 60-key trial never fills an initially empty 64-entry queue. Snapshot took 107.792 µs against 108.041 µs for encoding. The difference is within timing noise. Both process the whole document once per save. The native paste builds one transaction. The web adapter makes fifteen calls. Native timings exclude JavaScript, drawing and host data transfer.

#### Shared native measurements

These are release medians on the same Mac. Both builds use the same commands, documents and timers. Four other processes were using much of four cores during measurement.

| Action | Unit | b9132bd | ABI 5 | Change |
| --- | --- | ---: | ---: | ---: |
| Key in 100,000 characters | µs | 5.916 | 5.500 | -7.0% |
| Key with pending bold | µs | 16.000 | 16.000 | 0.0% |
| Key at a link edge | µs | 20.542 | 20.375 | -0.8% |
| Toolbar at a caret | µs | 70.583 | 70.583 | 0.0% |
| Toolbar over a sentence | µs | 116.125 | 112.208 | -3.4% |
| Toolbar over the report | µs | 81.375 | 84.334 | +3.6% |
| Note · Single key | µs | 0.959 | 1.041 | +8.6% |
| Note · 60 keys, per key | µs | 0.965 | 0.952 | -1.3% |
| Note · Toggle at caret and type | µs | 1.542 | 1.584 | +2.7% |
| Note · Enter then Backspace | µs | 3.208 | 3.167 | -1.3% |
| Article · Single key | µs | 1.250 | 1.291 | +3.3% |
| Article · 60 keys, per key | µs | 1.204 | 1.212 | +0.7% |
| Article · Toggle at caret and type | µs | 2.084 | 2.083 | 0.0% |
| Article · Enter then Backspace | µs | 4.250 | 4.375 | +2.9% |
| Report · Single key | µs | 1.667 | 1.667 | 0.0% |
| Report · 60 keys, per key | µs | 1.531 | 1.462 | -4.5% |
| Report · Toggle at caret and type | µs | 2.875 | 2.833 | -1.5% |
| Report · Enter then Backspace | µs | 11.374 | 11.083 | -2.6% |
| Report select all and delete | ms | 0.349 | 0.334 | -4.3% |
| Undo 16,000 keys | ms | 0.136 | 0.131 | -3.9% |
| Report host insertion | µs | 1.166 | 1.125 | -3.5% |
| Host insertion, drop 100 undo entries | µs | 4.208 | 4.209 | 0.0% |
| Equal report | µs | 55.750 | 56.375 | +1.1% |
| Report load | ms | 0.432 | 0.422 | -2.3% |
| Decode near 16 MiB | ms | 84.404 | 80.930 | -4.1% |
| Encode near 16 MiB | ms | 17.704 | 17.666 | -0.2% |

Of 206 shared rows, 21 initially moved by more than 20% in either direction. Each was rerun three times on each tree in alternating order. The native tables above use the middle median and its corresponding p95 for those rows. No shared median rose by more than 20% after these reruns. The largest increase was 18.7% for deleting 2,500 blocks. Redo of 16,000 Backspaces fell 29.5%, but the three measurements overlap. The initial runs also had different background load, including Chromium during the baseline.

| Shared row | First before / after (µs) | Three before (µs) | Three after (µs) | Change between middle runs |
| --- | ---: | ---: | ---: | ---: |
| bulk code 10000 | 19680.500 / 10452.959 | 9935.917, 10074.333, 9774.625 | 10015.083, 10233.459, 10333.375 | +3.0% |
| bulk code 5000 | 11872.666 / 5081.750 | 4676.125, 4647.041, 4796.958 | 4681.042, 4909.709, 4878.041 | +4.3% |
| bulk enter 5000 | 61.666 / 44.500 | 46.917, 47.208, 44.500 | 47.958, 48.458, 45.500 | +2.2% |
| bulk heading 10000 | 10985.125 / 7048.958 | 6981.459, 6912.334, 6940.500 | 7056.709, 7384.459, 6737.708 | +1.7% |
| bulk heading 2500 | 2267.917 / 1568.416 | 1577.167, 1630.250, 1524.667 | 1609.750, 1929.708, 1545.500 | +2.1% |
| bulk heading 5000 | 6225.959 / 3594.667 | 3289.417, 3370.000, 3227.416 | 3264.375, 3389.709, 3268.916 | -0.6% |
| bulk toggle 10000 | 11045.709 / 8400.208 | 8415.042, 8714.333, 8321.875 | 8380.000, 18999.208, 8235.875 | -0.4% |
| bulk toggle 5000 | 6659.916 / 4004.083 | 4045.458, 4015.791, 3689.042 | 4283.958, 4151.208, 4158.584 | +3.6% |
| bulk undocode 10000 | 14631.250 / 8580.083 | 8618.875, 8402.959, 8185.542 | 8561.667, 8877.292, 8446.709 | +1.9% |
| delete 10000 | 6958.375 / 8632.417 | 6932.333, 7099.750, 6878.791 | 6838.667, 7034.459, 6867.750 | -0.9% |
| delete 5000 | 3314.708 / 4044.167 | 3214.292, 3420.125, 3284.209 | 3282.125, 3411.084, 3301.916 | +0.5% |
| encode near limit | 34153.042 / 16965.625 | 17703.583, 17693.959, 17757.833 | 17664.541, 17763.708, 17665.917 | -0.2% |
| join 10000 | 3459.375 / 1117.709 | 1126.917, 1118.875, 1124.750 | 1141.292, 1129.209, 1124.584 | +0.4% |
| redo backspace 16000 | 5.250 / 3.917 | 5.083, 6.333, 6.208 | 6.833, 4.375, 3.250 | -29.5% |
| redo typing 1000 | 7.625 / 6.083 | 6.083, 6.667, 5.916 | 5.667, 4.834, 5.375 | -11.6% |
| type long 100000 | 642413.958 / 376807.875 | 376219.416, 376982.584, 381098.792 | 377204.167, 380894.708, 386492.833 | +1.0% |
| type long 25000 | 32609.209 / 25529.667 | 24763.000, 24741.875, 24632.458 | 25173.500, 32083.750, 25096.208 | +1.7% |
| type long 50000 | 144405.917 / 64085.333 | 62519.458, 62598.625, 62089.208 | 66158.916, 63494.667, 62910.041 | +1.6% |
| undo 10000 | 10549.459 / 7693.334 | 7529.542, 7525.875, 7499.500 | 7544.375, 7707.791, 7484.917 | +0.2% |
| undo 5000 | 4651.750 / 3590.833 | 3562.583, 3624.542, 3447.833 | 3599.000, 3461.625, 3573.667 | +0.3% |
| undo long 100000 | 3261.875 / 1684.709 | 1754.208, 1690.500, 1672.666 | 1663.250, 1651.292, 1672.625 | -1.6% |

The alternating runs give the spread on this machine. They do not isolate a cause for any difference.

## Features

Checked 2027-01-01 against [Phases 1–4](../requirements.md). The engine column records what works in this build. **Partly** includes features that still need host support, such as opening checked links, navigation across wrapped lines in a production view and handling application suspension. The playground now includes block and list controls, task checkboxes, a link dialog, feature switches and a Save tab with a simulated server.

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
| P2-05 Keep provisional input separate from saved edits | yes | not checked | not checked | not checked | not checked | not checked |
| P2-06 Core inline marks | yes | partly[^qf] | partly[^pc] | plugin[^tp] | partly[^lp] | partly[^sn] |
| P2-07 Links | partly | partly[^qf] | plugin[^pc] | plugin[^tp] | plugin[^lp] | partly[^sn] |
| P2-08 Paragraphs, headings, quotes, code blocks and dividers | yes | partly[^qf] | plugin[^pc] | plugin[^tp] | partly[^lp] | partly[^sn] |
| P2-09 Lists and tasks | yes | partly[^qf] | partly[^pc] | plugin[^tp] | plugin[^lp] | not checked |
| P2-10 Undo and redo | yes | yes[^qh] | plugin[^pc] | plugin[^tp] | plugin[^lh] | plugin[^sh] |
| P2-11 Independent editors, controlled updates and disposal | partly | partly[^q] | partly[^pv] | partly[^t] | partly[^l] | partly[^sv] |
| P2-12 Independent controls for UI, permissions and stored data | partly | partly[^qf] | not checked | partly[^tu] | partly[^lv] | not checked |
| P3-01 Lossless persistence contract | yes, versioned canonical bytes, change ID and optional host ID[^brsave] | Delta via getContents and setContents[^qsave] | Node JSON with a matching schema[^psave] | getJSON and setContent with matching extensions[^tsave] | EditorState JSON with registered nodes[^lsave] | host serializes and restores children[^ssave] |
| P3-02 Committed change events | yes, bounded queue with origin, base, resulting ID and count[^brsave] | text-change gives Delta, previous Delta and source[^qsave] | dispatchTransaction receives a transaction with steps, selection and metadata[^psave] | update gives editor, transaction and appended transactions[^tsave] | update listener gets current and previous state, dirty nodes and tags[^lsave] | onChange receives an optional operation, React onValueChange gets children[^ssave] |
| P3-03 Save lifecycle states | yes, six states, explicit or debounced, stale results ignored[^brsave] | host tracks saves[^qsave] | host or plugin tracks saves[^psave] | host or extension tracks saves[^tsave] | host tracks saves[^lsave] | host tracks saves[^ssave] |
| P3-04 Failure and suspension safety | partly, retry, copy, warning and synchronous snapshot[^brsave] | host handles failures and suspension[^qsave] | host handles failures and suspension[^psave] | host handles failures and suspension[^tsave] | host handles failures and suspension[^lsave] | host handles failures and suspension[^ssave] |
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

The save rows cover the [pinned packages](../compare/package.json) and their public interfaces. Each peer exposes content and change notifications. None of the compared packages supplies a saved baseline, a persistence dirty flag, autosave or a save failure and suspension policy. Lexical’s dirty nodes describe reconciliation. These findings do not cover third-party plugins or hosted services.

Bloody Rich Text keeps the host ID separately and reads it when draining. At 64 queued events further changes fold into the newest entry. On WebAssembly the host assembles the snapshot with serialized reads. The playground simulates writes in memory. Durable draft recovery (P3-05), conflict resolution (P3-06) and application lifecycle handling in a Blood host (P4-03) remain open.

Permission and visibility checks are independent. The playground exercises disabled and hidden shortcuts while keeping existing formatting. Paste filtering waits for P3-10. The playground can create, edit, remove and open checked links. A default product interface for links waits for P4-06.

The sources below describe web capabilities. For instance, a read-only view can stop typing without blocking programmatic edits. Composition events show that an editor can detect input in progress. They do not establish how it saves that input. Slate’s custom formats and draft example require application code. Device parity and host storage guarantees need separate evidence.

[^brsave]: [Snapshot contract and transitions](persistence.md), [change events](editing.md#change-events) and [ABI 5](bridge.md#change-events-and-saving).
[^qsave]: `quill@2.0.3`, `core/quill.js` (getContents, setContents and modify at lines 279, 401 and 527–555) and `core/emitter.js`. Silent sources skip text-change but still emit editor-change.
[^psave]: `prosemirror-model@1.26.0/src/node.ts` (319–345), `prosemirror-view@1.46.0/src/index.ts` (481–483, 803), `prosemirror-state@1.4.4/src/transaction.ts` and `prosemirror-transform@1.14.0/src/transform.ts` (docChanged). The host can filter selection-only dispatches.
[^tsave]: `@tiptap/core@3.35.4/src/Editor.ts` (730–778, 809), `src/commands/setContent.ts` and `@tiptap/starter-kit@3.35.4/src/starter-kit.ts`. In the dispatch path, preventUpdate or an unchanged document suppresses update.
[^lsave]: `lexical@0.54.0/src/LexicalEditor.ts` (593–643, 1375, 1923) and `src/LexicalEditorState.ts` (319–349). The listener reports one reconciliation, which may combine updates.
[^ssave]: `slate@0.148.6/dist/interfaces/editor.d.ts` (11–30), `dist/index.js` (3428–3431) and `slate-react@0.148.2/dist/index.js` (5465–5481). React distinguishes value changes from selection changes.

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
