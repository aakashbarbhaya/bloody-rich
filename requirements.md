# Bloody Rich Text Requirements

A customizable, cross-platform rich text editor library in Blood (`0.0.26`), where documents round-trip across devices without losing content or formatting. It serves two ecosystems with one core. Applications built with Blood embed it as a Blood package, starting with desktop on macOS, Linux, and Windows. JavaScript and TypeScript applications install it from npm, starting with the web, where the core runs as WebAssembly, and with mobile (iOS and Android) through React Native, where it runs as a native library.

Phases 1–4: MVP (`P0`) · Phase 5: Rich authoring (`P1`) · Phase 6: Publishing & collaboration (`P2`).

**Order of platforms.** The editor is built and verified first for Blood on macOS and for WebAssembly on the web. Linux, Windows, iOS and Android are added one at a time once it is complete on those two. Until then a requirement that names those platforms is verified on macOS and WebAssembly only, and its checkbox stays open.

## Phase 1: Blood Core, Schema & Bridge Proof (P0)

- [x] **Headless Blood core** — Create, inspect, edit, and serialize documents in pure Blood `0.0.26` with no UI, browser, JS runtime, network, or DB, passing `blood test`, `blood check`, and `blood lint`.
- [x] **Versioned document schema** — Define a versioned format for blocks, text, marks, attributes, text direction, language, stable IDs, and extension data; exclude UI state (focus, selection, toolbar config).
- [ ] **Platform bridge proof** — Prove loading, editing, and saving one document on every target: inside a Blood desktop application on macOS, Linux, and Windows, and through a minimal Blood bridge on web (Wasm), iOS, and Android; record supported architectures and build types.
- [ ] **Safe load validation** — Validate before editing or rendering; reading or selecting must trigger zero writes, and failed loads must never overwrite data with an empty document.
- [x] **Schema bounds and load fuzzing** — Enforce limits on document size, nesting depth, duplicate IDs, invalid spans, and cycles with typed errors; fuzz load, validation, and serialization with zero crashes.
- [ ] **Unknown content preservation** — Keep unrecognized blocks, marks, and attributes intact as inert data with a plain-text fallback label; block edits that would corrupt them.
- [ ] **Version and migration handling** — Separate unknown nodes in a known schema from unsupported format versions; run migrations on a copy so failures leave the original recoverable.
- [ ] **Extension registry** — Register custom blocks, inline objects, marks, attributes, and command hooks by stable IDs with validation, serialization, and fallbacks; reject duplicates.

## Phase 2: Core Editing Engine & Commands (P0)

- [ ] **UTF-8 and grapheme safety** — Map cleanly between Blood UTF-8 byte offsets and host text offsets; move and delete by grapheme clusters (emoji, accents, complex scripts) without splitting characters.
- [ ] **Transactions, commands, and state queries** — Apply every edit as an atomic transaction that maps selections; expose unified commands and availability/active/mixed queries that reject invalid edits cleanly.
- [ ] **Selection and navigation** — Support forward/backward selection across blocks, word/line movement, and atomic object selection with carets before or after non-text blocks.
- [ ] **Basic text editing** — Support insert, replace, delete, paragraph split/join, hard line breaks, and select all; deleting everything leaves a valid caret, and empty docs never serialize placeholder text.
- [ ] **Provisional composition state** — Model IME composition as provisional edits separate from committed text, undo history, and save events until committed or canceled.
- [ ] **Core inline marks** — Toggle and combine bold, italic, underline, strikethrough, and inline code; clear formatting on selection only, and keep marks when replacing a uniformly formatted word.
- [ ] **Links** — Create, edit, open, and remove links independently of label text while enforcing safe URL schemes; trailing-edge typing continues emphasis but exits links and inline code by default.
- [ ] **Core blocks** — Convert between paragraphs, headings (H1–H6), blockquotes, code blocks (preserving whitespace), and dividers; Enter at the end of a heading starts a paragraph.
- [ ] **Lists and tasks** — Support nested bullet, numbered, and task lists with split, indent/outdent, Backspace join, task toggle, and a keyboard-only exit from empty items.
- [ ] **Undo and redo** — Group consecutive typing and treat each atomic transaction as one step; restore selection on undo/redo and reset history when loading a new document.
- [ ] **Instance lifecycle and isolation** — Support create, load, replace, controlled host updates (without moving caret or echoing saves), and dispose; instances never share state, history, or callbacks.
- [ ] **Decoupled feature policies** — Separate UI visibility, edit permissions, rendering, and data preservation; hiding a button never strips formatting, and disabling a feature blocks shortcuts and paste.

## Phase 3: Persistence, Safety & Core I/O (P0)

- [ ] **Lossless persistence contract** — Expose a versioned document snapshot for lossless storage and reload; the host application owns database persistence, authorization, and synchronization.
- [ ] **Committed change events** — Emit one event per committed transaction with document ID, origin, base revision, and change ID; selection-only changes and programmatic loads never trigger save loops.
- [ ] **Save lifecycle states** — Track host save states (`edited`, `pending`, `local draft`, `confirmed`, `failed`, `conflicted`) for explicit or debounced saves; stale confirmations never clear newer edits.
- [ ] **Failure and suspension safety** — Retain unsaved edits on error, timeout, backgrounding, or close; expose retry, save-as-copy, close-warning hooks, and a synchronous snapshot hook for best-effort host saves.
- [ ] **Local draft recovery** — Persist and restore unsaved drafts across restarts through host storage hooks, scoped by account, document, and base revision with restore, save-as-copy, or discard actions.
- [ ] **Conflict detection** — Require atomic base-revision checks, reject stale saves, and make retries idempotent; preserve both versions for host reload, save-as-copy, or explicit resolution.
- [ ] **Read-only enforcement** — Block all editor, shortcut, API, and async host mutations in read-only or revoked sessions while letting the host independently authorize every durable write.
- [ ] **Sanitization** — Enforce allowlists for elements, styles, URLs, and embeds on paste, import, render, and export; strip scripts and unsafe URLs while keeping unknown data inert.
- [ ] **HTML and plain text** — Import/export a defined HTML subset and extract plain text with block separators and non-text labels; report skipped or flattened items without mutating the source document.
- [ ] **Clipboard** — Support copy, cut, paste, and plain-text paste as atomic transactions; prefer validated editor fragments, then sanitized HTML, then plain text; failed cuts leave source intact.
- [ ] **End-to-end core fuzzing** — Fuzz edit, undo/redo, HTML/clipboard import, and export sequences against bounds limits with zero crashes, silent truncation, or partial writes.

## Phase 4: Platform Bridges, UI & MVP Verification (P0)

- [ ] **FFI and memory safety** — Finalize ownership, lifetimes, size units, error codes, re-entry, and cancellation across bridges; invalid input, repeated disposal, or late callbacks must never crash the host.
- [ ] **Headless JS/TS host controller** — Expose typed headless bindings and custom-UI hooks over the Blood bridge so host apps can drive commands, state, and persistence with their own UI.
- [ ] **Editable platform views** — Build Blood desktop, web, and React Native views that render documents, caret, selection, and unknown-block fallbacks, and route pointer, touch, and keyboard input to core commands.
- [ ] **IME and mobile input** — Wire native composition, dead keys, autocorrect, predictive text, and dictation to provisional core state without duplicating text or firing intermediate saves.
- [ ] **Bidirectional text** — Render and navigate mixed LTR/RTL paragraphs with explicit direction and language metadata so mixed-script text copies in logical reading order.
- [ ] **Default UI, themes, and shortcuts** — Ship default controls, a read-only viewer, placeholders, localized labels, light/dark themes, and custom shortcuts; restore focus from controls, and theme swaps never dirty content.
- [ ] **Accessibility** — Provide keyboard navigation, visible focus, escape from controls, semantic roles, contrast, text scaling, and screen-reader support (WCAG 2.2 AA baseline) on every platform.
- [ ] **Offline and privacy by default** — Work fully offline with no keys or telemetry; log only error codes, versions, and structural paths—never user text, clipboard data, URLs, or account info.
- [ ] **Package and install test** — Pack the Blood package for desktop applications and the npm entry points with TypeScript declarations, minimal examples, and clear unsupported-target errors; verify clean installs without a repo checkout.
- [ ] **Cross-platform parity** — Run identical serialized fixtures and command sequences on headless Blood, Blood desktop applications (macOS, Linux, Windows), web, and React Native (iOS/Android); block releases on divergence.
- [ ] **Performance targets** — Benchmark latency, memory, and bundle size in production builds on named reference devices per platform; target p95 <= 50 ms input-to-update (10,000-word doc) and <= 1 s local open.
- [ ] **Cross-device round-trip acceptance** — Save, edit, and reopen through a real host database across desktop, web, and mobile in every direction, including mobile-first with limited controls.
- [ ] **Cross-device fidelity verification** — Confirm each round trip applies the intended edit while preserving untouched text, heading levels, marks, link destinations, nested tasks, stable IDs, and unknown custom blocks.
- [ ] **Backward compatibility and release docs** — Test previous compatible readers against new writers; publish the format spec, support matrix, upgrade/rollback guides, fixtures, extension guide, and licenses.
- [ ] **Publish MVP npm release** — Publish verified packages only after all Phase 4 parity, accessibility, performance, compatibility, and cross-device acceptance checks pass.

## Phase 5: Rich Authoring & Media (P1)

- [ ] **Extended text styles** — Support colors, highlights, font family/size, line height, alignment, indentation, subscript/superscript, ruby annotations, case change, and format painter (missing fonts fall back without overwriting).
- [ ] **Smart typing helpers** — Support configurable typing shortcuts, URL auto-linking, smart quotes/dashes, emoji, symbols, and date/time; undo reverts to literal input and disables inside code or IME.
- [ ] **Find, replace, and stats** — Find/replace across style runs (single undo for replace-all, skipping unknown or read-only content), show word/grapheme counts, enforce limits, and toggle invisibles.
- [ ] **Enhanced code blocks** — Add language tags, optional syntax highlighting, and copy-as-code preserving tabs and blank lines without copying line numbers or UI decorations.
- [ ] **Tables** — Insert/delete tables, rows, and columns; support cell navigation, range copy/paste, headers, captions, column resize, merge/split cells, and horizontal scroll on narrow screens.
- [ ] **Block actions and outline** — Move, duplicate, convert, and collapse nested blocks (rejecting moves into descendants); support callouts, toggles, anchors, bookmarks, outline, and table of contents.
- [ ] **Interactive menus** — Support slash commands, `@mentions` (stable ID + display label), `#hashtags`, autocomplete, and emoji pickers; cancel stale queries and let the host own notifications.
- [ ] **Markdown and rich paste** — Import/export a defined Markdown subset (including fenced code and task lists) and clean up pasted office or spreadsheet markup with loss warnings.
- [ ] **Host-managed uploads** — Accept picker, drop, paste, and URL inputs; delegate upload, progress, retry, and cancel to the host; deleting a pending upload cancels it and ignores late results.
- [ ] **Durable media references** — Store durable asset IDs with alt text, captions, size, alignment, and optional links for images, audio, video, attachments, and embeds; broken assets allow retry or replacement.
- [ ] **Portable save guard** — Distinguish local pending uploads from portable saves and block final publish until local paths, expiring URLs, or accidental inline binary blobs are resolved.
- [ ] **Host integration hooks** — Support independent undo groups, multiple editable regions per document, extension dependencies, paste hooks, command chaining, and server-side rendering.
- [ ] **Advanced UI layouts** — Support floating/contextual toolbars, empty-line insert menus, drag handles, overflow, preview, fullscreen, auto-height, and distraction-free modes while preserving selection.

## Phase 6: Publishing, Review & Collaboration (P2)

- [ ] **Rich embed extensions** — Support math equations, diagrams, drawings, polls, cards, and custom widgets via extensions, keeping source payloads and accessible fallbacks when unrendered.
- [ ] **Long-form layout** — Support templates, merge fields, protected editable regions, columns, titles, footnotes/endnotes, citations, page breaks, pagination, headers, and footers.
- [ ] **Table and asset utilities** — Support table sorting, row numbers, advanced styling, image cropping/optimization, reusable asset libraries, and broken-link checks with non-destructive preview.
- [ ] **Publishing exports** — Provide optional adapters for print preview, standalone HTML, inline-styled email HTML, source view, PDF, and office/ebook formats with pre-export warnings.
- [ ] **Version history** — Capture named and automatic snapshots, diff revisions, compare external copies, and restore older versions as a new save without losing current history.
- [ ] **Comments and threads** — Anchor comments to text or blocks with replies, mentions, reactions, resolve/reopen/archive, and comment-only mode; keep threads detached if their target is deleted.
- [ ] **Tracked changes** — Record insertions, deletions, and formatting suggestions with authorship; support single/bulk accept or reject and original, suggested, and final views.
- [ ] **Live collaboration** — Define an optional real-time sync protocol with presence, remote carets, permissions, reconnect, local undo, and schema checks that block incompatible writers.
- [ ] **Opt-in writing and AI helpers** — Support host-approved providers for spelling, grammar, accessibility, translation, and AI review with explicit accept/reject/undo and stale-range cancellation.
