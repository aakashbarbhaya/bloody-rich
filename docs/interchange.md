# Interchanging rich text

## Fragments

A [fragment](../core/fragment/fragment.blood) holds a piece of a document. Read its top-level blocks with `blocks()`. An empty fragment has no blocks. A single empty paragraph still counts as a block.

An open end means the fragment covers only part of a text block there. For example, a selection spanning two paragraphs can start partway through the first and end partway through the second. Both ends are open. A whole divider has both ends closed. A divider or an unrecognized block can never carry an open end, even if it has content.

The fragment holds a [document](format.md) without document attributes or a document language. All the format's limits apply, including 16 MiB for the document, 32 block levels and unique block IDs. A copy keeps its original block IDs. An import uses `f1`, `f2` and so on. Equality includes IDs. Inserting the fragment assigns fresh IDs, including to descendants.

Unrecognized marks, nodes, blocks and attributes stay in the fragment as inert data. A host can call `registry.validate_fragment(fragment)` for the same registered rules and first violation as `registry.validate(document)`. Decoding uses no registry.

## Stored form

`encode_fragment` writes the five members in this order, with the document in its canonical form.

```json
{"format":"bloodyrichtext-fragment","version":1,"open_start":true,"open_end":false,"document":{"format":"bloodyrichtext","version":1,"blocks":[{"id":"f1","kind":"paragraph","content":[{"text":"end"}]}]}}
```

`decode_fragment(bytes)` returns a `Sanitized` value with a fragment and its loss report. It checks the following in order. The first format and version values decide which record this is, even when other members come first.

| Refusal | FragmentError |
| --- | --- |
| More than `MAX_FRAGMENT_BYTES` (16,778,240 bytes) | `TooLarge` |
| Invalid JSON, including invalid UTF-8, unpaired surrogates or trailing content | `Malformed` |
| Root other than an object, or missing or wrong format, including a draft or a bare document | `NotAFragment` |
| Missing version or a token other than an unsigned 64-bit integer, including `-0` | `Malformed` |
| A version number other than 1 | `UnsupportedVersion(n)` |
| Missing, extra or repeated member, a flag other than a boolean, or a document other than an object | `Malformed` |
| The embedded object fails `load`, including any migration | `Document(e)` |
| Document attributes or language, or an open end without a text block there | `Malformed` |

Members can arrive in any order. Escaped names count as the same name. Document offsets start at the embedded object's opening brace. [Migration offsets](format.md#versions) refer to the step that failed. Errors carry no user text.

## Links

A fragment keeps a core link only when its destination passes [Href.from_str](editing.md#links) in its checked spelling, without trimming. White space around a stored destination fails the check. `link_at` uses the same test, so it gives a destination for every text link a fragment keeps. The stored spelling and every extra attribute of a kept link stay unchanged. The document format already requires a string `href`, so a missing or non-string value fails during the document load.

When a destination fails the check, the link mark goes and the text and all other marks stay. Adjacent text runs with equal remaining marks join. One extent counts as one `UnsafeUrl`. An extent covers adjacent runs of one block with the same entire link mark, even across changes in emphasis. An inline node ends the extent and counts separately if it carries a rejected link. The check reaches all children of unrecognized blocks.

## Loss reports

A [LossReport](../core/fragment/report.blood) holds only counts. Use `is_empty()` to check for any loss, `total()` for the sum and `count(kind)` for one kind. Iterate `LOSSES` in declaration order. Each count stops at 4,294,967,295, including when two reports are combined with `merge`. The sum uses 64 bits.

| Loss | What changed | keeps_text |
| --- | --- | --- |
| `Script` | A script or other suppressed raw content was skipped. | No |
| `Embed` | An embedded object and its contents were skipped. | No |
| `Element` | An unsupported tag was removed from around its contents. | Yes |
| `Table` | Table cells became paragraphs. | Yes |
| `UnsafeUrl` | A link lost its destination and link formatting. | Yes |
| `UnknownMark` | An unrecognized mark was omitted. | Yes |
| `UnknownNode` | An unrecognized inline node became its fallback label. | Yes |
| `UnknownBlock` | An unrecognized block became its fallback label. | Yes |
| `DisabledMark` | The policy removed a plain or extension mark. | Yes |
| `DisabledLink` | The policy removed a link mark. | Yes |
| `DisabledBlock` | The policy changed a block to a paragraph or dropped a divider. | Yes |
| `DisabledExtension` | The policy dropped an extension's inline node or block whole. | No |
| `CodeTarget` | Insertion into code flattened formatting or structure. | Yes |

## Plain text

`Document.to_plain_text()`, `Fragment.to_plain_text()` and `Registry.plain_text(document)` visit each block before its children. One LF (U+000A) separates contributions. An empty text block contributes an empty line. A divider contributes `---`. A hard break contributes one LF. Other inline nodes contribute their fallback labels.

An unrecognized block contributes its own content if it has any. Otherwise it contributes its fallback label only when it has no children. A stored label wins, followed by the registered fallback when using the registry, then the kind name.

`Fragment.from_plain_text(text)` makes a paragraph per line with both outer ends open. CR LF together, CR alone, LF, U+2028 and U+2029 each end a line. A trailing terminator leaves an empty paragraph. Empty input gives an empty fragment with closed ends. Text within a line stays literal, including tabs and `---`. If the resulting document exceeds the format limit the call fails with `TooLarge`.

## The one command

`state.selection_fragment()` copies the committed selection in reading order. It widens both ends to [whole clusters](editing.md#grapheme-clusters). A text offset makes that end open, even at the edge of a block. Between two text blocks the boundary itself counts, so the fragment can contain two empty text ends. A caret, a missing selection or a gap that covers nothing gives `None`. The copy keeps the original IDs and reports any [unsafe links](#links) it removed. It works during composition and in a read-only session.

`Command.insert_fragment(fragment)` replaces the selection in one transaction. It clears pending marks, records one change of origin `Command` and stands alone in history. Undo restores the original bytes and selection. A [command hook](extensions.md#allow-or-veto-a-command) can veto it. Imported data needs no registry entries or required attributes.

### Applying the policy

The command starts by calling `fragment.conform(state.policy())`. The result holds a new fragment and a report. Applying the same policy to that result changes nothing and gives an empty report. Hiding a control and making a session read-only leave the fragment alone.

| Disabled feature | What happens | Loss |
| --- | --- | --- |
| Bold, italic, underline, strikethrough or inline code | Remove the mark. | One `DisabledMark` per mark and run |
| Link | Keep the text and all other marks. | One `DisabledLink` per extent |
| Extension mark | Remove the mark. | One `DisabledMark` per mark and run |
| Extension inline node | Drop the node. | One `DisabledExtension` |
| Heading, quote, bullet, numbered or task | Change to a paragraph. Discard only the attributes the old type owns. | One `DisabledBlock` |
| Code block | Change to a paragraph, turning each LF into a hard break. | One `DisabledBlock` |
| Divider | Drop the divider. | One `DisabledBlock` |
| Extension block | Drop the block with its subtree. | One `DisabledExtension` |

The mark rules also apply to inline nodes. Each node ends a link extent and counts separately. Equal neighbouring runs merge. An unrecognized block that stays keeps its entire contents. Only text blocks can have open ends, so dropping an outer divider or extension leaves that end closed.

`command.losses(state)` previews the policy report and adds one `CodeTarget` per remaining non-code block when inserting into code. If nothing would change, for example when a lone empty paragraph goes to a caret in code, it counts only what the policy removed. It works during composition and in a read-only session. It returns an empty report for other commands, a missing selection or a failed `conform`.

### Where the pieces go

First delete the range using the [usual replacement rules](editing.md#replacing-a-range). The following rules use the resulting caret and the text that survives on either side. In the examples, `|` marks the caret.

- **R1. At a gap**, place all blocks whole, ignoring the open flags. For example, insert two paragraphs between two dividers and both paragraphs stand between the dividers. Replacing a lone selected divider also gives a gap.
- **R2. In code**, combine the blocks with one LF between them. Code keeps its contents. Rich text loses the five plain marks and links on runs, and hard breaks become LF. Other marks and inline nodes stay. A divider gives `---` and an unrecognized block gives its [plain-text lines](#plain-text). For example, pasting a bold X and a divider into `a|b` gives two lines, `aX` and `---|b`.
- **R3a. In other text, one block open at both ends** contributes only its contents. For example, pasting the word cat from a heading into a quote containing `a|b` gives the quote `acat|b`. An LF from code becomes a hard break.
- **R3b. Otherwise**, an open start continues the text on the left. Place the remaining blocks whole. An open end takes the text on the right into the last pasted block, keeping that block's type and attributes. Convert text crossing into or out of code as for a join. For example, paste the two open ends of a paragraph X and a heading Y into a quote `a|b`. The result is a quote `aX` and a heading `Y|b`. At a closed edge with no surviving text there is no need to split off an empty half.
- **R3c. An empty non-code target and a closed start** give the pasted blocks the entire place of the target. For example, a closed heading pasted over a fully selected paragraph leaves just that heading.
- **R4. The caret follows the last inserted content**, before any text joined onto it. Count bytes after conversion. Pasting the code text `x\ny` inline at byte 1 of a paragraph leaves the caret at byte 6, since a hard break takes three bytes. After a final atomic block the caret is at `After`.

Each whole block, every nested child and the right side of a split get fresh [block IDs](editing.md#block-ids). Even a split joined away immediately consumes its ID. Preparation reserves nothing.

Cutting across two rich text blocks joins their surviving halves. Pasting the open ends back reverses that join because the first block kept its type and the last pasted block brings back the second type. This assumes the cut left the same insertion boundary and no conversion lost data. Cutting a hard break between a base letter and a combining accent joins them into one cluster, so pasting puts the break after the accent. In code, R2 preserves the fragment's plain text. It adds separators only between pasted blocks. Cutting a divider just before code and pasting it at the resulting code caret puts `---` directly against the first line. Cutting a divider before an empty paragraph leaves the caret in that paragraph, which R3c replaces on paste. Converting a marked LF to a bare hard break and back also loses its marks. Use undo for an exact restoration.

The [ordinary refusals](editing.md#refusals-and-coverage) apply, starting with `ReadOnly`, `Composing` and `NoSelection`. An empty document has no selection. A fragment names no feature. An empty fragment or a single empty text block open at both ends after applying the policy gives `NothingToChange` even over a selection. A transaction with no steps gives the same answer. Expanding code beyond the format limit during `conform` gives `FragmentError.TooLarge`, reported by the command as `Refused(Step(0, DocumentTooLarge))`. A later overflow names the step that exceeded the limit. Every refusal leaves the session unchanged.

## HTML

`import_html(bytes)` returns a fragment and a [loss report](#loss-reports). The [reader](../core/html/import.blood) builds only core blocks and marks. Its [tables](../core/html/allowlist.blood) decide what a tag or style can do. There are no embeds. [Href](editing.md#links) decides which links survive. The reader never copies arbitrary attributes or interprets scripts. Rendering belongs to Phase 4 views (ADR-112). A view can already read checked link destinations and fallback labels for unknown content.

Open an imported page by moving the fragment through `Fragment.into_document`. It returns the validated document in the envelope and drops the two open flags. This preserves the first paragraph’s direction and language even when that end is open. A paste into a blank editor instead continues the target paragraph and inherits its attributes. Opening a document skips policy conversion. Call `conform` first if needed (ADR-116).

### Limits and tokens

The reader first rejects more than `MAX_HTML_BYTES` (16,777,216) with `HtmlError.TooLarge`, then rejects invalid UTF-8 anywhere with `NotUtf8`. Opening a 257th element exceeds `MAX_HTML_DEPTH` (256) and gives `TooDeep`. Skipped content has a limit of its own of the same size, in which neighbours with the same name count once. While building blocks the reader counts canonical document bytes, including the new IDs. Exceeding the [format limit](format.md#limits) gives `TooLarge`. No refusal returns partial content or carries user text.

A leading byte order mark goes. CR LF and lone CR become LF. Every raw NUL becomes U+FFFD, including in a name or an attribute. A tag starts at `<` or `</` followed by an ASCII letter. Names end at ASCII white space, slash or `>`. Names of tags and attributes ignore ASCII case. A value can have single quotes, double quotes or no quotes. An unquoted value ends at white space or `>`, so the slash in `href=/x/>` belongs to the value. The first spelling of each attribute wins. Only `href`, `style`, `type`, `checked`, `dir` and `lang` matter, and inside skipped MathML and SVG `encoding` and the presence of `color`, `face` or `size`. There is no attribute count limit. A tag cut short by the end of the input goes.

Comments run from `<!--` to `-->`, `--!>` or the end of input. Both `<!-->` and `<!--->` are complete. Other declarations, processing instructions and malformed closing tags run from `<!`, `<?` or `</` through the next `>`. The one exception is `<![CDATA[` directly in an element of skipped SVG or MathML, which runs to `]]>`. None counts as a loss. Other less-than signs are literal.

Text and attribute values decode decimal `&#38;`, hexadecimal `&#x26;` or `&#X26;` and 253 case-sensitive named references. All require a semicolon. A missing semicolon, missing digits or unknown name leaves the spelling intact. Zero, surrogates and numbers above U+10FFFF become U+FFFD. Numbers 128 through 159 use the HTML Windows-1252 replacements. Other scalar values stand, including a referenced CR.

### Elements

| Elements | Reading and loss |
| --- | --- |
| `p div` | Block boundary. A paragraph unless an enclosing element gives the block a type. |
| `h1 h2 h3 h4 h5 h6` | Heading of the given level. |
| `blockquote` | Quote blocks. |
| `pre` | Code. Keep white space, drop one initial LF, turn breaks into LF and ignore marks and links. |
| `ul ol li` | Lists and items. The nearest list decides bullet or numbered. A checkbox can make a task. |
| `hr br` | Divider and hard break respectively. |
| `b strong`, `i em`, `u ins`, `s strike del`, `code kbd samp tt` | Bold, italic, underline, strikethrough and inline code respectively. |
| `a` | The innermost anchor with an `href` decides. A rejected destination suppresses the link inside and counts one `UnsafeUrl`. An anchor without `href` changes nothing. |
| `table caption colgroup thead tbody tfoot tr td th` | Boundaries around the caption, cells and other parts. One `Table` per table. |
| `html body section article main header footer nav aside` | Boundaries without loss. |
| `span font meta link base wbr col basefont bgsound keygen` | No boundary or loss. |
| `address center dd details dl dt fieldset figcaption figure form summary` | Boundaries. Keep content and count one `Element` each. |
| `script style` | Skip raw text. One `Script` each. |
| `head` | Skip the entire subtree. Count only the dropped elements in the row below, `template` excepted. A `body` start tag ends it too. |
| `iframe noembed noframes textarea title xmp plaintext` | Skip raw text. One `Embed` each. |
| `img embed frame input` | Drop and count one `Embed`, except a task checkbox. |
| `applet audio canvas datalist map math noscript object picture select svg template video` | Skip the subtree and count one `Embed`. |
| `frameset` | End the read. Count one `Embed` unless it stands in a dropped element. |
| `area param source track` | Drop without counting. |
| Other tags | Keep content without a boundary and count one `Element` per start. |

The void elements `area base basefont bgsound br col embed frame hr img input keygen link meta param source track wbr` never enter the stack. A slash before `>` closes only `svg` and `math` among other elements. Raw text ends at the matching closing name followed by white space, slash or `>`, through the end of that tag. In a script, `<!--` up to `-->` can hold a nested `<script>` whose end tag does not count. Missing ends and `plaintext` consume the rest of the input. Nothing closes `plaintext`, so `<template><plaintext></template><p>x</p>` gives no block, as in a browser.

### Skipped content

The reader never shows more than a browser would, whether scripting is on or off there. Text or a link that a browser keeps in raw text, in a `template` or inside a dropped element does not reach the fragment. To know where a dropped element ends, the [reader](../core/html/skip.blood) keeps a stack of what a browser would still have open inside it. One `Embed` counts for the whole subtree, whatever it holds.

- **An end tag closes only what it can reach.** In `<video><object></video>x</object></video>y` the first `</video>` is inside the object and means nothing, so only `y` remains. The same goes for an open block such as `div`. `</template>` always closes the template. The end tags of `p`, `li`, `dt` and `dd` may be missing, as in valid HTML.
- **SVG and MathML are read by their own rules.** A slash closes any element there, a raw text element too, so `<svg><script /></svg><p>x</p>` gives the paragraph. HTML rules apply again inside `title`, `desc` and `foreignObject` of SVG, inside `mi mn mo ms mtext` of MathML and inside an `annotation-xml` whose `encoding` is `text/html` or `application/xhtml+xml`. In `<svg><title><script></title></svg>x</script>` the script therefore holds the `x`, and nothing remains. A tag such as `p`, `b` or `div` ends the SVG, but the reader still waits for `</svg>`. It also waits for the end tag of a script or style inside the SVG.
- **The end tag of a `head` is optional before `<body>`.** Neither ends the skip inside an open `template`, and a dropped element opened in the head hides its content past both. No other start tag ends a head, because Word puts XML elements there. A head with neither `</head>` nor `<body>` hides everything that follows.
- **A `noscript` ends at the first `</noscript>` or nowhere.** With scripting on, a browser reads its content as text and stops at the first `</noscript`, even one in a comment or an attribute. With scripting off it reads tags. The reader goes on only when that first end tag closes the element in both readings. So `<noscript><p>x</p></noscript>y` gives `y`, and nothing remains of `<noscript><!--</noscript><script>--></noscript>x</script>`. Without an end tag the rest goes.
- **A `frameset` ends the read wherever it stands.** This can show less than a browser. After text a browser ignores the tag and goes on, so `a<frameset>x</frameset>b` shows `ab` there and `a` here.
- **When the read ends early, what came before stays only behind certain content.** The read ends early at a `frameset`, at `plaintext` and wherever the reader cannot tell what a browser has open. A `frameset` in the part it did not read would replace the whole body in a browser, unless content came first. A browser's idea of content differs from a block in our document (a NUL does not count). So everything read so far goes too, unless it holds text that a browser certainly counts: a character other than white space, U+FFFD and U+FEFF, and not part of an undecoded reference such as `&Tab;`. `<a href="/x">&#0;</a><frameset>` gives nothing, and neither does `<a href="/x">&#0;</a><svg></b><button></svg>`. A browser would keep the divider of `<hr><frameset>`. Reaching the end of the input is not ending early, even inside a tag or a comment, except in a `noscript`: with scripting on a browser has left it before.

The reader can show less than a browser, never more. Sometimes it cannot tell what a browser has open, for example after `</b>` in `<svg><title><p></b>`. It then drops the rest of the input. Nothing in the report tells this apart from a dropped element.

On malformed input this can happen anywhere. These shapes lose what follows them although the HTML is valid, or close to it. "Skipped" means inside a dropped element or a `template`. "HTML in SVG" means inside one of the elements above in which HTML rules apply again, in MathML too.

| What loses the rest | Example |
| --- | --- |
| A `head` with neither `</head>` nor `<body>` | `<head><title>t</title><p>x</p>` |
| A `frameset` or `plaintext` | `a<frameset></frameset>b` |
| A skipped table part without its end tag (`caption colgroup thead tbody tfoot tr td th`) | `<object><table><tr><td>a</table></object>` |
| A skipped `p`, `li`, `dt` or `dd` without its end tag, left for the end tag of an element around it to close, when the same dropped element has a `button`, `form`, `marquee`, `select` or table anywhere before that end tag. A `form` or a table after a `p` closes it in a browser, not here | `<object><p>a<form>b</form></object>` |
| A `p`, `li`, `dt` or `dd` without its end tag directly in a skipped `dialog`, unless the dropped element is an `object`, `applet` or `template` | `<video><dialog><p>a</dialog></video>` |
| Any other end tag left out in HTML in SVG, such as `</option>` or `</rt>` | `<svg><desc><ruby>a<rt>b</ruby></desc></svg>` |
| A table in HTML in SVG, when a table or a `template` is open around it | `<table><td><svg><foreignObject><table></table></foreignObject></svg></table>` |
| An element in HTML in SVG with the name of an SVG element around it | `<svg><a><foreignObject><a href="/">x</a></foreignObject></a></svg>` |
| A skipped `form` in a `template` in a `form` | `<object><form><template><form></form></template></form></object>` |
| A `noscript` whose first `</noscript>` is not its own, but in a comment, an attribute, raw text or an inner `template` | `<noscript><!-- </noscript> --></noscript>` |
| A script or style in SVG whose text has a `<` directly before a letter that swallows its end tag | `<svg><script>if (a<b) {}</script></svg>` |
| An `encoding` with a character reference the reader does not know | `<math><annotation-xml encoding="text&sol;html"></annotation-xml></math>` |

### Styles and blocks

Apply an element's meaning first, then its style. For example, `<b style="font-weight:normal">` turns bold off. Split declarations at semicolons and each property from its value at the first colon. Trim both sides, ignore ASCII case and a trailing `!important`. Ignore other properties and values without counting them.

| Property | Effect |
| --- | --- |
| `font-weight` | `bold bolder 600 700 800 900` turn bold on. `normal lighter 100 200 300 400 500` turn it off. |
| `font-style` | `italic oblique` turn italic on. `normal` turns it off. |
| `text-decoration`, `text-decoration-line` | Read words in order. `underline` and `line-through` add their marks. `none` clears both. |
| `white-space` | `pre pre-wrap break-spaces` preserve white space. `normal nowrap pre-line` collapse it. |

A style on a heading counts like any other. Chrome writes a `font-weight` into the markup it copies when the page's stylesheet sets one, so a heading copied from a page that styles its headings at 600 or more arrives as a heading with bold text. Nothing is lost and no count is made. Cleaning up browser and office markup on paste is a later item (P5-08).

Each open element carries the formatting of its parent with its own changes. A boundary start closes a `p` with only inline elements above it. An `li` start closes the previous `li` unless a list, heading, `pre`, `blockquote` or `table` intervenes. An end tag closes the nearest match and everything above it. Unmatched ends do nothing. Formatting elements stay closed once popped. At the end of input all elements close.

Content between boundaries becomes a block when it has text or a break. The innermost open `pre`, heading, `li` or `blockquote` gives its type. Otherwise it is a paragraph. Only the innermost boundary supplies `dir` and `lang`, including `hr` for its own divider. Lowercase the values and keep only `ltr`, `rtl` and valid language tags. IDs run from `f1` in order. Each end of the fragment is open exactly when its block is a paragraph.

A list item takes the number of open lists less one as its indent, clamped to 0–8. Outside a list it is a bullet. The first `input type="checkbox"` before any text, break or divider in the item makes the item a task. It can stand directly in the item or inside paragraphs, neutral containers and inline elements. Inside a heading, `pre`, `blockquote`, a `table` or a list directly in the item it counts as an `Embed` and makes nothing a task. The same goes for a checkbox whose item has no block, or whose first block is a divider, a heading, code, a quote or part of a nested item. The presence of `checked` marks it done. Multiple paragraphs become separate items with that state.

In normal flow, spaces, tabs, LF, form feed and CR collapse to one space with the marks at the start of the run, even across tags. Omit that space at block edges and beside breaks. A nonbreaking space survives. A break takes the surrounding marks. Drop one final `br` per block, including in code, so `<p><br></p>` gives an empty paragraph and `<p></p>` gives nothing. A literal final LF in code stays.

### Writing and reading back

`export_html(fragment)` and `Document.to_html()` return `Exported` with `html` and `report`. Both only read the source. A document passes through the same fragment link check first. The writer repeats that check on the stored `href`, without trimming, and writes the link only if it passes. Otherwise it writes the text without a link and adds no count. It puts blocks side by side without a surrounding element. Paragraphs use `p`, headings their level, code `pre`, dividers `hr`. Consecutive quotes share a `blockquote` with one `p` each. Each block carries its own direction and language, including the inner paragraph of a quote.

Lists use `ol` for numbered items and `ul` for bullets and tasks. A deeper list opens inside the parent's still-open `li`. A missing level has a list directly inside a list. Changing list kind closes the old list at that depth. A task starts with a disabled checkbox, checked when done.

A block outside code gets `style="white-space:pre-wrap"` if normal flow would change its text. Each run or break uses its marks in outer-to-inner order `a strong em u s code`. Empty blocks and blocks ending in a break get a filler `br`. Code doubles an initial LF and adds the filler after a final LF. Escape ampersands, angle brackets, nonbreaking spaces and CR, and double quotes in attributes. NUL becomes U+FFFD.

The round trip preserves blocks apart from IDs, with empty reports, for the editor's core vocabulary. It covers the block attributes above, heading level, indent and checked state, text without NUL, all six marks with only a checked, unchanged `href` on links, and breaks with marks but no label or attributes. The exported bytes and the canonical result with fresh IDs must both fit their import limits. Export writes the entire result even when escaping expands text by up to about six times. A larger export or a result that grows past the limit on renumbering gives `TooLarge` on import.

Other block attributes, extra link attributes and labels and attributes on breaks disappear without a count. An unknown mark costs one `UnknownMark` per occurrence. An unknown node becomes its escaped fallback label and counts one `UnknownNode`. An unknown top-level block becomes one paragraph per [plain-text](#plain-text) line, counting one `UnknownBlock` for the whole tree. Document metadata, original IDs and original open flags do not travel through HTML. Use the [stored form](#stored-form) for those fragment details.

### Character reference table

Save this as `entities.py` and run `python3 entities.py > core/html/entities.blood` from the workspace root.

```python
# Prints core/html/entities.blood: the 252 named character references of HTML 4.01
# (Python's html.entities.name2codepoint) plus "apos", sorted by the bytes of the name,
# and the HTML standard's replacements for the numeric references 0x80 to 0x9F (Windows-1252).
import html.entities as e
names = dict(e.name2codepoint)
names["apos"] = 39
rows = sorted(names.items(), key=lambda kv: kv[0].encode())
out = []
out.append("namespace bloodyrichtext")
out.append("")
out.append("// Generated: python3 entities.py (see docs/interchange.md). Do not edit by hand.")
out.append("// The 252 named character references of HTML 4.01 and `apos`, sorted by the bytes of the name.")
out.append("priv struct HtmlEntity { name: str, scalar: u32 }")
out.append("")
out.append(f"priv const HTML_ENTITIES: [HtmlEntity; {len(rows)}] = [")
for name, cp in rows:
    out.append(f'    HtmlEntity {{ name: "{name}", scalar: {cp} }},')
out.append("]")
out.append("")
c1 = []
for b in range(0x80, 0xA0):
    try:
        c1.append(ord(bytes([b]).decode("cp1252")))
    except UnicodeDecodeError:
        c1.append(b)
out.append("// What the HTML standard gives for the numeric references 128 to 159: Windows-1252, and the code itself where that has none.")
out.append(f"priv const HTML_C1: [u32; {len(c1)}] = [" + ", ".join(str(x) for x in c1) + "]")
print("\n".join(out))
```

## The clipboard

The host owns the system clipboard. An `Editor` uses its own registry for these calls. On `EditorState`, pass the registry as the last argument to `cut` and `paste`.

- `copy_selection()` reads the committed selection, even during composition or in a read-only session. It returns `None` for a caret, a missing selection or a range that covers nothing. Otherwise write the three strings of the returned `Clip` to the clipboard together. They are the [fragment envelope](#stored-form) in `fragment`, the [HTML](#html) in `html` and [plain text](#plain-text) in `text`. Its `report` counts unsafe links removed from all three. Its `html_report` counts unrecognized marks, nodes and blocks lost in HTML alone.
- `cut()` copies first, then runs `delete_selection` as one command. It returns `Cut.clip` with the copied content and `Cut.applied` with the inverse and mapping. A refusal returns no clip and leaves the source intact. This operation commits the deletion before returning. When an external write can fail, use the [macOS clipboard service](view.md#the-clipboard) or an equivalent host transaction that validates the deletion and publishes the clip before committing it.
- `paste(fragment, html, text)` takes each available flavour as optional bytes. Pass `None` for each missing flavour. For plain-text paste, supply only the text. The result holds `applied`, the chosen `flavour` and a `report` combining losses from reading that flavour with the [command's policy and code conversion losses](#applying-the-policy).

Cut and paste check for `ReadOnly`, `Composing` and `NoSelection` in that order before making or reading a clip. Paste tries the fragment envelope first, then HTML, then UTF-8 text. It skips invalid input, an empty fragment and a single empty text block open at both ends. For example, if the envelope is from a newer version and the HTML contains only `<meta><script>discard()</script>`, the editor pastes the text. Skipped flavours contribute no losses.

With nothing usable, paste returns `NothingToChange`, unless the size of a flavour was the reason. Then it returns `Refused(Step(0, DocumentTooLarge))`, so the host can tell the user that the content is too large. This covers input over the flavour's own limit and shorter input whose document would exceed the [format limit](format.md#limits). The other flavours do not matter as long as none is usable. For example, 20 MiB of text beside HTML holding only a comment gives the size refusal. An oversized envelope beside a short text pastes the text.

The first usable flavour goes to `insert_fragment` once. Any command refusal is final, including a veto, a policy that removes everything or a full document. Retrying a smaller text flavour could silently discard formatting when the requested edit did not fit. Undo restores the original bytes and selection after either edit.

## Across the bridge

[Proof ABI 7](bridge.md#clipboard-import-and-export) keeps one clip per session. Copy or cut, read the three flavours and both reports, then discard the clip. Offer a mask of available flavours to paste, with one bit each for the fragment (1), HTML (2) and text (4). The core chooses among them. HTML import opens a new document in the session. Export reads the whole committed document as HTML or text. Each report crosses as thirteen little-endian 32-bit counts (ADR-115).
