# Comparison with other web editors

How Bloody Rich Text stands against the rich text editors people use on the web today, in size, speed and features. The project owner asked for this on 2027-01-01, to see while building whether the direction is ahead or behind. Every number here is measured, with its date, versions and method; nothing is quoted from memory. It is updated with every chunk of work.

Bloody Rich Text is not finished: it has no rendering or user interface yet (Phase 4), and the others do. Read each table with the note under it.

## Size

Measured on 2027-01-01. Each editor is bundled as a minimal rich-text setup (paragraphs, bold and italic, lists, undo history) with esbuild 0.28.2, minified, with production builds selected (`--conditions=production`, `NODE_ENV` set to `production`).

| Editor | What is in the bundle | Minified | gzip | Brotli |
| --- | --- | ---: | ---: | ---: |
| Quill 2.0.3 | `quill` with the Snow theme | 205 KB | 60 KB | 52 KB |
| ProseMirror | view 1.46.0, model 1.26.0, state 1.4.4, transform, commands, keymap, history, input rules, the basic schema and lists | 224 KB | 70 KB | 62 KB |
| Lexical 0.54.0 | `lexical`, rich text, history, lists, links; no React | 279 KB | 90 KB | 77 KB |
| **Bloody Rich Text** | the WebAssembly build of the playground: model, codec, Unicode segmentation and the proof bridge | 307 KB | 94 KB | 74 KB |
| TipTap 3.35.4 | `@tiptap/core` and the starter kit (ProseMirror inside) | 399 KB | 127 KB | 109 KB |
| Slate 0.148 | `slate`, `slate-history`, `slate-react` with React 19.3.1 and React DOM | 495 KB | 146 KB | 121 KB |

Slate's core and history alone, without React, are 147 KB minified, 39 KB gzip and 31 KB Brotli.

What the row for Bloody Rich Text does and does not hold: the proof bridge exports loading, saving, inserting text, setting bold and italic, and the offset and cluster reads. The transaction and command engine is in the core but not behind an export yet, so the build leaves it out, and there is no rendering or interface code. The JavaScript beside the WebAssembly file is not counted. The number will grow; it is here so that the growth is seen.

## Speed

### The same operations on each editor's document engine

Measured on 2027-01-01 on the development Mac (Apple silicon) in Node 26.13, medians of 15 to 50 samples. Each editor runs without a browser: ProseMirror's model, state and transform packages, Lexical through `@lexical/headless`, Slate's core, and Bloody Rich Text as the WebAssembly build called through the proof bridge. Quill and TipTap are left out: Quill has no engine apart from its page, and TipTap's engine is ProseMirror. The harness checks after each kind of edit that the document really changed.

| Operation | Bloody Rich Text | ProseMirror | Lexical | Slate |
| --- | ---: | ---: | ---: | ---: |
| Load a document of 10,000 paragraphs from JSON | 7.2 ms | 5.8 ms | 36.4 ms | 26.4 ms |
| Save it to JSON | 2.5 ms | 1.2 ms | 8.4 ms | 0.8 ms |
| Type one character into a 100-character paragraph in the middle of those 10,000 | 0.7 µs | 46 µs | 844 µs | 83 µs |
| Type one character in the middle of a single paragraph of 100,000 characters | 4.7 µs | 21 µs | 6.5 µs | 19 µs |
| Make 1,000 characters of that paragraph bold, then plain again | 13 µs | 11 µs | 25 µs | 167 µs |

A microsecond (µs) is a thousandth of a millisecond; a keystroke feels instant below about 16 ms, so every editor here is fast enough at this level, and the differences matter only on slow phones and very large documents.

How far this table can be trusted:

- **It measures the engine only.** No editor here draws anything. In a real editor most of a keystroke's time goes into updating the page, which none of these numbers include. Keystroke latency of whole editors in a browser can be compared fairly only when Bloody Rich Text renders (Phase 4); that comparison is planned with it.
- **The work is not identical.** The call measured for Bloody Rich Text is the model edit behind the proof bridge: it validates and changes the document, and does not yet build an undo record or carry a selection. ProseMirror's and Slate's numbers include their transaction and selection bookkeeping, and Lexical's include its update cycle. Natively, the full command with its undo record costs about twice the bare model edit (6.2 µs against 3.3 µs, below), so the row for typing stays in the same range once the engine is behind the bridge.
- **The documents are artificial.** Plain Latin filler text, one style, no lists, links or images. Loading is strict for Bloody Rich Text (every limit and every name checked) and ProseMirror (`check()`); Slate's load is `JSON.parse` and a normalization pass.
- **The machine was not idle** (other jobs were running), so differences under about 20% mean nothing.

The harness that reruns this from the repository on realistic documents (an article with mixed formatting, a long report, text in several scripts with emoji, a paste of a whole page) and realistic actions (a burst of typing, select-all and format, undo of a long session) is tracked as CMP-01.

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

## Features

Not compared yet. CMP-01 fills a table of each line of [requirements.md](../requirements.md) against what each editor ships, each cell with its source.

## How to repeat the measurements

Install the packages named above into an empty folder with `npm install --ignore-scripts`.

Size: write one entry file per editor that imports the modules listed and mounts an editor, and bundle each with `esbuild --bundle --minify --format=esm --platform=browser --conditions=production --define:process.env.NODE_ENV='"production"'`. Compress the result with `gzip -9` and with Brotli at its default quality in Node's `zlib`.

Speed: build the playground (`playground/build.sh`), load `dist/playground/bloodyrichtext.wasm` through `dist/playground/bridge.mjs` in Node, and time the same five operations on each engine with `NODE_ENV=production`, warming up first and taking the median. Lexical's `formatText('bold')` toggles, so pass the wanted state explicitly, and assert after each kind of edit that the document changed: a first run measured a bold that never turned off.

The harness of CMP-01 will do both from the repository.
