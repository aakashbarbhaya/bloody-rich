# Phase 4 history

Completed work items of Phase 4, in the order they were done: what each had to satisfy, what was built, how it was verified and how review went. The current state of the work is in the [progress tracker](../../IMPLEMENTATION_PROGRESS.md); decisions cited as ADR-001 onward are in the [decision log](../decisions.md). Phase 3 is in [phase-3.md](phase-3.md); the playground's items are in [playground.md](playground.md).

## VIEW-00 — A feasibility test of a Blood view, with `P4-04a`

**Why.** Phases 1 to 3 built an engine that nothing drew in Blood. On 2027-01-01 the owner asked whether the project is worth building; the lead answered that the view is the real risk left, and the owner decided to test that risk first and small, before Phase 4 was planned in detail.

**The question.** Can a Blood host on macOS draw one paragraph of a document with its marks, show a caret and a selection, and let a person type into it through the core's commands, with what Blood 0.0.26 ships? What does the toolkit give, what must the view build, and what cannot be done yet?

**What was built.** A probe by the lead in a scratch workspace: a copy of the core and a second member of about 730 lines (with 56 more for the check of the toolkit's kernel and 163 of tests) that depends on it and on Blood's `ui` package. It is not in the repository (ADR-120): it has one block type and its own naive wrapping, and the view is built properly from a brief. Its source, six tests, four pictures, a helper that posts key events to one process, and its timings are kept outside Git.

**The answer is yes.** The twelve questions the test had to answer, each with its evidence, are the table in [docs/view.md](../view.md). In short:

- The package is added with one command and the core stays pure. Rich text is drawn run by run with the toolkit's paint calls. Text is measured in the core's own unit, UTF-8 byte offsets. Keys arrive as text, and an input method's provisional text arrives as its own event.
- The view must build its layout: wrapping, ordering runs of different direction, the caret, hit testing, movement between visual lines. The toolkit's own editor holds a second model and is not used. The toolkit's rich-text layout kernel is for labels and is not used either (ADR-121).
- Not offered by the toolkit today: a clipboard with more than plain text (ADR-124), a text role a screen reader can follow a caret in (ADR-125), a text measure on the web (so the web view is a DOM view, ADR-123).
- One typed key in a document of 10,000 words, drawn: p95 of 2.1 ms in 500 paragraphs, 3.3 ms in 25, and 51 ms when the 10,000 words are one paragraph, against a budget of 50 ms. Measuring text is the cost, so the view keeps what it measured.

**`P4-04a`, real keys in a real window.** The eleventh architectural review read in the toolkit's source that a custom node receives no dead keys and no input method unless it sets the window's input cursor itself, and asked for a test before anything is built on the input contract. The lead ran it with the probe before the chunk closed: key events for a, Option+e, e, b were posted to the probe's real window through the system's key path. Without the cursor the document received `aeb`. With the cursor set after each of 250 frames it received `aéb`, the accent arriving as provisional text. The view therefore offers the cursor and the application's loop sets it after every frame (ADR-128). A Chinese or Japanese input method has not been run (P4-04).

**Verification.** Everything ran in scratch workspaces; the checkout's Blood sources, proof inputs and playground did not change, so their checks stand by hash and the page was not rebuilt.

| Check | Result |
| --- | --- |
| `blood pkg add ui --allow-ffi --allow-callback blood_ui_live_relayout_cb`, then `blood check` of the scratch workspace | exit 0; ten packages; `ok: check` |
| `blood test view/main_tests.blood` | 6 of 6: a click and a key; provisional text to one commit; arrow keys between visual lines; layout and routing with no scene; a property over random keys and clicks; what a screen reader is told |
| The property natively and in the fuzzer's VM | 2,000 seeds pass natively; 196 cases in ten seconds of fuzzing in the VM, which refuses the other five tests ("host effects require native execution"): the four that open a scene and one that opens none |
| Offscreen pictures from the real renderer | marks, a link, code, Japanese, emoji, a wrapped selection and the caret correct; a Hebrew run given a negative width by the naive placement and so not drawn, with the next run backed up over the first |
| A real window for one second, fed through its own inbox | a click and three characters arrive and are drawn |
| A real window for four seconds, keys posted by process ID | `aeb` without the input cursor, `aéb` with it |
| The toolkit's kernel `layout_rich` on a 10,000-word paragraph | 1.7 ms with a fixed measurer; a measurer that asks the window host is refused by the compiler |
| A scratch copy of the whole checkout with the probe as a fourth member | `blood check` ok; the release suite 762 of 762; `playground/build.sh` builds the same 872,527-byte module |
| The same copy built as the Pages workflow builds, offline from an empty cache | fails until `blood pkg fetch` has run; then the same module |
| A workspace of its own for the view | refused: a path dependency must be a member of the same workspace |

Not run, by ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`; no Docker, simulator or emulator. Not verified at all: a key on the physical keyboard, a Chinese or Japanese input method, a real screen reader, anything under `ui.web`.

**What the lead had wrong, and how it was found.** Two things told to the owner in the first summary were corrected within the chunk. The toolkit does have a layout for mixed styles, in a package under `ui` the lead had not listed; the lead found it while the review ran, measured it, and put it to the reviewer, who read it and showed why an editor cannot use it. And dead keys do not simply arrive as text in a real window; the reviewer found that in the toolkit's source, and the key test then showed both the failure and the remedy. A probe window was also left open on the owner's screen for four minutes when a failed build ran an older binary.

## The plan of Phase 4 and the eleventh architectural review

**The plan** (ADR-126) is the tracker's three tables: Track V, the Blood view on macOS, first; Track W, the real bridge in four pieces, the TypeScript controller and the DOM view; and one row per later platform. It says which part closes which open checkbox, where each measurement ADR-119 left to this phase is taken, and which of Phase 4's own boxes stay open until the later platforms.

**The review** was a joint review by the lead and a read-only reviewer on the probe's findings and the draft plan. Its outcome is a row in the tracker's table of architectural reviews. It confirmed the order and the shape of the view and returned eight findings, each with a sequence that shows it; all were accepted, two in part:

| Finding | What changed |
| --- | --- |
| The toolkit's layout kernel is for labels | Not used; the view's own layout with the toolkit's UAX #9 functions (ADR-121) |
| Dead keys and input methods are off for a custom node | `P4-04a`, run in the chunk; the loop sets the input cursor (ADR-128) |
| A transaction's block IDs cannot tell a view what changed | One additive read of the core, designed with the widget; a stamp per block is the candidate (ADR-126). The reviewer preferred to fix the stamp now; the lead left the choice to the widget's design, where both are probed |
| The resize callback reports the window, and not during a drag | The width is a message from the application (ADR-121) |
| An input handler for every event draws on every pointer move | A masked handler on a node of its own (`P4-03b`) |
| `Href` accepts what the toolkit's opener refuses; a clipboard write clears the pasteboard | A link is an event with a default (ADR-127); one pasteboard write in a companion member (ADR-124) |
| A piece is shaped alone; a screen reader was given U+FFFC | Direction resolved over the whole block; inline nodes by their labels (ADR-121, ADR-122) |
| The plan's table omitted four re-verifications on the web, the place of three measurements, and which boxes stay open for the later platforms | Added. The web view verifies visual movement, links, a button hidden by a policy and the lifecycle again; it does not "close" boxes the playground's view already showed on WebAssembly. The real clipboard's cost, the memory of an HTML import and the module's size right after the bridge replaces the proof exports each have a part; P1-03 and the boxes that name later platforms are listed |

It also listed six things the layout must fix before a widget is built on it (units and line metrics, affinity at a soft wrap, provisional text as an overlay, pieces of one direction in visual order, what a cached layout depends on, empty blocks), which are `P4-03a`'s scope, and five pairs of things that answer one question beside the lead's six ([docs/view.md](../view.md)).

**Cut from the chunk** under its first approved cut: the first item of the plan, `P4-03a`. It is a build of two to three hours that shares its verification pass with the widget, so it opens the next chunk. Its riskiest shapes were probed and compile (a layer with parameters for the live measurer, the toolkit's UAX #9 functions called from the view, a view package with no capabilities).

## `P4-03b-core` — A stamp on every top-level block

**Requirement.** No line of `requirements.md` of its own: it is the core's part of P4-03 ("Editable platform views"), named in the plan of Phase 4 (ADR-126) after the eleventh architectural review found that a view cannot learn from a transaction's own block IDs which blocks changed (`undo` and `redo` return a mapping that is empty for a change of marks, type, indent, task state, direction or language, and `update_document` returns the old document).

**Decision.** ADR-129: `Block.stamp()`. Within one `EditorState`, two reads of a top-level block with the same ID that return the same stamp return equal blocks.

**Considered and rejected**: a record of changed block IDs from the apply path (probed: a stream with one consumer that must be drained and bounded, with a rule of its own for a second consumer, a full queue and a `load`, and one more allocation per key); a stamp that is part of a block's value (documents would stop comparing equal after an undo); a stamp per document (a view would lay everything out again on every key).

**Acceptance criteria.**

- **K1.** `Block.stamp` exists as written in Section 1 and is the only public addition (`blood map --sig core/` differs from the base by that one line, plus the stamp type if Blood requires it public).
- **K2.** Within one `EditorState`, no block ID ever shows one stamp with two different block values, on every path of Section 3.2 and in the session property over at least 400,000 native seeds. (Within the 2^64 stamps a state has to give: the counter wraps after that, as the brief asked; ADR-129 says so since the chunk's review, and a test starts a state just below the limit.)
- **K3.** A block a committed transaction did not touch keeps its stamp; the cases of Section 3.3 hold.
- **K4.** Documents compare, encode and decode exactly as before: every existing test passes unchanged, and no test file other than `core/reads_tests.blood` and `core/session_property_tests.blood` is edited.
- **K5.** A document that arrives with stamps of another state is restamped on every adoption path (Section 3.4).
- **K6.** The core stays pure: `caps: []`, no dependency.
- **K7.** Each of the four breaks of Section 3.7 fails a named test.
- **K8.** `blood check`, `blood lint` with zero findings, the release suite and `reads-check` pass.

**Implementation summary.** Committed as `4b4f35e`, its tests tightened by `2651fa4`. The state keeps one counter that only goes up. The one place every transaction commits writes the next number on each working block the transaction touched, and the paths that take a document in (`new`, `load`, `replace_document`, `update_document`) write one on every block. The stamp is held in a type whose equality is always true, so documents compare, hash and encode exactly as before; the codec never reads or writes it. `Block.stamp` is the only public addition and is listed in `core/reads_tests.blood`. The session property's twin follows it: after every action it checks that no ID shows one stamp with two values and that an untouched block kept its stamp.

| Behaviour | Where it is tested |
| --- | --- |
| Every path that changes a block or takes a document in moves the stamps it must and no other | `core/edit/stamp_tests.blood` (a table of paths, each with the blocks that must and must not move) |
| One ID never shows one stamp with two values, in random sessions | the session property (`core/session_property_tests.blood`), 400,000 native seeds and five minutes in the campaign |
| Equality, the canonical bytes and the JSON codec unchanged | every earlier test, none edited except the two files the criteria name |
| The eleventh review's sequence: a paragraph converted to a heading, then undone | a named row of the table |

**What testing and review changed.** The builder stopped once, on three points of the brief (rulings in `.agent/briefs/C20-core-astra.md`). The rolling review found no defect and two weak tests: the property's model did not compare the stamp on three paths, and three rows of the table could not fail (RC-1, RC-2, both Low). The fix-up rewrote both; the reviewer's planted bugs and the fix-up's own seventeen are all caught. A suggestion to repeat the promise in a comment was declined: the ADR and the read's own documentation say it.

**Outstanding issues.** A stamp covers a block and what is under it, not the document's own attributes: a change of the document's language moves no stamp (ADR-133 says what must key on it later). The bridge's change record (`P4-01b`) is designed when it is built and can be computed from stamps. A typed key costs the engine what it cost before: +0.8%, +0.8% and +0.1% in a note, an article and a report against the saved run of `6adfadd` (through `EditorState.run` +4.1%, +3.2% and −2.3%; within the noise of the machine).

## `P4-03a` — The layout

**Requirement.** The first part of P4-03 ("Editable platform views") on the Blood view (the plan of Phase 4, Track V): "the new member `view/` with its pure layout layer and the measuring service: lines, wrapping, line metrics from the font, inline nodes and unknown content as labelled chips, every core block kind's geometry, the caret's rectangle, hit testing, affinity at a soft wrap, the moves between visual lines, provisional text as an overlay, pieces of one direction in visual order, empty blocks and trailing breaks; its tests and a tape-driven property".

**Decision.** ADR-130 (measure and draw word by word, and keep what was measured by word and font), ADR-131 (places are the core's, with an affinity; where a line may end; direction over the whole block), ADR-132 (a layout says what it was made for; one `Sheet` of numbers; every number in is read as 0 to 1,000,000 points and every number out is finite; markers and adornments are areas; `selection_areas_in`). With ADR-120 to ADR-122 from the feasibility test.

**Considered and rejected**: the toolkit's own layout kernel for rich labels (it drops the stops of hanging white space and has no affinity; ADR-121); measuring a whole line or a whole run at once (one paragraph of 10,000 words in one run is one run, and a key would measure it again); drawing a word with its trailing space (a right-to-left word set with a space puts the space left of the word's origin, so the drawn word would not sit where its stops are); UAX #14 tables (lines end after white space, at a hard break and beside a wide cluster, which wraps text written without spaces); a vector per piece (a layout allocates a bounded number of times whatever its length); capping a sum of capped numbers (it moves the parts against each other: found by the delta review).

**Acceptance criteria.**

- **L1.** `view/` is a workspace member named `bloodyrichtext_view` with the manifest of Section 1; `package.lock` is at the root; `blood check` of the workspace is `ok`; the core's manifest and sources are untouched.
- **L2.** Every public name, parameter and result of Section 2 exists as written, and `blood map --sig view/` shows no other public item except ones this brief names.
- **L3.** The committed stops of every text block are exactly the core's cluster stops (P1), and an offset that is not one has no caret.
- **L4.** A caret at a soft wrap, where two directions meet and around provisional text has two places chosen by the affinity, and one place everywhere else (Section 3.5; P2, P3).
- **L5.** `hit` gives back the stop of every caret whose x is unique on its line, with the affinity rule of Section 3.5, and never a place inside provisional text (P3, P4).
- **L6.** Lines end only where Section 3.4 allows; white space hangs and keeps its stops; every line holds at least one cluster or is an empty line with one stop; nothing traps or loops for any width or sheet (Section 3.1).
- **L7.** Pieces are in visual order, of one direction, never negative and never overlapping; words are never white space and lie inside their pieces (P5, P6).
- **L8.** Lines stack without gaps inside `content()`, a line's height and baseline come from `Shaper.metrics`, and an empty block and the line after a trailing break have one stop (P7).
- **L9.** Every block kind has the geometry of Section 3.6, with markers and adornments as areas.
- **L10.** `made_for` is true exactly for the inputs a layout was made with (P9), and a layout does not depend on what `Measures` held (P10).
- **L11.** The property of Section 4.3 runs in the fuzzer's VM, reaches every case listed there, and passes 400,000 native seeds.
- **L12.** A warm layout of a 2,000-word paragraph allocates fewer than 64 times; one added letter measures at most two new words; four times the words take under ten times the time.
- **L13.** `view/` has `caps: []`, holds no C, and calls the toolkit only as Section 1 says.
- **L14.** Each break of Section 4.7 fails a named test.
- **L15.** `blood check`, `blood lint` with zero findings and the release suite pass; the property runs under `--engine vm`.

**Implementation summary.** Committed as `ed6daec` (with the root `package.lock` and the Pages workflow's `blood pkg fetch` step), fixed by `76cde7e` and `24e7243`. `view/display.blood`: a block's runs as atoms (letters, wide clusters, spaces, tabs, breaks, chips) with the overlay put in and the direction resolved. `view/shaper.blood`: the service `Shaper` (`advances` of one word's clusters, `metrics` of a font) with `Shaper.Fixed` for tests and `Shaper.Live` over the window host. `view/measures.blood`: what was measured, by font and word, with a byte bound. `view/wrap.blood`: words, white space, tabs, chips and where lines end. `view/layout.blood`: `layout_block` (a block, a width, a sheet, an overlay and an ordinal, with the registry for labels and the kept measurements passed `mut`), the geometry of every block kind, `made_for`. `view/places.blood`: the reads (`caret`, `hit`, the line of an offset, the hit on a line for a goal x, the ends of a visual line, `selection_areas`, `selection_areas_in`, and the pieces, words, marker and adornment a drawing needs). The member has `caps: []` and no C, and the core's manifest and sources are untouched by it.

| Behaviour | Where it is tested |
| --- | --- |
| Stops, carets, hits, affinity, pieces, lines and `made_for` over random blocks, widths, sheets and overlays with the fixed shaper: every cluster stop has a place and no other offset has one, a hit on a caret's place gives back a caret at that same place (also where two offsets share one, as a cluster without an advance does), the pieces of a line are in order and do not overlap, every word lies inside its piece, a word of ordinary text holds none of the layout's separators (a space, a tab, a line or paragraph separator, checked at each cluster's start; a chip's label is one word whatever it holds, spaces included), a word stays inside the content's width unless it stands alone on its line as a chip or a single cluster (which the wrapper must take to make progress; spaces that hang past the edge are not words), a selection agrees with the carets of its ends. For text the x of a place is the layout's own, so a wrong x that is consistent passes here; exact x values are the model's and the tables' below | the property "block layout obeys cluster places geometry and warm measurements" (`view/property_tests.blood`): the fuzzer's VM, native seeds, five minutes in the campaign |
| Each block kind's geometry, wrapping, tabs, chips, markers, atomic blocks, provisional text, mixed direction | `view/layout_tests.blood`, `view/edge_tests.blood`, `view/overlay_tests.blood`, `view/shaper_tests.blood` (the live shaper with and without a host) and `view/model_tests.blood` (every paragraph of letters and spaces up to ten cells against a model of words that predicts each line and the exact x of each edge from the fixed cells) |
| Every number in at its limits (NaN, infinities, negatives, `f32::MAX`, a million and one), every number out finite; the tie of two stops at one x; tabs at every step; `Measures` at its bound; `selection_areas_in` against `selection_areas` | `view/limits_tests.blood` |
| A warm layout of 2,000 words allocates under 64 times; one added letter measures at most two words; four times the words under ten times the time; a selection's cost is its lines' | `view/scale_tests.blood`, the scale rows of `view/limits_tests.blood` |

**What testing and review changed.** The builder stopped twice in its first six minutes on sentences of the brief that were false at an edge (a caret at an overlay put in at a caret; an empty overlay; lines with no height; an empty chip label): seven rulings, all in the brief and the ADRs. The lead drew a picture from the layout's reads before briefing the widget and found that a line's `baseline` is measured from the block's top, where the brief had said from the line's. **The rolling review found one High**: one sample larger than the whole limit emptied `Measures` before it was skipped, so one oversized word made every layout of its paragraph measure everything again. It also found that a finite but huge number gave infinite and NaN coordinates (two Medium) and three Low. The fix-up's own audit found a tab that rounding left a hair short of its stop and that advanced nothing. The delta review of the fix-up found that the new cap had been applied to sums (a list's marker ended 700,000 points from its text) and the tab's threshold to the wrong number (three Low); a second fix-up closed them. The lead's 35 planted bugs left 11 unnoticed in the first build, which started the sweep early.

**Outstanding issues.** Not verified here: real fonts beyond the Mac's system faces, mirrored brackets standing alone in a right-to-left stretch, a no-break space at the end of a right-to-left word (P4-05 verifies mixed direction on real text). **Known to be off, found by the chunk's review**: a measured word that wrapping splits (an unbreakable stretch wider than its line is cut at a cluster, and the stretch can span a change of style, so the split word need not itself be wider than the line) is measured whole and drawn in fragments, so a fragment's stops can differ from its glyphs by the kerning or the joining at the cut (examples, not a bound: half a point for sixteen letters of `AV`, a point for an Arabic word, three points across a style change with a test shaper); measuring the fragments again is `P4-03a-cut`, the first item of the next chunk, and ADR-130 states the exception. Whether a block with no direction follows its first strong character is P4-05's. Resident memory grows by 143 to 229 bytes per cluster across the first layout of a 10,000-word document, measured on the whole process (P4-11). **The sweep** ran 660 of 878 planted variations of the stamp and the layout (504 noticed by the tests as they were, 26 by the fix-ups, 71 by 23 new tests, 53 equivalent, 5 on lines a fix-up replaced) **and found one real defect**: a chip was resolved as its own U+FFFC, which the toolkit's table does not list and so classes left-to-right, and a chip between two Hebrew letters split their run (fixed in `0aaf435`; ADR-131 now says that the class of a thing that is not text is the view's choice). For text the table decides, so a scalar it does not list (an emoji, a stored U+FFFC) is left-to-right until P4-05 looks at mixed text. 218 variations of `layout.blood`, `display.blood`, `measures.blood` and `shaper.blood` were not run beside the load of that hour; the list is kept for the next chunk's sweep (the tracker's "Carried forward").

## `P4-03b` — The widget

**Requirement.** The second part of P4-03 on the Blood view (the plan of Phase 4): "state, drawing, the cache of layouts by block with a height for every block, scrolling with only the visible blocks drawn, list markers through `ListCounter`, task checkboxes, unknown-block fallbacks, the width as a message, the input cursor and the run helper that sets it after each frame". It is the Blood half of P1-04 ("rendering changes no document") and of P3-08's "render" (sanitized content is drawn inertly); both boxes stay open until the web view does the same.

**Decision.** ADR-133 (the widget owns the state and one row per block, and has one door for changes), ADR-134 (drawing replays a list built when something changed; the view owns its scroll position; the order of paints; visibility decided once; every paint has extent), ADR-135 (the application's loop tells the view its size and sets the input cursor, which has one owner per frame; the example is a workspace member).

**Considered and rejected**: handing the state out mutably (Blood has no mutable read across a call) or mirroring the core's twenty-two editing calls on the widget; painting from the layouts inside `draw` (the toolkit runs `draw` for every input it routes); the toolkit's scrolling container (a node for the whole document); colours in the display list; the widget computing a selection's rectangles itself (the first build did; ADR-122); leaving the window's input cursor alone without the focus (the view's own would stay active: the toolkit writes its cursor only when its own copy changes).

**Acceptance criteria.**

- **V1.** `proof/view` is a workspace member named `bloodyrichtext_view_proof`; `view/` keeps `caps: []` and no C; `blood check` of the workspace is `ok`; `package.lock` is the one `blood pkg lock` writes.
- **V2.** Every public name, parameter and result of Section 2 exists as written, and `blood map --sig view/` shows no other new public item, except the one method the chunk's review made necessary: `RichText.follow_focus(scene, id) -> bool` (ADR-135; the map of the final tree differs from Section 2's list by that line only).
- **V3.** The state is changed only through `edit` and `show`; every other call leaves every public read of the core's state as it was (Section 3.7; W2).
- **V4.** After any sequence of doors the widget shows exactly what a widget with no kept layout shows (W1), and every row was made for the width, the sheet, the ordinal and the composition that are there (W5).
- **V5.** A change lays out the blocks it must and no other (Section 5.2; W6): one block for a key, none for a scroll, a focus or a selection, and a walk that keeps everything allocates nothing. (The walk is the check of the rows; rebuilding the display list of a selection allocates a vector per visible selected row, which the testing pass measured as four allocations for two rows among a thousand kept ones.)
- **V6.** Every block has a top and a height in `f64` document coordinates, `block_at` finds a row by a point, and the scroll position stays inside the document (W4).
- **V7.** The display list holds the visible lines of the visible rows and nothing else (W3), with the paints of Section 3.4 for every block kind, mark, marker and adornment, and no paint without extent: a fill and a frame have a width and a height above 0, a frame a line as well, text a height, a font size above 0 and a string that is not empty (added after the fix-up's review; the first wording, "no paint the toolkit draws nothing for", promised ink, which the glyphs, the palette and the clip decide: ADR-134).
- **V8.** The selection is painted across blocks from the core's selection range, for a range whose ends are cluster stops (an end that is a scalar boundary inside a cluster has no stop in the layout: that row then paints no selection and a collapsed caret there is not painted; pinned by tests, and `P4-03c` decides whether `select` refuses or snaps); the caret is painted only with the focus, which is the scene's (`follow_focus` brings the view's copy in line after every step, also for a view that is kept while it is not drawn, and the application's loop encodes a frame only after every view agreed with the scene: the second and third review rounds' findings), at the place the view's affinity chooses, and at the end of provisional text during a composition (W7).
- **V9.** `draw` does no work but the replay, declares one clipped group and one input leaf with a mask of the wheel, focus and blur, and is generic over the application's message; a pointer move sends nothing.
- **V10.** `input_cursor` answers the caret in window coordinates with the selection in UTF-16 units, inactive without focus and while the session is read-only (ADR-128; the testing pass found the second half missing); `after_frame` sets it after every presented frame and answers the node's rectangle, for the one view that owns the window's input cursor in that frame, and gives the view's own cursor only when the scene's focused node is the view's input leaf (ADR-135 as amended by the chunk's two review rounds); `live_fonts` registers the italic faces and reads the metrics.
- **V11.** A link is drawn as text, nothing in `view/` or `proof/view/` opens an address, and unrecognized blocks, inline nodes and marks show as Section 3.7 says.
- **V12.** The property of Section 5.3 runs in the fuzzer's VM, reaches every case listed there, and passes 400,000 native seeds.
- **V13.** The example prints its usage with no argument, writes the five pictures offscreen, and measures the three documents; a key lays out one block in each; the numbers are in the handoff as printed.
- **V14.** Each break of Section 5.7 fails a named test.
- **V15.** `blood check`, `blood lint` with zero findings and the release suite pass.

**Implementation summary.** Committed as `dc953be`, fixed by `b909ec1`, `1cd6111` and `0aaf435`. `view/rich.blood`: `RichText`, `RichMsg`, `edit`, `show`, `update`, the reads. `view/sync.blood`: the one walk after every change (rows matched by ID from both ends; a row kept when its stamp, width, sheet, ordinal and composition are the ones it was made for). `view/paint.blood` and `view/selected.blood`: the display list of what is visible. `view/cursor.blood`: the caret and the input cursor. `view/draw.blood`: the replay, the one clipped group and the one masked input leaf, `after_frame`, `live_fonts`. `proof/view/`: the example (`--shot`, `--bench`, `--window`), the fifth workspace member.

| Behaviour | Where it is tested |
| --- | --- |
| After any sequence of doors the widget shows what a widget with no kept layout shows; every paint belongs to a visible line of a visible row; the input cursor as modelled; the core's state untouched by everything but `edit` and `show` | the property "widget kept rows agree with fresh layouts and a plain state" (`view/widget_property_tests.blood`): the fuzzer's VM, native seeds, five minutes in the campaign |
| Which blocks a change lays out (one for a key; none for a scroll, a focus or a selection), and that a walk that keeps everything allocates nothing | `view/rich_tests.blood`, `view/widget_scale_tests.blood` |
| The paints of every block kind, mark, marker and adornment; the order; the selection across blocks; underlines; visibility a hair off every edge; paints at the toolkit's limits | `view/paint_tests.blood`, `view/widget_fix_tests.blood`, `view/widget_sweep_tests.blood` |
| The example's loop: a frame followed once it is handed over, a resize inside the poll, a blocked submission, a size that changes twice, and the cursor a single view is expected to pass on (computed again from the same rectangle: the window gives no readback) | `proof/view/loop_tests.blood` (a headless window) |
| The caret, the input cursor's block and offsets, `after_frame` with and without the focus | `view/cursor_tests.blood`, `view/widget_fix_tests.blood` |
| `draw` declares one clipped group and one input leaf; a wheel, a focus and a blur arrive; a pointer move sends nothing | `view/scene_tests.blood` (a headless scene) |
| Rendering changes no document and reads no address | the property (canonical bytes before and after); the table of core calls in `docs/view.md`: no mutable document or session (the one `mut` receiver is a list counter local to the walk) |

**What testing and review changed.** The builder stopped once (a caret wider than its node). The first dark picture showed no selection on a selected inline code: the order of paints in the brief, the lead's own, put the selection under the boxes. The rolling review found four Medium (visibility decided twice in two precisions; the input cursor's offsets from another block than its rectangle; a scaled corner the toolkit refuses, dropped without a word; the example's loop presenting while idle) and one Low (the property weaker than its specification). The lead found that the widget had copied the layout's selection walk. One fix-up in three rounds closed all of it: the second because the lead's wording of the underline rule broke a link of two pieces, the third because the lead's ruling about the toolkit's input cursor was false, which the remediator found in the toolkit's source because it had been asked to check. **The delta review of that fix-up found one High, in the example**: its loop skipped `after_frame` and the size check whenever a step was idle, while the toolkit presents frames of its own inside the poll, so a resized window kept the document at its old width until the next event (with one Medium and two Low); the testing pass found a read-only session still offering an input cursor. A fourth round closed them (`1cd6111`). The review of that round, the first by a fresh Astra thread after the Antigravity subscription ended, found four Low at the loop's edges (a frame counted when it was encoded and not when it was handed over; a size that changes twice; tests that counted attempts) and in a sentence that promised ink where the code can promise extent; a fifth round, by a fresh Astra thread as remediator, closed them together with the chip's direction (`0aaf435`).

**Outstanding issues.** Not verified here: real keys and a real input method with this input cursor, and focus moving between the view and a toolkit field in a real window (P4-04); a screen reader; fonts beyond the Mac's system faces. The example's window was opened by the lead three times for three seconds (on the final loop: six frames submitted in 197 steps, six input cursor updates) and once for the owner, who scrolled it; nothing was asserted in a real window. A selection end in the middle of a cluster has no stop in the layout (a question for `P4-03c`). Scroll into view is the example's, not yet the widget's (`P4-03c`). A list number of two digits nearly touches its text. A frame costs about 10 ms offscreen, most of it one text run per word in the toolkit (P4-11). **The sweep** ran 838 planted variations of the widget: 515 noticed by the tests as they were, 42 by the fix-ups, 180 by 23 new tests, 68 on lines the fix-ups replaced, 29 equivalent, and 4 that only a real host can show (two writes of the input cursor, two font weights with equal advances); it found no defect.

## Chunk V1 of the Blood view — `P4-03b-core`, `P4-03a`, `P4-03b`

The fifth chunk worked by `.agent/prompts/PROTOCOL.md` and the first that put a view into the repository. No architectural review was due. The chunk took no cut: scrolling with only the visible lines drawn and the widget as a whole were both built.

**What the design stage decided.** ADR-129 to ADR-135. The stamp was chosen over a record of changed IDs after both were probed with a second package on the three 10,000-word documents. The layout's and the widget's public names were stubbed in a scratch workspace with a second package using them before either brief went out. The stamp (in a worktree) and the layout were built side by side, the widget after both. The Pages workflow's build was simulated with the new member before the first commit that changed the workspace.

**Acceptance criteria.**

- **C1.** The commit that adds `view/` gives the Pages workflow its `blood pkg fetch` step; its run and the live page are confirmed before anything else is pushed on top. **Met after one repair**: the run of `ed6daec` was watched before anything else was pushed, and it failed at the new step (the workflow's container has no `git`, which `blood pkg fetch` clones with); the repair (`18ba4f4`, one line, read by the lead) could only be committed on top of the later commits, so they were pushed with it, and that run and the live page were then confirmed. The live page served its old build in between.
- **C2.** On the final tree, by hash: `blood check`, `blood lint` with zero findings, the whole suite in debug and in release, the proof targets `desktop`, `node`, `chrome`, `native`, `native-asan`, `header-check` and `reads-check` (the core's non-test code changed), the playground build and both page checks.
- **C3.** Every tape-driven property, the new ones included, has a five-minute fuzz result on sources it still stands for; each new property has a native sweep of 400,000 seeds.
- **C4.** A typed key costs the engine what it cost before the stamp, within noise (`compare/run.sh engine` against `.agent/measure/6adfadd/`).
- **C5.** `docs/view.md` says how the view works, with an honest "Not verified" list; `docs/comparison.md` holds the built view's key timings in the three 10,000-word documents; `docs/learnings.md` holds what each delegate and the lead learned.
- **C6.** No checkbox is ticked: P1-04 and P3-08's "render" need the web view too.

**Verification.** Input hashes of the final tree (`4d98765`, on which every check below ran; `18ba4f4` after it changes only the Pages workflow, which no hash covers): Blood sources `139d08be4b88cb69966ab56db163ef6ef7b6652615a7b9ba7620505f13ffabcb`, proof inputs `de5795b54e08e2125b45f001452fe39cc9c032e3e7731fe6aef8e4476859685d`, playground `31a49bb594356f059cea3d687de33adc14c69fddf2a2eadc095e80d27305c818` (the page's own files did not change in this chunk; the module it loads did, so the page was built and checked again). The baseline at `b91df74` was not rerun: its three hashes equalled the ones the chunk before had verified (756 tests, 2,674 and 4,101 checks).

| Check | Result | Ran on |
| --- | --- | --- |
| `BLOOD_NO_VERDICT_CACHE=1 blood test --release` | 959 of 959 pass, one invocation (52 seconds) | the final tree (the lead) |
| `BLOOD_NO_VERDICT_CACHE=1 blood test` | 959 of 959 pass, one invocation (172 seconds) | the final tree (the lead) |
| `blood check`, `blood lint` | clean, 0 findings | the final tree |
| `proof/run.sh header-check`, `reads-check`, `desktop`, `node`, `chrome`, `native`, `native-asan` | pass. `node` passed on its second run: on the first, the Node process hung while exiting after the one script the proof expects to fail (Node's own shutdown, sampled; `docs/learnings.md`), was stopped by its PID and so reported a failure | the final tree |
| `playground/build.sh`, `node playground/check.mjs`, `node playground/browser-check.mjs` | pass; 2,674 and 4,101 checks; the module is 874,519 bytes (872,527 before the stamp) | the final tree |
| `blood test --release view/property_tests.blood … --seeds` over 400,000 native seeds (the layout's property) | pass, two copies of 200,000 | the sources of `ffb7ebe`; `view/layout.blood` has since changed in two doc comments only |
| `blood test --release view/widget_property_tests.blood … --seeds` over 400,000 native seeds (the widget's property) | pass, two copies of 200,000 | the sources of `8fb0c6a`; `view/` has since changed in three doc comments only |
| `blood test --release core/session_property_tests.blood … --seeds` over 400,000 native seeds (the session property, for the stamp) | pass, four copies of 100,000 | the stamp's sources (`2651fa4`); `core/` has since changed in tests and one doc comment |
| `compare/run.sh engine` and the example's `--bench` | a typed key costs the engine what it cost before the stamp, within noise (the tables in `docs/comparison.md`); a key in the view: p95 of 6.5, 4.3 and 15.7 ms in the three 10,000-word documents | `b909ec1` (`.agent/measure/b909ec1/`); the later fixes added no work between a key's two timestamps |
| The example's five offscreen pictures (dark and light samples, a list, the long document, a scaled sheet) | drawn again and looked at by the lead; byte-equal to the ones the first review round saw | the final tree |
| The example's window, three seconds (`--window 3`) | opened, printed "4 frames submitted by the loop, 174 steps taken, 4 input cursor updates, 672.0 by 838.0 points", closed by itself; nothing asserted in it | the final tree; the owner also scrolled it for some minutes at `b909ec1` |
| `git diff --check b91df74` | clean | the final tree |
| The page in headless Chrome, dark and light at 1,280 px and at 360 px | looked at by the lead | the final tree |
| The Pages workflow on GitHub | the run of `ed6daec` failed at `blood pkg fetch` (`git executable not found`); the run of `18ba4f4`, with `git` among the container's packages, built and deployed | GitHub's Linux container |
| The live page | deployed from `18ba4f4`; its `index.html` is byte-equal to the local build; it serves a module of 895,400 bytes (307,314 gzip on the wire); loaded in headless Chrome and looked at | `https://aakashbarbhaya.github.io/bloody-rich-text/` |

The suite grew from 756 to 959 tests (24 of them properties: the layout's and the widget's are new). Both whole-suite runs were taken after the last campaign had ended, with nothing else of this project running; no timing test had to be repeated.

Not run, by ADR-031: `desktop-x64`, `native-x64`, `bun`, `firefox`, `ios-sim`, `android`, `linux-arm64`, `linux-x64`; no Docker, simulator or emulator.

**The fuzz campaign** ran four times, five minutes a property: on `ffb7ebe` before the review (24 of 24), on the tree of the first remediation (23 of 24: one case of the composition property hit the fuzzer's 30-second limit for a single case while the machine also ran a seed sweep in three copies, seven proof targets, a review and another project's test runners, load 55; the tool's own rerun line passed that case alone in two minutes), on the tree of the second (stopped at 12 of 12 passed when the code changed again), and on the final sources, four at a time with little beside it. These are the cases each property's standing result has, from that last run:

| Property | Cases | Result |
| --- | ---: | --- |
| HTML random core fragments round trip and arbitrary tag soup stays in the subset | 6,882 | pass |
| a migration chain yields what its steps describe or changes nothing | 4,244 | pass |
| arbitrary bytes and mutated documents decode safely | 3,387 | pass |
| block layout obeys cluster places geometry and warm measurements | 22,698 | pass |
| bridge operations match the core after each step | 2,110 | pass |
| cluster and host reads agree with a forward walk and scalar counts | 6,767 | pass |
| constructed extension values round trip with fixed canonical bytes | 2,053 | pass |
| edit sequences match IDs, text, marks and canonical JSON after each step | 507 | pass |
| escape spellings preserve every key and string in a tree | 1,727 | pass |
| member order and whitespace preserve trees and locate forbidden values | 1,085 | pass |
| random commands match a scalar model for availability selection marks and undo | 353 | pass |
| random composition keeps bytes in step with outside edits and one command per commit | 53 | pass |
| random history replays each retained snapshot across branches grouping and limits | 162 | pass |
| random navigation agrees with model stops and preserves every document and anchor | 285 | pass |
| random saves never report a confirmed document that differs from what the host stored | 1,324 | pass |
| random sessions of edits, history, clipboard and HTML stay valid within every bound | 419 | pass |
| random transactions agree with sequential edits check inverse redo and all mapped positions | 434 | pass |
| registry random registrations and validation agree with a JSON oracle | 512 | pass |
| replacement agrees with decode on generated, mutated and arbitrary bytes | 1,958 | pass |
| schema errors are reported exactly and only for well-formed JSON | 10,220 | pass |
| small limits accept exactly the edits whose canonical bytes fit | 728 | pass |
| small load limits count input bytes and canonical encoding never grows | 1,759 | pass |
| unrecognized content survives edits and refusals byte for byte | 274 | pass |
| widget kept rows agree with fresh layouts and a plain state | 1,069 | pass |

**Review.** Five rolling reviews ran while the chunk was built (the stamp, the layout, the layout's fix-up, the widget, and the widget's fix-up twice), by Neon until 12:16 and by fresh Astra threads after the owner ended the Antigravity subscription; each item's entry above says what they found. The final review was four rounds on frozen copies, each with its own planted changes: the first three by a fresh Astra thread each, the fourth by the third round's reviewer in its own thread (the lead's ruling below).

- **Round 1** (the whole chunk, 19 minutes): `CHANGES REQUIRED`, scores 8 to 10. One High: the rule the lead had written for several rich text views in one window ("call `after_frame` for the focused one last") lets a view without the focus write an inactive input cursor first, which on macOS discards the text an input method is composing (read in the toolkit's Objective-C). Two Medium: a word cut at a line's end keeps the advances it was measured with as a whole (measured with the live shaper: half a point and a point); rebuilding the display list after a scroll walked the runs of a selected block that nobody sees (33 to 39 times the time for 64 times the runs). Six Low and a Suggestion in the example's test, the record and `compare/`. Remediation (a fresh Astra thread in a worktree, 14 minutes): the selection, the row lengths, the caret and the input cursor's numbers are taken once where the state changes (`e5ebb67`; the scale rows went to 1.3 times); the rule became "one owner per frame"; the cut was deferred by the lead to `P4-03a-cut` with the measurements; tests for the stamp's wrap (`d652f95`) and the comparison's encoding (`25f76d0`).
- **Round 2** (the delta, 20 minutes): `CHANGES REQUIRED`, scores 8 to 10; the scroll fix stood (30 of 31 planted changes noticed, the one survivor being the setter's argument, which no headless test can see). One High on the same rule by another road: a view that is kept while it is not drawn still says it has the focus, since the scene drops a retired node's focus without a blur, so the rule's choice by `is_focused()` picked a hidden view and a view drawn again painted a caret beside a focused field. Three Low, all sentences: the deferral promised exact places for a word that fits its line while a cut can fall inside such a word (the unbreakable stretch spans a change of style); ADR-135 still described the idle shortcut that an earlier fix had removed; the history overstated what the layout's property checks. Two Suggestions, both taken (the stamp's limit in its public comment; a timing sample of microseconds).
- **Round 3** (the delta, 14 minutes): `CHANGES REQUIRED`, scores 8 to 10; the wrong-writer fault was closed (the new `follow_focus`, and `placed_cursor` asking the scene). One Medium of the same family: the views now asked the scene after every step, but the frame that step had already encoded was drawn from the old copy, so for one frame a caret stood in the wrong view after two values changed places, or under no focus after a key change (shown with pictures of the submitted frames). Four Low: the rule said in four places what `follow_focus` answers and when it is called, not quite the same way; the history and the `Word` comment excluded a chip's label with a space; criterion V2 still forbade the one added method; three changed conditions had no test. Remediation (the same thread, 11 minutes, `4d98765`): the example's loop steps without encoding, asks, rebuilds once and encodes only a settled frame; the tests read the declaration that went to the window; no behaviour of `view/` changed.
- **The lead's ruling after three rounds on one rule** (PROTOCOL.md, Stage D): every finding was fixed and none argued down; each was written into its remediation brief as a class (a rule for applications names the owner of every fact it reads; a copy is refreshed by a question to the owner; a frame is encoded only when the copies agree); and the deciding round went to the reviewer who had found the last findings, in its own thread with its own harness, with its `APPROVED` and the scores still required. The rule for several views is held by tests of sequences and by reading the toolkit, not by proof, and has not been through a real window (P4-04); ADR-135 says so.
- **Round 4** (the deciding round, 19 minutes): **`APPROVED`**, conditional only on the whole suites and the last campaign coming back clean, which they did (the table above). Every dimension at 9, type safety, ownership and effects at 10. All five findings of round 3 closed; its own failing harness now passes and its pictures of the first submitted frame equal the corrected ones; it tried three kept views, a swap with a removal, a click and a key in one poll, a replacement during a resize and a blocked submission, and found no sequence that follows the six steps and submits a wrong caret or chooses a wrong cursor. 54 of 55 planted changes of rounds 2 to 4 were noticed; the survivor is the setter's last argument, which no headless test can see (R1-04, P4-04). **One Suggestion, R4-01, deferred to `P4-03c`**: an application whose draw callback changes the editor's key with the window's size can spend the one rebuild of a turn; the loop then withholds the frame and recovers on the next turn, as designed, and the reviewer's test of it (`.agent/c20-scratch/rev-r4/adaptive2/`) goes into the suite with the helper for several views, which needs a draw callback the example does not have.

**What it cost.** 08:18 to 15:27 on 2027-01-02 (seven hours and 9 minutes, of which 44 minutes with the laptop asleep under a closed lid), against the target of two to two and a half hours; by the timeline log (`.agent/c20-scratch/timeline.log`):

| Stage | Clock | Minutes | Target |
| --- | --- | ---: | --- |
| Design to the first launch: probes of the stamp, the layout's names and the toolkit; ADR-129 to ADR-132; criteria; two briefs | 08:18 to 08:37 | 19 | 20 |
| The three items built, two side by side (the stamp in a worktree beside the layout, then the widget), each staged with its rolling review | 08:37 to 09:47 | 70 | |
| Fix-ups of the rolling reviews: the stamp's tests, the layout twice, the widget in five rounds (three by Opus, two by Astra), each with a delta review | 09:47 to 12:53 | 186, 44 of them asleep | |
| The testing pass, beside the fix-ups | 10:41 to 12:06 | 85 | 25 to 30 |
| The two sweeps (878 and 838 planted variations), beside everything | 09:16 to 12:47 | | |
| The gate: four review rounds of 19, 20, 14 and 19 minutes and three remediations of 14, 8 and 11 | 12:57 to 14:59 | 122 | |
| Final checks, the record, the commits and the push | 14:59 to 15:27 | 28 | 25 |

**What worked.** Probing every public name in a scratch workspace with a second package before a brief went out; simulating the Pages build before the first commit that changed the workspace (it showed that the offline build needs a fetch step); offscreen pictures looked at before a review (the first one showed a selection hidden under a chip in a second); the lead's own planted changes within ten minutes of an item being staged, whose survivors went to the sweeps as cases to close; rolling reviews of every item and of every fix-up that changed code; continuing one remediator's thread through the gate's three remediations (14, 8 and 11 minutes); fresh Astra threads as reviewers after the Antigravity subscription ended during the last fix-up before the gate: the final review was the strictest of the chunk and found its faults by reading the toolkit's Objective-C, by measuring with the live shaper and by reading the frame that went to the window.

**What did not.** The briefs held five false sentences, and two builders stopped five times in their first forty minutes on them. The widget's rule for the application's loop was the lead's, in prose, and was wrong three times: it took five fix rounds before the gate and three of the gate's four review rounds, each time for one more sequence (the order of writes, a stale copy of the focus, the frame already encoded). The laptop slept 44 minutes under a closed lid and then ran on battery. The sweeps were sized after they started and were the last thing to finish before the freeze; 218 variations of the layout were not run and are listed for the next sweep. The second campaign ran beside a seed sweep, seven proofs, a review and another project's test runners and timed out one case, and the Node proof target hung twice in Node's own shutdown. The Pages workflow's new fetch step failed on its first push: the container installs no `git`, and the simulation on the Mac could not show that, since Blood falls back to `/usr/bin/git` there; one line repaired it, and the lead's note that the fetch "needs no `git`" had stood in `docs/learnings.md` all chunk. A reviewer model left its provider's list at 12:16, with two reviews waiting, forty minutes before the gate.

## EXT-00 and the twelfth architectural review

The owner kept headings, lists, links, quotes and code in the base. The [package design](../add-ons.md) places HTML, sanitization and rich paste from other editors together, and makes draft recovery and automatic saving optional. No code moved out of the core in V2. Two release targets and five sets of exported operations established the size differences. A separate converter transferred a styled fragment between two WebAssembly instances, but duplicating their runtime cost more than one selected build.

The review ran two items early, before input. Its fourteen observations changed the design of command hooks, selection geometry, focus transfers, window events, pasteboard ordering and optional packages. The split fitting rule guarantees progress and fit without assuming a longer sample always measures wider.

## P4-03a-cut — Measuring split words

The first version measured words before line breaking. When a style boundary left room for only part of the next word, the standalone glyphs could occupy a different width. V2 measures both sides, retries shorter prefixes if needed and builds geometry from the accepted measurements. A nonempty line can reject all prefixes. An empty one must consume at least one cluster.

The original correction is `e175075`. Review found that a warm lookup copied long keys. Passing the borrowed slice directly in `85ba66c` reduced 3,789 allocations on the repeated-cut fixture to fewer than 100. Live tests ask the Mac host for each fragment's offsets and check the font and caret positions. A follow-up in `ee5727b` checks the cumulative width across the style seam. The second font check caught a substituted regular face and a fixed-width fallback on Arabic.

## P4-03c — Editable input

The widget gained an editable leaf in `ccb105a`. Selection still belongs to the core. The widget holds affinity at a wrap, a horizontal target for vertical motion and the captured pointer. The scene owns focus. A held drag advances on timer ticks. Command-click tests the covered cluster and Command-Return asks the core for the selected link. Bindings can yield application actions without granting edit permissions.

The review showed that trying a composition on a clone before closing a typing group let a hook see two different states. The core now applies a successful isolated commit in one pass. The same correction, `4c07436`, projects the input range to whole clusters, keeps an incoming candidate caret, reveals after active cancellation and distinguishes a word from a run of punctuation. A second review required the public edit path and an undo assertion independent of the property model. The final targeted review of that correction found no further issue.

The testing pass found that moving sideways beyond the edge of a short viewport undid each scroll tick. The change in `9ba252b` keeps the selection current while leaving scrolling outside the edge to the timer and wheel. The same pass found that the scene could deliver ordinary input after a blur snapshot. The change in `7a2d337` discards stale input until focus returns, even for a toolkit field. Close requests, blur, focus, resizing and frame ticks still reach the host.

## P4-03d — Mac clipboard

The separate package in `77a71b6` writes one item containing the fragment, HTML and UTF-8 text. Cut validates deletion, publishes, then changes history. The private board tests in `4955e37` exercise the live adapter, including the generation changing mid-read. Tests in `ee5727b` cover absent and malformed representations separately. In the timed example a separate process verified the three types and the exact synthetic plain text, then supplied different HTML and plain values. Rich, HTML and plain paste all matched. The test restored the original clipboard. The Edit menu check and a plain-paste menu item move to P4-06.

## P4-04 on macOS — Dead keys and remaining verification

The [Mac example](../../proof/view/window.blood) became editable in `4c01a18`. It preserves the distinction between a committed candidate and ordinary input. Composition stays provisional until acceptance. A timer discards the demonstration session. Its in-memory snapshots cannot recover a process after restart.

A real window received the US dead-key sequence, undo and redo, and the replacement of a selected letter. The host verified the exact synthetic result each time. Tab visited a second editor and a toolkit field before returning to the first. Process-directed mouse events did not reach the window. Scene tests cover the pointer paths. The owner deferred live Chinese or Japanese input verification. The location of the candidate panel remains open.

The host correction in `46ae142` tracks the field owning a mark and the cursor writes that succeed. A blocked frame can already have activated a field. A second review found that a suspended poll can visit different sizes and end at the original rectangle. The loop now restores inactivity on return even then. A focused editor keeps its marked text. Headless tests cover two, three and eight resizes with and without a free frame slot. This does not establish what AppKit sees during the poll.

## V2 verification

The reviews used one small change at a time to check whether tests could distinguish the result. The counts below describe specific changes, not a percentage of all possible behavior.

| Subject | Cases | Result |
| --- | ---: | --- |
| Remaining V1 layout cases | 218 | 202 detected directly, six by added checks, ten changed unused values or initial vector capacities |
| Split words and the clipboard | 104 | 94 detected directly, eight by added checks, two equivalent |
| Input and related core reads | 290 | 288 detected and two equivalent. One original change did not compile and was replaced with a typed version |
| Mac window | 190 | 188 detected and two equivalent. One untyped missing snapshot was replaced with a typed missing value |

The four groups were run to completion. The private Mac payload check queued two stale commits and a fresh one across a focus change. Only the fresh text reached the editor. Skipping a read, duplicating it, draining only one kind, switching the event records and reading the preedit as a commit were all detected. This used an unattached Mac view in a scratch copy. The installed toolkit was unchanged.

**Selection and navigation (P2-03).** The Mac input tests cover crossing wraps, preserving a horizontal target, extending in both directions, moving by word and selecting atomic blocks. The Chrome playground checks a move down and back to byte eight of a wrapped paragraph, both line edges, selection across blocks, words, and both sides of a divider and an unknown block. Both hosts use the core selection. This closes the remaining visual-line check.

**Checks on macOS and WebAssembly.** Both debug and release ran 1,096 tests with no failures, skips or refusals. Two assertions in the Mac event tests were strengthened after this export. All nine tests in that file passed again in both modes. The compiler and linter passed on the final export. Each of the two changed properties passed 400,000 native release seeds in four disjoint ranges. The layout run used the layout at `46ae142`. The widget run included the moving-drag fix. Both properties and their production inputs match `9c3527a`.

The desktop, Node, Chrome, header, read inventory, native and native AddressSanitizer proofs passed. The merged playground changes touched the proof bridge, native caller and fixture. The first Node invocation stalled during shutdown. A clean retry passed. A private pasteboard exercised the real binding, with separate native address and undefined-behavior checks. After dependency fetch, the offline playground build passed 2,676 Node and 4,156 Chrome checks. The editor was inspected in light and dark themes and at 360 pixels. The Mac sample pictures remained identical through the host and gesture corrections.

The work followed ADR-031. It did not run desktop-x64, native-x64, Bun, Firefox, ios-sim, Android, linux-arm64 or linux-x64.

**Failure and suspension safety (P3-04).** In a live Mac run, a second example window took focus after one edit. The first recorded one blur and one recovery snapshot, then regained focus with the change still unsaved. A separate run cancelled the first close warning with Escape, accepted another edit and discarded only after two more close requests. Together with the existing core and web lifecycle checks this closes P3-04. The example still has no disk storage.

**Links (P2-07).** A scratch copy changed the first paragraph of the sample to a link on the loopback interface. The host and widget were unchanged. Right followed by Command-Return reached the exact path through the Mac default opener. The editor counted two keys, one activation and one open, with no edit. The listener needed manual termination after receipt because a second connection held it open. The web playground uses a checked destination with opener isolation. The core tests cover label-independent edits, unsafe schemes and trailing-edge typing.

**Five minutes per property.** On the sources of `9c3527a`, all 24 properties passed in four parallel jobs. The table counts runs in the fuzzer, separate from the native seed ranges.

| Property | Cases |
| --- | ---: |
| bridge operations match the core after each step | 2,118 |
| a migration chain yields what its steps describe or changes nothing | 3,877 |
| member order and whitespace preserve trees and locate forbidden values | 1,035 |
| escape spellings preserve every key and string in a tree | 1,748 |
| unrecognized content survives edits and refusals byte for byte | 314 |
| replacement agrees with decode on generated, mutated and arbitrary bytes | 2,368 |
| arbitrary bytes and mutated documents decode safely | 4,910 |
| schema errors are reported exactly and only for well-formed JSON | 13,839 |
| small load limits count input bytes and canonical encoding never grows | 2,118 |
| random composition keeps bytes in step with outside edits and one command per commit | 64 |
| random commands match a scalar model for availability selection marks and undo | 803 |
| random history replays each retained snapshot across branches grouping and limits | 191 |
| random navigation agrees with model stops and preserves every document and anchor | 317 |
| random transactions agree with sequential edits check inverse redo and all mapped positions | 476 |
| HTML random core fragments round trip and arbitrary tag soup stays in the subset | 7,056 |
| small limits accept exactly the edits whose canonical bytes fit | 749 |
| edit sequences match IDs, text, marks and canonical JSON after each step | 485 |
| constructed extension values round trip with fixed canonical bytes | 1,823 |
| registry random registrations and validation agree with a JSON oracle | 512 |
| random saves never report a confirmed document that differs from what the host stored | 1,332 |
| random sessions of edits, history, clipboard and HTML stay valid within every bound | 236 |
| cluster and host reads agree with a forward walk and scalar counts | 5,531 |
| block layout obeys cluster places geometry and warm measurements | 15,067 |
| widget kept rows agree with fresh layouts and a plain state | 409 |

### Final review of V2

The independent reviewer approved the frozen changes from `b7aff17` through `9c3527a` in one round. All thirteen dimensions scored 9/10. No findings or suggestions remained. Eight separate changes compiled and all eight failed tests. They covered stale text on suspension, release outside the view, vertical movement, plain paste, an unpresented close warning, width before a split, a dropped field commit and lost bold text.

The review confirmed P2-03, P2-07 and P3-04. A live replacement run checked the selection transitions and final bytes. Its undo probe expected the intermediate text from the other sequence, so exact restoration of the replaced bytes rests on isolated tests. The timed example keeps recovery in memory. P4-03 and P4-04 remain open across platforms.
