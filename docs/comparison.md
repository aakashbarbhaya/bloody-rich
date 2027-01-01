# Comparison with other web editors

The [playground](playground.md) edits through WebAssembly ABI 3. The size table separates the reusable engine from the playground download. The speed tables exclude rendering. The [feature table](#features) describes the capabilities tested.

Measured 2027-01-01 with Node v26.13.0 on darwin arm64. The playground and native benchmarks used Blood 0.0.26. The size and speed tables come from runs on commit `554de60`. The comparison with `b7e2614` under [Shared native measurements](#shared-native-measurements) and the Chrome observations were taken once, earlier the same day, on commit `58ddd02`; two fixes lie between the two commits (one condition in the block conversion, and the link read at a caret).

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
| Bloody Rich Text (Wasm) | Model, codec, Unicode, commands, history and proof bridge | 620.0 KB | 208.2 KB | 157.6 KB |
| Bloody Rich Text (JS) | bridge.mjs and status.mjs | 8.0 KB | 2.8 KB | 2.5 KB |

A page using Bloody Rich Text needs both rows. The rows include commands and undo history and exclude the playground view and toolbar.

The other browser entries include editing and history. Quill uses Snow, Lexical runs without React, and TipTap includes ProseMirror. Slate supplies the editing primitives and leaves formatting and list behavior to the app. Slate-core is an alternative without the view. CSS, fonts and app controls are excluded.

### Playground download before and after ABI 3

| Files | Build | Raw bytes | gzip bytes | Brotli bytes |
| --- | --- | ---: | ---: | ---: |
| Wasm | b7e2614 | 306,934 | 93,945 | 73,473 |
| Wasm | current | 620,021 | 208,239 | 157,627 |
| Whole playground | b7e2614 | 353,701 | 111,393 | 88,063 |
| Whole playground | current | 690,779 | 232,042 | 177,682 |

The full download includes the Wasm module, HTML, icon, CSS, unbundled JavaScript and sample data. The sizes sum each file compressed separately. They exclude HTTP headers, caching, browser code and network latency.

## Speed

A fixed seed generates each document. The report approximates 50 pages. The multilingual case mixes scripts in the surrounding text and the sentence being formatted. Each of the four main typing trials enters the same 60 English characters.

Engine packages include prosemirror-model 1.26.0, prosemirror-state 1.4.4, prosemirror-transform 1.14.0, prosemirror-history 1.5.3, prosemirror-schema-basic 1.2.5, prosemirror-schema-list 1.6.1, lexical 0.54.0, @lexical/headless 0.54.0, @lexical/history 0.54.0, @lexical/list 0.54.0, @lexical/link 0.54.0, @lexical/rich-text 0.54.0, slate 0.148.6, slate-history 0.148.5.

Medians of 31 samples after 12 warm-ups per document and engine. A microsecond (µs) is one thousandth of a millisecond. Small differences (about 20% or less) can be noise.

Quill needs a page. TipTap uses ProseMirror. All four engines track selections and history. Bloody Rich Text calls the editing state through WebAssembly ABI 3.

The engines load their own JSON and save it again. Bloody Rich Text takes UTF-8 bytes and validates them, ProseMirror checks its schema, Lexical parses and sets state, and Slate normalizes the parsed document.

Word counts use spaces, including in mixed scripts. Each text block, heading or list item counts once. Six backward deletions remove “garden”. ProseMirror and headless Lexical use explicit one-letter ranges. Slate uses its character command. Bloody Rich Text pastes eight paragraphs with eight insertions and seven splits because newlines create hard breaks. The other engines paste them in one operation. Undo includes every group needed to restore the original text, including the history reads between groups for Bloody Rich Text. Middle positions are prepared before timing. Checks of the saved content run outside the timer.

### note (150 words, 3 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 7.96 µs | 50.7 µs | 8.17 µs | 43.8 µs |
| Save JSON | 7.83 µs | 5.08 µs | 1.87 µs | 1.54 µs |
| Type 60 characters, per key | 3.45 µs | 3.17 µs | 1.62 µs | 20.6 µs |
| Delete a word backwards | 23.0 µs | 88.3 µs | 16.0 µs | 474.6 µs |
| Bold a sentence and clear | 11.7 µs | 46.8 µs | 11.8 µs | 244.4 µs |
| Split and rejoin | 15.1 µs | 75.8 µs | 9.63 µs | 228.4 µs |
| Paste 500 words | 96.9 µs | 73.1 µs | 16.2 µs | 257.2 µs |
| Select all and delete | 14.0 µs | 58.1 µs | 6.00 µs | 273.5 µs |
| Undo deletion | 9.88 µs | 8.04 µs | 2.42 µs | 103.8 µs |
| Undo 200 typed characters | 132.1 µs | 7.87 µs | 4.00 µs | 1.20 ms |

This short note uses paragraphs, bold and italic in all four engines. These medians exclude rendering and input events.

### article (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 53.9 µs | 480.9 µs | 77.5 µs | 328.0 µs |
| Save JSON | 25.8 µs | 70.6 µs | 39.2 µs | 8.83 µs |
| Type 60 characters, per key | 3.17 µs | 12.9 µs | 1.47 µs | 19.8 µs |
| Delete a word backwards | 20.4 µs | 157.0 µs | 14.8 µs | 435.5 µs |
| Bold a sentence and clear | 10.7 µs | 73.0 µs | 12.0 µs | 238.4 µs |
| Split and rejoin | 15.3 µs | 102.1 µs | 11.7 µs | 208.2 µs |
| Paste 500 words | 92.9 µs | 94.7 µs | 16.8 µs | 243.0 µs |
| Select all and delete | 50.5 µs | 444.3 µs | 6.04 µs | 680.2 µs |
| Undo deletion | 44.0 µs | 18.6 µs | 2.87 µs | 632.4 µs |
| Undo 200 typed characters | 116.7 µs | 31.9 µs | 4.29 µs | 1.16 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.

### report (25,000 words, 400 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 660.7 µs | 5.52 ms | 916.0 µs | 4.19 ms |
| Save JSON | 293.2 µs | 864.4 µs | 425.4 µs | 108.1 µs |
| Type 60 characters, per key | 3.62 µs | 42.2 µs | 2.38 µs | 29.1 µs |
| Delete a word backwards | 24.3 µs | 344.8 µs | 27.3 µs | 549.9 µs |
| Bold a sentence and clear | 14.5 µs | 156.6 µs | 37.6 µs | 295.1 µs |
| Split and rejoin | 36.6 µs | 204.7 µs | 48.5 µs | 285.8 µs |
| Paste 500 words | 154.7 µs | 149.6 µs | 52.6 µs | 287.5 µs |
| Select all and delete | 501.3 µs | 4.60 ms | 11.9 µs | 6.50 ms |
| Undo deletion | 444.1 µs | 50.6 µs | 11.1 µs | 7.39 ms |
| Undo 200 typed characters | 117.7 µs | 89.0 µs | 10.0 µs | 1.21 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.

### multilingual (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 74.2 µs | 498.1 µs | 87.3 µs | 349.0 µs |
| Save JSON | 31.5 µs | 89.5 µs | 56.3 µs | 30.5 µs |
| Type 60 characters, per key | 3.17 µs | 13.2 µs | 1.22 µs | 20.8 µs |
| Delete a word backwards | 20.1 µs | 144.4 µs | 11.7 µs | 469.5 µs |
| Bold a sentence and clear | 10.6 µs | 71.8 µs | 10.0 µs | 238.6 µs |
| Split and rejoin | 14.2 µs | 99.4 µs | 9.67 µs | 217.1 µs |
| Paste 500 words | 90.0 µs | 89.3 µs | 12.5 µs | 246.8 µs |
| Select all and delete | 47.9 µs | 395.6 µs | 4.21 µs | 699.3 µs |
| Undo deletion | 39.9 µs | 19.5 µs | 2.54 µs | 617.8 µs |
| Undo 200 typed characters | 111.8 µs | 30.4 µs | 3.83 µs | 1.20 ms |

All four engines retain headings, list items and links. The paste row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access. Latin, Devanagari, Arabic, Chinese, Thai and emoji share these paragraphs.

### Stress test — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| 10,000 × 100 characters · Load JSON | 6.66 ms | 47.30 ms | 5.22 ms | 31.30 ms |
| 10,000 × 100 characters · Save JSON | 2.39 ms | 8.12 ms | 1.09 ms | 719.5 µs |
| 10,000 × 100 characters · Insert one character | 25.9 µs | 971.7 µs | 48.7 µs | 244.4 µs |
| 1 × 100,000 characters · Insert one character | 9.58 µs | 98.5 µs | 9.50 µs | 27.3 µs |
| 1 × 100,000 characters · Bold 1,000 characters and clear | 21.0 µs | 63.1 µs | 17.8 µs | 205.9 µs |

These extremes use identical short paragraphs or one very long paragraph. They show what happens at unusual sizes. They exclude layout and painting.

CMP-02 in Phase 4 will measure whole-editor keystroke latency in a browser.

### Bloody Rich Text natively

Native release build on macOS arm64, Blood 0.0.26. Each cell gives the median and p95. Group headers identify the three inputs. All timings exclude rendering. The native stories preserve the earlier paragraph, bold and italic baseline. They use the words and edit positions of the web stories. The web adapter also represents headings, lists and links.

Setup applies extra formatting or block kinds outside the timer. The three-paragraph note gains eight items for the ten-item indent and outdent trials. Bulk indent has one extra parent. The report toolbar trial selects all text. The caret and sentence trials use 100,000 characters in 1,000 alternating runs. Each trial times five coverage reads and one selected-link read together.

| Action | Unit | A | B | C |
| --- | --- | ---: | ---: | ---: |
| **Median / p95** | | Note | Article | Report |
| Type a sentence, per key | µs | 0.95 / 0.97 | 1.19 / 1.20 | 1.43 / 1.45 |
| Delete “garden” with six Backspaces | µs | 6.50 / 6.63 | 7.79 / 7.96 | 9.63 / 9.71 |
| Bold a sentence and clear | µs | 2.63 / 2.67 | 3.25 / 3.33 | 4.21 / 4.25 |
| Enter then Backspace | µs | 3.21 / 3.29 | 4.21 / 4.29 | 10.75 / 10.88 |
| Insert 500 words in eight paragraphs | µs | 6.71 / 6.79 | 8.25 / 8.42 | 11.17 / 11.83 |
| Select all and delete | µs | 3.00 / 3.08 | 23.00 / 23.21 | 326.50 / 329.04 |
| Undo deletion | µs | 1.88 / 1.92 | 17.92 / 18.08 | 285.25 / 289.21 |
| Undo 200 typed characters | µs | 30.50 / 30.75 | 33.13 / 33.46 | 34.13 / 34.29 |
| Move by word through one paragraph | µs | 6.96 / 7.00 | 13.08 / 13.17 | 16.92 / 16.96 |
| Move by cluster into the next block | µs | 0.13 / 0.17 | 0.21 / 0.25 | 0.33 / 0.33 |
| **Paragraphs** | | 2,500 | 5,000 | 10,000 |
| Create state with consecutive IDs | ms | 0.026 / 0.029 | 0.050 / 0.055 | 0.102 / 0.103 |
| Select all and delete | ms | 1.566 / 1.613 | 3.309 / 3.430 | 6.779 / 7.004 |
| Undo | ms | 1.716 / 1.751 | 3.426 / 3.631 | 7.291 / 7.482 |
| Redo | ms | 1.303 / 1.320 | 2.678 / 2.754 | 5.544 / 5.750 |
| Split 1,000 blocks | ms | 1.353 / 1.359 | 1.312 / 1.319 | 1.408 / 1.416 |
| Join 1,000 pairs | ms | 1.025 / 1.030 | 1.054 / 1.069 | 1.115 / 1.120 |
| **Keys in a 20,000-character paragraph** | | 1,000 | 4,000 | 16,000 |
| Undo typing | ms | 0.013 / 0.013 | 0.033 / 0.035 | 0.116 / 0.137 |
| Redo typing | ms | 0.005 / 0.005 | 0.006 / 0.006 | 0.008 / 0.010 |
| Undo backspace | ms | 0.019 / 0.019 | 0.063 / 0.063 | 0.237 / 0.239 |
| Redo backspace | ms | 0.006 / 0.007 | 0.003 / 0.003 | 0.003 / 0.008 |
| Undo delete | ms | 0.020 / 0.021 | 0.063 / 0.067 | 0.237 / 0.246 |
| Redo delete | ms | 0.007 / 0.011 | 0.003 / 0.003 | 0.003 / 0.003 |
| **Family emoji deleted** | | 1,000 | 2,000 | 4,000 |
| Undo backspace | ms | 0.032 / 0.032 | 0.066 / 0.071 | 0.132 / 0.135 |
| Undo delete | ms | 0.032 / 0.032 | 0.064 / 0.069 | 0.133 / 0.141 |
| **Characters** | | 25,000 | 50,000 | 100,000 |
| Next word end, one run | µs | 111.92 / 113.96 | 223.58 / 227.79 | 463.92 / 479.38 |
| Previous word start, one run | µs | 117.00 / 117.33 | 223.67 / 236.33 | 447.38 / 454.71 |
| Next word end, 1,000 runs | µs | 118.21 / 120.88 | 230.63 / 233.83 | 458.25 / 469.88 |
| Previous word start, 1,000 runs | µs | 124.04 / 126.25 | 230.92 / 237.96 | 460.38 / 464.04 |
| Split one paragraph | µs | 4.42 / 4.63 | 9.38 / 9.46 | 14.88 / 14.92 |
| Rejoin it | µs | 3.04 / 3.13 | 7.00 / 7.25 | 7.00 / 7.04 |
| Type one word, whole group | ms | 24.577 / 25.390 | 62.289 / 63.243 | 374.823 / 379.343 |
| Undo that group | ms | 0.180 / 0.199 | 0.463 / 0.503 | 1.563 / 1.632 |
| **Isolated edits** | | 5,000 | 10,000 | 20,000 |
| Record at depth 10,000 | ms | 2.612 / 2.627 | 5.413 / 5.503 | 11.059 / 11.264 |
| **One key in 100,000 characters** | | History on | Limits zero | — |
| Type one character | µs | 5.29 / 5.42 | 5.25 / 5.33 | — |
| **Middle of 10,000 paragraphs** | | Enter | Backspace | — |
| One command | µs | 111.88 / 113.38 | 75.38 / 76.08 | — |
| **Read and load** | | Current | — | — |
| Previous cluster at 100,000 bytes in 1,000 runs | µs | 6.57 / 6.58 | — | — |
| Decode just under 16 MiB | ms | 77.795 / 78.294 | — | — |
| Encode just under 16 MiB | ms | 16.396 / 16.670 | — | — |
| **Formatting and lists** | | Note | Article | Report |
| Type one key in the report | µs | — | — | 1.50 / 1.58 |
| Toggle at a caret and type one key | µs | 1.46 / 1.54 | 1.96 / 1.96 | 2.71 / 2.75 |
| Type at the trailing edge of a link | µs | 1.67 / 1.71 | 2.00 / 2.08 | 2.42 / 2.46 |
| Toggle bold on a sentence | µs | 1.21 / 1.25 | 1.54 / 1.58 | 2.00 / 2.08 |
| Toggle underline on all text | µs | 2.71 / 2.75 | 31.42 / 31.58 | 456.83 / 458.13 |
| Clear formatting on a sentence | µs | 1.63 / 1.71 | 2.08 / 2.21 | 2.58 / 2.71 |
| Clear formatting on all text | µs | 3.54 / 3.58 | 41.33 / 41.63 | 575.96 / 581.08 |
| Set link on a sentence | µs | 1.75 / 1.79 | 2.21 / 2.25 | 2.92 / 3.00 |
| Remove link on a sentence | µs | 2.33 / 2.38 | 2.83 / 3.13 | 3.33 / 3.42 |
| One heading and back | µs | 1.63 / 1.67 | 2.17 / 2.21 | 2.79 / 2.96 |
| One code block and back | µs | 6.04 / 6.17 | 8.58 / 8.71 | 9.04 / 9.17 |
| Convert all blocks to numbered items | µs | 1.67 / 1.88 | 17.29 / 17.46 | 257.54 / 259.71 |
| Enter at end of heading | µs | 1.88 / 1.96 | 2.58 / 2.63 | 6.58 / 6.63 |
| Indent ten items | µs | 4.33 / 4.42 | 6.25 / 6.42 | 8.04 / 8.17 |
| Outdent ten items | µs | 4.79 / 4.83 | 7.13 / 7.29 | 8.21 / 8.38 |
| Check a task | µs | 0.88 / 0.92 | 1.13 / 1.17 | 1.46 / 1.54 |
| Number the whole list | µs | 0.29 / 0.29 | 2.50 / 2.54 | 42.50 / 42.58 |
| **Selected blocks** | | 2,500 | 5,000 | 10,000 |
| Toggle underline | ms | 1.704 / 1.760 | 3.720 / 3.922 | 7.733 / 7.905 |
| Read underline coverage | ms | 0.143 / 0.144 | 0.280 / 0.289 | 0.561 / 0.578 |
| Convert to headings | ms | 1.551 / 1.606 | 3.244 / 3.423 | 6.694 / 6.972 |
| Convert to code | ms | 2.212 / 2.294 | 4.607 / 4.918 | 9.852 / 9.900 |
| Undo conversion to code | ms | 1.846 / 1.879 | 3.780 / 4.047 | 8.135 / 8.289 |
| Indent selected items | ms | 1.438 / 1.444 | 2.987 / 3.050 | 6.382 / 6.671 |
| Number all items | ms | 0.149 / 0.149 | 0.300 / 0.306 | 0.603 / 0.606 |
| Enter in middle item | µs | 32.83 / 33.08 | 61.29 / 110.71 | 111.42 / 115.54 |
| Backspace at start of middle item | µs | 1.67 / 1.71 | 1.75 / 1.79 | 2.00 / 2.17 |
| **One key in 100,000 characters** | | Pending bold | Link edge | — |
| Type one character | µs | 15.04 / 15.08 | 19.21 / 19.38 | — |
| **Toolbar reads** | | Caret | Selection | Whole report |
| Five coverages and selected link | µs | 71.79 / 72.54 | 119.50 / 121.58 | 76.33 / 84.13 |

The longest single-key or combined toolbar median among the new native trials was 119.50 µs for the selected sentence. In Chrome a single key in the largest sample took 1.00 ms including rendering and layout. The earlier page check measured 1.10 ms. Neither browser observation estimates a distribution.

Typing one word from 25,000 to 100,000 keys took 15.3 times as long for four times as many keys. Each key copies its growing paragraph. Undo of the whole group grew 8.7 times to 1.563 ms. It measures replay of one large group and excludes typing. A review timed its parts separately up to 200,000 keys: merging the group's steps grew in step with the keys, and most of the time went to freeing the one step each key had recorded, which jumps once those steps no longer fit the processor's cache. From 100,000 to 200,000 keys the whole undo took 1.9 times as long.

With four times as many blocks, mark coverage took 3.92 times as long and numbering took 4.05 times as long. Both tracked input closely. Toggle took 4.54 times as long, conversion to heading 4.32, conversion to code 4.45, undo of that conversion 4.41 and indent 4.44. These editing costs grew slightly faster than input in this run. They are close to linear over these sizes, but three medians cannot establish a complexity bound. Select-all deletion, undo and redo also grew 4.25–4.33 times. Enter in the middle of a list grew 3.39 times. Backspace at the start of the middle item only demotes it and stayed near 2 µs.

Converting 10,000 paragraph blocks to code retained 820,064 history bytes, consisting of 64 bytes for the entry and 82 per block for the inverse step, two text bytes and a saved break. Undo restored the original document in 8.135 ms. The history limit uses this weight. Process memory was outside the measurement.

The native paste row builds and applies one transaction. The web row makes fifteen calls. Native timings exclude view updates, JavaScript and host data transfer.

#### Shared native measurements

The earlier build is a clean export of `b7e2614` with matching benchmark entry points. The values are medians from separate release runs on this Mac.

| Action | Unit | b7e2614 | Now | Change |
| --- | --- | ---: | ---: | ---: |
| Decode near 16 MiB | ms | 75.638 | 77.037 | +1.8% |
| Encode near 16 MiB | ms | 15.903 | 16.178 | +1.7% |
| Key in 100,000 characters | µs | 5.417 | 5.292 | -2.3% |
| Report key | µs | 1.333 | 1.625 | +21.9% |
| Report Enter then Backspace | µs | 10.458 | 11.082 | +6.0% |
| Report select all and delete | ms | 0.343 | 0.326 | -5.0% |
| Undo 16,000 keys | ms | 0.119 | 0.115 | -3.9% |

The report key rose by 0.292 µs (21.9%). The 100,000-character paragraph key stayed close to 5.4 µs. The other medians moved by about 6% or less. Separate runs include machine variation and do not isolate a cause for the report-key difference. The later run on `554de60` measured the report key at 1.50 µs.

## Features

Checked 2027-01-01 against [Phases 1–4](../requirements.md). The engine column records what works in this build. **Partly** includes features that still need host support, such as opening checked links, navigation across wrapped lines in a production view and save events for provisional input. The playground offers editing and a mark toolbar. Its block and list controls, task checkboxes and link dialog remain planned for PG-03.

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

This table tracks individual capabilities. The engine supports all five inline marks and core block and list commands. The playground exposes a subset of those commands, and opening a safe destination remains the host’s responsibility.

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
