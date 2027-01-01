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

`command.losses(state)` previews the policy report and adds one `CodeTarget` per remaining non-code block when inserting into code. It works during composition and in a read-only session. It returns an empty report for other commands, a missing selection or a failed `conform`.

### Where the pieces go

First delete the range using the [usual replacement rules](editing.md#replacing-a-range). The following rules use the resulting caret and the text that survives on either side. In the examples, `|` marks the caret.

- **R1. At a gap**, place all blocks whole, ignoring the open flags. For example, insert two paragraphs between two dividers and both paragraphs stand between the dividers. Replacing a lone selected divider also gives a gap.
- **R2. In code**, combine the blocks with one LF between them. Code keeps its contents. Rich text loses the five plain marks and links on runs, and hard breaks become LF. Other marks and inline nodes stay. A divider gives `---` and an unrecognized block gives its [plain-text lines](#plain-text). For example, pasting a bold X and a divider into `a|b` gives two lines, `aX` and `---|b`.
- **R3a. In other text, one block open at both ends** contributes only its contents. For example, pasting the word cat from a heading into a quote containing `a|b` gives the quote `acat|b`. An LF from code becomes a hard break.
- **R3b. Otherwise**, an open start continues the text on the left. Place the remaining blocks whole. An open end takes the text on the right into the last pasted block, keeping that block's type and attributes. Convert text crossing into or out of code as for a join. For example, paste the two open ends of a paragraph X and a heading Y into a quote `a|b`. The result is a quote `aX` and a heading `Y|b`. At a closed edge with no surviving text there is no need to split off an empty half.
- **R3c. An empty non-code target and a closed start** give the pasted blocks the entire place of the target. For example, a closed heading pasted over a fully selected paragraph leaves just that heading.
- **R4. The caret follows the last inserted content**, before any text joined onto it. Count bytes after conversion. Pasting the code text `x\ny` inline at byte 1 of a paragraph leaves the caret at byte 6, since a hard break takes three bytes. After a final atomic block the caret is at `After`.

Each whole block, every nested child and the right side of a split get fresh [block IDs](editing.md#block-ids). Even a split joined away immediately consumes its ID. Preparation reserves nothing.

Cutting across two rich text blocks joins their surviving halves. Pasting the open ends back reverses that join because the first block kept its type and the last pasted block brings back the second type. This assumes the cut left the same insertion boundary and no conversion lost data. In code, R2 preserves the fragment's plain text. It adds separators only between pasted blocks. Cutting a divider just before code and pasting it at the resulting code caret puts `---` directly against the first line. Cutting a divider before an empty paragraph leaves the caret in that paragraph, which R3c replaces on paste. Converting a marked LF to a bare hard break and back also loses its marks. Use undo for an exact restoration.

The [ordinary refusals](editing.md#refusals-and-coverage) apply, starting with `ReadOnly`, `Composing` and `NoSelection`. An empty document has no selection. A fragment names no feature. An empty fragment or a single empty text block open at both ends after applying the policy gives `NothingToChange` even over a selection. A transaction with no steps gives the same answer. Expanding code beyond the format limit during `conform` gives `FragmentError.TooLarge`, reported by the command as `Refused(Step(0, DocumentTooLarge))`. A later overflow names the step that exceeded the limit. Every refusal leaves the session unchanged.

## HTML

## The clipboard
