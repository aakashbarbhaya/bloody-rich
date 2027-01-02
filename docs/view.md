# Views

A view draws a document, shows a caret and a selection, and turns a person's input into the core's commands. The core has no layout, fonts, scrolling, focus, clipboard or accessibility tree ([architecture](architecture.md)); a view brings them. The Blood view edits a document on macOS. Its [layout](#the-layout) and [widget](#the-widget) live in `view/`. The [window example](../proof/view/main.blood) connects [input](#input) and the [Mac clipboard](#the-clipboard). The production web view comes after the TypeScript bridge. This page records what the feasibility test of a Blood view found on 2027-01-02 (VIEW-00), the shape Phase 4 builds from it (ADR-120 to ADR-128 in the [decision log](decisions.md)), and how the built parts work (ADR-129 to ADR-140). The plan of the phase is in the [tracker](../IMPLEMENTATION_PROGRESS.md).

## The feasibility test

**The question.** Can a Blood host on macOS draw one paragraph of a document with its marks, show a caret and a selection, and let a person type into it through the core's commands, with what Blood 0.0.26 ships?

**The answer is yes.** A probe of about 730 lines (with 56 more for the check of the toolkit's kernel and 163 of tests) did it: a new workspace member beside the core that depends on `bloodyrichtext` and on Blood's `ui` package, one paragraph with bold, italic, a link, code, underline, strike-through, Japanese and emoji, wrapped over several lines, with a caret, a selection over two lines, a click that places the caret, typing, Backspace, arrow keys between visual lines, `Mod+B`, undo and an input method's provisional text. It ran in six headless tests, in offscreen pictures drawn by the real renderer with the real fonts, in a real window for a second fed through its own inbox, and in a real window for four seconds receiving real key events posted to its process.

The probe is not in the repository. It was a throwaway with one block type and no scrolling, and it wrapped lines its own naive way. Its source, its pictures and its raw timings are kept outside Git for the next builder (`.agent/probes/view-00/`, `.agent/measure/view-00/`).

### What it answered

| Question | Answer | Evidence |
| --- | --- | --- |
| Does `blood pkg add ui` work, what does it add, and does the core stay pure? | Yes. `blood pkg add ui --allow-ffi --allow-callback blood_ui_live_relayout_cb` adds `ui` and nine packages under it at the toolchain's release, and writes `package.lock` at the workspace root. The core keeps `caps: []` and no dependencies. A view package that holds a layer over the window host declares `ffi` with no symbols. | `blood check` of the scratch workspace: `ok: check` |
| Can a view draw text run by run with its own styles? | Yes. `View.paint_text` and `View.paint_rect` draw on a group node at positions the view computes. Weight and the code face are built-in faces; italic is a font the window registers (the toolkit has no italic face of its own); underline, strike-through, a code background, the selection and the caret are rectangles. | Offscreen pictures `shot-typed.png`, `shot-select.png` |
| Can it measure text? | Yes, in the core's own unit. `ui.host_field_offsets` gives the x of every UTF-8 byte offset the view names in one line of text (Core Text's caret positions on macOS). The view asks at the grapheme cluster stops; the reverse (a point to an offset) is a search over those stops. No conversion to UTF-16 is needed for layout on a Blood host (the input cursor still counts UTF-16 units). With no window it answers nothing, and the view's fixed test layer supplies exact widths. | The click test; the caret in the pictures |
| Who wraps lines, and is it fast enough? | The view does. No widget of the toolkit wraps mixed styles. The toolkit does ship a pure layout kernel (`ui.tokens.layout_rich`: styled spans, inline atoms, word wrap) that none of its widgets use, and it is built for labels, not for editing: its measurer is a trait that cannot reach the window host, it splits an overlong word inside a grapheme cluster, it drops the spaces at a line's end, and it reorders only right-to-left paragraphs. The view does not use it (ADR-121). **Measuring is the cost, not wrapping**: the kernel wraps a 10,000-word paragraph in 1.7 ms with a fixed measurer, and Core Text takes about 45 ms to measure the same text. | `--bench-kernel`; `blood check` refusing `needs` on a trait method; the review's reading of the kernel |
| Does a key arrive as text? Is an input method's composition surfaced? | Text arrives as text after the keyboard layout (`InputKind.Text`); named keys and chords arrive as keys. An input method's provisional text arrives as `InputKind.Composing { text, caret }` and its commit as text; an empty provisional text ends it. The marked range is not given: only the text and a caret in it. **Dead keys work in a real window only when the view keeps an input cursor active** (`P4-04a`): the toolkit hands a key to the system's input method only while an input cursor is active, and sets one only for its own text fields (each frame it resets its own copy of the cursor, and writes the copy to the window only when it changed). Keys posted to a real window through the system's key path (a, Option+e, e, b): without the cursor the document got `aeb` and the accent was lost; with `Window.set_ime_cursor` called after every frame it got `aéb`, the accent arriving as provisional text `´`, then an empty provisional text, then the text `é`. So the application's loop must let the view set that cursor after each frame (ADR-128). **Not verified**: an input method for Chinese or Japanese with its candidate window. The toolkit ignores the replacement range that press-and-hold accents and autocorrection send. | The composition test (headless); the key test in a real window (`keys/run-plain.log`, `keys/run-ime.log`); `key_tries_ime` in the toolkit's `mac/shell_mac.m` |
| Is the toolkit's own multiline editor (`v.editor`) a base? | No. It edits a plain-text document of its own with its own selection, undo history and ownership. A rich text view over it would hold a second model, a second selection and a second undo. | Its source (`SharedDocument`) |
| Bidirectional text? | Inside one run, yes: drawing shapes and orders it, and the measured offsets follow (they go down through Arabic inside an English run). Across runs, the view must order the pieces of a line: the probe's naive left-to-right placement gave a Hebrew run a negative width, so the paint call dropped it, and backed the next run up over the first. A piece is measured and drawn alone, so the paragraph's direction must be resolved over the whole block first, and a line is then split into pieces of one direction each. The toolkit's functions for the Unicode bidirectional algorithm (UAX #9) are public and pure, and its own text field uses them. | `shot-rtl.png` |
| The system clipboard with more than one flavour? | **Not offered by the toolkit today.** `Window.clipboard_read` and `clipboard_write` carry plain text; `ui.desktop` adds file URLs and PNG. Its write clears the pasteboard, so the three flavours must be written together by platform code of the project's own, in a small member beside the view (ADR-124). | The toolkit's source |
| An accessibility tree for a custom-drawn widget? | Partly. A custom node joins the toolkit's accessibility tree with a label and a value, and a screen reader is told both. Its role is "group": the roles are a closed list, and the text-field role belongs to the toolkit's own field. **A caret and a selection that a screen reader can follow are not offered for a custom node today.** | The screen-reader test: `"Rich text, group, One paragraph …"` |
| The cost of one typed key in a 10,000-word document? | With the probe's naive layout (the edited paragraph measured and wrapped again on every key), in release mode, drawn offscreen: p95 2.1 ms in 500 paragraphs of 20 words, 3.3 ms in 25 paragraphs of 400 words, **51 ms when the 10,000 words are one paragraph**. The core's part is 3 to 119 µs at the median (6 to 140 µs at p95). The budget is 50 ms (P4-11). | `--bench`, table below |
| Does `ui.web.Surface` give the same view on the web? | No. It runs the application's logic in a WebAssembly module with no imports: text is measured with fixed fallback widths inside the module and drawn by JavaScript with the browser's `fillText`. A caret computed there would not sit where the browser draws the glyphs, and the browser's own input method, selection and accessibility would be bypassed. **Read in its source, not built.** The web view is a DOM view in TypeScript (ADR-123). | The toolkit's `ui.web` source |
| How is a UI member tested? | `blood test` runs a headless scene (`ui.Scene`, `ui.FakeShell`, `ui.OutlineText`) natively: clicks, keys, provisional text, and what a screen reader is told. The fuzzer's VM ran the probe's tape-driven property over random keys and clicks on the layout (196 cases in ten seconds of fuzzing; 2,000 seeds natively) and refused its other five tests with "host effects require native execution": the four that open a scene, and one that opens none. Three tests of layout alone, in the stubs of the first build item, all ran in the VM. | `blood test view/main_tests.blood`; `--engine vm`; `--fuzz 10s` |

### One typed key, measured

Release mode, on the development Mac (Apple Silicon), drawn offscreen by the real renderer at 600 by 1,000 points: 200 keys after 60 to warm up, each through the core's command, the layout of the edited paragraph and one frame. This is the probe's naive layout, which measures the whole paragraph again on every key. It is compared with the budget of P4-11 (p95 of 50 ms from input to update in a 10,000-word document) and with nothing else: no other Blood rich text view exists.

| Document of 10,000 words | Core, median | Layout, median | Frame, median | Key, median | Key, p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 500 paragraphs of 20 words | 3 µs | 0.21 ms | 0.78 ms | 1.00 ms | 2.15 ms |
| 25 paragraphs of 400 words | 6 µs | 1.85 ms | 0.97 ms | 2.83 ms | 3.33 ms |
| 1 paragraph of 10,000 words | 119 µs | 42.7 ms | 5.08 ms | 48.0 ms | 51.1 ms |

Laying out the whole document once, as opening it does, took 57 ms, 44 ms and 45 ms.

An ordinary document is far inside the budget. One enormous paragraph is at its edge, and all of that is measuring text again that did not change. The view therefore keeps what it measured for each run and measures only the runs an edit changed (ADR-121); P4-11 measures the result.

## What a Blood view builds, and what the toolkit gives

| The toolkit gives | The view builds |
| --- | --- |
| A window, an event loop, a renderer, fonts, a headless scene for tests | Layout: wrapping runs of mixed styles into lines, ordering runs of different direction, line heights by block type |
| Drawing text and rectangles at a position | The caret, the selection, underline and strike-through, a link's look, an unknown block's fallback box |
| The x of byte offsets in a line of text | Hit testing, movement between visual lines, a cache of measurements |
| Text after the keyboard layout; provisional text from an input method | Routing to the core's commands and composition; the shortcuts; the input cursor the application's loop sets after each frame, without which dead keys and input methods are off |
| Opening `http`, `https` and `mailto` addresses | An event for every activated link, so the application can handle the rest (ADR-127) |
| A plain-text clipboard | All three flavours written together, through a clipboard service with platform code in a member of its own |
| An accessibility node with a label, a value and a locale; announcements | A node per visible block, announcements of what changes; following the caret is not possible yet (ADR-125) |
| Scrolling containers, focus, themes | Scrolling a long document, drawing only what is visible |

## The shape of the Blood view

The view is a workspace member, `view/`, package `bloodyrichtext_view`, that depends on the core and on `ui`. The core never depends on it.

**Layout is pure and sits below the widget.** It turns one block and a width into lines of positioned pieces, through a measuring service that the window host implements for real fonts and a fixed layer implements for tests. It knows nothing of scenes, windows or input, so tape-driven properties can fuzz it. The caret's place, a hit test and the target of a move to the next visual line are reads of a layout. Six things are fixed in the layout before a widget is built on it, because each is expensive to change afterwards:

1. **Units.** Stops are the core's UTF-8 byte offsets in a block; line heights and baselines come from the font's metrics, so a heading, code and scaled text each get their own.
2. **Affinity.** A caret at a soft wrap is at the end of the upper line or the start of the lower; the caret read takes an affinity and the hit test returns one.
3. **Provisional text.** The layout takes the composition as an overlay and marks each stop as committed or provisional, so a point never maps into provisional text.
4. **Direction.** The block's direction is resolved over the whole block; pieces are stored in visual order, each of one direction, with a width that is never negative; a selection may be several rectangles on one line.
5. **What a cached layout depends on.** The block's content, the width, the text scale, the direction, the list ordinal and the composition; with a height for every block, so a point finds its block without laying out the document.
6. **Empty blocks and trailing breaks.** Each gives a line with one caret stop.

**The widget owns an `EditorState` and the layouts of its blocks.** It lays out when the document or the width changes, never while drawing: drawing reads the state and the layouts and cannot change them, and the toolkit draws again to probe its input handlers. The width reaches the state as a message from the application. Input becomes a message, a message becomes a call on the core, and the blocks that changed are laid out again. The input handler listens only for what it needs (not for every pointer move) and sits on a node of its own beside the painted text.

**How the view learns which blocks changed is one additive read of the core**: `Block.stamp()` (ADR-129). Within one `EditorState`, a top-level block with the same ID and the same stamp is the same block (within the first 2^64 advances of that state's counter, which then wraps: ADR-129), so the widget checks a kept layout in constant time whatever path changed the document. A transaction's own block IDs are not enough: undoing a change of block type returns an empty mapping.

**Nothing the view holds goes into the document.** Layouts, the scroll position, the focus, the affinity and an input method's provisional text are the view's or the session's. Rendering calls only reads of the core, which is how P1-04 is closed for a view.

### Two things that answer one question

Each pair below has one owner. The other side is derived from it and never stored as a second truth. The eleventh review gave a sequence that breaks each of the lead's six (selection, composition, width, clipboard, numbering, focus) and added the last five rows (the row on where a caret can stop is from ADR-121); a sixth it named, what a link may open, became ADR-127.

| Question | Owner | Derived, and what breaks it |
| --- | --- | --- |
| Where is the caret and what is selected? | The core's selection | What the view draws and what the input method is told. Breaks when the input cursor is given bytes where the host counts UTF-16 units, or is left active without focus |
| What is the provisional text? | The core's composition (ADR-067) | What the view draws in place; display offsets after it shift in the layout only. Breaks when the view cancels a composition and the host's input context keeps its own |
| How wide is this text? | The measuring service, once per word and font (ADR-130) | Wrapping, the caret, hit testing and drawing read the same measured stops and the same font value. A font registered after the first layout invalidates the old measurements. A split word needs a fresh measurement on each side of the cut |
| Where can a caret stop? | The core's cluster stops | The stops the view measures at; no other segmentation is consulted |
| What is on the clipboard? | The system clipboard | The core's three flavours, written together. Breaks when two calls each clear the pasteboard, or a cut deletes before the write succeeded |
| What number does a list item show? | The core's `ListCounter` | The view draws it. Breaks when only the edited block is laid out again: deleting item 1 renumbers item 3 |
| Has the editor the focus? | The toolkit's focus, in the scene | The view's flag is a copy: the focus events set it and `follow_focus` brings it in line after every step. The caret is drawn only with it, not whenever a selection exists. Breaks when a view is kept while it is not drawn: the scene drops a retired node's focus without a blur, so only a question to the scene clears the copy |
| Where is the document scrolled to? | One owner: the toolkit's scrolling container or the view | Never both |
| Where is this point? | One geometry of padding, scroll, gutters and indents | Drawing and hit testing both read it |
| Which line is a caret at a soft wrap on? | The view's affinity | The core keeps one logical offset; without affinity End jumps to the next line's start |
| What does a screen reader hear? | The pieces that are drawn | Inline nodes by their labels, never as U+FFFC |
| Which offset, which block? | The core's UTF-8 byte offset in a block, and the block's ID | An inline node is three bytes on both sides; a block is never named by its index |

## The layout

[layout_block](../view/layout.blood) sets one block at one width, in points from the top left of the block. Every x, and every y and baseline, a marker's included, is measured from that one corner, so a second line's baseline is its own y plus the distance down to it. It needs a [Shaper](../view/shaper.blood). The fixed layer gives half an em per cell and puts three quarters of the em above the baseline. The live layer asks the window host for the x of each stop in a word and takes the distance between neighbours. It reads the metrics the window measured for the faces and sizes in `Sheet.fonts(sheet)`. Missing answers use the fixed measures.

**Numbers at their limits.** The width, every number of a `Sheet` and every number a shaper answers are read in one way: not a number, infinite or negative is 0, and more than 1,000,000 points is 1,000,000. Products of two of them are read the same way, so a font is never larger than that either. A sum is not capped: a list item's inset adds up to eight indents and a gutter, and a line's height its ascent, descent and leading, each times the spacing. Every number a layout gives out is finite, and a piece, a word or an area is never narrower than 0.

**What goes on the line.** The [display sequence](../view/display.blood) has one atom per grapheme cluster, walking adjacent text runs together. A letter and its accent can cross a mark boundary and take the first run's style. An inline node occupies three document bytes. It either breaks the line or draws a chip with up to 64 clusters of its fallback label. A valid composition replaces a range of whole clusters for display only. Its text has its own byte offsets and takes the preceding font, then the following font if there is no preceding one, then the block's font.

**What gets measured.** The toolkit resolves direction once over that sequence. Chips count as other neutrals and breaks as white space, while the toolkit's table decides the class of actual text and gives unlisted scalars (including a literal U+FFFC) the class L, left to right (mixed direction in real text is for P4-05 to verify). Within a run and a level, a word ends at white space, beside a two-cell cluster or before the next cluster would take it past 256 bytes. A single cluster stays whole. [Measures](../view/measures.blood) keeps advances by text, font and the stops requested, so the same spelling can serve both a chip and an ordinary word. It clears the ordered map before an insertion would exceed its byte limit. A measurement larger than the whole limit is used and not kept, and the map stays as it was. A zero limit keeps nothing. A space has its own measurement. Tabs go to the next multiple of the block's tab width from the start edge, a whole step when they stand on one. A tab also stands on a stop that it misses by a few units in the last place of its x, since advances that add up to a stop can round to just below it. A step of 0, or one too small for an `f32` to add to that x, gives the tab no width.

**Where lines end.** The [wrapper](../view/wrap.blood) tries a whole stretch between possible breaks before cutting an overlong one at clusters. It always takes at least one. **A stretch is not a measured word**: a change of style or of direction ends a word and gives no place to break, so one stretch can be several words, and a cut can fall inside a word that would fit the line by itself. Spaces after a word hang past the edge and keep their stops. A hard break or a line feed in code ends the line, even at the end of the block, where it leaves an empty line. Trailing white space takes the block's level before the runs are put in visual order. White space that starts a line, as after a hard break, keeps the level it resolved to. The tallest font on a line supplies its height and baseline. The pieces and words on each line run left to right in storage. A word indexes the piece in that line's slice. Its text stays in logical order.

**Where a caret goes.** [Upstream](../view/places.blood) follows the preceding cluster and Downstream leads the next. These places can differ at a wrap or a change of direction. A break has no trailing place. Provisional text inserted at a caret puts the two places outside the insertion. An empty replacement gives both ends the same pair of places. Hits choose the nearer committed place, then the one farther left, then the earlier piece, then the smaller offset. The last rule decides between two stops around a cluster with no advance, such as U+200B, in either direction. A point whose x is not a number is read as x 0, on a block with only Before and After too. A line made entirely of provisional text with no committed place answers the end of the replaced range with Upstream.

**What surrounds the lines.** A paragraph uses the whole width. A heading adds space above it. A quote has a bar and a list item has a marker gutter beyond its indent, both on the start side. Code has padding all round. A divider has a centred rule, an unknown block a padded frame and as many whole words of its fallback label as fit. These last two have just Before and After. Every block includes the gap below it in its height.

**When to reuse it.** For the same block, registry and measuring service, `made_for` compares the supplied width, sheet, overlay and ordinal before cleaning dimensions or rejecting an overlay. Repeated NaNs compare alike here. It cannot see two other things a layout depends on: the registry's fallback labels and the shaper's fonts. When the labels change, drop the layouts. When the fonts change, drop the layouts and clear the measurements. Clearing the measurements alone leaves the old layouts in place.

| Read | Answer |
| --- | --- |
| `height()` | The block's full height including the gap |
| `content()` | The box for lines inside the insets |
| `is_rtl()` | Whether the block starts on the right |
| `is_atomic()` | Whether the only places are Before and After |
| `made_for(width, sheet, overlay, ordinal)` | Whether all four inputs still match |
| `line_count()` | The number of visual lines, at least one |
| `line(index)` | The line's top, height and baseline if it exists |
| `pieces(line)` | The visual stretches, each with x, width, direction, font and ink |
| `words(line)` | The words to draw, their x, width and local piece index |
| `word_text(word)` | The text to draw for that word |
| `marker()` | The list marker's kind, gutter and baseline, if present |
| `marker_text()` | The numbered item's ordinal with a full stop, or empty text |
| `adornment()` | Plain, a quote bar, a code panel, a divider rule or a fallback frame |
| `caret(at, affinity)` | The chosen place's x, y, height and line, if present |
| `provisional_caret(offset)` | The caret at a cluster stop in the composition |
| `hit(x, y)` | A document position and affinity at a point |
| `line_of(at, affinity)` | The line of that place |
| `hit_on_line(line, x)` | The hit at x on a particular line, even one of zero height |
| `line_ends(line)` | The smallest and largest committed offsets present, or the atomic pair |
| `selection_areas(from, to, mut out)` | Appends the selected rectangles in line and x order |
| `selection_areas_in(from, to, first, end, mut out)` | Appends those of them on the lines from `first` up to, not including, `end`, for a view that draws only what is visible |

**What a read costs.** `caret`, `provisional_caret` and `line_of` are one binary search over the stops. `hit` searches the lines and then walks the stops of one, `hit_on_line` only walks that line, and `line_ends` reads two stops. The selection reads walk the clusters of the lines they answer for, never the rest of the block.

**A cut changes the measurement.** A bold `x` followed by plain `AV` can form one unbreakable stretch. In the [test shaper](../view/review_tests.blood) the pair fits in 15 points. The first letter advances six points in the pair and nine alone. After the nine-point `x`, fitting the first letter with the pair's advance would overflow the line by three points. The wrapper now puts `x` on the first line and `AV` on the second.

At a cut inside a sample the wrapper keeps the width preceding the sample. It measures the proposed fragment alone, shortening by one cluster until it fits within the usual 0.01-point allowance or only one cluster remains on an empty line. A line with earlier material can drop the entire fragment. It then measures the remaining suffix alone for the next line. Both measurements use the same cache as whole words. The wrapper need not try a longer prefix than the original proposal, even when unusual shaping would make one fit.

With n clusters in a split sample, at most n(n+1)/2 + n extra measurements cover repeated cuts and one move to a fresh line. Each such sample has at most 256 bytes. An oversized single cluster is never split. The [offscreen test](../view/cut_tests.blood) compares every fragment and caret stop in Latin, Arabic and accented examples against the live Mac shaper.

**Not verified here.** Mirrored brackets standing alone in a right-to-left stretch and a no-break space at the end of a right-to-left word remain to be checked.

## The widget

[RichText](../view/rich.blood) owns the editor state, registry, sheet and measurements. Open it with those first three values. Read the state with `state()`. To change it, call `edit` with a closure that uses the state's methods and the registry. The widget returns the closure's answer after updating the rows and paints, even if a command was refused. To replace the state, use `show`, which returns the old state and drops every row. It keeps the scroll position as far as the new document reaches. An application that wants to start at the top scrolls there itself. Swapping a state inside the closure would compare stamps issued by different states.

**Which rows stay.** The first positive width starts layout. At zero width there are no rows. After an edit the [walk](../view/sync.blood) matches top-level block IDs from both ends without overlap. A matched row stays if its stamp agrees and `made_for` accepts the width, sheet, composition overlay and ordinal from the core's list counter. The overlay belongs to the row at the start of the replacement. A cross-block preview leaves later rows visible until commit. The walk updates rows in place when all IDs agree. `layouts_made()` counts calls to the layout since opening. Use `set_sheet` to change the measures and `refresh` to discard all layouts and measurements after changing fonts.

**Coordinates.** Each row starts where the last one ends, including its gap. A top and the scroll position are in points from the document's top, in `f64`. The view owns its scroll and clamps it between zero and the last position that fills the node. For a hit, add the scroll to the node's y, call `block_at`, subtract that row's `block_top` and pass x and the remaining y to the layout's `hit`. Padding belongs outside the node.

**What is drawn.** The [display list](../view/paint.blood) starts at the first visible row and line, found by binary search. It holds rectangles, words and numbered labels in node coordinates. A sliver of a line's leading can be visible while its text lies just outside the clip. The baseline comes from the block's top. Subtracting each font's ascent gives that word's top. `paint_text` lends the word or marker from its layout.

Whether something is visible is asked once, in `f64` and in document coordinates: its top and height against the scroll position and the height of the node. The words, boxes, underlines and selection of a line go by the line. An adornment, a marker, the caret and the selection of an atomic block go by their own areas, so a selected block shows its selection as long as its frame. Nothing is asked again after the numbers have become `f32`.

**A scroll costs what is visible.** Rebuilding the list after a scroll, and reading the input cursor after a frame, call nothing in the core whose cost grows with a block's length or its number of runs. What such calls answer is taken once, in the walk after every change, and kept: the ordered selection as rows and places, each row's length in bytes (a kept row keeps it), the caret's place, and the two UTF-16 numbers of the input cursor. The first build asked the core for the selection's range on every rebuild, which checks both ends by walking their blocks' runs: 64 times the styled runs in a selected paragraph made a scroll 33 to 39 times slower with the same paints, and now 1.3 times (the chunk's review found it). The widget's property compares every paint with a widget that keeps nothing, so a kept value that went stale would show.

Each row paints its adornment, then the boxes behind the chips and inline code of its visible lines, the selection, the words, the lines under and through them, and its marker. The toolkit draws all rectangles below all text, so a selection covers a chip's box and lies under an underline. The caret comes last of all. The selection's areas are the layout's own, from `selection_areas_in` for the visible lines. An underline, a strike and the provisional underline cover their whole piece except white space that ends the line. So a link with a bold word in it has one unbroken underline, and a link that wraps is not underlined past its last word.

The list promises extent. A fill or frame has positive width and height, and a frame also has a positive line width. Text has positive height, a font size above zero and a nonempty string. Its advance can be zero, since a glyph can overhang its stop. Whether ink shows depends on the glyphs, the palette and the clip. For example, a nonbreaking space on its own is a word in the list. All numbers are finite, and a corner or a frame's line is at most half the shorter side of its area and at most 65,504 points, the largest corner the toolkit takes. Text has no such limit. The font's measures are read as the layout reads them, so a word sits on its line whatever the shaper answers.

A `Palette` gives each tint a colour. Text and muted labels, links, the selection, the caret, panels, rules, chips and provisional underlines can change colour without another layout. A link is underlined text. Painting needs no address. Link activation asks the core separately. Unknown blocks show their framed fallback, unknown inline nodes their chip and unknown marks add no ink. A range uses the core's ordered ends. The focused caret follows the head and its affinity, or the supplied provisional caret when composing. Only the painted caret moves inside the horizontal bounds and narrows if the node is narrower than the caret. The input cursor uses the true rectangle and the two ends of the selection in UTF-16 units of the block the caret is in. That is the composition's block while provisional text gives the caret, even if the selection has moved elsewhere. An end in another block counts as the nearer edge of this one.

**The application loop.** Depend on `bloodyrichtext_view` with `allow_ffi: true`. Before layout call `live_fonts` and provide `Shaper.Live` with the host handle, returned slots and measured fonts. In the application's draw callback, `rt.draw` declares a clipped stack labelled “Rich text”, replays the list with the chosen palette and adds a single input leaf for wheel, focus and blur. Its last argument wraps a `RichMsg` in the application's message type.

The display-only loop below uses `RichMsg`. The editable [example](../proof/view/main.blood) uses its own message type and a counted window poll to keep native input and window lifecycle events. An application that changes the view outside the input callback calls `scene.invalidate()` itself.

The loop steps without encoding and encodes a frame itself once the views agree with the scene about the focus (below); an idle step gives nothing to encode. An idle step can still have a frame to submit, left by input routing or a previous attempt. Call `present` when `has_pending_submit()` is true and check again afterwards. While the frame is pending, leave the count alone and retry on the next turn. The return value is a time. The count `sh.core.presented` advances at encoding, and a cleared pending flag means the toolkit handed the frame to the host. Neither tells when it reached the display.

The toolkit can also submit frames inside `poll_inputs_with`, for example on a resize, a display scale change or an animation tick. The next step may be idle. Compare the count with the last one handled even then. If several frames passed during a poll, the scene holds only the last one. While macOS holds the poll during an edge drag, the toolkit can move the node but the view keeps its old layout until the poll returns.

For each newly submitted frame the loop sees, call `after_frame` and compare the returned rectangle with the view's size. Send `Resize` if they differ. Invalidate only if the size the view stores actually changed, since it caps dimensions at a million points. The example's fixed padding settles in two passes. If a second size change leaves another frame due, poll without waiting and continue on the next turn. The example waits up to 16 ms when idle. **The price of not waiting**: while the host takes no frame at all (every GPU lease held for a long time), each turn finds a submission pending and polls with a wait of 0, so the loop spins until the host takes it. That is right for a resize and for a blockage of a frame or two, which is all the example meets. An application whose host can stall for long should wait a few milliseconds after several turns without progress.

With the scene's focus, a caret and a writable session, `after_frame` sets the view's input cursor. Otherwise it passes on the toolkit's cursor for that frame, a focused field's or an inactive one. A read-only session still paints its caret. The toolkit only writes its own cursor when it changes or after cancelling a composition, so a view that lost focus would otherwise leave its cursor active.

**The scene owns the focus, a frame is encoded only when the views agree with it, and the window's input cursor has one owner per frame.** The view's `is_focused()` is a copy of the scene's focus, and the caret in the display list is painted from that copy. The `Focus` and `Blur` events keep it current while the view is drawn, but the scene drops the focus of a node that leaves the tree without sending a blur (the same when its key changes, its owner is replaced or a modal covers it), and a view that is kept while it is not drawn would go on saying it has the focus. The other direction exists too: a new `RichText` value put under a leaf that stayed focused gets no focus event, since the owner did not change. And a step can change the answer itself (two values exchanged under their keys, a focused view's key changed, a focus request resolved), after the draw callback has already replayed the old list. So the loop works in this order:

1. **step without encoding**: `scene.step_host_with_deferred`, which the toolkit offers for a second pass before `Window.encode`;
2. call `follow_focus(scene, id)` for **every** rich text view the application keeps, drawn in that step or not, **each with a node ID of its own** (an old value kept hidden and a new one asked with the same ID would both answer yes). It sets the copy to what the scene says (focused exactly when the scene's focused node is the view's input leaf) and answers true **when the view's focus changed**, also when nothing visible changed (a view of no size, a caret out of sight);
3. if any answered true, invalidate the scene, step once more without encoding and follow again. **Encode (`sh.encode`) only a frame that is not idle and after which every follow answered false.** One rebuild a turn: if a view still changed after it, nothing is encoded, the scene stays invalidated and the next turn goes on, so a frame can be late and is never drawn from a stale copy;
4. present as above, and for each newly submitted frame that is still observable call `after_frame` for **exactly one drawn** rich text view: the one whose `is_focused()` is true, otherwise any drawn one, which passes on the toolkit's cursor. Only drawn views compete. Size the others with `scene.rect_of(id)` and the same comparison;
5. on the first frame that draws no rich text view after one that did, pass the toolkit's cursor on once yourself: `sh.set_ime_cursor(scene.slab.shown.ime_cursor)`. The toolkit writes its own cursor only when it changes, so it would not take the window back from the view that left;
6. after every return from a poll, follow every view again and invalidate on true. **A frame the toolkit presents by itself inside a poll cannot be settled this way**: it steps and encodes in one go. The frames it presents that way (a live relayout during a resize, a repaint after a change of display scale, an animation tick) come before the poll hands any message to the application, so they cannot show a change the application made in the same poll: they replay what the last settled turn left. A step the toolkit runs while routing a later event of the same poll can encode a frame after a message was handled, but does not submit it; the follow after the poll invalidates if a copy changed, and the next turn rebuilds before anything is presented. What is left: a focus the scene clears inside such a frame of its own (a node covered by a modal) is seen only when the poll returns. `poll_inputs_with` has no way to defer its encoding.

What each step prevents: calling `after_frame` for a view without the focus while another rich text view has it writes an inactive cursor to the window, and on macOS that discards the text an input method is composing in the focused view; the focused view's later call cannot bring it back (read in the toolkit's `mac/shell_mac.m` by the chunk's first review; the first wording here, "the focused one last", was wrong). Choosing the writer by a copy that nobody refreshed does the same by another road: hide the focused view, focus a second one, and the hidden one is still chosen (the second review's sequence; it also showed a caret painted in a view drawn again while a toolkit field had the focus). Encoding before the views were asked shows, for one frame, a caret in the wrong view after two values change places, or a caret nobody owns after a key change (the third review's pictures). `after_frame` itself also asks the scene, so a stale copy can never put a rich cursor under another node's focus. The example records the cursor requested by the host. The toolkit does not expose AppKit's resulting native state. The following fragment illustrates a single display-only view. Use the editable loop for composition and window events.

```blood
// Keep encoded and id across turns. The example starts encoded at zero.
let rebuilt = false
for _ in 0..2u64 {
    // Step without encoding, ask the scene who has the focus, and encode only a settled frame.
    let kind = scene.step_host_with_deferred(app, mut sh, draw)
    if app.rt.follow_focus(scene, id) {
        scene.invalidate()
        if rebuilt { break }
        rebuilt = true
        kind = scene.step_host_with_deferred(app, mut sh, draw)
        if app.rt.follow_focus(scene, id) {
            scene.invalidate()
            break
        }
    }
    if !(kind is .Idle) { sh.encode(scene, kind) }
    if sh.has_pending_submit() {
        let _ = sh.present(mut scene, kind, false)
        if sh.has_pending_submit() { break }
    }
    if sh.core.presented == encoded { break }
    encoded = sh.core.presented
    let .Some(r) = app.rt.after_frame(mut sh, scene, id) else { break }
    let (w, h) = (app.rt.width(), app.rt.height())
    if r.w == w && r.h == h { break }
    app.rt.update(.Resize { width: r.w, height: r.h })
    if app.rt.width() == w && app.rt.height() == h { break }
    scene.invalidate()
}
let wait = if scene.wants_frame() || sh.has_pending_submit() { 0u64 } else { 16u64 }
let open = sh.poll_inputs_with(wait, mut into, mut scene, mut app, ui.OutlineText {}, draw) { mut s, move msg, move cmds =>
    s.rt.update(move msg)
    cmds
}
// A poll can step the scene by itself. Only its last frame is left to ask about.
if app.rt.follow_focus(scene, id) { scene.invalidate() }
if !open { break }
```

**When fonts or labels change.** The metrics and measurements also go stale when the window moves to a display of another scale, or when the application registers a face later. Call `live_fonts` again, then `refresh`. The registry's labels are read when a block is laid out, so open a new view to show a document with another registry.

**Focus.** On the display-only path a press on the view while it does not have the focus makes the toolkit focus the input node and deliver `Focused`, although the node listens for no pointer input. Once the view has the focus, a press sends no message. To give the view the focus from the application, focus its input leaf in the scene (`id.child("input")`), never the view's flag alone: the example mounts the leaf with one deferred step, sends `ui.Input.Focus` through `scene.input_with` with the shaper provided around the call, and lets `follow_focus` confirm it. A `Focused` message the scene did not cause is undone by the next `follow_focus`.

**Calls into the core.** The following table lists the main reads used for layout and display. The editable path also runs commands through `edit`, including selection, history and composition operations.

| Owner | Functions |
| --- | --- |
| `EditorState`, `Policy` | `EditorState.document`, `EditorState.selection`, `EditorState.selection_range`, `EditorState.composition`, `EditorState.policy`, `Policy.is_read_only` |
| `Document` | `blocks`, `block_index` |
| `Block` | `id`, `stamp`, `block_type`, `direction`, `heading_level`, `indent`, `is_checked`, `content`, `text_len`, `to_text`, `host_len`, `to_host_offset` |
| `Selection`, `Composition` | `Selection.is_collapsed`, `Composition.start`, `Composition.end`, `Composition.text` |
| `ListCounter`, `HeadingLevel`, `Indent` | `ListCounter.new`, `ListCounter.next`, `HeadingLevel.get`, `Indent.get` |
| `Inline`, `InlineNode`, `Run` | `Inline.view`, `InlineNode.is_break`, `Run.marks`, `Run.text` |
| `Marks`, `OpaqueMark`, `Name` | `Marks.contains`, `Marks.opaque`, `OpaqueMark.name`, `Name.as_str` |
| `Registry` | `block_fallback_label`, `inline_fallback_label` |

Build `blood build --release bloodyrichtext_view_proof.main -o /tmp/view-proof`. With no arguments it prints usage and exits with status 2. `--shot DIR` writes five offscreen pictures. `--bench FILE` measures opening, editing, drawing and resizing three documents and writes the timings to the file and standard error. `--window SECONDS` opens the editable sample. `--probe SECONDS` opens two editors and a toolkit field. Both are temporary sessions. Neither saves to disk.

**Verified in a Mac window.** Process-directed events for a, Option-E, E and b produced exactly `aéb`. Undo left `aé` and redo restored `aéb`. The host received three text events, one marked commit, one delivered preedit and two history keys. A second run selected the middle letter of `axb` with Left and Shift-Left, replaced it with the composed letter, then undid and redid the edit. The program verified `aéb` and a noncollapsed replacement. This checks dead keys on the US keyboard. In another run, three Tab presses took input from the first editor to the second, to a toolkit text field and back to the first. Four letters produced two changes in the first editor, one in the second and one byte in the field. The host reported three cursor releases. Process-directed mouse clicks did not arrive in this window, so the pointer evidence is from scene tests. The Chinese or Japanese candidate panel remains unverified. Neither input source was enabled, and the owner deferred the manual check.

## Input

Use `draw_input` for an editable view. It reuses the display list and delivers an owned `ui.InputEvent` to the application. Call `RichText.input` with the live shaper provided. Route `Pass` back to the application, handle `Action` and `Link` before the next event can change the selection, and surface refused commands, history and composition errors. A handled key can leave the document unchanged. The display-only `draw` and `RichMsg` path remains available for readers.

**Keys.** A binding pairs a key and modifiers with an intent. `set_bindings` replaces the list for one editor and rejects duplicates and reserved keys. Tab and Escape belong to the scene. Text comes from the platform's text events. Bindings can return a custom action to the application. A binding gives no permission to bypass the core's policy.

Left and Right move by cluster, Option moves by word and Command moves to a visual line edge. Home and End also use the visual line. Command with Up or Down goes to a document edge. Shift extends from the anchor. Up and Down keep a horizontal target across short lines and block boundaries. Ties follow the layout's hit rule. A caret drawn at the edge of a narrow box can be clamped, so clicking its ink need not recover its original offset.

**Selection and pointer.** A selection supplied by a host can end between two scalars of one grapheme. Keep those offsets in the core. For display and motion, advance a collapsed caret to the next cluster boundary and widen a range to the surrounding boundaries, preserving direction. A click uses the hit's affinity at a wrap. Shift-click extends the current selection. A double click selects a word and a triple click selects a block. While the pointer is captured outside a vertical edge, call `drag_tick` even when it stops moving. A tick scrolls at most 24 points or one viewport, whichever is smaller, then hits again. Moving or releasing beyond the top or bottom selects at the new position without undoing the scroll from the previous tick. A wheel updates a held drag without pulling the view back to the old caret.

Command-click requires the same checked link under both press and release without movement. The covered cluster determines the link, even when the nearest caret belongs to an adjacent run. `Document.link_starting_at` reads the run on the right at a seam and includes its interior. `Document.link_at` still prefers the link ending there. Command-Return asks for the selected link. The application can consume the event. The [example](../proof/view/actions.blood) validates the destination with the desktop toolkit before asking it to open the URL. In a live check a copy of the example used a link to a temporary loopback receiver in its first paragraph. Right and Command-Return produced one activation, one successful open and a request for the exact path.

**Composition.** The [window loop](../proof/view/events.blood) keeps the platform's composed flag while dispatching the corresponding text. A custom leaf receives both ordinary and accepted text as Text. A paired empty preedit before a marked commit must not cancel the replacement first. A standalone clear cancels it. A preedit changes the overlay and cursor without committing a change. During a cross-block replacement the preview begins on the first row and the other committed rows stay visible until acceptance. An atomic start temporarily displays the candidate in a paragraph. The marked caret is a byte offset inside the candidate. The UTF-16 replacement range comes from the mapped replacement in committed text, projected to whole clusters. A focused cancellation restores the committed caret to view. When ending one composition and beginning another externally, call `cancel_input` before starting the replacement. Identical text at identical positions carries no lifetime identifier.

The [frame helper](../proof/view/frames.blood) checks both editors against the scene, tracks the active owner and retires the previous native input context on transfer. Use a different node ID for each mount. Advance its generation when replacing the editor under a stable key. The Mac event carries no editor identity. The example drains ambiguous marked payloads after a transfer in the same batch. This can discard fresh marked input in that batch. In a later batch the host cannot prove which editor originated the event.

**Window focus and resize.** On window blur, suspend input even if the scene still has a focused field. Clear only the departing field's marked text. The toolkit can send its field cursor before a frame gets a GPU slot. It can also send several cursors inside one poll, ending at the original rectangle. While suspended, check for a completed cursor flush after presentation and after polling. A changed encode count during a suspended poll can mean a replay even if the rectangles agree. Reassert an inactive cursor when the cached field cursor is active. With an active editor, the encode count alone says nothing about a cursor write. The application can correct the final state when the poll returns. It cannot inspect every intervening native write.

**Saving.** Each editor has a separate [save controller](../proof/view/lifecycle.blood). Window blur takes a committed recovery snapshot in memory. Until focus returns the loop ignores stale typing, shortcuts and pointer input. It consumes each queued commit without applying it, so the next accepted commit starts with fresh text. The demonstration reports an interrupted save because it has no durable store. Close and quit check both editors after processing the batch. Repeat the same request after the warning has been submitted to discard, or cancel with Escape. A later change invalidates confirmation. Timer expiry explicitly discards edits. An application must store snapshots itself before claiming recovery across a restart.

**Verified in two live Mac runs.** The first window received one typed character, lost focus to a second window and regained focus. It reported one blur, one recovery snapshot and one unsaved change. In a separate run the window received a character and Command-W. Escape cancelled the warning. Another character and Command-W produced a new warning. Repeating Command-W then confirmed discard. The host counted three close requests and two changes.

## The clipboard

The Mac application depends on `bloodyrichtext_pasteboard` with `allow_ffi: true`. It provides `Mac` and `Clipboard.Live` at its root. Tests can supply `Clipboard.Fixed(offer)` or `Clipboard.Unavailable`. The view itself has no pasteboard dependency. The application calls `transfer` inside the widget's `edit` callback. It receives an outcome or a typed error, including the original command error on refusal.

| Representation | Pasteboard type | When used |
| --- | --- | --- |
| Editor fragment | `org.bloodyrichtext.fragment` | First choice for rich paste |
| HTML | `public.html` | Sanitized by the core when it falls back to HTML |
| Plain UTF-8 | `public.utf8-plain-text` | Final fallback and the only input for plain paste |

Copy publishes all three on one item and returns the unsafe-link report for all forms and the additional HTML loss report. Cut first checks that editing is allowed, obtains a copy of the committed selection and validates deletion. Only a successful publish permits the deletion to run through normal history. This can validate the command twice. A failed write leaves the document intact. If the operating system fails after clearing the board, its old contents can be lost.

Paste takes representations from the first item only. A changed pasteboard generation aborts the read. The adapter asks for each length before allocating a Blood buffer. For an oversized representation it passes a buffer one byte past the relevant cap so the core applies its usual size refusal and fallback. AppKit may already have materialized the full data. Missing types and zero-length data have distinct outcomes. For a nonempty offer the core decides the flavour and returns the loss report or the exact refusal.

**Verified in a Mac window.** A separate process posted eight letters and six shortcuts to the example. It read the exact synthetic plain text and all three types on the system pasteboard. The editor pasted its own fragment with bold intact. The helper then offered HTML and different plain text without an editor fragment. Paste chose HTML and Command-Shift-V chose the plain text. The helper restored the original pasteboard without logging it.

The toolkit maps Cut, Copy and Paste in its Edit menu to the corresponding key chords. Those selectors have been inspected in source. We did not click the menu in a live window. The toolkit has no plain-paste entry in that menu. P4-06 owns the missing menu action and live menu verification. Press-and-hold replacements and autocorrection remain limited by the Mac shell ignoring the proposed replacement range. The editor does not guess what to replace.

## The web view

The web view of P4-03 is a DOM view written in TypeScript over the real bridge: the browser lays out, measures, composes, selects and speaks, as it does for every editor on the web. The playground's hand-written view has already met most of its problems (`beforeinput`, composition, mapping the browser's selection, clipboard events, live regions) and is its starting point, not its code: the playground stays a page for engineers over the proof bridge until the real bridge and the web view replace its view.

## Not verified

A key pressed on the physical keyboard (the test posted key events to the window's process); an input method for Chinese or Japanese and the place of its candidate window (P4-04); a real screen reader; anything on the web under `ui.web`; Linux, Windows, iOS and Android (ADR-031). Read in the toolkit's source and not run: on Linux it has no screen-reader support and no input method under Wayland.
