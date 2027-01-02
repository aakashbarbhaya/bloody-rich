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
