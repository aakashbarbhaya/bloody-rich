# Comparison with other web editors

The [playground](playground.md) edits through WebAssembly ABI 7. The tables separate the reusable engine, the playground download, Chrome’s clipboard paths and model operations without a view. The [feature table](#features) describes the capabilities tested.

Measured 2027-01-02 on macOS arm64 with Blood 0.0.26 and Node v26.13.0. In the earlier web comparison, size runs started at one-minute loads of 19.83, 20.08, 25.96 and the full runs at 21.16, 19.59, 24.28. After the page fix, the Chrome-only runs started at 8.39, 8.11, 8.44. The web comparison uses the middle of three run medians per cell because the machine remained busy for ten minutes. Blood builds, fuzzing, Node and Chrome shared the machine. Those web timings predate block stamps. The native engine, [Blood view](#a-key-in-the-blood-view) and macOS downloads below were measured separately. The new size runs started at loads 41.96, 40.05, 36.66.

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
| Bloody Rich Text (Wasm) | Model, codec, Unicode, commands, history, HTML, clipboard and proof bridge | 874.5 KB | 298.3 KB | 224.1 KB |
| Bloody Rich Text (JS) | bridge.mjs, interchange.mjs and status.mjs | 15.7 KB | 5.3 KB | 4.7 KB |

A page using Bloody Rich Text needs both rows. The rows include commands and undo history and exclude the playground view and toolbar.

The other browser entries include editing and history. Quill uses Snow, Lexical runs without React, and TipTap includes ProseMirror. Slate supplies the editing primitives and leaves formatting and list behavior to the app. Slate-core is an alternative without the view. CSS, fonts and app controls are excluded.

### Playground and WebAssembly downloads

| Build | Raw bytes | gzip bytes | Brotli bytes |
| --- | ---: | ---: | ---: |
| Saved macOS ABI 6 module | 735,954 | 245,896 | 185,329 |
| macOS ABI 7 module before stamps | 872,527 | 297,564 | 223,609 |
| macOS ABI 7 module with stamps | 874,519 | 298,310 | 224,137 |
| Saved macOS playground | 863,987 | 286,867 | 220,192 |
| macOS ABI 7 playground before stamps | 1,014,030 | 342,606 | 261,961 |
| macOS ABI 7 playground with stamps | 1,016,450 | 343,521 | 262,623 |
| Served ABI 6 module at `6eb84b3` | 756,262 | 253,874 | — |
| Served ABI 7 module at `4d28348` | 893,410 | 306,459 | — |
| Served ABI 7 module with stamps at `18ba4f4` | 895,400 | 307,314 | — |

The field and the work to stamp changed blocks added 1,992 raw bytes, 746 gzip and 528 Brotli to the macOS module. The Blood view itself stays out of WebAssembly. The saved playground also predates a change to `main.mjs` (+428 raw, +169 gzip and +134 Brotli bytes). The earlier served modules came from the Linux runner. The deployed build with stamps is 1,990 raw bytes and 855 gzip bytes larger than the one served before it.

Playground totals include the module, HTML, icon, CSS, JavaScript including generated status codes and samples, compressed file by file. They exclude transfer overhead and caching. GitHub Pages serves a Linux build. The local numbers do not predict its exact size.

## Speed

A fixed seed generates each document. The report approximates 50 pages. The multilingual case mixes scripts in the surrounding text and the sentence being formatted. Each of the four main typing trials enters the same 60 English characters.

### Clipboard and HTML in headless Chrome

Medians of 31 samples after 12 warm-ups in Chrome/159.0.8154.113. All HTML inputs use the article exported by Bloody Rich Text (13,950 UTF-8 bytes, 2,000 words, 30 blocks).

| Editor | Paste HTML into a blank editor | Copy the whole article | Import then export HTML |
| --- | ---: | ---: | ---: |
| Bloody Rich Text | 0.29 ms | 0.10 ms | 0.30 ms |
| Quill | 6.00 ms | 0.20 ms | 6.40 ms |
| ProseMirror | 0.50 ms | 0.10 ms | 0.40 ms |
| Lexical | 1.00 ms | 9.60 ms | 1.30 ms |
| Slate | — | 0.90 ms | — |

Paste supplies HTML alone. Each Bloody Rich Text paste sample averages eight independent sessions for timer resolution. Other samples time one operation. Copy produces all the editor’s formats from an existing selection. Import and export read a whole document and return HTML. Timers exclude setup, checks, system clipboard access and painting. These are different amounts of synchronous work, so the table cannot predict time to the next frame.

Bloody Rich Text uses its WebAssembly reader and the page bridge, including buffer copies, loss reports and slot disposal. Copy returns a fragment, HTML and text. The peers use the browser’s HTML parser. Quill runs its clipboard handlers and HTML replacement with semantic export. ProseMirror uses view paste and slice serialization, then schema parsing and serialization for whole documents. Both update the view synchronously on paste. Both copy HTML and text.

Lexical uses discrete updates without a mounted view, its rich clipboard helpers and its HTML converters. Copy includes HTML, text and namespace JSON. Slate React copies the same article from a mounted selection as a fragment, HTML and text. It recognizes its own encoded fragment in HTML but supplies no general HTML importer or round trip. A dash marks those missing paths.

Bloody Rich Text pasted four copies of the same article in 1.08 ms and sixteen in 4.23 ms. The report (25,000 words, 400 blocks, 175,225 HTML bytes) took 3.39 ms. These are whole pastes, separate from the 500-word insertion and key timings below.

For each fourfold increase in identical article HTML, the measured paste time grew 3.74× then 3.93×. These three sizes describe this fixture and machine only.

### WebAssembly linear memory

| Fresh instance in Node | Before (pages) | After load or import | After freeing session |
| --- | ---: | ---: | ---: |
| report | 17 | 32 | 32 |
| 4 MiB HTML | 17 | 274 | 274 |
| 16 MiB HTML | 17 | 1,042 | 1,042 |

One page is 64 KiB. The report used 219,299 JSON bytes. Each HTML input was one paragraph and a trailing comment to leave room for JSON overhead at the 16 MiB limit. Input and output buffers were freed before the second reading. Linear memory retains its high-water mark after release. These counts show capacity. They do not measure live allocations or process memory.

### Model timings in Node

Engine packages include prosemirror-model 1.26.0, prosemirror-state 1.4.4, prosemirror-transform 1.14.0, prosemirror-history 1.5.3, prosemirror-schema-basic 1.2.5, prosemirror-schema-list 1.6.1, lexical 0.54.0, @lexical/headless 0.54.0, @lexical/history 0.54.0, @lexical/list 0.54.0, @lexical/link 0.54.0, @lexical/rich-text 0.54.0, slate 0.148.6, slate-history 0.148.5.

Medians of 31 samples after 12 warm-ups per document and engine. A microsecond (µs) is one thousandth of a millisecond. Small differences (about 20% or less) can be noise.

Quill needs a page. TipTap uses ProseMirror. All four engines track selections and history. Bloody Rich Text calls the editing state through WebAssembly ABI 7. Only its adapter measures taking a change and reading save status after one key. A dash means that trial was omitted.

The engines load their own JSON and save it again. Bloody Rich Text takes UTF-8 bytes and validates them, ProseMirror checks its schema, Lexical parses and sets state, and Slate normalizes the parsed document.

Word counts use spaces, including in mixed scripts. Each text block, heading or list item counts once. Six backward deletions remove “garden”. ProseMirror and headless Lexical use explicit one-letter ranges. Slate uses its character command. Bloody Rich Text pastes eight paragraphs with eight insertions and seven splits because newlines create hard breaks. The other engines paste them in one operation. Undo includes every group needed to restore the original text, including the history reads between groups for Bloody Rich Text. Middle positions are prepared before timing. Checks of the saved content run outside the timer.

### note (150 words, 3 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 13.2 µs | 70.8 µs | 10.8 µs | 63.4 µs |
| Save JSON | 6.54 µs | 6.17 µs | 2.08 µs | 2.17 µs |
| Type 60 characters, per key | 3.80 µs | 3.50 µs | 1.91 µs | 22.7 µs |
| Type one key, take event and read save status | 11.6 µs | — | — | — |
| Delete a word backwards | 25.7 µs | 114.0 µs | 21.3 µs | 549.5 µs |
| Bold a sentence and clear | 16.0 µs | 59.7 µs | 17.4 µs | 285.3 µs |
| Split and rejoin | 22.7 µs | 87.8 µs | 13.4 µs | 248.2 µs |
| Insert 500 words from memory | 108.7 µs | 80.8 µs | 21.7 µs | 284.3 µs |
| Select all and delete | 18.8 µs | 67.4 µs | 7.46 µs | 300.8 µs |
| Undo deletion | 13.0 µs | 10.7 µs | 3.12 µs | 115.3 µs |
| Undo 200 typed characters | 146.4 µs | 11.7 µs | 6.00 µs | 1.28 ms |

This short note uses paragraphs, bold and italic in all four engines. These medians exclude rendering and input events.

### article (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 58.1 µs | 591.5 µs | 86.4 µs | 398.7 µs |
| Save JSON | 27.8 µs | 76.1 µs | 38.1 µs | 10.0 µs |
| Type 60 characters, per key | 3.42 µs | 14.6 µs | 1.81 µs | 22.5 µs |
| Type one key, take event and read save status | 10.8 µs | — | — | — |
| Delete a word backwards | 24.4 µs | 199.7 µs | 19.8 µs | 536.8 µs |
| Bold a sentence and clear | 14.4 µs | 97.8 µs | 25.8 µs | 285.5 µs |
| Split and rejoin | 21.7 µs | 144.0 µs | 19.5 µs | 249.0 µs |
| Insert 500 words from memory | 103.0 µs | 122.9 µs | 30.5 µs | 284.2 µs |
| Select all and delete | 57.6 µs | 517.0 µs | 9.79 µs | 801.6 µs |
| Undo deletion | 50.6 µs | 25.2 µs | 5.54 µs | 725.4 µs |
| Undo 200 typed characters | 130.5 µs | 44.6 µs | 7.88 µs | 1.25 ms |

All four engines retain headings, list items and links. The 500-word row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.

### report (25,000 words, 400 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 709.5 µs | 6.67 ms | 969.6 µs | 4.53 ms |
| Save JSON | 311.0 µs | 952.2 µs | 452.3 µs | 118.1 µs |
| Type 60 characters, per key | 4.26 µs | 44.9 µs | 2.87 µs | 32.2 µs |
| Type one key, take event and read save status | 22.6 µs | — | — | — |
| Delete a word backwards | 37.6 µs | 395.8 µs | 45.3 µs | 638.6 µs |
| Bold a sentence and clear | 36.9 µs | 290.0 µs | 72.1 µs | 378.3 µs |
| Split and rejoin | 65.0 µs | 429.4 µs | 87.4 µs | 463.4 µs |
| Insert 500 words from memory | 179.9 µs | 214.2 µs | 75.7 µs | 394.2 µs |
| Select all and delete | 543.5 µs | 5.38 ms | 25.8 µs | 8.74 ms |
| Undo deletion | 469.5 µs | 89.8 µs | 15.7 µs | 9.01 ms |
| Undo 200 typed characters | 143.7 µs | 190.8 µs | 37.8 µs | 1.35 ms |

All four engines retain headings, list items and links. The 500-word row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access.

### multilingual (2,000 words, 30 paragraphs) — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load JSON | 80.0 µs | 598.8 µs | 95.0 µs | 391.5 µs |
| Save JSON | 35.2 µs | 98.1 µs | 59.4 µs | 33.3 µs |
| Type 60 characters, per key | 3.40 µs | 13.9 µs | 1.53 µs | 22.3 µs |
| Type one key, take event and read save status | 14.3 µs | — | — | — |
| Delete a word backwards | 24.7 µs | 180.4 µs | 16.0 µs | 529.9 µs |
| Bold a sentence and clear | 16.9 µs | 105.7 µs | 27.0 µs | 278.5 µs |
| Split and rejoin | 27.0 µs | 142.4 µs | 23.0 µs | 253.2 µs |
| Insert 500 words from memory | 99.4 µs | 109.8 µs | 31.7 µs | 272.6 µs |
| Select all and delete | 58.7 µs | 430.7 µs | 10.3 µs | 755.8 µs |
| Undo deletion | 49.4 µs | 25.0 µs | 6.71 µs | 658.0 µs |
| Undo 200 typed characters | 117.8 µs | 47.5 µs | 8.87 µs | 1.24 ms |

All four engines retain headings, list items and links. The 500-word row includes fifteen bridge commands for Bloody Rich Text. It measures insertion from memory and excludes clipboard access. Latin, Devanagari, Arabic, Chinese, Thai and emoji share these paragraphs.

### Stress test — engine only, no browser, no drawing

| Action | Bloody Rich Text | Lexical | ProseMirror | Slate |
| --- | ---: | ---: | ---: | ---: |
| 10,000 × 100 characters · Load JSON | 7.50 ms | 65.73 ms | 5.74 ms | 33.71 ms |
| 10,000 × 100 characters · Save JSON | 3.19 ms | 11.59 ms | 1.20 ms | 728.0 µs |
| 10,000 × 100 characters · Insert one character | 44.8 µs | 1.08 ms | 66.6 µs | 265.0 µs |
| 10,000 × 100 characters · Type one key, take event and read save status | 39.8 µs | — | — | — |
| 1 × 100,000 characters · Insert one character | 9.83 µs | 97.0 µs | 11.0 µs | 27.4 µs |
| 1 × 100,000 characters · Type one key, take event and read save status | 11.9 µs | — | — | — |
| 1 × 100,000 characters · Bold 1,000 characters and clear | 21.5 µs | 57.3 µs | 20.8 µs | 201.4 µs |

These extremes use identical short paragraphs or one very long paragraph. They show what happens at unusual sizes. They exclude layout and painting.

CMP-02 in Phase 4 will measure whole-editor keystroke latency in a browser.

The largest Bloody Rich Text median across the per-key, single-character and key-plus-status rows was 44.8 µs. Lexical’s single insertion in 10,000 paragraphs took 1.08 ms. These timings exclude browser input, layout and paint.

In the earlier ABI 7 playground comparison, a single Release checklist “x” took 1.80 ms, against 0.90 ms for an earlier sample on a quiet machine. Six alternating 200-key runs per build at a one-minute load near 8 gave medians of 1.2–2.2 ms on `874464d` and 1.1–1.3 ms on the ABI 7 page, with p95s of 1.7–3.7 and 1.5–1.9 ms. The timer spans capture to bubbling of `beforeinput`, including the synchronous view work and excluding the next paint.

### Bloody Rich Text natively

Native release on macOS arm64 with Blood 0.0.26, using the core at `24e7243` with block stamps. Each cell gives the median and p95. Group headers identify the three inputs. All timings exclude rendering. The native stories preserve the earlier paragraph, bold and italic baseline. They use the words and edit positions of the web stories. The web adapter also represents headings, lists and links.

Setup applies extra formatting or block kinds outside the timer. The three-paragraph note gains eight items for the ten-item indent and outdent trials. Bulk indent has one extra parent. The report toolbar trial selects all text. The caret and sentence trials use 100,000 characters in 1,000 alternating runs. Each toolbar trial times five mark coverage reads, one selected-link read and thirteen permission checks together. The refusal timer averages 128 calls per sample. The host insertion drops either zero or 100 undo entries. Whole-document updates receive a prepared copy and include its disposal on equality. For a change, the caller drops the returned document outside the timer.

The full-queue key follows 32 insert/delete pairs and a history clear, with the original text and caret restored. The drain and host-loop trials start with an empty queue. A take sample averages eight independent full queues. Controller-only samples average 128 prepared controllers. The host loop includes checking the deadline. Snapshot and encode use the same document, with no host ID. Their timers exclude disposal.

The draft trials add account `owner`, document ID `notes` and revision `r1`. Wrapping reads an existing snapshot. The combined trial takes it inside the timer. The bare load and draft decode use the same document. Verdict, rebase and refused-key samples each average 128 calls.

The interchange rows use each story’s own exported HTML and encoded selection. Copy includes all three formats. The single-word trials use “garden”. Paste puts that word in the middle of the article or the whole article in a blank editor. The 102,366-byte hostile page repeats nested inline tags, attributes, entities and scripts. These timers include the public core call and exclude setup, output checks and system clipboard access.

| Action | Unit | A | B | C |
| --- | --- | ---: | ---: | ---: |
| **Median / p95** | | Note | Article | Report |
| Type a sentence, per key | µs | 0.99 / 102.26 | 1.23 / 1.25 | 1.54 / 1.55 |
| Delete “garden” with six Backspaces | µs | 6.75 / 6.88 | 8.25 / 8.42 | 10.00 / 10.21 |
| Bold a sentence and clear | µs | 2.87 / 2.96 | 3.50 / 3.63 | 4.46 / 5.62 |
| Enter then Backspace | µs | 3.29 / 3.38 | 4.46 / 4.63 | 10.63 / 11.29 |
| Insert 500 words in eight paragraphs | µs | 7.13 / 7.25 | 8.63 / 8.88 | 11.58 / 11.75 |
| Select all and delete | µs | 3.13 / 3.25 | 23.25 / 24.08 | 348.38 / 455.13 |
| Undo deletion | µs | 2.00 / 2.08 | 18.00 / 18.25 | 295.92 / 306.54 |
| Undo 200 typed characters | µs | 31.75 / 32.46 | 35.04 / 101.96 | 36.79 / 38.33 |
| Move by word through one paragraph | µs | 7.00 / 7.21 | 12.92 / 13.04 | 17.17 / 17.33 |
| Move by cluster into the next block | µs | 0.13 / 0.13 | 0.21 / 0.21 | 0.33 / 0.33 |
| **Paragraphs** | | 2,500 | 5,000 | 10,000 |
| Create state with consecutive IDs | ms | 0.026 / 0.027 | 0.053 / 0.054 | 0.107 / 0.133 |
| Select all and delete | ms | 1.655 / 11.591 | 3.469 / 3.492 | 7.879 / 32.083 |
| Undo | ms | 1.777 / 1.888 | 3.701 / 20.508 | 8.316 / 10.055 |
| Redo | ms | 1.373 / 4.607 | 2.854 / 2.886 | 6.155 / 86.439 |
| Split 1,000 blocks | ms | 1.409 / 1.449 | 1.422 / 24.178 | 1.550 / 1.613 |
| Join 1,000 pairs | ms | 1.128 / 2.303 | 1.110 / 22.295 | 1.198 / 15.377 |
| **Keys in a 20,000-character paragraph** | | 1,000 | 4,000 | 16,000 |
| Undo typing | ms | 0.014 / 0.017 | 0.042 / 0.053 | 0.144 / 0.169 |
| Redo typing | ms | 0.008 / 0.009 | 0.009 / 0.012 | 0.012 / 0.014 |
| Undo backspace | ms | 0.021 / 0.121 | 0.068 / 0.081 | 0.249 / 0.263 |
| Redo backspace | ms | 0.007 / 0.008 | 0.003 / 0.004 | 0.006 / 0.009 |
| Undo delete | ms | 0.021 / 0.025 | 0.068 / 0.084 | 0.243 / 0.257 |
| Redo delete | ms | 0.007 / 0.011 | 0.004 / 0.007 | 0.008 / 0.010 |
| **Family emoji deleted** | | 1,000 | 2,000 | 4,000 |
| Undo backspace | ms | 0.035 / 0.043 | 0.073 / 0.079 | 0.149 / 0.152 |
| Undo delete | ms | 0.036 / 0.038 | 0.072 / 0.076 | 0.144 / 0.149 |
| **Characters** | | 25,000 | 50,000 | 100,000 |
| Next word end, one run | µs | 117.71 / 240.38 | 235.04 / 240.58 | 469.96 / 472.04 |
| Previous word start, one run | µs | 120.96 / 121.63 | 241.58 / 243.75 | 483.00 / 501.71 |
| Next word end, 1,000 runs | µs | 123.17 / 128.58 | 241.13 / 247.25 | 477.38 / 482.00 |
| Previous word start, 1,000 runs | µs | 126.13 / 127.96 | 241.29 / 245.38 | 477.13 / 497.13 |
| Split one paragraph | µs | 4.71 / 4.79 | 10.08 / 11.04 | 16.13 / 16.33 |
| Rejoin it | µs | 3.13 / 3.29 | 6.58 / 6.96 | 7.42 / 7.71 |
| Type one word, whole group | ms | 30.409 / 40.083 | 67.821 / 71.235 | 404.940 / 457.833 |
| Undo that group | ms | 0.210 / 2.233 | 0.712 / 0.793 | 2.217 / 5.764 |
| **Isolated edits** | | 5,000 | 10,000 | 20,000 |
| Record at depth 10,000 | ms | 2.997 / 8.318 | 5.770 / 51.773 | 14.111 / 19.809 |
| **One key in 100,000 characters** | | History on | Limits zero | — |
| Type one character | µs | 6.42 / 6.88 | 6.75 / 7.04 | — |
| **Middle of 10,000 paragraphs** | | Enter | Backspace | — |
| One command | µs | 109.50 / 293.25 | 68.08 / 86.79 | — |
| **Read and load** | | Current | — | — |
| Previous cluster at 100,000 bytes in 1,000 runs | µs | 6.88 / 7.55 | — | — |
| Decode just under 16 MiB | ms | 89.508 / 108.918 | — | — |
| Encode just under 16 MiB | ms | 17.416 / 19.094 | — | — |
| **Formatting and lists** | | Note | Article | Report |
| Toggle at a caret and type one key | µs | 1.58 / 1.71 | 2.13 / 2.25 | 2.96 / 3.08 |
| Type at the trailing edge of a link | µs | 1.79 / 1.83 | 2.08 / 2.17 | 2.58 / 2.71 |
| Toggle bold on a sentence | µs | 1.33 / 1.46 | 1.71 / 1.75 | 2.17 / 2.17 |
| Toggle underline on all text | µs | 2.92 / 3.00 | 33.71 / 57.83 | 502.50 / 520.08 |
| Clear formatting on a sentence | µs | 1.75 / 1.79 | 2.17 / 2.29 | 2.83 / 3.79 |
| Clear formatting on all text | µs | 3.63 / 3.71 | 42.33 / 43.92 | 645.29 / 954.25 |
| Set link on a sentence | µs | 1.88 / 1.88 | 2.38 / 2.63 | 2.92 / 6.96 |
| Remove link on a sentence | µs | 2.42 / 2.54 | 2.92 / 3.04 | 3.54 / 3.79 |
| One heading and back | µs | 1.83 / 1.92 | 2.29 / 2.42 | 3.33 / 14.04 |
| One code block and back | µs | 6.38 / 6.75 | 9.33 / 134.00 | 9.54 / 24.42 |
| Convert all blocks to numbered items | µs | 1.79 / 1.83 | 18.63 / 18.92 | 280.33 / 734.96 |
| Enter at end of heading | µs | 1.96 / 2.04 | 2.83 / 2.96 | 6.67 / 36.50 |
| Indent ten items | µs | 4.46 / 4.67 | 6.75 / 7.04 | 8.42 / 10.71 |
| Outdent ten items | µs | 5.29 / 30.67 | 7.75 / 8.08 | 9.00 / 9.46 |
| Check a task | µs | 0.96 / 1.08 | 1.17 / 1.21 | 1.58 / 2.04 |
| Number the whole list | µs | 0.33 / 0.33 | 2.63 / 2.71 | 44.38 / 62.79 |
| **Selected blocks** | | 2,500 | 5,000 | 10,000 |
| Toggle underline | ms | 1.951 / 13.436 | 4.221 / 14.318 | 9.134 / 30.644 |
| Read underline coverage | ms | 0.154 / 0.161 | 0.310 / 0.320 | 0.632 / 2.010 |
| Convert to headings | ms | 1.648 / 1.671 | 3.455 / 3.522 | 7.312 / 9.323 |
| Convert to code | ms | 2.411 / 5.419 | 5.075 / 5.508 | 10.518 / 32.467 |
| Undo conversion to code | ms | 2.061 / 3.959 | 4.489 / 6.688 | 10.235 / 17.986 |
| Indent selected items | ms | 1.549 / 2.240 | 3.190 / 5.119 | 6.792 / 16.945 |
| Number all items | ms | 0.149 / 0.154 | 0.297 / 0.299 | 0.606 / 0.624 |
| Enter in middle item | µs | 31.67 / 32.71 | 59.04 / 63.00 | 113.50 / 126.42 |
| Backspace at start of middle item | µs | 1.75 / 1.83 | 1.96 / 2.46 | 2.83 / 4.08 |
| **One key in 100,000 characters** | | Pending bold | Link edge | — |
| Type one character | µs | 17.46 / 18.29 | 21.88 / 132.92 | — |
| **Toolbar reads** | | Caret | Selection | Whole report |
| Five coverages, selected link and 13 permissions | µs | 71.13 / 3254.29 | 118.25 / 119.29 | 88.25 / 206.21 |
| **Instances and policies** | | Note | Article | Report |
| Type one key via EditorState.run | µs | 1.04 / 1.08 | 1.33 / 1.42 | 1.71 / 1.92 |
| Type one key via Editor.run | µs | 1.00 / 1.04 | 1.33 / 1.42 | 1.63 / 7.08 |
| Type with all core features disabled | µs | 1.00 / 1.13 | 1.29 / 1.33 | 1.71 / 1.88 |
| Refuse a disabled bold toggle | µs | 0.02 / 0.02 | 0.02 / 0.02 | 0.02 / 0.02 |
| **Host insertion in report** | | Empty history | 100 entries | — |
| Insert one character via apply_host | µs | 1.17 / 1.33 | 4.21 / 4.38 | — |
| **Whole value** | | Report | 10,000 paragraphs | — |
| Update with an equal value | µs | 56.25 / 150.92 | 879.46 / 1197.38 | — |
| Update with a change in the last paragraph | µs | 23.79 / 24.96 | 368.42 / 8936.75 | — |
| **Lifecycle** | | Blank | Load report | — |
| Create or load an EditorState | µs | 0.25 / 0.25 | 442.79 / 1039.79 | — |
| **Change events and saving** | | Note | Article | Report |
| Type a key, full queue left undrained | µs | 0.96 / 1.00 | 1.21 / 1.25 | 1.63 / 1.71 |
| Type a key and take its event | µs | 1.00 / 1.04 | 1.29 / 1.33 | 1.71 / 1.88 |
| Run, take, record and check due | µs | 1.00 / 1.08 | 1.29 / 1.38 | 1.71 / 1.92 |
| Take one event from a full queue | ns | 52 / 62 | 78 / 130 | 93 / 114 |
| Record a local event | ns | 1 / 2 | 1 / 2 | 1 / 2 |
| Record a host event | ns | 2 / 2 | 2 / 2 | 2 / 2 |
| Begin and confirm a save | ns | 7 / 7 | 5 / 5 | 7 / 7 |
| Read status | ns | 0.98 / 1.30 | 0.98 / 1.30 | 0.98 / 1.30 |
| Read close warning | ns | 0.98 / 0.98 | 0.98 / 0.98 | 0.65 / 0.98 |
| Snapshot without a document ID | µs | 0.88 / 0.92 | 9.58 / 9.71 | 111.29 / 112.96 |
| Encode the same document | µs | 0.88 / 0.92 | 9.71 / 10.00 | 111.21 / 112.58 |
| **Drafts, revisions and read-only** | | Note | Article | Report |
| Encode draft from an existing snapshot | µs | 0.13 / 0.13 | 0.46 / 0.50 | 6.92 / 7.08 |
| Take snapshot and encode draft | µs | 1.00 / 1.04 | 10.21 / 10.46 | 116.79 / 121.71 |
| Load the snapshot bytes | µs | 2.75 / 2.92 | 31.92 / 32.13 | 437.25 / 556.92 |
| Decode draft including document load | µs | 4.17 / 4.33 | 43.04 / 43.33 | 581.83 / 594.79 |
| Check matching draft scope | ns | 8 / 9 | 8 / 8 | 8 / 8 |
| Rebase to a different revision | ns | 5 / 6 | 5 / 6 | 5 / 5 |
| Refuse one key in a read-only session | ns | 15 / 16 | 15 / 16 | 15 / 16 |
| **Interchange** | | Note | Article | Report |
| Import exported HTML | µs | 8.13 / 8.25 | 108.42 / 109.29 | 1403.71 / 4397.21 |
| Export HTML | µs | 2.25 / 2.29 | 37.54 / 37.63 | 566.17 / 581.21 |
| Encode fragment envelope | µs | 0.79 / 0.79 | 8.00 / 284.29 | 107.21 / 108.04 |
| Decode fragment envelope | µs | 4.50 / 4.71 | 45.54 / 58.54 | 652.75 / 667.17 |
| Read plain text into a fragment | µs | — | — | 454.46 / 1159.33 |
| Conform with bold disabled | µs | — | 14.75 / 14.92 | — |
| Copy all three flavours | µs | — | — | 873.58 / 888.50 |
| Copy one word in all three flavours | µs | — | — | 1.21 / 1.29 |
| **Paste one word into the article** | | Envelope | HTML | Text |
| Paste one flavour | µs | 3.46 / 3.50 | 2.42 / 2.50 | 2.13 / 2.17 |
| **Other inputs** | | Current | — | — |
| Paste article envelope into a blank editor | µs | 95.96 / 96.79 | — | — |
| Import about 100 KiB of hostile HTML | ms | 1.252 / 39.731 | — | — |

Typing a growing word took 30.409 ms for 25,000 keys and 404.940 ms for 100,000 keys (13.32× for 4× the input). Each key copies the paragraph it touches. The saved table already showed this cost. Undo of the group grew 10.54×.

At four times the paragraphs, creating state took 4.06× as long, deleting all took 4.76×, undo took 4.68× and redo took 4.48×.

From note to report, HTML import grew 172.76× for 166.7× as many input bytes and export grew 251.63× for 159.6× as many canonical bytes. Those documents also differ in structure. A previous same-shape check exported one, four and sixteen copies of the report in 1.287, 5.145 and 23.423 ms (best of five).

#### Shared native measurements

The ABI 7 comparison at `6adfadd` retained 281 native rows. The saved numbers combine the engine at `831b3f5`, including its 32 corrected rows, with 21 interchange rows from `6eb84b3`. The new full runs began at one-minute loads of 32.26, 23.41, 24.79. The machine was shared with other Blood jobs. Each initial median uses the middle run by row, with its own p95.

12 shared medians moved more than 20% in either direction before rounding. Only these rows were repeated in seven alternating pairs on an archive of `b91df74` and the measured core at loads 9.67–58.48. Each column marked × 7 gives the middle of seven medians. The native table uses that run’s p95. On both trees the scratch harness renamed its private `session_action` to avoid a collision with a test helper. Where p95 reached one second the harness stored both statistics rounded up to the next microsecond. The timed operations were unchanged. The change uses the paired values where present and the initial comparison elsewhere. The first rows include typing controls.

| Native median (ns) | Saved | Initial | Base × 7 | Current × 7 | Change |
| --- | ---: | ---: | ---: | ---: | ---: |
| `note_type` | 984 | 992 | — | — | +0.8% |
| `article_type` | 1,224 | 1,234 | — | — | +0.8% |
| `report_type` | 1,538 | 1,540 | — | — | +0.1% |
| `note_key` | 1,000 | 1,041 | — | — | +4.1% |
| `article_key` | 1,292 | 1,333 | — | — | +3.2% |
| `report_key` | 1,750 | 1,709 | — | — | -2.3% |
| `history_on` | 6,041 | 6,417 | — | — | +6.2% |
| `history_off` | 6,250 | 6,750 | — | — | +8.0% |
| `hot_pending` | 16,084 | 17,458 | — | — | +8.5% |
| `hot_edge` | 20,917 | 21,875 | — | — | +4.6% |
| `type_long_25000` | 25,440,708 | 30,409,209 | — | — | +19.5% |
| `type_long_50000` | 64,500,334 | 67,821,334 | — | — | +5.1% |
| `type_long_100000` | 430,871,417 | 404,939,750 | — | — | -6.0% |
| `article_fragment_conform` | 13,500 | 16,500 | 14,625 | 14,750 | +0.9% |
| `article_fragment_decode` | 43,625 | 77,917 | 45,958 | 45,542 | -0.9% |
| `article_recovery_wrap` | 583 | 459 | 459 | 458 | -0.2% |
| `bulk_code_5000` | 5,623,375 | 7,084,750 | 4,961,000 | 5,074,833 | +2.3% |
| `bulk_number_5000` | 297,334 | 493,416 | 293,625 | 296,791 | +1.1% |
| `delete_2500` | 1,642,125 | 2,167,083 | 1,681,042 | 1,654,917 | -1.6% |
| `encode_near_limit` | 19,803,792 | 31,360,250 | 20,828,958 | 17,416,125 | -16.4% |
| `note_save_warning` | 0.656 | 0.977 | 0.977 | 0.977 | +0.0% |
| `note_save_write` | 7 | 5 | 7 | 7 | +0.0% |
| `redo_delete_16000` | 4,500 | 7,042 | 6,917 | 7,709 | +11.5% |
| `report_save_write` | 7 | 5 | 7 | 7 | +0.0% |
| `undo_long_100000` | 1,563,209 | 2,080,958 | 2,174,833 | 2,217,000 | +1.9% |

After pairing, all 281 medians were within 20% of their baseline. These are elapsed times under shared load. The median for one key through EditorState.run changed by +4.1%, +3.2% and −2.3% on the note, article and report. The tails varied more. Typing a sentence in the note took 0.99 µs per key at the median and 102.26 µs at p95. These runs cannot isolate the cost of a single store or prove the cause of a change.

### A key in the Blood view

The [Blood view](view.md#the-widget) on macOS was built in release mode. Each of three runs typed 60 warm-up keys and measured 200 more, starting at byte 12 of the middle paragraph. Every seventh key inserts a space and the others insert “x”. Starting one-minute loads were 12.12, 12.12, 12.67. Each entry is the median of three measurements with [minimum–maximum] across runs, separately for each statistic. The example’s “10,000 words” means 10,000 generated slots. Because “of an ” occupies one slot, each input has 13,000 space-separated words and 64,000 ASCII text clusters including spaces.

| Paragraphs × slots | Stage (ms) | p50 | p95 | Maximum |
| --- | ---: | ---: | ---: | ---: |
| 500 × 20 | Edit | 0.066 [0.060–0.099] | 0.218 [0.197–0.232] | 0.589 [0.490–1.454] |
| 500 × 20 | Frame | 2.457 [2.375–2.644] | 6.274 [3.079–7.404] | 19.336 [7.235–25.694] |
| 500 × 20 | Whole key | 2.525 [2.423–2.760] | 6.511 [3.197–7.478] | 19.482 [7.323–25.776] |
| 25 × 400 | Edit | 0.183 [0.163–0.391] | 0.605 [0.232–0.980] | 4.082 [0.800–6.317] |
| 25 × 400 | Frame | 2.701 [2.602–3.526] | 3.621 [3.618–10.927] | 8.413 [6.234–22.401] |
| 25 × 400 | Whole key | 2.887 [2.765–4.045] | 4.275 [3.845–11.565] | 10.257 [6.432–22.981] |
| 1 × 10,000 | Edit | 5.954 [3.394–6.234] | 9.970 [4.932–16.068] | 20.848 [9.869–34.113] |
| 1 × 10,000 | Frame | 3.135 [2.977–3.386] | 9.557 [8.355–21.174] | 29.181 [20.021–67.201] |
| 1 × 10,000 | Whole key | 10.197 [6.402–11.701] | 15.717 [13.600–31.859] | 38.199 [23.379–80.350] |

Whole-key p95 was 6.511, 4.275 and 15.717 ms respectively, against the [50 ms target](../requirements.md) for 10,000 words. All three medians of run p95s fall within that threshold in this offscreen test. The slowest individual key took 80.350 ms in the single paragraph. The earlier feasibility probe recorded 2.15, 3.33 and 51.1 ms. No competing editor here draws in Blood. The web editors’ browser latencies have a different input and rendering path.

| Paragraphs × slots | First layout (ms) | 552 → 500 (ms) | 500 → 552 (ms) | Layouts/key |
| --- | ---: | ---: | ---: | ---: |
| 500 × 20 | 5.147 [4.982–7.489] | 3.777 [3.706–6.487] | 3.485 [3.408–3.867] | 1 |
| 25 × 400 | 3.865 [3.818–4.240] | 5.264 [3.758–6.129] | 3.337 [3.303–3.820] | 1 |
| 1 × 10,000 | 4.316 [4.157–4.484] | 4.091 [3.252–5.298] | 3.378 [3.230–3.461] | 1 |

The first resize lays out a loaded document at 552 × 952 points. Each width change rebuilds every row. Every key rebuilt exactly one row, including warm-up. These times exclude loading, font setup and opening the surface.

| Paragraphs × slots | Command (µs) | Layout (µs) | Display list (µs) | Replay (µs) | Scene step incl. replay (µs) | Present (µs) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 500 × 20 | 19.3 | 46.2 | 13.1 | 71.3 | 172.2 | 2,636.2 |
| 25 × 400 | 27.8 | 217.1 | 8.2 | 27.8 | 132.1 | 3,021.1 |
| 1 × 10,000 | 293.2 | 4,495.8 | 9.4 | 28.3 | 111.4 | 3,237.5 |

In a separate instrumented run, the view’s display-list replay accounted for 2.5%, 0.8% and 0.8% of median frame time respectively. The toolkit took most of the time for 500 and 25 paragraphs. Layout took most for a single long paragraph. Replay is inside the scene step. Presentation draws into the toolkit’s 600 × 1,000 offscreen surface. The edit includes the transaction, checking rows, laying out one block and rebuilding the visible display list. Medians of parts need not add to a whole. The timer excludes delivery of a real key event, an input method and presentation in a window.

| Paragraphs × slots | Before (bytes) | After (bytes) | Increase (bytes) | Clusters | Bytes/cluster |
| --- | ---: | ---: | ---: | ---: | ---: |
| 500 × 20 | 23,822,336 | 33,619,968 | 9,797,632 | 64,000 | 153.1 |
| 25 × 400 | 23,511,040 | 32,636,928 | 9,125,888 | 64,000 | 142.6 |
| 1 × 10,000 | 23,150,592 | 37,830,656 | 14,680,064 | 64,000 | 229.4 |

Each row uses a fresh process. The difference in resident size across first layout includes the display list, measurements, allocator pages and temporary storage still resident. It estimates the process cost of keeping this view open. It cannot isolate live layout allocations.

## Features

Interchange and policy checked 2027-01-02, other rows 2027-01-01, against [Phases 1–4](../requirements.md). The engine column records what works in this build. **Partly** includes features that still need host support, such as opening checked links, navigation across wrapped lines in a production view and handling application suspension. The playground includes editing controls, a link dialog, policy switches, clipboard events, HTML and plain-text views and a simulated save server.

For peers, **yes** means the named capability is documented, **partly** means only part of the requirement was confirmed, and **plugin** points to an official add-on for the capability. **Not checked** means there was too little evidence to rate it. A plugin or a documented example does not establish every edge case in our requirements. The numbers identify the matching requirements. Build, bridge, test-only and publishing tasks are omitted.

| Capability | Bloody Rich Text | Quill | ProseMirror | TipTap | Lexical | Slate |
| --- | --- | --- | --- | --- | --- | --- |
| P1-01 Headless document engine | yes | no[^q] | yes[^pm] | partly[^t] | plugin[^lh] | yes[^s] |
| P1-02 Versioned document schema | yes | partly[^q] | partly[^pm] | partly[^t] | partly[^lj] | partly[^sn] |
| P1-04 Safe load validation | partly. Validated load and non-mutating Blood rendering. DOM view pending | not checked | partly[^pm] | partly[^t] | not checked | partly[^sn] |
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
| P2-12 Independent controls for UI, permissions and stored data | Paste respects permissions on both targets. Hiding a button preserves formatting. The page blocks disabled shortcuts. Blood host buttons await P4-06[^bclip] | partly[^qf] | not checked | partly[^tu] | partly[^lv] | not checked |
| P3-01 Lossless persistence contract | yes, versioned canonical bytes, change ID and optional host ID[^brsave] | Delta via getContents and setContents[^qsave] | Node JSON with a matching schema[^psave] | getJSON and setContent with matching extensions[^tsave] | EditorState JSON with registered nodes[^lsave] | host serializes and restores children[^ssave] |
| P3-02 Committed change events | yes, bounded queue with origin, base, resulting ID and count[^brsave] | text-change gives Delta, previous Delta and source[^qsave] | dispatchTransaction receives a transaction with steps, selection and metadata[^psave] | update gives editor, transaction and appended transactions[^tsave] | update listener gets current and previous state, dirty nodes and tags[^lsave] | onChange receives an optional operation, React onValueChange gets children[^ssave] |
| P3-03 Save lifecycle states | yes, six states, explicit or debounced, stale results ignored[^brsave] | host tracks saves[^qsave] | host or plugin tracks saves[^psave] | host or extension tracks saves[^tsave] | host tracks saves[^lsave] | host tracks saves[^ssave] |
| P3-04 Failure and suspension safety | partly, retry, copy, warning and synchronous snapshot[^brsave] | host handles failures and suspension[^qsave] | host handles failures and suspension[^psave] | host handles failures and suspension[^tsave] | host handles failures and suspension[^lsave] | host handles failures and suspension[^ssave] |
| P3-05 Local draft recovery | scoped record, current, stale or foreign verdict, restore, copy and discard. The host stores the bytes[^brsave] | host stores and scopes a Delta[^qsave] | host stores and scopes Node JSON[^psave] | host stores and scopes editor JSON[^tsave] | host stores and scopes EditorState JSON[^lsave] | host stores and scopes children, as in the storage example[^ssave][^sn] |
| P3-06 Conflict detection and safe retries | base revision, retry key, conflict state and explicit resolution. The store enforces conditional writes[^brsave] | host checks revisions and retries[^qsave] | host checks stored revisions and retries[^psave] | host checks stored revisions and retries[^tsave] | host checks revisions and retries[^lsave] | host checks revisions and retries[^ssave] |
| P3-07 Read-only enforcement | refuses commands, composition, transactions, history and host updates. Explicit replacement and saving work[^brsave] | readOnly blocks user edits by default. API writes work[^qsave] | editable can block DOM edits. Transactions can still dispatch[^psave] | setEditable(false) disables view edits. Commands can still dispatch[^tsave] | setEditable(false) blocks user edits. update and setEditorState work[^lsave] | Editable readOnly blocks view edits. Core transforms work[^ssave] |
| P3-08 Sanitization | Blood and Wasm allowlist elements, styles and URLs on import, paste and export. The page shows skipped scripts, images and unsafe links as losses, retaining link text. The Blood widget draws inert text and fallbacks. The DOM view remains to be checked[^bclip] | Matchers and registered formats. Link creation replaces `javascript:` with `about:blank`. Body script text can survive. Image checks its source scheme[^qclip] | Schema rules ignore scripts. Basic schema takes images and string destinations, including `javascript:`[^pclip] | ProseMirror rules ignore scripts. StarterKit drops `javascript:` links and has no image node[^tclip] | Registered node conversions skip scripts. LinkNode can store `javascript:` but renders `about:blank`. No image node in this set[^lclip] | No general HTML import. No link, script or image policy for the app’s own formats[^sclip] |
| P3-09 HTML import and export | Blood and Wasm read and write the subset. The Load tab opens or pastes HTML and displays exported source with loss counts by kind[^bclip] | Browser DOMParser to Delta, getSemanticHTML out[^qclip] | Browser parses detached HTML, schema reads and serializes DOM[^pclip] | ProseMirror paste, browser DOMParser for HTML strings, getHTML out[^tclip] | Browser DOMParser and @lexical/html convert between DOM and nodes, generate HTML[^lclip] | Copies selected DOM as HTML. General HTML conversion belongs to the app[^sclip] |
| P3-09 Plain-text extraction | Blood and Wasm export LF between blocks, fallback labels and `---` for a divider. The Load tab shows the text[^bclip] | getText joins text inserts including line breaks, omits embeds[^qclip] | textBetween takes a block separator and leaf text or callback[^pclip] | getText takes a separator and per-node serializers[^tclip] | getTextContent joins child text with double breaks after non-inline elements[^lclip] | Node.string concatenates text. The DOM clipboard adds line breaks[^sclip] |
| P3-10 Clipboard | Atomic cut and paste on both targets. Chrome copies all three flavours. The core prefers a validated fragment, then HTML, then text. Shift offers text alone[^bclip] | HTML and text. No separate Delta flavour by default[^qclip] | HTML with `data-pm-slice` context and plain text[^pclip] | ProseMirror slice metadata and a configurable text serializer[^tclip] | Matching namespace JSON in `application/x-lexical-editor`, then HTML, text and URI list[^lclip] | `application/x-slate-fragment` or encoded fragment in HTML, then plain text[^sclip] |
| P4-02 Headless JavaScript and TypeScript host controls | no | not checked | partly[^pm] | partly[^tc] | plugin[^lh] | partly[^s] |
| P4-03 Editable views on desktop, web and mobile | partly. Blood draws and scrolls. Keyboard and pointer editing remain | partly[^qu] | partly[^pv] | partly[^tu] | partly[^lv] | partly[^sv] |
| P4-04 IME and mobile input | no | partly[^qu] | partly[^pv] | not checked | partly[^lv] | partly[^sv] |
| P4-05 Bidirectional text | partly. Blood lays out mixed directions and resolves visual caret positions. Navigation remains | partly[^qf] | not checked | partly[^tu] | partly[^lv] | not checked |
| P4-06 Default controls, themes and shortcuts | no | partly[^qu] | partly[^pc] | partly[^tu] | partly[^lv] | partly[^sv] |
| P4-07 Accessibility | no | not checked | not checked | not checked | partly[^lv] | not checked |
| P4-08 Offline operation and privacy by default | no | not checked | not checked | not checked | not checked | not checked |
| P4-10 Same editing behavior across platforms | no | not checked | not checked | not checked | not checked | not checked |
| P4-11 Input and opening time on reference devices | no | not checked | not checked | not checked | not checked | not checked |
| P4-12 Save and reopen across desktop, web and mobile | no | not checked | not checked | not checked | not checked | not checked |
| P4-13 Preserve formatting, IDs and custom content across devices | no | not checked | not checked | not checked | not checked | not checked |
| P4-14 Backward compatibility | no | not checked | not checked | not checked | not checked | not checked |

The table records individual capabilities. On macOS, Blood tests cover independent editors, registries, transaction mapping and whole-document host updates. WebAssembly verifies creation, strict replacement, controlled whole-document updates, revision and origin, interleaved sessions and freeing a handle. The proof ABI omits the registry, direct host transactions and the version-aware load API.

The [shared fixture](../proof/fixture/README.md) checks the same edits on Blood on macOS and WebAssembly. Headless Chrome also exercises the playground’s clipboard. The Blood widget draws offscreen. System clipboard integration and the library’s DOM view remain open. Peer columns describe package defaults. None of the five peers reports skipped and flattened content by kind. A schema alone does not establish a URL policy.

Browser editors have a substantial advantage on real-world paste. They can use the browser’s HTML parser and draw on years of handling Word and Google Docs markup. Quill ships normalizers for both. Our reader does not reconstruct misnested formatting with HTML’s adoption agency algorithm or clean up office markup. Both are scheduled for P5-08.

The save rows cover the [pinned packages](../compare/package.json) and their public interfaces. Each peer exposes content and change notifications. None of the compared packages supplies a saved baseline, a persistence dirty flag, autosave, scoped draft recovery, conditional storage writes with retry keys or a save failure and suspension policy. Lexical’s dirty nodes describe reconciliation. These findings do not cover third-party plugins or hosted services.

Bloody Rich Text keeps the host ID separately and reads it when draining. At 64 queued events further changes fold into the newest entry. On WebAssembly the host assembles the snapshot with serialized reads. The playground simulates writes in memory. A tab can restore a draft after reload. Durable storage, atomic revision checks and application lifecycle handling remain host responsibilities.

Permission and visibility checks are independent. The playground exercises disabled and hidden shortcuts while keeping existing formatting. Disabling headings, links and bold downgrades a rich paste to a plain paragraph. The page names each change and announces the report once. The playground can create, edit, remove and open checked links. A default product interface for links waits for P4-06.

The sources below describe web capabilities. For instance, a read-only view can stop typing without blocking programmatic edits. Composition events show that an editor can detect input in progress. They do not establish how it saves that input. Slate’s custom formats and draft example require application code. Device parity and host storage guarantees need separate evidence.

[^bclip]: [Interchange rules, loss reports and clipboard order](interchange.md), [policy](editing.md#feature-policies), [clipboard tests](../core/clipboard/clipboard_tests.blood), [ABI 7](bridge.md#clipboard-import-and-export) and [Chrome checks](../playground/browser-check.mjs).
[^qclip]: `quill@2.0.3`, `modules/clipboard.js` (17, 44–74, 100–157, 260–278, 447–476), `modules/normalizeExternalHTML/index.js`, `formats/link.js`, `formats/image.js`, `core/quill.js` (322–340) and `core/editor.js` (177–178). The ignore matcher targets style. Text under a script in the body can reach the text matcher.
[^pclip]: `prosemirror-view@1.46.0`, `src/clipboard.ts` (6–91, 227–245), `src/input.ts` (854–915), `prosemirror-model@1.26.0`, `src/from_dom.ts` (325–327, 490), `src/fragment.ts` (54–70), and `prosemirror-schema-basic@1.2.5`, `src/schema-basic.ts` (74–93, 110–122).
[^tclip]: The ProseMirror sources above plus `@tiptap/core@3.35.4`, `src/Editor.ts` (819–839), `src/utilities/elementFromString.ts`, `src/helpers/getHTMLFromFragment.ts`, `src/helpers/getTextBetween.ts`, `src/extensions/clipboardTextSerializer.ts`, `@tiptap/starter-kit@3.35.4/src/starter-kit.ts` and `@tiptap/extension-link@3.35.4/src/link.ts` (176–212, 322–358).
[^lclip]: Version 0.54.0 of `@lexical/clipboard`, `src/ClipboardImportExtension.ts` (149–274) and `src/clipboard.ts` (683–715, 961–983), `@lexical/html/src/index.ts` (141–160, 254–268, 492), `@lexical/link/src/LexicalLinkNode.ts` (165–247, 498–514, 1082–1107) and `lexical/src/nodes/LexicalElementNode.ts` (601–619). The [Lexical entry](../compare/entries/lexical.js) includes rich text, list, link and history.
[^sclip]: `slate@0.148.6/dist/index.js` (1178–1184) and `slate-dom@0.148.5/dist/index.js` (347–370, 378–414, 2372–2438) via `slate-react@0.148.2`. The HTML fallback looks for Slate’s fragment attribute.

[^brsave]: [Snapshot contract and transitions](persistence.md), [change events](editing.md#change-events) and [ABI 7](bridge.md#change-events-and-saving), [drafts](persistence.md#drafts) and [read-only sessions](editing.md#read-only-sessions).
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
compare/run.sh clipboard
compare/run.sh all
compare/run.sh engine
```

At the measured revision the engine command needs the two scratch harness changes described under [shared native measurements](#shared-native-measurements). The helper names collide at compile time. The original time encoding also traps if p95 reaches one second.

For the Blood view, build the [example](view.md#the-widget) in release mode and run its `--bench FILE` mode three times in separate processes. The additional phase timings and resident-size readings above used a temporary instrumented build.

Each command prints Markdown. Use `all` for size, Node model timings and headless Chrome clipboard trials (set `CHROME_BIN` if needed) and `engine` for the native table. The latter needs Blood 0.0.26 and Node 26 alone. It saves `engine.json` and uses 21 samples for word and cluster reads and the near-limit document codec. For commands, interchange and toolbar reads it takes the last 21 individual action times after at least three warm-ups, excluding resets and checks. Packages for the web measurements install with scripts disabled beside `size.json`, `model.json` and `clipboard.json` in `${BLOODYRICHTEXT_COMPARE_HOME:-${TMPDIR:-/tmp}/bloodyrichtext-compare}`. Choose a dedicated folder outside the checkout. The [harness](../compare/README.md) stays out of the editor and playground and gates nothing. For the native baseline, use the archived tree and shared entry points described in the harness guide.
