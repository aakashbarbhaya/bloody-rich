# Comparison with other web editors

The [playground](playground.md) edits through WebAssembly ABI 6. The size table separates the reusable engine from the playground download. The speed tables exclude rendering. The [feature table](#features) describes the capabilities tested.

Measured 2027-01-01 with Node v26.13.0 on macOS arm64. Blood 0.0.26 built this Mac’s native benchmarks and playground. The native baseline is the saved ABI 5 run of `a265b99`. Only flagged rows were remeasured against an export of `e9fcedf`. The current tree adds revision checks, draft recovery and read-only sessions.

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
| Bloody Rich Text (Wasm) | Model, codec, Unicode, commands, history and proof bridge | 715.9 KB | 238.2 KB | 179.4 KB |
| Bloody Rich Text (JS) | bridge.mjs and status.mjs | 13.1 KB | 4.4 KB | 3.8 KB |

A page using Bloody Rich Text needs both rows. The rows include commands and undo history and exclude the playground view and toolbar.

The other browser entries include editing and history. Quill uses Snow, Lexical runs without React, and TipTap includes ProseMirror. Slate supplies the editing primitives and leaves formatting and list behavior to the app. Slate-core is an alternative without the view. CSS, fonts and app controls are excluded.

### Playground download before and after ABI 6

| Files | Mac build | Raw bytes | gzip bytes | Brotli bytes |
| --- | --- | ---: | ---: | ---: |
| Wasm | ABI 5 | 673,175 | 224,758 | 169,623 |
| Wasm | ABI 6 | 715,879 | 238,191 | 179,381 |
| Whole playground | ABI 5 | 787,947 | 261,985 | 201,239 |
| Whole playground | ABI 6 | 833,322 | 276,355 | 211,904 |

These macOS arm64 totals include the module, HTML, icon, CSS, unbundled JavaScript and samples. Each file was compressed separately. The totals exclude HTTP headers, caching and network latency.

The workflow builds on Linux. The live page at `a265b99` served a 689,794-byte module (231,281 with gzip). At `430cb90`, with proof ABI 6, it serves 734,653 bytes (245,086 with gzip), 6.5% more, measured from the live page after the push.

## Speed

A fixed seed generates each document. The report approximates 50 pages. The multilingual case mixes scripts in the surrounding text and the sentence being formatted. Each of the four main typing trials enters the same 60 English characters.

Engine packages include prosemirror-model 1.26.0, prosemirror-state 1.4.4, prosemirror-transform 1.14.0, prosemirror-history 1.5.3, prosemirror-schema-basic 1.2.5, prosemirror-schema-list 1.6.1, lexical 0.54.0, @lexical/headless 0.54.0, @lexical/history 0.54.0, @lexical/list 0.54.0, @lexical/link 0.54.0, @lexical/rich-text 0.54.0, slate 0.148.6, slate-history 0.148.5.

Medians of 31 samples after 12 warm-ups per document and engine. A microsecond (µs) is one thousandth of a millisecond. Small differences (about 20% or less) can be noise.

Quill needs a page. TipTap uses ProseMirror. All four engines track selections and history. Bloody Rich Text calls the editing state through WebAssembly ABI 6. Only its adapter measures taking a change and reading save status after one key. A dash means that trial was omitted.

The engines load their own JSON and save it again. Bloody Rich Text takes UTF-8 bytes and validates them, ProseMirror checks its schema, Lexical parses and sets state, and Slate normalizes the parsed document.

Word counts use spaces, including in mixed scripts. Each text block, heading or list item counts once. Six backward deletions remove “garden”. ProseMirror and headless Lexical use explicit one-letter ranges. Slate uses its character command. Bloody Rich Text pastes eight paragraphs with eight insertions and seven splits because newlines create hard breaks. The other engines paste them in one operation. Undo includes every group needed to restore the original text, including the history reads between groups for Bloody Rich Text. Middle positions are prepared before timing. Checks of the saved content run outside the timer.

### note (150 words, 3 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 8.00 µs | 52.6 µs | 8.54 µs | 52.0 µs |
| Save JSON | 5.71 µs | 5.17 µs | 1.92 µs | 1.79 µs |
| Type 60 characters, per key | 3.55 µs | 3.33 µs | 1.81 µs | 21.5 µs |
| Type one key, take event and read save status | 7.54 µs | — | — | — |
| Delete a word backwards | 23.5 µs | 100.8 µs | 18.0 µs | 537.7 µs |
| Bold a sentence and clear | 12.6 µs | 47.6 µs | 12.5 µs | 270.3 µs |
| Split and rejoin | 16.2 µs | 73.3 µs | 10.9 µs | 247.8 µs |
| Paste 500 words | 99.5 µs | 77.5 µs | 18.0 µs | 270.6 µs |
| Select all and delete | 14.7 µs | 59.0 µs | 6.04 µs | 279.9 µs |
| Undo deletion | 10.6 µs | 8.08 µs | 2.46 µs | 106.2 µs |
| Undo 200 typed characters | 139.1 µs | 7.79 µs | 4.25 µs | 1.20 ms |

This short note uses paragraphs, bold and italic in all four engines. These medians exclude rendering and input events.

### article (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 54.7 µs | 533.8 µs | 79.6 µs | 365.2 µs |
| Save JSON | 26.7 µs | 70.7 µs | 37.4 µs | 9.33 µs |
| Type 60 characters, per key | 3.26 µs | 12.8 µs | 1.54 µs | 21.7 µs |
| Type one key, take event and read save status | 8.83 µs | — | — | — |
| Delete a word backwards | 22.1 µs | 169.8 µs | 15.5 µs | 489.0 µs |
| Bold a sentence and clear | 13.0 µs | 80.0 µs | 18.0 µs | 257.4 µs |
| Split and rejoin | 19.9 µs | 109.1 µs | 21.0 µs | 240.7 µs |
| Paste 500 words | 98.8 µs | 103.6 µs | 27.7 µs | 258.1 µs |
| Select all and delete | 58.3 µs | 463.8 µs | 8.79 µs | 792.5 µs |
| Undo deletion | 49.4 µs | 19.0 µs | 4.46 µs | 670.0 µs |
| Undo 200 typed characters | 120.3 µs | 37.4 µs | 6.17 µs | 1.23 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.

### report (25,000 words, 400 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 696.0 µs | 5.91 ms | 915.2 µs | 4.55 ms |
| Save JSON | 285.1 µs | 898.3 µs | 423.3 µs | 115.5 µs |
| Type 60 characters, per key | 3.68 µs | 41.1 µs | 2.97 µs | 30.8 µs |
| Type one key, take event and read save status | 13.7 µs | — | — | — |
| Delete a word backwards | 26.0 µs | 340.2 µs | 36.7 µs | 578.2 µs |
| Bold a sentence and clear | 18.3 µs | 194.3 µs | 50.4 µs | 342.0 µs |
| Split and rejoin | 50.4 µs | 254.7 µs | 56.2 µs | 355.8 µs |
| Paste 500 words | 161.9 µs | 167.0 µs | 65.7 µs | 360.0 µs |
| Select all and delete | 515.6 µs | 4.92 ms | 14.9 µs | 7.31 ms |
| Undo deletion | 443.9 µs | 56.0 µs | 14.4 µs | 7.84 ms |
| Undo 200 typed characters | 127.0 µs | 105.0 µs | 24.1 µs | 1.25 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.

### multilingual (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 72.3 µs | 531.9 µs | 87.7 µs | 390.3 µs |
| Save JSON | 31.2 µs | 92.2 µs | 57.0 µs | 31.0 µs |
| Type 60 characters, per key | 3.17 µs | 12.4 µs | 1.92 µs | 22.5 µs |
| Type one key, take event and read save status | 7.38 µs | — | — | — |
| Delete a word backwards | 21.1 µs | 153.5 µs | 14.9 µs | 490.1 µs |
| Bold a sentence and clear | 11.1 µs | 82.3 µs | 17.4 µs | 259.0 µs |
| Split and rejoin | 15.9 µs | 110.6 µs | 13.9 µs | 232.8 µs |
| Paste 500 words | 92.2 µs | 91.2 µs | 20.8 µs | 257.2 µs |
| Select all and delete | 48.7 µs | 402.2 µs | 6.92 µs | 729.4 µs |
| Undo deletion | 41.1 µs | 21.6 µs | 3.79 µs | 659.9 µs |
| Undo 200 typed characters | 113.0 µs | 38.8 µs | 5.42 µs | 1.21 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access. Latin, Devanagari, Arabic, Chinese, Thai and emoji share these paragraphs.

### Stress test — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| 10,000 × 100 characters · Load JSON | 6.91 ms | 52.36 ms | 5.30 ms | 32.89 ms |
| 10,000 × 100 characters · Save JSON | 2.52 ms | 8.54 ms | 1.17 ms | 736.6 µs |
| 10,000 × 100 characters · Insert one character | 40.0 µs | 960.3 µs | 59.1 µs | 250.5 µs |
| 10,000 × 100 characters · Type one key, take event and read save status | 37.0 µs | — | — | — |
| 1 × 100,000 characters · Insert one character | 8.71 µs | 98.4 µs | 7.54 µs | 24.6 µs |
| 1 × 100,000 characters · Type one key, take event and read save status | 11.1 µs | — | — | — |
| 1 × 100,000 characters · Bold 1,000 characters and clear | 20.0 µs | 70.6 µs | 14.1 µs | 186.8 µs |

These extremes use identical short paragraphs or one very long paragraph. They show what happens at unusual sizes. They exclude layout and painting.

CMP-02 in Phase 4 will measure whole-editor keystroke latency in a browser.

### Bloody Rich Text natively

Native release build on macOS arm64, Blood 0.0.26. Each cell gives the median and p95. Group headers identify the three inputs. All timings exclude rendering. The native stories preserve the earlier paragraph, bold and italic baseline. They use the words and edit positions of the web stories. The web adapter also represents headings, lists and links.

Setup applies extra formatting or block kinds outside the timer. The three-paragraph note gains eight items for the ten-item indent and outdent trials. Bulk indent has one extra parent. The report toolbar trial selects all text. The caret and sentence trials use 100,000 characters in 1,000 alternating runs. Each toolbar trial times five mark coverage reads, one selected-link read and thirteen permission checks together. The refusal timer averages 128 calls per sample. The host insertion drops either zero or 100 undo entries. Whole-document updates receive a prepared copy and include its disposal on equality. For a change, the caller drops the returned document outside the timer.

The full-queue key follows 32 insert/delete pairs and a history clear, with the original text and caret restored. The drain and host-loop trials start with an empty queue. A take sample averages eight independent full queues. Controller-only samples average 128 prepared controllers. The host loop includes checking the deadline. Snapshot and encode use the same document, with no host ID. Their timers exclude disposal.

The first benchmark attempt stopped at the save-status timing assertion. The status and warning timers now retain the entire 128-call batch until rendering to avoid rounding short reads down to zero. Both sides of a paired rerun use this timing method.

The draft trials add account `owner`, document ID `notes` and revision `r1`. Wrapping reads an existing snapshot. The combined trial takes it inside the timer. The bare load and draft decode use the same document. Verdict, rebase and refused-key samples each average 128 calls.

| Action | Unit | A | B | C |
| --- | --- | ---: | ---: | ---: |
| **Median / p95** | | Note | Article | Report |
| Type a sentence, per key | µs | 0.92 / 1.36 | 1.14 / 1.15 | 1.43 / 1.91 |
| Delete “garden” with six Backspaces | µs | 6.63 / 20.29 | 7.96 / 8.08 | 9.25 / 20.29 |
| Bold a sentence and clear | µs | 2.83 / 3.04 | 3.38 / 3.46 | 4.13 / 4.29 |
| Enter then Backspace | µs | 3.17 / 3.25 | 4.33 / 5.92 | 10.67 / 10.88 |
| Insert 500 words in eight paragraphs | µs | 6.83 / 7.04 | 7.96 / 8.04 | 11.17 / 11.42 |
| Select all and delete | µs | 3.13 / 3.21 | 22.96 / 23.38 | 323.75 / 352.46 |
| Undo deletion | µs | 1.83 / 1.88 | 18.04 / 18.58 | 274.13 / 289.79 |
| Undo 200 typed characters | µs | 30.00 / 32.75 | 34.00 / 35.00 | 34.25 / 41.38 |
| Move by word through one paragraph | µs | 7.00 / 7.08 | 13.38 / 13.88 | 16.29 / 16.38 |
| Move by cluster into the next block | µs | 0.13 / 0.17 | 0.21 / 0.21 | 0.33 / 0.33 |
| **Paragraphs** | | 2,500 | 5,000 | 10,000 |
| Create state with consecutive IDs | ms | 0.026 / 0.028 | 0.058 / 0.099 | 0.112 / 0.172 |
| Select all and delete | ms | 1.626 / 2.091 | 3.369 / 3.775 | 7.062 / 7.685 |
| Undo | ms | 1.745 / 1.858 | 3.585 / 3.642 | 7.373 / 7.891 |
| Redo | ms | 1.374 / 1.480 | 2.723 / 2.941 | 6.010 / 9.127 |
| Split 1,000 blocks | ms | 1.363 / 1.487 | 1.340 / 1.454 | 1.490 / 1.673 |
| Join 1,000 pairs | ms | 1.152 / 1.410 | 1.086 / 1.449 | 1.115 / 1.241 |
| **Keys in a 20,000-character paragraph** | | 1,000 | 4,000 | 16,000 |
| Undo typing | ms | 0.015 / 0.017 | 0.041 / 0.056 | 0.143 / 0.174 |
| Redo typing | ms | 0.007 / 0.008 | 0.008 / 0.010 | 0.011 / 0.013 |
| Undo backspace | ms | 0.018 / 0.024 | 0.067 / 0.074 | 0.244 / 0.267 |
| Redo backspace | ms | 0.007 / 0.008 | 0.004 / 0.004 | 0.006 / 0.010 |
| Undo delete | ms | 0.023 / 0.034 | 0.065 / 0.071 | 0.233 / 0.250 |
| Redo delete | ms | 0.007 / 0.011 | 0.003 / 0.004 | 0.004 / 0.005 |
| **Family emoji deleted** | | 1,000 | 2,000 | 4,000 |
| Undo backspace | ms | 0.033 / 0.038 | 0.066 / 0.082 | 0.147 / 0.576 |
| Undo delete | ms | 0.038 / 0.110 | 0.069 / 0.194 | 0.137 / 0.171 |
| **Characters** | | 25,000 | 50,000 | 100,000 |
| Next word end, one run | µs | 110.58 / 112.71 | 225.17 / 254.08 | 451.38 / 495.96 |
| Previous word start, one run | µs | 115.67 / 120.79 | 231.21 / 254.63 | 463.29 / 482.71 |
| Next word end, 1,000 runs | µs | 116.92 / 120.00 | 235.25 / 254.88 | 470.50 / 508.96 |
| Previous word start, 1,000 runs | µs | 122.13 / 185.92 | 238.17 / 281.83 | 460.33 / 487.00 |
| Split one paragraph | µs | 4.17 / 4.58 | 8.79 / 8.88 | 14.75 / 14.88 |
| Rejoin it | µs | 2.83 / 3.13 | 7.17 / 7.29 | 6.71 / 35.67 |
| Type one word, whole group | ms | 24.868 / 24.957 | 62.463 / 63.758 | 365.377 / 368.630 |
| Undo that group | ms | 0.225 / 0.415 | 0.556 / 0.600 | 1.883 / 2.388 |
| **Isolated edits** | | 5,000 | 10,000 | 20,000 |
| Record at depth 10,000 | ms | 2.706 / 2.879 | 5.593 / 6.072 | 12.350 / 16.012 |
| **One key in 100,000 characters** | | History on | Limits zero | — |
| Type one character | µs | 6.00 / 6.38 | 5.29 / 5.46 | — |
| **Middle of 10,000 paragraphs** | | Enter | Backspace | — |
| One command | µs | 113.00 / 139.25 | 74.63 / 111.29 | — |
| **Read and load** | | Current | — | — |
| Previous cluster at 100,000 bytes in 1,000 runs | µs | 6.51 / 6.53 | — | — |
| Decode just under 16 MiB | ms | 82.420 / 133.810 | — | — |
| Encode just under 16 MiB | ms | 16.661 / 17.500 | — | — |
| **Formatting and lists** | | Note | Article | Report |
| Toggle at a caret and type one key | µs | 1.50 / 1.54 | 2.00 / 2.04 | 2.75 / 2.88 |
| Type at the trailing edge of a link | µs | 1.71 / 1.75 | 1.96 / 2.13 | 2.42 / 2.54 |
| Toggle bold on a sentence | µs | 1.25 / 1.29 | 1.63 / 2.08 | 2.04 / 2.13 |
| Toggle underline on all text | µs | 2.75 / 2.79 | 32.08 / 33.29 | 465.13 / 530.67 |
| Clear formatting on a sentence | µs | 1.67 / 1.75 | 2.08 / 2.17 | 2.54 / 2.63 |
| Clear formatting on all text | µs | 3.54 / 3.63 | 41.92 / 59.00 | 575.50 / 689.42 |
| Set link on a sentence | µs | 1.88 / 1.96 | 2.21 / 2.29 | 2.79 / 2.83 |
| Remove link on a sentence | µs | 2.38 / 2.46 | 2.75 / 2.83 | 3.38 / 3.46 |
| One heading and back | µs | 1.75 / 1.88 | 2.17 / 2.25 | 2.79 / 3.21 |
| One code block and back | µs | 6.08 / 7.25 | 8.29 / 11.29 | 8.71 / 8.96 |
| Convert all blocks to numbered items | µs | 1.75 / 1.83 | 18.08 / 18.21 | 263.54 / 326.08 |
| Enter at end of heading | µs | 1.83 / 1.92 | 2.54 / 2.67 | 6.42 / 6.54 |
| Indent ten items | µs | 4.50 / 4.63 | 6.42 / 6.63 | 8.21 / 12.42 |
| Outdent ten items | µs | 5.04 / 5.17 | 7.17 / 7.50 | 8.29 / 8.46 |
| Check a task | µs | 0.92 / 0.96 | 1.13 / 1.17 | 1.50 / 1.67 |
| Number the whole list | µs | 0.33 / 0.38 | 2.50 / 2.50 | 42.08 / 54.75 |
| **Selected blocks** | | 2,500 | 5,000 | 10,000 |
| Toggle underline | ms | 1.961 / 2.066 | 4.068 / 4.557 | 8.836 / 9.524 |
| Read underline coverage | ms | 0.144 / 0.181 | 0.292 / 0.352 | 0.599 / 0.672 |
| Convert to headings | ms | 1.579 / 1.684 | 3.435 / 4.042 | 7.231 / 8.232 |
| Convert to code | ms | 2.378 / 2.862 | 4.952 / 5.437 | 10.205 / 11.111 |
| Undo conversion to code | ms | 1.872 / 2.061 | 4.197 / 8.079 | 8.781 / 13.422 |
| Indent selected items | ms | 1.536 / 1.911 | 3.163 / 3.307 | 6.751 / 7.251 |
| Number all items | ms | 0.144 / 0.161 | 0.288 / 0.339 | 0.589 / 0.643 |
| Enter in middle item | µs | 31.79 / 33.50 | 47.50 / 95.75 | 126.67 / 167.04 |
| Backspace at start of middle item | µs | 1.75 / 18.50 | 1.79 / 3.58 | 2.25 / 16.38 |
| **One key in 100,000 characters** | | Pending bold | Link edge | — |
| Type one character | µs | 15.29 / 15.67 | 21.08 / 22.29 | — |
| **Toolbar reads** | | Caret | Selection | Whole report |
| Five coverages, selected link and 13 permissions | µs | 67.50 / 72.21 | 114.04 / 165.46 | 79.04 / 80.13 |
| **Instances and policies** | | Note | Article | Report |
| Type one key via EditorState.run | µs | 0.96 / 1.04 | 1.29 / 1.67 | 1.63 / 1.75 |
| Type one key via Editor.run | µs | 1.00 / 1.04 | 1.25 / 1.33 | 1.54 / 4.17 |
| Type with all core features disabled | µs | 0.96 / 1.00 | 1.21 / 1.25 | 1.63 / 1.71 |
| Refuse a disabled bold toggle | µs | 0.01 / 0.01 | 0.01 / 0.01 | 0.01 / 0.01 |
| **Host insertion in report** | | Empty history | 100 entries | — |
| Insert one character via apply_host | µs | 1.08 / 1.17 | 4.04 / 4.33 | — |
| **Whole value** | | Report | 10,000 paragraphs | — |
| Update with an equal value | µs | 53.71 / 54.17 | 841.13 / 982.83 | — |
| Update with a change in the last paragraph | µs | 21.79 / 22.13 | 330.46 / 372.17 | — |
| **Lifecycle** | | Blank | Load report | — |
| Create or load an EditorState | µs | 0.25 / 0.29 | 417.04 / 462.29 | — |
| **Change events and saving** | | Note | Article | Report |
| Type a key, full queue left undrained | µs | 0.92 / 0.96 | 1.21 / 1.33 | 1.54 / 1.58 |
| Type a key and take its event | µs | 1.00 / 1.04 | 1.21 / 1.25 | 1.63 / 1.88 |
| Run, take, record and check due | µs | 0.96 / 1.00 | 1.21 / 1.29 | 1.63 / 1.71 |
| Take one event from a full queue | ns | 52 / 52 | 72 / 78 | 78 / 140 |
| Record a local event | ns | 2 / 2 | 2 / 2 | 2 / 2 |
| Record a host event | ns | 2 / 2 | 2 / 2 | 2 / 2 |
| Begin and confirm a save | ns | 4 / 5 | 5 / 5 | 4 / 5 |
| Read status | ns | 1.63 / 1.63 | 1.63 / 1.63 | 1.63 / 1.63 |
| Read close warning | ns | 1.30 / 1.30 | 1.30 / 1.30 | 1.30 / 1.30 |
| Snapshot without a document ID | µs | 0.83 / 0.83 | 9.17 / 51.33 | 98.96 / 109.29 |
| Encode the same document | µs | 0.79 / 0.92 | 9.00 / 9.25 | 99.00 / 137.46 |
| **Drafts, revisions and read-only** | | Note | Article | Report |
| Encode draft from an existing snapshot | µs | 0.13 / 0.13 | 0.50 / 0.50 | 6.58 / 6.63 |
| Take snapshot and encode draft | µs | 0.96 / 1.00 | 9.75 / 9.88 | 104.33 / 131.96 |
| Load the snapshot bytes | µs | 2.79 / 3.38 | 54.75 / 185.38 | 418.00 / 446.29 |
| Decode draft including document load | µs | 4.08 / 4.25 | 40.67 / 40.96 | 555.58 / 602.46 |
| Check matching draft scope | ns | 7 / 8 | 7 / 7 | 7 / 7 |
| Rebase to a different revision | ns | 5 / 5 | 5 / 6 | 5 / 5 |
| Refuse one key in a read-only session | ns | 12 / 12 | 12 / 13 | 12 / 13 |

In note, article and report order, snapshots took 0.833 µs, 9.167 µs, 98.959 µs. Wrapping existing snapshots took 0.125 µs, 0.500 µs, 6.583 µs. Taking and wrapping together took 0.958 µs, 9.750 µs, 104.333 µs. Bare loads took 2.791 µs, 54.750 µs, 418.000 µs and decoding the records took 4.083 µs, 40.667 µs, 555.583 µs. These rows measure the envelope and validation work in memory. They exclude host storage and I/O. The article’s bare load was slower than decoding the draft in these separate samples. Its wide p95 makes subtraction a poor estimate of header cost.

Begin and confirmation took 4 ns, 5 ns, 4 ns with short revisions. The controller test measures zero heap allocations while moving already-owned revisions of 250 to 256 bytes through the controller. Creating the tokens is outside that test. Writable keys took 0.959 µs, 1.292 µs, 1.625 µs and refusals took 12 ns, 12 ns, 12 ns. The writable row includes editing and history. A refused key exits before either.

Typing 25,000 characters as one word took 24.868 ms. Typing 100,000 took 365.377 ms, or 14.69 times as long. Each key copies its growing paragraph. Undoing that group took 0.225 and 1.883 ms respectively.

Several other times grew a little faster than the input. With four times as many paragraphs, creating state, deleting all text, undoing and redoing grew 4.23–4.37×. Bulk formatting, coverage and list operations grew 4.10–4.69×. Undoing emoji backspaces grew 4.41×, and recording edits at the history depth limit grew 4.56×. Word reads that exceeded the input ratio grew 4.01–4.08×. Among the stories, toggling underline on all text grew 169.1× between the note and report, with 166.7× the word count. These are observed ratios across three sizes. They cannot establish an asymptotic rate.

A single key in 100,000 characters took 6.000 µs plain, 15.292 µs with pending bold and 21.084 µs at a link edge. Chrome measured **1.40 ms** for one Release checklist key including the view. A separate Chrome run typed into the same paragraph for 60 warm-up keys and 200 measured keys. The median was 1.90 ms, the p95 was 3.10 ms, and 170 of the 200 keys exceeded 1 ms. The clock ran from capture to bubbling of `beforeinput`. It excludes the time until the frame appears. Another program's tests were running on the Mac, and a run's median depends on what ran beside it: twelve alternating runs of the same probe (`.agent/tools/lead/key-probe.mjs`: 60 warm-up keys, 200 measured) on the page of the last chunk and on this one gave medians of 1.0, 1.0, 1.0, 1.2, 2.3, 2.1, 1.2, 3.1, 2.2, 2.0, 2.2 and 2.1 ms for the old page and 1.8, 1.9, 1.8, 3.1, 3.0, 2.1, 3.1, 1.3, 3.1, 1.3, 2.2 and 1.3 ms for the new one. The quietest runs were 1.0 ms and 1.3 ms. A sampling profile of the two pages gave the same time in every function of the page, within 2% (`toolbar` 0.62 and 0.63 ms, the Save tab's update 0.26 and 0.27 ms under the profiler).

#### Shared native measurements

The saved run had a load of 11 to 14 and four unrelated shells using a core each. This Mac’s one-minute load was 3.76 at the start of the native run. The fuzz run and injection sweep had finished. WindowServer, the T3 renderer and an existing virtual machine were active. Another project’s Node and headless Chromium processes had been running when the first attempt stopped at the timing assertion. The three alternating runs started at loads of 9.19 / 8.13, 10.25 / 8.54, 7.62 / 6.92 (old / new). Size and web runs started at 7.84 and 8.09.

| Action | ABI 5 (µs) | ABI 6 (µs) | Change |
| --- | ---: | ---: | ---: |
| Key in 100,000 characters | 5.500 | 6.000 | +9.1% |
| Key with pending bold | 16.000 | 15.292 | -4.4% |
| Key at a link edge | 20.375 | 21.084 | +3.5% |
| Toolbar at a caret | 70.583 | 67.500 | -4.4% |
| Toolbar over a sentence | 112.208 | 114.042 | +1.6% |
| Toolbar over the report | 84.334 | 79.042 | -6.3% |
| Note · Single key | 1.041 | 0.959 | -7.9% |
| Note · 60 keys, per key | 0.952 | 0.923 | -3.0% |
| Note · Toggle at caret and type | 1.584 | 1.500 | -5.3% |
| Note · Enter then Backspace | 3.167 | 3.167 | +0.0% |
| Note · Key, record and check due | 1.042 | 0.958 | -8.1% |
| Note · Begin and confirm | 0.005 | 0.004 | -20.0% |
| Note · Take a snapshot | 0.833 | 0.833 | +0.0% |
| Article · Single key | 1.291 | 1.292 | +0.1% |
| Article · 60 keys, per key | 1.212 | 1.136 | -6.3% |
| Article · Toggle at caret and type | 2.083 | 2.000 | -4.0% |
| Article · Enter then Backspace | 4.375 | 4.334 | -0.9% |
| Article · Key, record and check due | 1.333 | 1.208 | -9.4% |
| Article · Begin and confirm | 0.005 | 0.005 | +0.0% |
| Article · Take a snapshot | 9.417 | 9.167 | -2.7% |
| Report · Single key | 1.667 | 1.625 | -2.5% |
| Report · 60 keys, per key | 1.462 | 1.434 | -1.9% |
| Report · Toggle at caret and type | 2.833 | 2.750 | -2.9% |
| Report · Enter then Backspace | 11.083 | 10.667 | -3.8% |
| Report · Key, record and check due | 1.750 | 1.625 | -7.1% |
| Report · Begin and confirm | 0.005 | 0.004 | -20.0% |
| Report · Take a snapshot | 107.792 | 98.959 | -8.2% |

These medians compare public calls, excluding rendering. The begin and confirm row now includes moving an owned revision. The tests use separate calls to create revisions.

Of 239 shared rows, 15 initially moved more than 20% in either direction. Each was rerun three times on each tree in alternating order. The native tables above use the middle median and its corresponding p95 for those rows. One row was still more than 20% slower after those three: redoing the group of 16,000 Backspaces, 4.208 against 6.208 µs (+47.5%), with ranges that overlap. It was then run seven more times on each tree, alternating. The old tree gave 3.708, 6.583, 6.625, 6.459, 5.750, 5.834 and 6.292 µs (median 6.292), the new one 5.209, 5.875, 4.292, 3.667, 3.584, 5.500 and 6.875 µs (median 5.209). The row moves between about 3.6 and 6.9 µs on both trees, so no shared row is slower. The 16,000 figure counts the recorded edits replayed in one group.

| Shared row | First before / after (µs) | Three before (µs) | Three after (µs) | Change between middle runs |
| --- | ---: | ---: | ---: | ---: |
| `article_page` | 8.500 / 22.750 | 9.375 / 8.417 / 8.041 | 8.541 / 7.875 / 7.958 | -5.5% |
| `article_save_local` | 0.002 / 0.001 | 0.002 / 0.002 / 0.003 | 0.002 / 0.002 / 0.003 | +0.0% |
| `article_save_status` | 0.003 / 0.001 | 0.003 / 0.003 / 0.004 | 0.002 / 0.002 / 0.002 | -50.0% |
| `article_save_warning` | 0.002 / 0.001 | 0.003 / 0.003 / 0.004 | 0.001 / 0.001 / 0.001 | -55.5% |
| `bulk_enter_5000` | 44.500 / 59.375 | 42.792 / 44.792 / 45.292 | 43.333 / 47.500 / 58.250 | +6.0% |
| `join_10000` | 1117.709 / 1584.459 | 1114.209 / 1287.375 / 1103.375 | 1179.625 / 1102.875 / 1115.042 | +0.1% |
| `note_save_local` | 0.002 / 0.001 | 0.002 / 0.002 / 0.002 | 0.002 / 0.002 / 0.002 | +0.0% |
| `note_save_status` | 0.003 / 0.001 | 0.003 / 0.003 / 0.003 | 0.002 / 0.002 / 0.002 | -44.5% |
| `note_save_warning` | 0.002 / 0.001 | 0.003 / 0.003 / 0.003 | 0.001 / 0.001 / 0.001 | -55.5% |
| `redo_backspace_16000` | 3.917 / 6.792 | 6.500 / 4.208 / 3.250 | 6.875 / 6.208 / 4.083 | +47.5% |
| `redo_typing_4000` | 7.208 / 8.917 | 8.292 / 7.333 / 5.792 | 8.750 / 7.833 / 6.875 | +6.8% |
| `report_save_local` | 0.002 / 0.001 | 0.002 / 0.002 / 0.002 | 0.002 / 0.002 / 0.002 | +0.0% |
| `report_save_status` | 0.003 / 0.001 | 0.003 / 0.003 / 0.003 | 0.002 / 0.002 / 0.002 | -44.5% |
| `report_save_warning` | 0.002 / 0.001 | 0.003 / 0.003 / 0.003 | 0.001 / 0.001 / 0.001 | -55.5% |
| `undo_long_50000` | 588.250 / 721.333 | 563.250 / 639.208 / 513.708 | 740.958 / 556.458 / 539.208 | -1.2% |

The repeated samples show the run-to-run spread. The original status and warning rows were rounded down to whole nanoseconds. Both sides of the paired runs retain the fractional values. They cannot isolate the cost of the read-only branch or distinguish scheduling noise from small changes.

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
| P3-05 Local draft recovery | scoped record, current, stale or foreign verdict, restore, copy and discard. The host stores the bytes[^brsave] | host stores and scopes a Delta[^qsave] | host stores and scopes Node JSON[^psave] | host stores and scopes editor JSON[^tsave] | host stores and scopes EditorState JSON[^lsave] | host stores and scopes children, as in the storage example[^ssave][^sn] |
| P3-06 Conflict detection and safe retries | base revision, retry key, conflict state and explicit resolution. The store enforces conditional writes[^brsave] | host checks revisions and retries[^qsave] | host checks stored revisions and retries[^psave] | host checks stored revisions and retries[^tsave] | host checks revisions and retries[^lsave] | host checks revisions and retries[^ssave] |
| P3-07 Read-only enforcement | refuses commands, composition, transactions, history and host updates. Explicit replacement and saving work[^brsave] | readOnly blocks user edits by default. API writes work[^qsave] | editable can block DOM edits. Transactions can still dispatch[^psave] | setEditable(false) disables view edits. Commands can still dispatch[^tsave] | setEditable(false) blocks user edits. update and setEditorState work[^lsave] | Editable readOnly blocks view edits. Core transforms work[^ssave] |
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

The save rows cover the [pinned packages](../compare/package.json) and their public interfaces. Each peer exposes content and change notifications. None of the compared packages supplies a saved baseline, a persistence dirty flag, autosave, scoped draft recovery, conditional storage writes with retry keys or a save failure and suspension policy. Lexical’s dirty nodes describe reconciliation. These findings do not cover third-party plugins or hosted services.

Bloody Rich Text keeps the host ID separately and reads it when draining. At 64 queued events further changes fold into the newest entry. On WebAssembly the host assembles the snapshot with serialized reads. The playground simulates writes in memory. A tab can restore a draft after reload. Durable storage, atomic revision checks and application lifecycle handling remain host responsibilities.

Permission and visibility checks are independent. The playground exercises disabled and hidden shortcuts while keeping existing formatting. Paste filtering waits for P3-10. The playground can create, edit, remove and open checked links. A default product interface for links waits for P4-06.

The sources below describe web capabilities. For instance, a read-only view can stop typing without blocking programmatic edits. Composition events show that an editor can detect input in progress. They do not establish how it saves that input. Slate’s custom formats and draft example require application code. Device parity and host storage guarantees need separate evidence.

[^brsave]: [Snapshot contract and transitions](persistence.md), [change events](editing.md#change-events) and [ABI 6](bridge.md#change-events-and-saving), [drafts](persistence.md#drafts) and [read-only sessions](editing.md#read-only-sessions).
[^qsave]: `quill@2.0.3`, `core/quill.js` (getContents, setContents and modify at lines 279, 401 and 527–555) and `core/emitter.js`. Silent sources skip text-change but still emit editor-change. See also core/quill.js (172–206, 401–414, 529–535) for enable, readOnly and the user-source guard.
[^psave]: `prosemirror-model@1.26.0/src/node.ts` (319–345), `prosemirror-view@1.46.0/src/index.ts` (481–483, 803), `prosemirror-state@1.4.4/src/transaction.ts` and `prosemirror-transform@1.14.0/src/transform.ts` (docChanged). The host can filter selection-only dispatches. See also the view (480–489, 521, 759) for editable and dispatch.
[^tsave]: `@tiptap/core@3.35.4/src/Editor.ts` (730–778, 809), `src/commands/setContent.ts` and `@tiptap/starter-kit@3.35.4/src/starter-kit.ts`. In the dispatch path, preventUpdate or an unchanged document suppresses update. See also Editor.ts (310, 691–713), src/extensions/editable.ts and src/CommandManager.ts (46, 79) for setEditable and command dispatch.
[^lsave]: `lexical@0.54.0/src/LexicalEditor.ts` (593–643, 1375, 1923) and `src/LexicalEditorState.ts` (319–349). The listener reports one reconciliation, which may combine updates. See also LexicalEditor.ts (1304, 1826, 2021–2023, 2096–2114) for user input, state updates and editability.
[^ssave]: `slate@0.148.6/dist/interfaces/editor.d.ts` (11–30), `dist/index.js` (3428–3431) and `slate-react@0.148.2/dist/index.js` (5465–5481). React distinguishes value changes from selection changes. See also slate-react dist/index.js (3983, 4447, 4465, 4482) and slate dist/index.js (3373–3431) for readOnly and operations.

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
