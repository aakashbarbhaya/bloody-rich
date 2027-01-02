# Comparison with other web editors

The [playground](playground.md) edits through WebAssembly ABI 7. The tables separate the reusable engine, the playground download, Chrome’s clipboard paths and model operations without a view. The [feature table](#features) describes the capabilities tested.

Measured 2027-01-02 on macOS arm64 with Blood 0.0.26 and Node v26.13.0. The size runs started at one-minute loads of 19.83, 20.08, 25.96 and the full runs at 21.16, 19.59, 24.28. After the page fix, the Chrome-only runs started at 8.39, 8.11, 8.44. The web comparison uses the middle of three run medians per cell because the machine remained busy for ten minutes. Blood builds, fuzzing, Node and Chrome shared the machine. The native tables keep the saved core measurements at `831b3f5` and `6eb84b3` and their baseline at `cd969df`.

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
| Bloody Rich Text (Wasm) | Model, codec, Unicode, commands, history, HTML, clipboard and proof bridge | 872.5 KB | 297.6 KB | 223.6 KB |
| Bloody Rich Text (JS) | bridge.mjs, interchange.mjs and status.mjs | 15.7 KB | 5.3 KB | 4.7 KB |

A page using Bloody Rich Text needs both rows. The rows include commands and undo history and exclude the playground view and toolbar.

The other browser entries include editing and history. Quill uses Snow, Lexical runs without React, and TipTap includes ProseMirror. Slate supplies the editing primitives and leaves formatting and list behavior to the app. Slate-core is an alternative without the view. CSS, fonts and app controls are excluded.

### Playground and WebAssembly downloads

| Build | Raw bytes | gzip bytes | Brotli bytes |
| --- | ---: | ---: | ---: |
| Saved macOS ABI 6 module | 735,954 | 245,896 | 185,329 |
| macOS ABI 7 module | 872,527 | 297,564 | 223,609 |
| Saved macOS playground | 863,987 | 286,867 | 220,192 |
| macOS ABI 7 playground | 1,014,030 | 342,606 | 261,961 |
| Served ABI 6 module at `6eb84b3` | 756,262 | 253,874 | — |
| Served ABI 7 module at `4d28348` | 893,410 | 306,459 | — |

As GitHub Pages serves it, the ABI 7 module is 893,410 bytes and 306,459 with gzip: 137,148 and 52,585 more than the served ABI 6 module. The served build comes from the workflow's Linux runner, so it differs from the macOS build by about 21,000 bytes, as it did before.

The macOS module grew by 136,573 raw bytes, 51,668 gzip and 38,280 Brotli. It is 651 bytes smaller than the 873,178-byte design probe. The code section shrank by 649 bytes and the type section by two. HTML import now shares document installation with JSON replacement. The import body shrank by 998 bytes and replacement grew by 337.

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

**A key typed into the page did not get slower with this chunk.** The page check timed one “x” in the Release checklist at 1.80 ms (capture to bubbling of one `beforeinput` event, with the synchronous work of the view and without the next paint), against 0.90 ms for the same single sample on a quiet machine a chunk earlier. One sample is not a measurement, so two hundred keys were typed into the page as it was before this chunk (`874464d`) and as it is now, six times each in turn, at a one-minute load of about 8: the medians were 1.2 to 2.2 ms before and 1.1 to 1.3 ms now, with a 95th percentile of 1.7 to 3.7 ms before and 1.5 to 1.9 ms now. The difference between the runs is the machine, not the page.

### Bloody Rich Text natively

Saved native release run on macOS arm64 with Blood 0.0.26. The only production core change since the saved run moves an existing fragment into a document, outside the typing path. Each cell gives the median and p95. Group headers identify the three inputs. All timings exclude rendering. The native stories preserve the earlier paragraph, bold and italic baseline. They use the words and edit positions of the web stories. The web adapter also represents headings, lists and links.

Setup applies extra formatting or block kinds outside the timer. The three-paragraph note gains eight items for the ten-item indent and outdent trials. Bulk indent has one extra parent. The report toolbar trial selects all text. The caret and sentence trials use 100,000 characters in 1,000 alternating runs. Each toolbar trial times five mark coverage reads, one selected-link read and thirteen permission checks together. The refusal timer averages 128 calls per sample. The host insertion drops either zero or 100 undo entries. Whole-document updates receive a prepared copy and include its disposal on equality. For a change, the caller drops the returned document outside the timer.

The full-queue key follows 32 insert/delete pairs and a history clear, with the original text and caret restored. The drain and host-loop trials start with an empty queue. A take sample averages eight independent full queues. Controller-only samples average 128 prepared controllers. The host loop includes checking the deadline. Snapshot and encode use the same document, with no host ID. Their timers exclude disposal.

The draft trials add account `owner`, document ID `notes` and revision `r1`. Wrapping reads an existing snapshot. The combined trial takes it inside the timer. The bare load and draft decode use the same document. Verdict, rebase and refused-key samples each average 128 calls.

The interchange rows use each story’s own exported HTML and encoded selection. Copy includes all three formats. The single-word trials use “garden”. Paste puts that word in the middle of the article or the whole article in a blank editor. The 102,366-byte hostile page repeats nested inline tags, attributes, entities and scripts. These timers include the public core call and exclude setup, output checks and system clipboard access.

| Action | Unit | A | B | C |
| --- | --- | ---: | ---: | ---: |
| **Median / p95** | | Note | Article | Report |
| Type a sentence, per key | µs | 0.98 / 1.84 | 1.22 / 1.24 | 1.54 / 1.78 |
| Delete “garden” with six Backspaces | µs | 6.79 / 11.46 | 8.29 / 8.50 | 9.88 / 10.00 |
| Bold a sentence and clear | µs | 2.79 / 2.92 | 3.50 / 4.13 | 4.33 / 6.96 |
| Enter then Backspace | µs | 3.25 / 3.38 | 4.33 / 4.42 | 11.33 / 11.46 |
| Insert 500 words in eight paragraphs | µs | 7.00 / 7.13 | 8.50 / 8.63 | 11.71 / 14.63 |
| Select all and delete | µs | 3.13 / 3.21 | 22.88 / 80.17 | 356.83 / 436.58 |
| Undo deletion | µs | 1.92 / 1.96 | 18.13 / 18.46 | 292.88 / 409.71 |
| Undo 200 typed characters | µs | 31.71 / 87.13 | 36.17 / 111.83 | 36.67 / 42.46 |
| Move by word through one paragraph | µs | 7.50 / 7.63 | 13.63 / 13.71 | 17.29 / 18.00 |
| Move by cluster into the next block | µs | 0.13 / 0.13 | 0.21 / 0.25 | 0.33 / 0.33 |
| **Paragraphs** | | 2,500 | 5,000 | 10,000 |
| Create state with consecutive IDs | ms | 0.027 / 0.091 | 0.054 / 0.137 | 0.108 / 0.283 |
| Select all and delete | ms | 1.642 / 1.777 | 3.557 / 4.120 | 8.323 / 9.739 |
| Undo | ms | 1.790 / 19.719 | 3.719 / 55.530 | 7.719 / 56.912 |
| Redo | ms | 1.343 / 1.680 | 2.790 / 3.045 | 6.612 / 8.744 |
| Split 1,000 blocks | ms | 1.377 / 1.454 | 1.418 / 1.906 | 1.538 / 1.965 |
| Join 1,000 pairs | ms | 1.302 / 3.894 | 1.047 / 1.055 | 1.150 / 1.266 |
| **Keys in a 20,000-character paragraph** | | 1,000 | 4,000 | 16,000 |
| Undo typing | ms | 0.014 / 0.016 | 0.045 / 0.055 | 0.169 / 0.206 |
| Redo typing | ms | 0.007 / 0.008 | 0.009 / 0.010 | 0.011 / 0.013 |
| Undo backspace | ms | 0.021 / 0.098 | 0.070 / 0.077 | 0.266 / 1.875 |
| Redo backspace | ms | 0.007 / 0.010 | 0.003 / 0.004 | 0.007 / 0.011 |
| Undo delete | ms | 0.023 / 0.024 | 0.071 / 0.212 | 0.251 / 0.267 |
| Redo delete | ms | 0.007 / 0.016 | 0.004 / 0.005 | 0.004 / 0.006 |
| **Family emoji deleted** | | 1,000 | 2,000 | 4,000 |
| Undo backspace | ms | 0.035 / 0.041 | 0.076 / 0.100 | 0.150 / 0.604 |
| Undo delete | ms | 0.037 / 0.042 | 0.075 / 0.091 | 0.147 / 0.170 |
| **Characters** | | 25,000 | 50,000 | 100,000 |
| Next word end, one run | µs | 117.79 / 141.54 | 230.79 / 234.58 | 469.96 / 475.21 |
| Previous word start, one run | µs | 118.38 / 126.50 | 240.54 / 243.29 | 469.88 / 571.17 |
| Next word end, 1,000 runs | µs | 123.04 / 125.54 | 240.33 / 252.25 | 475.79 / 481.33 |
| Previous word start, 1,000 runs | µs | 122.92 / 123.67 | 240.79 / 245.17 | 473.21 / 475.04 |
| Split one paragraph | µs | 4.71 / 4.88 | 9.67 / 9.83 | 15.13 / 15.21 |
| Rejoin it | µs | 3.04 / 6.63 | 6.50 / 16.00 | 7.25 / 22.92 |
| Type one word, whole group | ms | 25.441 / 25.815 | 64.500 / 65.129 | 430.871 / 545.134 |
| Undo that group | ms | 0.258 / 2.189 | 0.852 / 1.474 | 1.563 / 1.886 |
| **Isolated edits** | | 5,000 | 10,000 | 20,000 |
| Record at depth 10,000 | ms | 2.793 / 4.363 | 5.732 / 7.231 | 12.279 / 13.718 |
| **One key in 100,000 characters** | | History on | Limits zero | — |
| Type one character | µs | 6.04 / 6.17 | 6.25 / 7.38 | — |
| **Middle of 10,000 paragraphs** | | Enter | Backspace | — |
| One command | µs | 125.38 / 281.50 | 77.63 / 129.58 | — |
| **Read and load** | | Current | — | — |
| Previous cluster at 100,000 bytes in 1,000 runs | µs | 6.94 / 6.97 | — | — |
| Decode just under 16 MiB | ms | 86.935 / 93.233 | — | — |
| Encode just under 16 MiB | ms | 19.804 / 22.316 | — | — |
| **Formatting and lists** | | Note | Article | Report |
| Toggle at a caret and type one key | µs | 1.58 / 1.63 | 2.13 / 2.25 | 3.00 / 3.25 |
| Type at the trailing edge of a link | µs | 1.75 / 1.75 | 2.04 / 2.17 | 2.50 / 2.58 |
| Toggle bold on a sentence | µs | 1.29 / 1.33 | 1.67 / 1.75 | 2.21 / 5.54 |
| Toggle underline on all text | µs | 2.79 / 2.88 | 31.58 / 31.96 | 496.17 / 611.58 |
| Clear formatting on a sentence | µs | 1.75 / 1.79 | 2.17 / 2.46 | 2.71 / 2.79 |
| Clear formatting on all text | µs | 3.67 / 3.75 | 42.33 / 42.88 | 657.79 / 1071.21 |
| Set link on a sentence | µs | 1.83 / 2.04 | 2.33 / 2.38 | 2.92 / 2.96 |
| Remove link on a sentence | µs | 2.38 / 2.46 | 2.92 / 21.83 | 3.67 / 3.92 |
| One heading and back | µs | 1.79 / 1.92 | 2.29 / 2.38 | 2.96 / 3.04 |
| One code block and back | µs | 6.38 / 6.58 | 8.75 / 8.88 | 9.29 / 9.46 |
| Convert all blocks to numbered items | µs | 1.75 / 1.79 | 18.08 / 18.29 | 272.42 / 275.75 |
| Enter at end of heading | µs | 2.00 / 2.04 | 2.67 / 2.79 | 6.83 / 7.38 |
| Indent ten items | µs | 4.46 / 4.79 | 6.54 / 6.83 | 8.21 / 8.38 |
| Outdent ten items | µs | 4.92 / 5.00 | 7.13 / 7.42 | 8.96 / 9.17 |
| Check a task | µs | 0.96 / 1.00 | 1.17 / 1.21 | 1.58 / 1.79 |
| Number the whole list | µs | 0.29 / 0.33 | 2.58 / 2.58 | 44.54 / 46.29 |
| **Selected blocks** | | 2,500 | 5,000 | 10,000 |
| Toggle underline | ms | 2.005 / 5.581 | 4.320 / 4.748 | 9.893 / 12.554 |
| Read underline coverage | ms | 0.153 / 0.155 | 0.310 / 0.378 | 0.628 / 0.836 |
| Convert to headings | ms | 1.667 / 2.322 | 3.734 / 4.266 | 7.617 / 8.545 |
| Convert to code | ms | 2.386 / 2.580 | 5.623 / 7.421 | 11.162 / 21.896 |
| Undo conversion to code | ms | 2.125 / 2.518 | 4.512 / 5.627 | 9.398 / 10.480 |
| Indent selected items | ms | 1.617 / 2.012 | 3.358 / 3.768 | 6.845 / 7.620 |
| Number all items | ms | 0.147 / 0.376 | 0.297 / 0.303 | 0.599 / 0.616 |
| Enter in middle item | µs | 33.96 / 56.71 | 49.92 / 60.88 | 136.38 / 403.33 |
| Backspace at start of middle item | µs | 1.92 / 2.92 | 2.04 / 2.75 | 2.63 / 2.92 |
| **One key in 100,000 characters** | | Pending bold | Link edge | — |
| Type one character | µs | 16.08 / 16.38 | 20.92 / 21.42 | — |
| **Toolbar reads** | | Caret | Selection | Whole report |
| Five coverages, selected link and 13 permissions | µs | 72.33 / 72.88 | 118.54 / 119.42 | 86.33 / 698.92 |
| **Instances and policies** | | Note | Article | Report |
| Type one key via EditorState.run | µs | 1.00 / 1.08 | 1.29 / 1.38 | 1.75 / 1.88 |
| Type one key via Editor.run | µs | 1.00 / 1.13 | 1.29 / 1.33 | 1.63 / 7.75 |
| Type with all core features disabled | µs | 1.00 / 1.08 | 1.33 / 1.42 | 1.75 / 1.96 |
| Refuse a disabled bold toggle | µs | 0.02 / 0.02 | 0.02 / 0.02 | 0.02 / 0.02 |
| **Host insertion in report** | | Empty history | 100 entries | — |
| Insert one character via apply_host | µs | 1.13 / 1.29 | 4.33 / 12.83 | — |
| **Whole value** | | Report | 10,000 paragraphs | — |
| Update with an equal value | µs | 56.25 / 57.33 | 940.75 / 2073.92 | — |
| Update with a change in the last paragraph | µs | 24.08 / 26.17 | 326.46 / 354.79 | — |
| **Lifecycle** | | Blank | Load report | — |
| Create or load an EditorState | µs | 0.25 / 0.25 | 429.67 / 635.29 | — |
| **Change events and saving** | | Note | Article | Report |
| Type a key, full queue left undrained | µs | 0.96 / 1.00 | 1.21 / 1.25 | 1.63 / 1.79 |
| Type a key and take its event | µs | 1.00 / 1.00 | 1.29 / 1.33 | 1.71 / 1.88 |
| Run, take, record and check due | µs | 1.00 / 1.04 | 1.33 / 1.33 | 1.71 / 1.88 |
| Take one event from a full queue | ns | 52 / 57 | 83 / 203 | 83 / 161 |
| Record a local event | ns | 1 / 1 | 1 / 2 | 1 / 1 |
| Record a host event | ns | 2 / 5 | 2 / 2 | 2 / 2 |
| Begin and confirm a save | ns | 7 / 7 | 5 / 5 | 7 / 7 |
| Read status | ns | 0.98 / 1.30 | 0.98 / 1.30 | 0.98 / 1.30 |
| Read close warning | ns | 0.66 / 0.98 | 0.98 / 0.98 | 0.66 / 0.98 |
| Snapshot without a document ID | µs | 0.88 / 0.88 | 9.42 / 9.63 | 109.92 / 113.67 |
| Encode the same document | µs | 0.83 / 0.88 | 9.46 / 9.71 | 109.58 / 152.08 |
| **Drafts, revisions and read-only** | | Note | Article | Report |
| Encode draft from an existing snapshot | µs | 0.13 / 0.13 | 0.58 / 0.58 | 6.96 / 7.17 |
| Take snapshot and encode draft | µs | 1.00 / 1.13 | 10.08 / 10.25 | 115.25 / 327.29 |
| Load the snapshot bytes | µs | 2.67 / 2.92 | 31.33 / 32.71 | 426.63 / 428.63 |
| Decode draft including document load | µs | 4.04 / 4.13 | 42.08 / 42.33 | 567.33 / 575.08 |
| Check matching draft scope | ns | 7 / 7 | 7 / 7 | 7 / 7 |
| Rebase to a different revision | ns | 5 / 5 | 5 / 5 | 5 / 5 |
| Refuse one key in a read-only session | ns | 14 / 14 | 14 / 14 | 14 / 15 |
| **Interchange** | | Note | Article | Report |
| Import exported HTML | µs | 7.58 / 7.67 | 100.88 / 101.71 | 1304.46 / 1311.08 |
| Export HTML | µs | 2.04 / 2.04 | 34.38 / 41.25 | 517.38 / 530.42 |
| Encode fragment envelope | µs | 0.71 / 0.75 | 7.42 / 7.46 | 98.92 / 99.08 |
| Decode fragment envelope | µs | 4.00 / 4.08 | 43.63 / 43.96 | 588.08 / 592.54 |
| Read plain text into a fragment | µs | — | — | 412.75 / 417.71 |
| Conform with bold disabled | µs | — | 13.50 / 20.08 | — |
| Copy all three flavours | µs | — | — | 790.63 / 796.96 |
| Copy one word in all three flavours | µs | — | — | 1.13 / 1.17 |
| **Paste one word into the article** | | Envelope | HTML | Text |
| Paste one flavour | µs | 3.08 / 3.13 | 2.25 / 2.33 | 2.00 / 2.04 |
| **Other inputs** | | Current | — | — |
| Paste article envelope into a blank editor | µs | 86.08 / 86.71 | — | — |
| Import about 100 KiB of hostile HTML | ms | 1.121 / 1.129 | — | — |

The native interchange rows above were measured again on the preceding chunk’s final tree (`6eb84b3`, load average 1.5), after the HTML reader’s later fixes; the first run at `831b3f5`, beside a fuzz campaign, had 1,390.54 µs for the report’s import and 1.141 ms for the hostile page. Between the note and report, word count rose 166.7× and the number of runs rose from 9 to 1,597. HTML import grew 172.09× for 166.7× the input bytes (1,026 to 171,072). Export grew 253.62× while the canonical document grew 159.6×. From article to report, export grew 15.05× for 12.5× as many words. The writer visits the runs and escapes their text. The three stories differ in structure. These ratios warrant attention, but do not establish an asymptotic rate. The separate scale tests passed, including repeated scripts with unfinished comments.

Holding structure constant, the release writer exported one, four and sixteen copies of the report’s 400 blocks in 1.287, 5.145 and 23.423 ms respectively (best of five, load 9.92). This is 4.00× then 4.55× for each fourfold increase, consistent with roughly linear work. Time per byte was 14% higher at the largest size. The regular writer scale test uses escaped text without the report’s marks.

Typing a single growing word took 25.441 ms at 25,000 characters and 430.871 ms at 100,000 (16.94×). Each key copies the paragraph it touches. The largest point came from the initial busy run and the two smaller points from the paired runs. Undo of that one group grew 6.07×. Splitting and rejoining a single paragraph grew 3.21× and 2.38×.

With four times as many paragraphs, creating state grew 4.04×, deleting all grew 5.07×, undo grew 4.31× and redo grew 4.92×. Bulk operations that exceeded the input ratio ranged from 4.02× to 4.94×. Recording isolated edits at the history limit grew 4.40×, undoing emoji Backspace and Delete groups grew 4.30× and 4.00×. Underlining and clearing all text grew 177.71× and 179.38× from note to report.

Individual native keys in the saved run stayed below 1 ms. Note, article and report keys via `EditorState.run` took 1.000, 1.292 and 1.750 µs against 0.959, 1.292 and 1.625 µs in the saved run. A single key in 100,000 characters took 6.041 µs plain, 16.084 µs with pending bold and 20.917 µs at a link edge. The earlier Chrome playground check measured 0.90 ms for one Release checklist key including the view. One sample does not describe sustained input latency.

#### Shared native measurements

The earlier native run started at one-minute load 6.50, with five Blood jobs, WindowServer and Chrome active. Load reached 22.89 during that run. The size and web runs started at 19.50 and 19.93. Of 260 shared medians, 32 moved more than 20% in either direction. A preliminary pair ran at loads 26.58 and 16.89, while five fuzz jobs and an injected-bug sweep ran beside it. That pair is recorded separately. The comparisons below use three fresh alternating pairs on an export of `c6afd89` and the saved core after the fuzz run and measure the 100,000-character undo row separately. The native table uses the middle median and the p95 from that same run. No shared median remained more than 20% slower.

| Native row (ns) | Saved | First run | Base repeats | Current repeats | Base used | Current used | Change |
| --- | ---: | ---: | --- | --- | ---: | ---: | ---: |
| `article_fmt_enterheading` | 2542 | 6875 | 7792 @ 9.32, 2667 @ 6.33, 2541 @ 5.15 | 2667 @ 7.79, 2666 @ 6.09, 2583 @ 4.61 | 2667 | 2666 | 0.0% |
| `article_page` | 22750 | 8417 | 24167 @ 9.32, 8000 @ 6.33, 8333 @ 5.15 | 8125 @ 7.79, 8541 @ 6.09, 8500 @ 4.61 | 8333 | 8500 | +2.0% |
| `article_recovery_load` | 54750 | 30916 | 88666 @ 9.32, 30375 @ 6.33, 30625 @ 5.15 | 31458 @ 7.79, 31166 @ 6.09, 31333 @ 4.61 | 30625 | 31333 | +2.3% |
| `article_recovery_readonly` | 12 | 15 | 37 @ 9.32, 12 @ 6.33, 13 @ 5.15 | 14 @ 7.79, 14 @ 6.09, 14 @ 4.61 | 13 | 14 | +7.7% |
| `article_save_warning` | 0.648 | 1.953 | 1.953 @ 9.32, 0.656 @ 6.33, 0.977 @ 5.15 | 0.977 @ 7.79, 0.977 @ 6.09, 0.656 @ 4.61 | 0.977 | 0.977 | +0.0% |
| `bulk_backspace_10000` | 2250 | 9125 | 34209 @ 9.32, 2209 @ 6.33, 2375 @ 5.15 | 2667 @ 7.79, 2625 @ 6.09, 2417 @ 4.61 | 2375 | 2625 | +10.5% |
| `cut_100000` | 14750 | 20000 | 45375 @ 9.32, 16250 @ 6.33, 15125 @ 5.15 | 14750 @ 7.79, 16375 @ 6.09, 15125 @ 4.61 | 16250 | 15125 | -6.9% |
| `hot_pending` | 15292 | 33500 | 45625 @ 9.32, 16084 @ 6.33, 15250 @ 5.15 | 16291 @ 7.79, 16084 @ 6.09, 16000 @ 4.61 | 16084 | 16084 | +0.0% |
| `join_10000` | 1584459 | 1240250 | 4798334 @ 9.32, 1163917 @ 6.33, 1162584 @ 5.15 | 1128041 @ 7.79, 1149583 @ 6.09, 1169458 @ 4.61 | 1163917 | 1149583 | -1.2% |
| `join_5000` | 1086292 | 1314458 | 4416417 @ 9.32, 1091458 @ 6.33, 1097584 @ 5.15 | 1016500 @ 7.79, 1087000 @ 6.09, 1047000 @ 4.61 | 1097584 | 1047000 | -4.6% |
| `many_changed` | 330458 | 410917 | 1333542 @ 9.32, 336833 @ 6.33, 321750 @ 5.15 | 331584 @ 7.79, 324125 @ 6.09, 326458 @ 4.61 | 336833 | 326458 | -3.1% |
| `merge_100000` | 6708 | 19833 | 20458 @ 9.32, 7125 @ 6.33, 6917 @ 5.15 | 7292 @ 7.79, 7250 @ 6.09, 6667 @ 4.61 | 7125 | 7250 | +1.8% |
| `note_fmt_edge` | 1709 | 4125 | 4042 @ 9.32, 1792 @ 6.33, 1750 @ 5.15 | 1750 @ 7.79, 1709 @ 6.09, 1750 @ 4.61 | 1792 | 1750 | -2.3% |
| `note_fmt_indent` | 4500 | 10500 | 12583 @ 9.32, 4375 @ 6.33, 4208 @ 5.15 | 4459 @ 7.79, 4375 @ 6.09, 4541 @ 4.61 | 4375 | 4459 | +1.9% |
| `note_fmt_number` | 333 | 625 | 875 @ 9.32, 292 @ 6.33, 292 @ 5.15 | 333 @ 7.79, 292 @ 6.09, 292 @ 4.61 | 292 | 292 | +0.0% |
| `note_fmt_unlink` | 2375 | 5750 | 7125 @ 9.32, 2459 @ 6.33, 2459 @ 5.15 | 2458 @ 7.79, 2375 @ 6.09, 2333 @ 4.61 | 2459 | 2375 | -3.4% |
| `note_recovery_readonly` | 12 | 15 | 29 @ 9.32, 13 @ 6.33, 13 @ 5.15 | 14 @ 7.79, 14 @ 6.09, 14 @ 4.61 | 13 | 14 | +7.7% |
| `note_recovery_wrap` | 125 | 333 | 333 @ 9.32, 125 @ 6.33, 84 @ 5.15 | 84 @ 7.79, 125 @ 6.09, 125 @ 4.61 | 125 | 125 | +0.0% |
| `note_save_drain` | 1000 | 2458 | 2917 @ 9.32, 1000 @ 6.33, 1041 @ 5.15 | 1000 @ 7.79, 959 @ 6.09, 1000 @ 4.61 | 1041 | 1000 | -3.9% |
| `note_save_local` | 1 | 4 | 4 @ 9.32, 1 @ 6.33, 1 @ 5.15 | 1 @ 7.79, 1 @ 6.09, 1 @ 4.61 | 1 | 1 | +0.0% |
| `note_save_write` | 4 | 5 | 21 @ 9.32, 7 @ 6.33, 7 @ 5.15 | 6 @ 7.79, 7 @ 6.09, 7 @ 4.61 | 7 | 7 | +0.0% |
| `redo_delete_16000` | 4166 | 6917 | 8958 @ 9.32, 3250 @ 6.33, 7042 @ 5.15 | 3250 @ 7.79, 5000 @ 6.09, 4500 @ 4.61 | 7042 | 4500 | -36.1% |
| `report_recovery_readonly` | 12 | 15 | 12 @ 9.32, 13 @ 6.33, 13 @ 5.15 | 14 @ 7.79, 14 @ 6.09, 14 @ 4.61 | 13 | 14 | +7.7% |
| `report_refused` | 14 | 17 | 15 @ 9.32, 16 @ 6.33, 15 @ 5.15 | 16 @ 7.79, 16 @ 6.09, 16 @ 4.61 | 15 | 16 | +6.7% |
| `report_save_drain` | 1625 | 2042 | 1625 @ 9.32, 1750 @ 6.33, 1667 @ 5.15 | 1708 @ 7.79, 1708 @ 6.09, 1709 @ 4.61 | 1667 | 1708 | +2.5% |
| `report_save_local` | 1 | 2 | 1 @ 9.32, 1 @ 6.33, 1 @ 5.15 | 1 @ 7.79, 1 @ 6.09, 1 @ 4.61 | 1 | 1 | +0.0% |
| `report_save_take` | 78 | 145 | 93 @ 9.32, 109 @ 6.33, 88 @ 5.15 | 93 @ 7.79, 83 @ 6.09, 83 @ 4.61 | 93 | 83 | -10.8% |
| `report_save_write` | 4 | 5 | 7 @ 9.32, 7 @ 6.33, 6 @ 5.15 | 6 @ 7.79, 7 @ 6.09, 7 @ 4.61 | 7 | 7 | +0.0% |
| `type_long_25000` | 24868250 | 55714500 | 26876208 @ 9.32, 26505083 @ 6.33, 26427041 @ 5.15 | 25263208 @ 7.79, 25440708 @ 6.09, 25568375 @ 4.61 | 26505083 | 25440708 | -4.0% |
| `type_long_50000` | 62462917 | 220455750 | 64978916 @ 9.32, 65725625 @ 6.33, 65442916 @ 5.15 | 64212000 @ 7.79, 64500334 @ 6.09, 64571500 @ 4.61 | 65442916 | 64500334 | -1.4% |
| `undo_long_100000` | 1883042 | 2379458 | 1800958 @ 5.47, 1685625 @ 4.04, 1676625 @ 3.82 | 1790583 @ 5.63, 1563209 @ 3.96, 1529875 @ 4.03 | 1685625 | 1563209 | -7.3% |
| `undo_typing_1000` | 15125 | 19250 | 12417 @ 9.32, 13125 @ 6.33, 13458 @ 5.15 | 17167 @ 7.79, 13125 @ 6.09, 13959 @ 4.61 | 13125 | 13959 | +6.4% |

These are medians in nanoseconds. The saved and first runs started at loads 3.76 and 6.50 respectively. Each repeat gives time @ one-minute load. Alternating trees helps expose scheduling noise. The timings exclude the view and do not isolate one branch of the implementation.

### A key in a Blood view (feasibility probe)

Measured once, on 2027-01-02, with the throwaway probe of a Blood view ([views](view.md)): release mode on the development Mac, drawn offscreen by Blood's renderer at 600 by 1,000 points, 200 keys after 60 to warm up. Each key runs the core's command, lays out the edited paragraph again and draws one frame. The probe measures the whole paragraph again on every key, which the view that is built will not do.

| Document of 10,000 words | Core, median | Layout, median | Frame, median | Key, median | Key, p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 500 paragraphs of 20 words | 3 µs | 0.21 ms | 0.78 ms | 1.00 ms | 2.15 ms |
| 25 paragraphs of 400 words | 6 µs | 1.85 ms | 0.97 ms | 2.83 ms | 3.33 ms |
| 1 paragraph of 10,000 words | 119 µs | 42.7 ms | 5.08 ms | 48.0 ms | 51.1 ms |

This is the first time a key was measured with drawing. It has no rival in this document: the other editors run in a browser, and their keystroke latency there is CMP-02, which waits for the web view. The number it is held against is the project's own budget, a p95 of 50 ms from input to update in a 10,000-word document. A document of ordinary paragraphs is at a twentieth of it; one paragraph of 10,000 words is at its edge, nearly all of it spent measuring text that did not change. It is a probe's number, not the library's.

## Features

Interchange and policy checked 2027-01-02, other rows 2027-01-01, against [Phases 1–4](../requirements.md). The engine column records what works in this build. **Partly** includes features that still need host support, such as opening checked links, navigation across wrapped lines in a production view and handling application suspension. The playground includes editing controls, a link dialog, policy switches, clipboard events, HTML and plain-text views and a simulated save server.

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
| P2-12 Independent controls for UI, permissions and stored data | Paste respects permissions on both targets. Hiding a button preserves formatting. The page blocks disabled shortcuts. Blood host buttons await P4-06[^bclip] | partly[^qf] | not checked | partly[^tu] | partly[^lv] | not checked |
| P3-01 Lossless persistence contract | yes, versioned canonical bytes, change ID and optional host ID[^brsave] | Delta via getContents and setContents[^qsave] | Node JSON with a matching schema[^psave] | getJSON and setContent with matching extensions[^tsave] | EditorState JSON with registered nodes[^lsave] | host serializes and restores children[^ssave] |
| P3-02 Committed change events | yes, bounded queue with origin, base, resulting ID and count[^brsave] | text-change gives Delta, previous Delta and source[^qsave] | dispatchTransaction receives a transaction with steps, selection and metadata[^psave] | update gives editor, transaction and appended transactions[^tsave] | update listener gets current and previous state, dirty nodes and tags[^lsave] | onChange receives an optional operation, React onValueChange gets children[^ssave] |
| P3-03 Save lifecycle states | yes, six states, explicit or debounced, stale results ignored[^brsave] | host tracks saves[^qsave] | host or plugin tracks saves[^psave] | host or extension tracks saves[^tsave] | host tracks saves[^lsave] | host tracks saves[^ssave] |
| P3-04 Failure and suspension safety | partly, retry, copy, warning and synchronous snapshot[^brsave] | host handles failures and suspension[^qsave] | host handles failures and suspension[^psave] | host handles failures and suspension[^tsave] | host handles failures and suspension[^lsave] | host handles failures and suspension[^ssave] |
| P3-05 Local draft recovery | scoped record, current, stale or foreign verdict, restore, copy and discard. The host stores the bytes[^brsave] | host stores and scopes a Delta[^qsave] | host stores and scopes Node JSON[^psave] | host stores and scopes editor JSON[^tsave] | host stores and scopes EditorState JSON[^lsave] | host stores and scopes children, as in the storage example[^ssave][^sn] |
| P3-06 Conflict detection and safe retries | base revision, retry key, conflict state and explicit resolution. The store enforces conditional writes[^brsave] | host checks revisions and retries[^qsave] | host checks stored revisions and retries[^psave] | host checks stored revisions and retries[^tsave] | host checks revisions and retries[^lsave] | host checks revisions and retries[^ssave] |
| P3-07 Read-only enforcement | refuses commands, composition, transactions, history and host updates. Explicit replacement and saving work[^brsave] | readOnly blocks user edits by default. API writes work[^qsave] | editable can block DOM edits. Transactions can still dispatch[^psave] | setEditable(false) disables view edits. Commands can still dispatch[^tsave] | setEditable(false) blocks user edits. update and setEditorState work[^lsave] | Editable readOnly blocks view edits. Core transforms work[^ssave] |
| P3-08 Sanitization | Blood and Wasm allowlist elements, styles and URLs on import, paste and export. The page shows skipped scripts, images and unsafe links as losses, retaining link text. Library rendering awaits P4-03 on both targets[^bclip] | Matchers and registered formats. Link creation replaces `javascript:` with `about:blank`. Body script text can survive. Image checks its source scheme[^qclip] | Schema rules ignore scripts. Basic schema takes images and string destinations, including `javascript:`[^pclip] | ProseMirror rules ignore scripts. StarterKit drops `javascript:` links and has no image node[^tclip] | Registered node conversions skip scripts. LinkNode can store `javascript:` but renders `about:blank`. No image node in this set[^lclip] | No general HTML import. No link, script or image policy for the app’s own formats[^sclip] |
| P3-09 HTML import and export | Blood and Wasm read and write the subset. The Load tab opens or pastes HTML and displays exported source with loss counts by kind[^bclip] | Browser DOMParser to Delta, getSemanticHTML out[^qclip] | Browser parses detached HTML, schema reads and serializes DOM[^pclip] | ProseMirror paste, browser DOMParser for HTML strings, getHTML out[^tclip] | Browser DOMParser and @lexical/html convert between DOM and nodes, generate HTML[^lclip] | Copies selected DOM as HTML. General HTML conversion belongs to the app[^sclip] |
| P3-09 Plain-text extraction | Blood and Wasm export LF between blocks, fallback labels and `---` for a divider. The Load tab shows the text[^bclip] | getText joins text inserts including line breaks, omits embeds[^qclip] | textBetween takes a block separator and leaf text or callback[^pclip] | getText takes a separator and per-node serializers[^tclip] | getTextContent joins child text with double breaks after non-inline elements[^lclip] | Node.string concatenates text. The DOM clipboard adds line breaks[^sclip] |
| P3-10 Clipboard | Atomic cut and paste on both targets. Chrome copies all three flavours. The core prefers a validated fragment, then HTML, then text. Shift offers text alone[^bclip] | HTML and text. No separate Delta flavour by default[^qclip] | HTML with `data-pm-slice` context and plain text[^pclip] | ProseMirror slice metadata and a configurable text serializer[^tclip] | Matching namespace JSON in `application/x-lexical-editor`, then HTML, text and URI list[^lclip] | `application/x-slate-fragment` or encoded fragment in HTML, then plain text[^sclip] |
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

The [shared fixture](../proof/fixture/README.md) checks the same edits on Blood on macOS and WebAssembly. Headless Chrome also exercises the playground’s clipboard. A Blood host with a system clipboard and the library’s own views still wait for P4-03. Peer columns describe package defaults. None of the five peers reports skipped and flattened content by kind. A schema alone does not establish a URL policy.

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

Each command prints Markdown. Use `all` for size, Node model timings and headless Chrome clipboard trials (set `CHROME_BIN` if needed) and `engine` for the native table. The latter needs Blood 0.0.26 and Node 26 alone. It saves `engine.json` and uses 21 samples for word and cluster reads and the near-limit document codec. For commands, interchange and toolbar reads it takes the last 21 individual action times after at least three warm-ups, excluding resets and checks. Packages for the web measurements install with scripts disabled beside `size.json`, `model.json` and `clipboard.json` in `${BLOODYRICHTEXT_COMPARE_HOME:-${TMPDIR:-/tmp}/bloodyrichtext-compare}`. Choose a dedicated folder outside the checkout. The [harness](../compare/README.md) stays out of the editor and playground and gates nothing. For the native baseline, use the archived tree and shared entry points described in the harness guide.
