# Playground history

Completed work on the [playground](../playground.md): what each item had to satisfy, what was built, how it was verified and how review went. The current state of the work is in the [progress tracker](../../IMPLEMENTATION_PROGRESS.md).

## PG-01 — Playground page for the current state of the core

**Requirement.** From the project owner on 2026-12-31: an HTML page in this repository, published for anyone to open, that demonstrates the current state of the editor and accepts input, updated after every work item. The owner approved an honest first scope: what the core can do today through the proof bridge, not a simulated editor.

**Acceptance criteria.**

1. A static page under `playground/`, built by `playground/build.sh` into `dist/playground/`, loads the core as WebAssembly through the proof ABI (ADR-018). It has no dependencies, makes no third-party requests, stores nothing, and works from a sub-path and from `/`.
2. It shows a document as the core saved it: paragraphs, bold and italic, direction and language. Everything shown comes from the bytes the core returns.
3. A selection inside one paragraph can be made bold or italic or cleared, and text can be inserted at the caret, each through one bridge call whose name, arguments and status are shown. Offsets sent to the core are UTF-8 byte offsets; a position inside a character is refused.
4. The canonical JSON of the current document is shown and can be copied exactly.
5. Any JSON can be loaded. A refusal shows the status name and the byte offset, marks the position in the input, and leaves the current document unchanged. Samples cover valid documents and each kind of refusal.
6. Status names and numbers are generated from `bridge/status.blood`, never typed by hand.
7. After a WebAssembly trap the page replaces the instance and restores the last saved document (ADR-022).
8. The page says plainly that the project is pre-alpha and what is not built yet.
9. It is usable with a keyboard and a screen reader, meets WCAG AA contrast in light and dark, and holds together from 360 px to wide screens and at 200% zoom.
10. `playground/check.mjs` tests the modules against the built WebAssembly in Node, and a browser check guards interaction, styles and the content security policy.

**Implementation summary.** Astra built the page: `index.html`, `playground.css`, and the modules `main.mjs`, `bridge.mjs`, `selection.mjs`, `offsets.mjs`, `render.mjs` and `samples.mjs` (five valid and five refused samples), with `build.sh`, a loopback server `serve.mjs` and `check.mjs` (230 checks).

**Review outcome.** Round 1 (Neon): `CHANGES REQUIRED`. The build, the 230 checks and the server passed; 17 of 21 injected bugs were caught. In headless Chrome the page loaded from `/` and from `/bloody-rich-text/` with no failed, third-party or storage access; right-to-left, CJK and emoji offsets were right; hostile text stayed inert; trap recovery worked. Scores ranged from 7 to 9.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-01 | High | The "Insert text" label nearly vanishes on hover in both themes (1.34:1 and 1.28:1). | Accepted. |
| F-02 | High | A triple-click on any paragraph, and select-all on a one-paragraph document, are refused as crossing blocks. | Accepted. |
| F-03 | Medium | No content security policy, and the start-up script is inline. | Accepted. |
| F-04 | Medium | A 17 MiB refused load blocks the page for about 3 seconds and a valid 16 MiB document for about 4. | Accepted. |
| F-05 | Medium | `selection.mjs` is untested; the checks miss an unbalanced free, the ABI version check and the empty-input path; a buffer leaks when a call throws without trapping. | Accepted, with a browser-level check added. |
| F-06 | Low | The Samples control's accessible name does not contain its visible label. | Accepted. |
| F-07 | Low | A refused edit announces only "No edit made." | Accepted. |
| F-08 | Low | The loading notice is styled and announced as an error, and shows beside the no-JavaScript notice. | Accepted. |
| F-09 | Low | The pre-alpha notice understates what is missing. | Accepted. The insert field stays single-line. |
| F-10 | Suggestion | The empty-document notice looks like document text; four-digit block numbers clip at 360 px. | Accepted. |

Remediation (Opus), changes only under `playground/`. F-01: filled buttons set text, background and border on hover (10.80:1 in light, 11.33:1 in dark), and disabled controls no longer react. F-02: the rule for where a selection ends is a pure function in `boundary.mjs` with 22 cases; an end at the very start of the next paragraph, past the last one, or on the view itself resolves to the paragraph before. F-03: a content security policy (`default-src 'none'`, scripts and styles from the page's own origin only) and the start-up script in `boot.mjs`. F-04: offset lookup without allocation, no cloned text area, a view cut at about 64 Ki characters that extends to the caret, and a JSON preview cut at 256 KiB while Copy still copies everything; a refused 16 MiB load went from 1.0 to 1.5 seconds down to about 0.2, and a valid one from 2.4 to 3.7 seconds down to about 0.1. F-05: the buffer is freed when a call throws without trapping and left alone after a trap; allocation balance, the ABI version and empty input are tested; `browser-check.mjs` drives headless Chrome through a small dependency-free driver, `chrome.mjs`. F-06 to F-10 as recommended. The notice says "You can't yet…" about the page, because the core already deletes text and adds or removes paragraphs and the bridge does not export that. Opus reported 344 checks in Node, 103 in the browser and 28 of 28 injected bugs caught.

Round 2 (fresh Neon), which also covered the publishing workflow for the first time: `CHANGES REQUIRED`. All ten round 1 findings are fixed, verified in Chrome and in Firefox 162; all ten criteria are met; the browser check passed three times in a row under load and left no process or profile behind; 20 of 20 injected bugs were caught. Scores were 8 for functional correctness and 9 or 10 elsewhere.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-11 | High | `actions/configure-pages` ran in a job without permission to read Pages, so the first deployment would fail; it was also unused. | Fixed by Fable: the step is removed. |
| F-12 | Low | The allowance that extends the view to the caret was capped per run, so a paragraph of many runs could exceed twice the view limit. | Fixed by Fable: the extension is bounded by what is left of a total of twice the limit, elements included; three cases added, which fail with the old formula. |
| F-13 | Low | In Firefox the first refused load after opening the page did not scroll to the offending place. | Fixed by Fable as recommended (the caret is set once more after focus). Fable's own Firefox run shows the place in view, but could not reproduce the failure without the fix. |
| F-14 | Suggestion | The Chrome driver would throw on a reply that arrives after its command was rejected. | Applied. |
| F-15 | Suggestion | The browser check's time ceilings could fail on a slow shared runner. | Accepted without change: the check stays local, as Neon advised, and the workflow runs `check.mjs` only. |

A trial of the workflow's recipe in a local `linux/arm64` container on a copy of the tree showed that the WebAssembly build needs Clang as well as the linker; with `clang-21` added, the build and `check.mjs` pass there.

Round 3 (fresh Neon): `APPROVED`. The build, every syntax check, `check.mjs` (347 checks) and two runs of `browser-check.mjs` (103 checks) passed. F-11 is fixed, with the pinned commits, the image digest and the archive hash confirmed against their sources and the first run judged ready once Pages is turned on. F-12 holds across eight more edge cases Neon tried against the built module. F-13: Neon could not reproduce the round 2 failure either. Once the page has painted, Firefox scrolls to the offending place with and without the added line; a load fired in the same tick the page appears does not scroll in either version, which a visitor cannot do. The behaviour is right in both browsers. Of nine injected bugs six were caught; the three survivors are the Firefox line (Chrome scrolls without it), the driver's race guard (expected) and the floor in F-16. Every score is 9 or 10.

| Finding | Severity | Summary | Disposition |
| --- | --- | --- | --- |
| F-16 | Suggestion | Removing the zero floor in the view's cut goes unnoticed by the checks. | Applied by Fable after approval: one case added (348 checks), which fails without the floor. Not re-reviewed. |

**Testing and verification.** Fable, on the approved tree: `playground/build.sh`, `node playground/check.mjs` (348 checks) and `node playground/browser-check.mjs` (103 checks) pass. Fable drove the built page in headless Chrome and looked at the result in light and dark at 1280 px and 360 px: a triple-click selects one paragraph and Bold applies to it (`add_mark(block 1, 0, 92, bold) → OK`), text is inserted at the caret, and a document of version 2 is refused with `DECODE_UNSUPPORTED_VERSION at byte 33` while the document stays as it was. A headless Firefox run shows the offending place in view on the first refusal. The workflow's recipe was run in a local `linux/arm64` container. Its first run on GitHub, for commit `9bd4ee1`, built, checked and deployed the page; the published address then served the page and the WebAssembly module with the right content types, and headless Chrome rendered the sample document from it (four paragraphs, 648 saved bytes).

| Behaviour | Where it is tested |
| --- | --- |
| Byte offsets for every script, and refusal of a position inside a character | `playground/check.mjs` (offsets) |
| Where a selection ends: triple-click, select-all, backwards and cross-paragraph selections | `playground/check.mjs` (table of boundary cases), `playground/browser-check.mjs` (real clicks) |
| Each bridge call, its status and offset, and that scratch memory is freed on success, refusal and a thrown error but not after a trap | `playground/check.mjs` (bridge) |
| Status names and numbers match `bridge/status.blood`; the generator refuses a duplicate, negative or missing constant | `playground/check.mjs`, `playground/build.sh` |
| The view and the JSON preview stay bounded and extend to the caret; Copy copies everything | `playground/check.mjs` (excerpt, preview), `playground/browser-check.mjs` |
| Contrast at rest and on hover in both themes, layout at 360 px and 1280 px, accessible names and live regions | `playground/browser-check.mjs` |
| The security policy is present, blocks inline script, inline style and outside requests, and nothing on the page violates it | `playground/browser-check.mjs` |
| Start-up, failed start-up, no JavaScript, trap recovery and failed recovery | `playground/browser-check.mjs` |
| A 16 MiB load, refused or valid, does not freeze the page | `playground/browser-check.mjs` (time ceilings) |

**Outstanding issues.** `browser-check.mjs` is a local check and is not run by the workflow. Safari and a real screen reader have not been tried. If `boot.mjs` itself fails to load, the page stays on its loading notice, because the security policy rules out an inline fallback. After the view's extended limit, a very large insertion at its end is only partly visible.

## PG-02 — A typing surface (proof ABI 3)

**Requirement.** From ADR-070 and the tracker: a state handle, commands, movement, composition and undo behind the proof bridge as ABI 3, so that the page moves the caret and types through the core. It is not a line in `requirements.md`. Until this item the editing engine had never run on WebAssembly, and the page could not type.

**Decisions.** ADR-080 (the bridge half), ADR-081 (the page half). The item was built in two halves around the four engine items of its chunk (P2-06 to P2-09, in the [Phase 2 history](phase-2.md)): the bridge first, so that each later command ran on WebAssembly as it was added, and the page last, so that it shows them.

**Considered and rejected**: one export per command, which would have grown the proof surface with every item (one generic run call with a command code, a numeric parameter and argument bytes keeps it at about twenty exports); a registry inside the session, which Blood refuses because a registry stores functions and a boxed value cannot; building the bridge half after the engine items, as the fifth review preferred, which would have left four items unverified on WebAssembly while they were built; editing steps written once per host, where an interpreted script is one file that three hosts run; a toolbar that asks `state_available` for every button on every selection change, which copies each selected block per button; letting the browser edit and reading the result back, which is how a page and a core drift apart.

**Acceptance criteria.**

Bridge half:

- A1. `bloodyrichtext_abi_version` reports 3. The calls of ABI 2 are unchanged, and the first fixture and the cluster fixture still pass on every host of the two targets.
- A2. A state handle owns an editor state. Every call in the table of `docs/bridge.md` exists with its documented contract. A document handle given to a state call and a state handle given to a document call are `INVALID_HANDLE`; the three text reads accept both kinds.
- A3. Host bytes are validated before a session is borrowed. Each call's refusals come in its documented order, and a refusal writes no output and changes neither the saved bytes nor the selection.
- A4. Every `PositionError`, `CommandError`, `CompositionError` and `HistoryError` has a pinned status number through an exhaustive mapping, so a new core error kind fails to compile until it is given one.
- A5. The editing script is run by the desktop program through the core and by the JavaScript and C hosts through the bridge, and each produces `proof/fixture/editing-expected.json` byte for byte. A test derives that file from the core.
- A6. The script types, deletes whole clusters, replaces a selection across blocks with an unrecognized block inside it, splits and joins blocks, toggles a mark, inserts a hard break and a line terminator, cancels one composition and commits another, is refused while composing, undoes, redoes and moves the selection with and without extending, with the selection asserted along the way.
- A7. `proof/run.sh native` and `native-asan` pass: the generated header declares every export and constant, and the C host compiles with `-Wall -Wextra -Werror`.
- A8. `docs/bridge.md` and the fixture's README describe ABI 3, the script format and what still does not cross.
- A9. The core is not changed by this half; `blood test`, `blood check` and `blood lint` are clean.

Page half, decided with approved cut 3 of the chunk's prompt (a block menu, list buttons, a link dialog and a task's checkbox are `PG-03`):

- P1. The document area is editable through the core: typing, Backspace, Delete, Enter, Shift+Enter, Tab and Shift+Tab, word and line deletion, and the arrow, Home and End keys with and without Shift and the word modifier map to commands and motions of a state handle, and the page renders the core's document and restores the browser's selection from the core's after every call.
- P2. The browser's own editing is prevented for every mapped input. An input type the page does not map changes nothing and is reported in the page. The rendered document always equals the core's saved bytes.
- P3. Composition events drive the composition calls: the document's bytes do not change until the commit, a cancelled composition leaves them unchanged, and a committed one is one undo step.
- P4. Undo and redo run through the core from the keyboard and from buttons, with the buttons enabled from `state_history`.
- P5. Buttons for the five marks toggle through the core, also at a caret, and show `Coverage` from `state_coverage` without a dry run.
- P6. Every new kind (heading, quote, code block, divider, the three list items with nesting, numbers and a task's state) and every new mark and link is rendered from the saved document; unrecognized content keeps its read-only rendering, and the caret passes an atomic block as the core moves it.
- P7. Hard clusters, a flag and a chip beside a combining mark are typed around and deleted through the core's caret in headless Chrome.
- P8. A trap replaces the instance and reloads the last saved bytes, as before.
- P9. The notice says what is still missing, and `docs/playground.md` follows.
- P10. `node playground/check.mjs` and `node playground/browser-check.mjs` cover P1 to P8 with real key, input and composition events, and the page's own injected-bug sweep has no unexplained survivor.

**Implementation summary.** The bridge half is `569c8a5`, the page half `1de4e26`, with the tests of the testing pass in `58ddd02`, the boundary tests of the first review in `a1deb34` and two corrections to the key table in `554de60`. `bridge/session.blood` adds a second kind of handle that owns an `EditorState`; both kinds live in one table and are typed, so a handle of the wrong kind is `INVALID_HANDLE`. Twenty-two `state_*` exports cover creating a state from bytes, saving and freeing it, seeding block IDs, reading, setting and clearing the selection (a block ID with a place and a byte offset), moving it and selecting all, one generic `state_run(command, parameter, argument bytes)` with `state_available`, coverage by mark code, the four composition calls, undo, redo, their availability and closing a history group. Host bytes are decoded and validated before the session is borrowed; every core error kind maps to a pinned status number through a match without a default. The session passes an empty registry, so registered content, hooks, transactions and mappings do not cross, and the real channel stays AR1-08. `proof/fixture/editing.script` is a line format (`select`, `move`, `run`, `refused`, the composition calls, `undo`, `redo`, `expect`) that the desktop program interprets through the core and the JavaScript and C hosts through the bridge, with one expected output derived from the core by a test; the engine items of the chunk each added a command code, a decoder arm, a name per host table and script lines. The commands of the chunk have the codes 1 to 17, the marks 1 to 5, the block types 1 to 7 and 11 to 16 for the heading levels.

On the page, `playground/main.mjs` holds one state handle. `input.mjs` is the table from `beforeinput` types and keys to commands and motions; `selection.mjs` maps between the browser's selection and the core's positions; `render.mjs` draws every kind, mark, link, list level, ordinal and task state from the saved bytes; `bridge.mjs` speaks ABI 3. After every call the page renders what the core saved and puts the browser's selection where the core's is. Every mapped input is prevented in the browser; an unmapped one changes nothing and is named in the status line. Composition events drive the composition calls. The five mark buttons read `state_coverage`, and Undo and Redo read the history's availability. `boundary.mjs`, which resolved the old single-paragraph selections, is gone.

| Behaviour | Where it is tested |
| --- | --- |
| The command decoder's order (command, parameter, UTF-8, argument); positions; exports that keep the selection and bytes through a provisional edit; group closing; a refused mark in a code block | `bridge/session_tests.blood` |
| Every status and selector number pinned; refusals that leave the handle untouched | `bridge/status_tests.blood` |
| Random bridge operations against the core after each step (a property) | `bridge/sequence_tests.blood` |
| The editing script through the core, its expected bytes derived from the core, its grammar and every malformed line | `proof/desktop/main_tests.blood`, `proof/run.sh desktop` |
| The same script through the bridge on WebAssembly and behind the C header, byte for byte | `proof/run.sh node`, `chrome`, `native`, `native-asan` |
| The generated header and the reads inventory | `proof/run.sh header-check`, `reads-check` |
| The input table, the selection mapping, rendering of every kind and mark, ordinals, the bridge wrapper | `node playground/check.mjs` (1,263 checks) |
| Real key, input and composition events in headless Chrome: typing, hard clusters, flags, a chip beside a combining mark, Enter, Backspace across blocks, Tab in lists, marks at a caret, undo and redo, a cancelled and a committed composition, an unmapped input, trap recovery | `node playground/browser-check.mjs` (1,460 checks) |

**Testing, review and time.** PG-02 was verified and reviewed with the four engine items of its chunk; the checks with their counts, the fuzz campaign, the review's two rounds and the time are in [the chunk's entry](phase-2.md#pg-02-p2-06-p2-07-p2-08-and-p2-09--the-chunk-tested-once). Of its own: the page half had its own injected-bug sweep (433 changes to `playground/`, 428 caught, 5 that change nothing the page can reach, each with its reason), the bridge half was swept with the engine (1,316 changes in Blood, JavaScript and C), and two extra matrices drove 2,861 assertions through the bridge in Node and in Chrome (every pair of block types on an empty block, every heading exit, the Backspace steps of the three list kinds, checked splits). The first review found two boundaries of the bridge that no test pinned (a selection buffer of exactly the ID's length, a 43-byte ID prefix), now tested, and suggested two corrections to the key table, applied: Tab with Ctrl, Alt or Cmd held is left to the browser, and on macOS Cmd+Left and Cmd+Right go to the ends of the visual line as Home and End do. Fable looked at the page in headless Chrome in light and dark at 1,280 px and at 360 px.

**Outstanding issues.** `PG-03`: a block menu, list buttons, a link dialog and a task's checkbox; until then a block's type, a link and a task's state are reached on the page only through samples and the keyboard (Tab, Enter and Backspace in lists). The link reads, `insert_link`, `ListCounter` and registered content do not cross the proof ABI and are verified natively only. The proof ABI stays a proof surface: AR1-08 is still the real channel. A real IME is P4-04. The WebAssembly module roughly doubled, from 306,934 to 620,021 bytes (157,627 with Brotli), because no export reached the engine before.

## PG-03 — Controls on the playground (proof ABI 4)

**Requirement.** From ADR-081 and the tracker: a block menu, list buttons, a link dialog and a task's checkbox, cut from PG-02, with what must cross the proof bridge for them and a way to see instances (P2-11) and feature policies (P2-12) on the page. It is not a line in `requirements.md`.

**Decisions.** ADR-088 (the bridge half: proof ABI 4, then frozen), ADR-089 (the page half, and what "open" means for the checkbox of P2-07). Built in two halves after the two engine items of its chunk (in the [Phase 2 history](phase-2.md)).

**Considered and rejected**: a registry in the session, which `std.hot` cannot box; a host transaction across the bridge, which needs the steps and mappings of AR1-08; one call for the link read that returns the stored destination, which would hand an unchecked string to a host; a numbering read, when a host that renders owns its numbering; an `href` built from the saved JSON; a checkbox inside the text element, which would shift every offset of a task; `state_available` per button on every selection change.

**Acceptance criteria.**

- B1. `abi_version` gives 4. Every call of ABI 3 keeps its symbol, arguments, statuses and check order; the generated header matches (`proof/run.sh header-check`).
- B2. `state_create` publishes a blank session (L1): one empty paragraph with the caret in it, and its saved bytes are the literal document.
- B3. `state_replace(json)` decodes strictly as `state_new` does; a failure gives the same status and offset and leaves the session's bytes, selection, history, revision and policy untouched; a success resets as L3 says.
- B4. `state_update(json)` is the whole-document host update of L6 and writes whether anything changed; an equal document changes nothing; a decode failure gives the status and offset and changes nothing.
- B5. `state_revision` writes the revision and an origin code (0 for none, 1 to 6 for `Command`, `Transaction`, `Composition`, `Undo`, `Redo`, `Host`).
- B6. `state_set_policy(disabled, hidden)` takes two masks of the thirteen core features (bit `FEATURE_*`); an unassigned bit is `INVALID_FEATURE` before the session is borrowed; `state_policy` reads both masks back. A command that names a disabled feature gives `COMMAND_DISABLED` (408) from `state_run` and 0 from `state_available`.
- B7. `state_link` writes whether a link is at the selection, its start and end, whether it has a destination that passes the `Href` check and that destination's byte length; `state_link_destination` copies the bytes with the short-buffer rule of `state_save`. Command 18 `insert_link` takes the destination's byte length as its parameter and the destination followed by the label as its argument; a parameter past the argument's end, a part that is not UTF-8 by itself and a destination the check refuses are each refused with their status before the session is borrowed.
- B8. The editing script gains verbs for a second session, create, replace, a host update, the revision, the policy, the link read and `insert_link`, and lines that use each, including: a host update that leaves the caret, a no-op update, a disabled and a hidden feature over content that holds it, two sessions interleaved with one freed while the other composes and a call on the freed handle refused. The desktop program drives `Editor`s; the Node host, the browser host and the C host drive sessions; all produce `editing-expected.json` byte for byte, and `native-asan` is clean.
- G1. **Block menu.** A labelled menu shows the type of the blocks the selection touches ("Mixed" when they differ, nothing selectable without a selection) and converts them through `set_block_type`; the types are paragraph, headings 1 to 6, quote, code block; a button inserts a divider. The shown type comes from the saved document, not from a dry run.
- G2. **Lists.** Buttons turn the selection's blocks into bullet, numbered and task items (pressed when every block is of that kind; pressing a pressed one returns paragraphs), and indent and outdent them.
- G3. **Link dialog.** Opened by a button and by Ctrl/Cmd+K. With a caret outside a link it asks for a destination and a label and runs `insert_link`; with selected text it asks for a destination and runs `set_link`; in a link it shows the destination from `state_link`, changes it with `set_link` and removes it with `remove_link`. A refused destination is shown as refused and changes nothing. The dialog traps focus, closes on Escape and returns focus and the selection to the document. It offers "Open" only as a real anchor whose address is the destination the core returned, with `target="_blank"` and `rel="noopener noreferrer"`; a stored link that fails the check offers none.
- G4. **Task checkbox.** A task draws a real checkbox outside its paragraph's text; a click and the Space key on it, and Ctrl/Cmd+Enter in the document, toggle the task through `toggle_task`; the page's selection and offset logic gives the same offsets with and without the checkbox.
- G5. **Policy panel.** For each core feature two switches, "enabled" and "shown", set through `state_set_policy` and read back through `state_policy`. A disabled feature's control is disabled and its shortcut is refused visibly with the document unchanged; a hidden feature's control is not drawn while its shortcut still works and existing content is still drawn and saved.
- G6. **Instance.** The load box can replace the document (`state_replace`) or update it as a host would (`state_update`), and a status line shows the revision and the origin of the newest change; after a host update the caret is where the core mapped it.
- G7. Every new control has an accessible name, is reachable and operable from the keyboard in a sensible order, and shows focus; nothing depends on colour alone; the page works in light, dark and at 360 px.
- G8. `playground/check.mjs` covers the tables and mappings; `playground/browser-check.mjs` drives every control with real clicks and keys; the notice and `docs/playground.md` say what the page still cannot do.

**Implementation summary.** The bridge half is `250342a`, the page half `17c95b3` (with PG-04), the page fix of the testing pass `ab0355d` and its tests `40481b9`. **ABI 4** adds eight exports: `state_create` (a blank session), `state_replace` and `state_update` (the whole-document host update, which writes whether anything changed), `state_revision` (the revision and an origin code, 0 to 6), `state_set_policy` and `state_policy` (two masks of thirteen feature bits; an unassigned bit is `INVALID_FEATURE` before the session is borrowed), `state_link` (whether a link is at the selection, its byte range, whether its destination passed the check, and that destination's length) and `state_link_destination` (the bytes, only for a checked destination; `NO_LINK` otherwise), and command 18, `insert_link`, whose argument is the destination followed by the label and whose parameter is the destination's length in bytes. Replace and update lease the session's box directly, so a decoded document moves into the state without a copy. The editing script gained verbs for a second session, create, replace, a host update, the revision, the policy and the link read, and the desktop program, the JavaScript host and the C host interpret all of them; the desktop program drives `Editor`s. **The page** adds a block menu that shows the type of the selection's blocks (or "Mixed") from the saved document and converts, a divider button, three list toggles with indent and outdent, a link dialog (`<dialog>`, three modes: insert at a caret, link a selection, edit or remove a link; an Open anchor only for a destination the core returned as checked, with `target="_blank"` and `rel="noopener noreferrer"`), a real checkbox beside each task (click, Space, and Ctrl or Cmd+Enter in the document), a policy table (Enabled and Shown for each of the thirteen features, read back from the core), and Replace against Update as host, with the revision and the origin in the status strip. New keys: Ctrl or Cmd+K for the link dialog, Ctrl or Cmd+Alt+1 to 6 for headings.

| Behaviour | Where it is tested |
| --- | --- |
| Each new export: check order, every status, outputs written only on success, a wrong-kind, freed and never-issued handle | `bridge/instance_tests.blood`, `bridge/status_tests.blood` |
| `insert_link`: the split at a byte count inside a scalar, past the end, at 0 and at the end; a refused destination | `bridge/instance_tests.blood`, `proof/native.c`, `proof/wasm.mjs` |
| The link read at a caret inside, at each edge of and outside a link, over a range, on an unsafe stored destination, into a buffer of exactly the length and one less | `bridge/instance_tests.blood`, `proof/fixture/editing.script` |
| Two sessions interleaved, one freed while the other composes; a host update that keeps the caret; a no-op update; a disabled and a hidden feature over content that holds it | `proof/fixture/editing.script` on desktop, Node, headless Chrome and the C host (also under the sanitizer) |
| That no script verb can pass without checking: wrong expectations, malformed fields, a freed session, wrong final bytes | `proof/run.sh`, `proof/desktop/main_tests.blood` |
| The block type of a selection, the list buttons' state, the masks, the origin's words, the framing of `insert_link`, the dialog's mode, a task's offsets with the checkbox outside the text | `playground/check.mjs` |
| Every control with real clicks and keys and the saved JSON after it; the dialog's focus, Save, Remove, Cancel, Escape and the Open anchor's attributes; no anchor for a stored `javascript:` link; disabled against hidden; replace against host update | `playground/browser-check.mjs` |

**Testing, review and time.** PG-03 was verified and reviewed with its chunk; the checks with their counts, the fuzz campaign, the review and the time are in [the chunk's entry](phase-2.md#the-sixth-architectural-review-p2-11-p2-12-pg-03-pg-04-and-fmt-01--the-chunk-tested-once).

**Outstanding issues.** The checkbox of P2-07 stays open: the dialog's anchor is a host opening a checked link on WebAssembly, and a Blood host does not do it before P4-03. Extension names in a policy, host transactions and registered content do not cross the proof bridge (AR1-08). The page still computes list ordinals itself. Rich paste, drag and drop and the extension registry are not on the page.

## PG-04 — A layout and a look for engineers

**Requirement.** Not a line in `requirements.md`. The owner, on 2027-01-01, while the chunk of PG-03 was open: "update the ux of our playground here to be similar to playground.lexical.dev, like editor on top, the json below. You know a better ux for engineers. This lib would be for engineers. Update the design to be like blood-lang.org."

**Decision.** ADR-090.

**Considered and rejected**: a side-by-side layout (the owner asked for the JSON below, and one column holds at 360 px without a second design); a tree view like Lexical's (the saved bytes are this library's contract, so the inspector shows them); a dark-only page (it follows the reader's system as before, and the browser check covers both schemes); the site's own fonts (they are its own, and the page's Content Security Policy allows no font source) and any of its files; a monospaced document (a rich text editor has to show inline code and code blocks apart from prose); a theme switch or any stored preference (the page stores nothing).

**Acceptance criteria.**

- D1. **Structure.** One column in the same order at every width: a slim header, the editor (toolbar, document, status strip), and directly under it the inspector. The old "Saved document" and "Load document" sections are tabs of the inspector.
- D2. **Inspector.** A real tab list (roles, `aria-selected`, one tab stop, arrow keys) with five panels: JSON (selected at start, the saved document as before with Copy JSON), State (selection, block type, mark coverage, link, revision and origin, undo and redo, composing, the policy masks, all read from the bridge), Calls (the newest 100 calls with status, refusals marked by a word, Clear), Load (Replace and Update as host) and Policy (the feature table).
- D3. **Build facts.** The header shows the proof ABI number read from the module and the module's size in bytes as fetched; neither is typed by hand.
- D4. **Look.** The visual language of blood-lang.org without any of its files: a near-black ground, hairlines instead of boxes and shadows, one red accent, a monospaced system face for the interface with uppercase spaced labels and text tabs, a pressed toggle as a red stamp. The document keeps a proportional face so that inline code and code blocks stay distinguishable. No web font.
- D5. **Two schemes.** Dark is the page's look; a light scheme in the same language follows `prefers-color-scheme: light`.
- D6. **Contrast and focus.** Text and control glyphs at least 4.5 to 1 and focus indicators and control borders at least 3 to 1 in both schemes, checked from computed styles by the browser check; focus always visible; nothing told by colour alone.
- D7. **Narrow.** At 360 px no horizontal scrolling of the page with any tab selected, the toolbar wraps, targets are at least 24 by 24 px.
- D8. The Content Security Policy is unchanged and no request leaves the origin; every earlier check still passes, restated only where the structure it named really changed; `docs/playground.md` and `docs/design.md` describe the page as built.

**Implementation summary.** Committed as `17c95b3`, in the same brief as the page half of PG-03 so that every new control was placed once. The page is one column at every width: a slim header with the build facts read at run time (`proof ABI 4`, the module's size as fetched), the editor (a text toolbar with history, the block menu, the marks, link, the lists and the samples; the document; a status strip with the selection, the revision and origin and the newest call, and the keys behind a disclosure), and under it an inspector with five tabs in a real tab list. **JSON** is selected at start and shows the saved document with its size and Copy; **State** shows what the core holds beside the document, read from the bridge after every call: anchor and head, the block type, each mark's coverage, the link under the selection and whether it is safe to open, revision and origin, undo and redo, composing, and the policy's two masks; **Calls** logs the newest 100 calls with their status, refusals marked by a word; **Load** has Replace and Update as host; **Policy** has the feature table. A panel that is not shown is not rebuilt on each call, so a key is no slower with State open than with JSON (measured by the reviewer: 3.2 against 3.8 ms over 100 paragraphs). The look takes the language of blood-lang.org and none of its files: a near-black ground (`#0a0a0a`), one-pixel hairlines instead of boxes and shadows, one red accent, a monospaced system face for the interface with uppercase spaced tabs, a pressed toggle as a red stamp, and a light scheme in the same language. The document keeps a proportional face. The tokens and the contrast table are in `docs/design.md`.

| Behaviour | Where it is tested |
| --- | --- |
| The order of header, editor and inspector at 1,280 and 360 px | `playground/browser-check.mjs` |
| The tab list: roles, `aria-selected`, arrow keys, Home and End, exactly one panel shown, JSON first | `playground/browser-check.mjs` |
| State's rows after a caret, a mixed range, a link, a command, an undo and a host update, each against a direct bridge read | `playground/browser-check.mjs` |
| The Calls log after a command, a refusal, 101 calls and Clear | `playground/browser-check.mjs` |
| The header's ABI number and module size against the module | `playground/browser-check.mjs` |
| Ground, ink and accent in both schemes; every contrast pair from computed styles (text 4.5 to 1, focus and control borders 3 to 1); the interface's face against the document's | `playground/browser-check.mjs` |
| No horizontal overflow at 360 px in either scheme with each tab selected and with the dialog open; target sizes | `playground/browser-check.mjs` |
| The Content Security Policy unchanged and no request off the origin | `playground/browser-check.mjs` |

**Testing, review and time.** With its chunk, as for PG-03. The implementer broke 120 conditions of the page's modules one at a time and every one was caught. The reviewer judged the design as a design: "sharp, dense, and honest", carrying the reference's language rather than a recolouring of the old page.

**Outstanding issues.** The inspector has no Save tab yet (P3-02 to P3-04 decide whether their calls cross the frozen proof bridge). The Calls log keeps its running number after Replace (R1-02, declined).
## PG-05 — A Save tab (proof ABI 5)

**Requirement.** Not a line in `requirements.md`: the standing rule that the page shows what each chunk built, and Section 4.5 of the chunk's mission ("a Save panel in the inspector that shows the state machine moving, a simulated failing and conflicting host"). The bridge calls it needs are proof ABI 5, recorded in the [Phase 3 history](phase-3.md).

**Decision.** ADR-100 (with ADR-099 for the calls).

**Considered and rejected**: waiting for the real bridge (AR1-08), which would have left P3-01 to P3-04 unverified on WebAssembly and invisible to the owner; a save status kept by the page, which would be a second source of truth beside the core's (every label is a read of the session's controller after the last call); a deadline computed in JavaScript (the page asks the core when a save is due and holds one timer); browser storage for the simulated draft, which would be a persistence decision of P3-05 made by a demonstration; a seventh section on the page (the tab pattern of ADR-090 holds a sixth tab); a real network request (the page's checks assert that it makes none).

**Acceptance criteria.**

- G1. The inspector has a sixth tab, Save, built in the existing tab pattern; every status label in it is a read of the session's controller after the last call, and the page keeps no save status of its own.
- G2. The page drains events after every call that can change the document, through one function; the log shows one line per committed change with its origin, base revision, change ID and count; a selection change, a caret move, a refused call, a policy change, Replace and a sample add none; a composition adds exactly one, at its commit; a host update adds one with origin `host` and leaves a confirmed document confirmed.
- G3. Explicit save: Save now goes `PENDING`, then `CONFIRMED` with `succeeds`; the server's line shows the state and the byte count; a second Save now is refused with `SAVE_NOTHING_TO_SAVE` shown.
- G4. The stale rule is visible: typing while a delayed save is in flight ends `EDITED` after the confirmation, not `CONFIRMED`; after `times out` the late confirmation is logged as ignored and the status is unchanged by it.
- G5. Failure, retry, conflict, draft and copy: `fails` gives `FAILED (error)` with the document unchanged and the close warning `edits would be lost`; the button reads Retry and a retry with `succeeds` confirms; typing after a failure gives `EDITED`; `conflicts` gives `CONFLICTED`, Save now is refused with `SAVE_CONFLICTED`, and Reload from server shows `Edited elsewhere.` and `CONFIRMED`; Store draft gives `LOCAL DRAFT` and the warning `a draft holds the edits`; Save as copy changes the document ID, and the status follows the core.
- G6. Autosave: with a quiet time set, a save begins by itself after the last edit and not before; the page computes no deadline (it asks the core and holds one timer); `beforeunload` is prevented exactly when the core's warning is not `none`; `pagehide` stores a draft synchronously and interrupts a save in flight.
- G7. Keyboard, names, live region, focus, contrast, 360 px, light and dark as stated; no network request and no browser storage is used (asserted).
- G8. `docs/playground.md` describes the tab (one bullet in "Inspector" in the style of the others, and what is simulated under "Limits of the page"); `playground/build.sh`, `node playground/check.mjs` and `node playground/browser-check.mjs` pass with every existing check unchanged and passing.

**Implementation summary.** Committed as `102db8e`, with the fix of the testing pass in `024a005` and the fix of the first review in `a265b99`. `playground/save.mjs` is the tab (`savePanel`): the status word and its one-sentence meaning, the failure, the close warning and the autosave deadline, all read from the session's controller; the change ID, the number of waiting events and a field for the document ID; the controls of a simulated host; the server's and the draft's record; and a log of the newest 100 events as the page drains them. `playground/server.mjs` holds the simulated host (`simulatedHost`): an in-memory server record and draft, a plan for the next save (`succeeds`, `fails`, `times out`, `conflicts`) with a delay, and the page's one timer, armed from `state_save_due`. `toolbar()` in `main.mjs`, which already ran after every call, drains the queue and refreshes the tab through `saves.update()`, so there is one path from a change to the log. `beforeunload` asks the core for the close warning; a hidden page stores a draft synchronously when the warning is `unsaved`; `pagehide` also reports a save in flight as interrupted. Nothing leaves the page and nothing is stored in the browser.

| Behaviour | Where it is tested |
| --- | --- |
| The bridge's eleven calls as the page wraps them; the simulated host's plans, delay, late answers, draft, copy and reload; the sentence for a deadline; a folded event's line | `playground/check.mjs` |
| One line per committed change and none for a selection change, a refusal, a policy change, Replace or a sample; one for a composition at its commit; a host update | `playground/browser-check.mjs` |
| Explicit save, the stale rule, failure and retry, conflict and reload, draft, copy, autosave after the quiet time and not before | `playground/browser-check.mjs` |
| `beforeunload` prevented exactly when the core warns; a hidden page and `pagehide` | `playground/browser-check.mjs` |
| What the page announces: the save status when it changes, a refusal once, and neither the countdown nor a successful call | `playground/browser-check.mjs` (`announcements()`, over every live region of the page) |
| The Calls log never showing a document ID's text | `playground/check.mjs`, `playground/browser-check.mjs` |
| Keyboard, names, focus, contrast in both schemes, 360 px, no request and no storage | `playground/browser-check.mjs` |

**What testing and review changed.** The testing pass found that the Calls log printed the text of a document ID, which is the host's and may name a user's document (ADR-020, ADR-093): it now logs the presence flag and the byte count. The first review found that the tab's live region enclosed the autosave countdown, so a screen reader would have re-read the summary on every key; the remediation's audit of the page's other live regions found the same in the status strip's last-call line, which had been a live region since the first playground. The page now announces the save status when it changes and a refusal once (through one visually hidden region that `report()` fills), and nothing for a successful call; the three field messages that had been alerts of their own keep their text and their `aria-describedby`.

**Testing, review and time.** PG-05 was verified and reviewed with its chunk; the checks with their counts, the fuzz campaign, the review and the time are in the chunk's section of the [Phase 3 history](phase-3.md). The implementer broke 86 conditions of the page's modules one at a time (85 caught, one equivalent in a test helper); the testing pass's sweep and the two remediations' injected bugs are counted there.

**Outstanding issues.** The server and the draft are simulated in memory and vanish with the page: P3-05 decides what a draft record is and whether the page may keep one across a reload, and P3-06 gives the "conflicts" plan a real revision token and its three exits. No real screen reader has read the page; the tests observe the live regions. A refusal followed within 100 ms by another call is not announced. The Save tab's reads run on every render, also while another tab is shown (measured inside the noise of a key; the first review's suggestion R1-05 to skip them was declined to keep one render path).

## PG-06 — A conflict, a draft and a read-only session

**Requirement.** The standing rule that the page shows what each chunk built; here P3-05, P3-06 and P3-07.

**Decision.** ADR-107: the simulated server gains revisions and applies the store's four rules; one draft record lives in `sessionStorage`, so that a reload is a restart; read-only is a switch in the Policy tab.

**Considered and rejected**: a seventh tab (the three belong to the Save and Policy tabs); `localStorage` (a draft of a demo must not outlive its tab); a save rule in JavaScript (the server's check is the one place the page decides anything, and it is the store's part; every label is a read of the session's controller); a page-side composition state (the first build kept one, and a refused composition left it stuck).

**Acceptance criteria.**

- G1. The Save tab's server has revisions and applies the four rules; "another device saves" produces a conflict whose three exits work and are read from the core.
- G2. A stored draft is the core's record in `sessionStorage`; after a reload the page shows the verdict and offers restore, save as copy and discard; each does what ADR-104 says.
- G3. The Policy tab has a read-only switch; with it on, typing, every toolbar control, undo, redo and the load of a host update are refused, selection and copying work, and a save of earlier edits completes.
- G4. Live regions announce a status change and a refusal once and nothing else (working rule 26), checked with the observer over every region while the test types in a read-only session.
- G5. `node playground/check.mjs` and `node playground/browser-check.mjs` pass; the page is looked at in dark, light and at 360 px.

**Implementation summary.** Committed as `cd969df`, corrected by `0ae1f82`. `playground/bridge.mjs` speaks ABI 6. `playground/server.mjs`: `revisionStore` keeps the simulated server's records by document ID with one revision counter and the session, key and attempt of the write that made each, and applies the four rules to every write with the base read from the core; "Another device saves" puts a newer version on the server, after trying it in a temporary core session; the three exits of a conflict are Reload the server's version, Save as a copy (the original stays on the server) and Keep mine (`state_save_rebase`, then a save). One draft record (`state_draft`, account `demo`) is kept under the `sessionStorage` key `bloodyrichtext.draft`; on start the page asks the core for the verdict (`draft_check`) and offers Restore, Save as a copy and Discard, and leaves a foreign record alone; a confirmed save removes the draft of the document it saved. The Policy tab's "Read-only session" switch (`state_set_read_only`) sends every attempt to change the text to the core and shows its refusal once; the toolbar is disabled from the read; the caret, selection, copying and a save of earlier edits keep working. Every restart drains the queue first.

| Behaviour | Where it is tested |
| --- | --- |
| The store's four rules, both sides of each; a retry after a timeout that arrived; copies and renames; a draft of another document kept; the other device's version always loadable | `playground/check.mjs` |
| A conflict and each exit; base and key on the page; a real reload with a current, a stale, a foreign and a corrupt record; storage failures | `playground/browser-check.mjs` |
| Read-only: typing, paste, drop, cut, a composition (and the caret after it), toolbar, shortcuts, undo, redo, host update; the flag kept across a policy change and a trap | `playground/browser-check.mjs` |
| What the page announces | `playground/browser-check.mjs` (`announcements()`) |

**What testing and review changed.** The rolling review found two defects of the read-only session in a browser: a refused IME composition left the page's own composition state stuck, which froze the caret and typing, and a cut wrote the clipboard before the core refused. The testing pass found three in the simulated host: a confirmed save removed a stored draft of another document, Save as a copy replaced the server's only record, and the other device could publish a document past the size limit. All five are fixed in `0ae1f82` with checks seen to fail first; the page now reads an open composition from the core.

**Testing, review and time.** PG-06 was verified and reviewed with its chunk; see the chunk's section of the [Phase 3 history](phase-3.md). The page's implementer injected 146 bugs into the page's modules (145 caught, one equivalent); the fix-up injected 30 more against its own checks, all caught; the final review 13 in the page, all caught.

**Outstanding issues.** The server is memory and resets on a reload; the page says so. A task's checkbox in a read-only session is disabled and shows no refusal. No real screen reader has read the page; the tests observe the live regions.

## PG-07 — Content from outside: paste, copy, cut, HTML import and export

**Requirement.** The standing rule that the page shows what each chunk built; here P3-08, P3-09 and P3-10, and the paste half of P2-12.

**Decision.** ADR-117: the page hands the clipboard event to the core and never chooses a flavour or builds HTML.

**Considered and rejected**: a seventh tab (import and export are controls of the Load tab); the asynchronous clipboard API for copy and paste (it needs a permission the checks cannot grant, and the event's own `clipboardData` is synchronous and complete); deciding that a flavour is present from an empty string (the mask comes from `clipboardData.types`); a preview of the exported HTML rendered by the page (the page would then have a string-to-DOM sink; it shows the source as text); a synthetic `ClipboardEvent` in the checks (it skips Chrome's own HTML flavour, which is what a reader meets in real use); drag and drop (not in P3-10's text; still refused).

**Acceptance criteria.**

- G1. A real copy in headless Chrome of rich content outside the editor (a heading, a right-to-left paragraph with bold and a link, a list with a checked box, a `pre`, a table, an image), pasted into the editor with the paste shortcut, arrives as those blocks with the mark, the link, `dir` and the task; the page shows the report (`embed`, `table`) by kind and count and announces it once.
- G2. The page passes the flavours the event holds with a mask made from `clipboardData.types`; with the envelope, HTML and text all present the core uses the envelope; `Shift` with the paste shortcut pastes the text alone.
- G3. Copy and cut in the editor put three flavours on Chrome's clipboard inside the event handler (`text/plain`, `text/html`, `application/x-bloodyrichtext-fragment`), each equal to the core's; a paste of them elsewhere in the document restores marks, links and block types; a refused cut (read-only, a caret) leaves document and clipboard as they were.
- G4. A cut that arrives without a clipboard event (`deleteByCut`; the page has no Cut button) copies first and deletes only after the asynchronous write succeeded with the session where it was (the document unchanged, no composition or link dialog open, the browser's own selection still the copied range, no other control of the page holding the focus); when the write is denied the document is unchanged and the page says so once.
- G5. With bold, links and headings disabled in the Policy tab, a paste of a heading with bold text and a link arrives as a plain paragraph and the report names the three downgrades; in a read-only session a paste and a cut are refused and announced once, and a copy works.
- G6. The Load tab opens HTML as the document (`state_import_html`) and pastes it at the selection, each with its report; a refused import names the refusal and changes nothing. It shows the document as HTML and as plain text in a read-only field, as text, with the writer's report; exporting changes neither the saved bytes nor the revision.
- G7. No file under `playground/` contains `innerHTML`, `insertAdjacentHTML`, `outerHTML`, `DOMParser`, `createContextualFragment`, `setHTMLUnsafe`, `parseHTMLUnsafe`, `srcdoc` or `document.write`, and `playground/check.mjs` asserts it; the Calls log holds no pasted text, HTML or URL for the new calls.
- G8. Paste, copy and cut in the page's other fields (the link dialog, the Load box, the document ID) are the browser's own; the page's listeners are on the editor only.
- G9. The header no longer says that rich paste is still to come; the page writes exactly one key to `sessionStorage` as before; every live region announces a refusal once and nothing for a paste with an empty report beyond what a command announces today.
- G10. `playground/build.sh`, `node playground/check.mjs` and `node playground/browser-check.mjs` pass; the page is looked at in dark, light and at 360 px.

**Implementation summary.** Committed as `8c99d90`, corrected by `7943743`, `6adfadd`, `3f386ee` and `c20fca8`. `playground/bridge.mjs` speaks ABI 7 (`copy`, `cut`, `paste`, `importHTML`, `exportDocument`; it reads the flavours and reports of a clip and discards the slot at once, so the page never holds a clip across two actions). `playground/input.mjs`: on `paste` in the editor the page passes `text/html`, `text/plain` and the envelope (`application/x-bloodyrichtext-fragment`) to `state_paste` with the mask made from the event's `types`; `Shift` with the paste shortcut offers the text alone, for that key press only; on `copy` and `cut` it writes the core's three flavours with `setData` inside the handler; a cut that arrives as `deleteByCut` copies first, writes through the asynchronous clipboard and deletes only if the write succeeded and the document and selection are where they were. `playground/interchange.mjs` (new) names the thirteen kinds of a report in plain words and builds the Calls entry from a mask, a flavour, byte lengths and counts. The Load tab gains an **HTML** box with **Open as document** and **Paste at the selection**, three HTML samples, and an **Export** field that shows the document as HTML source or plain text with the writer's report and a Copy button. The header says what a visitor can do now; drag and drop is still refused.

| Behaviour | Where it is tested |
| --- | --- |
| The report's names against the core's order; the Calls entry without content; the sink list over every file of the page | `playground/check.mjs` |
| A real copy of rich content in Chrome pasted with the shortcut; the mask from `types`; the envelope preferred; plain paste for one key press | `playground/browser-check.mjs` (trusted clipboard events through DevTools key commands) |
| Copy and cut: three flavours equal to the core's; a caret, a read-only session; a cut without a clipboard event, granted and denied | `playground/browser-check.mjs` |
| The policy downgrading a paste; read-only refusals announced once | `playground/browser-check.mjs` (`announcements()`) |
| Open as document, paste at the selection, a refused import, export as HTML and as text, export changing nothing | `playground/browser-check.mjs` |
| The page's other fields keep the browser's own clipboard | `playground/browser-check.mjs` |

**What testing and review changed.** The rolling review found one defect: the flag that makes the next paste a plain one was set on the key press and cleared only by a paste event, so a `Shift` paste that the browser never delivered (an empty clipboard, focus elsewhere) turned the next ordinary paste into plain text. It now expires with the task of its key press (`7943743`). The same fix-up stopped **Open as document** from overwriting the JSON box and gave the Load tab's fields room at 360 px. The review of that fix-up found a stale status line and two behaviours without a check. A second small fix-up (`6adfadd`) clears both refusal lines of the Load tab whenever the document is replaced or changes, adds the missing checks in both directions (an event and its `beforeinput` in one task paste or cut once; the bytes handed to the simulated server after an HTML import; the JSON box keeping its place; a refused composition during a pending cut), and makes a check that failed under load save and switch to read-only in one task. **The sweep of the page's new code** (its own delegate: 493 single replacements in `playground/bridge.mjs`, `interchange.mjs`, `input.mjs`, `main.mjs` and the samples) caught 386 with the checks as they were, added 97 checks (`cf9072c`), set 10 aside as equivalent with a reason each, **and found the item's one real defect**, which the final review then reproduced as its finding R1-01: the cut without a clipboard event compared the core's selection after the write, and the core's selection is the editor's last one, so the copied text was still deleted after the person had selected text outside the editor, cleared the selection or moved to a field of the Load tab. Nothing was lost (the text was on the clipboard and the deletion was one undo step), but the page deleted where the person no longer was. Since `3f386ee` it deletes only while the browser's own selection is still the copied range and no other control of the page has the focus; a permission prompt, which takes no focus inside the page, does not stop it. Every state has a check, run before and after `selectionchange`, and each was seen to fail against the page as it was. **The second review round then broke each condition of that fix**: four could be removed without a check noticing, and one was wrong: a control inside the editor (a task's checkbox, reached with `Escape` and `Tab`) passed the focus rule, so the text was still deleted and the repaint took the focused checkbox with it. Since `c20fca8` the rule is one sentence, *the deletion happens only when the active element is the editor itself, an ancestor of it, or nothing*, with a check for each of the 98 elements of the page that can take the focus and for every single break of the guard (55 run: 47 caught, 8 that change nothing, each with its reason). The Chrome checks now take 49 seconds, so their limit went from 60 to 180. One thing the checks cannot show: headless Chrome delivers a DevTools key and its clipboard event in one task, so the order "key, then another task, then paste" that a slow machine could produce is reasoned about, not observed; `docs/playground.md` says so.

**Testing, review and time.** PG-07 was verified and reviewed with its chunk; see the chunk's section of the [Phase 3 history](phase-3.md). The checks grew from 2,320 to 2,674 under Node and from 3,040 to 4,101 in headless Chrome.

**Outstanding issues.** Chrome writes `font-weight` into the markup it copies when the page's stylesheet sets one, so a heading copied from such a page arrives with a bold mark on its text; nothing is lost, and other editors' parsers do the same (`docs/interchange.md`; P5-08, rich paste, takes up paste fidelity). Only Chrome has run the page's clipboard (ADR-031); the custom type needs no prefix there and may elsewhere. No real screen reader has read the page; the tests observe the live regions.
