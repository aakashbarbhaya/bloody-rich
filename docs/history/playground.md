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
