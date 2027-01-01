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

A fragment keeps a core link only when its destination passes [Href.from_str](editing.md#links). The stored spelling and every extra attribute stay unchanged. The document format already requires a string `href`, so a missing or non-string value fails during the document load.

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

## HTML

## The clipboard
