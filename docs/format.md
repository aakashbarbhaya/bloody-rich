# Bloody Rich document format, version 1

This format stores the content, formatting and block identities needed to reopen and edit a document across devices. Version 1 is unreleased. Its vocabulary may grow until the first public release. Later changes will follow the compatibility rules to be defined before release.

## Envelope

A document is one UTF-8 JSON object. All three root members are required.

| Member | Value |
| --- | --- |
| `format` | The string `"bloodyrich"` |
| `version` | The integer token `1` |
| `blocks` | An array of blocks in document order. The empty document has zero blocks. |

The reader resolves `format` and `version` before interpreting `blocks` or any other member. This applies even when the envelope fields come last.

## Blocks and IDs

Each block is an object. It requires a string `id` and a string `kind`. The only supported kind is `"paragraph"`. Its optional `content` is a nonempty array of inline nodes in reading order. An empty paragraph omits `content`.

An ID contains 1 to 64 characters from `A-Z`, `a-z`, `0-9`, `_` and `-`. Compare decoded IDs byte for byte, including case. Each ID must be unique within its document. IDs are opaque and imply no order.

The caller supplies an ID when inserting a paragraph. An ID stays with its block through text and mark edits, insertion or removal of other blocks, and save and load. Removing a block frees its ID for reuse.

## Inline content

The only inline node is a text run. Each run is an object with a required nonempty string `text`. Preserve the exact sequence of Unicode scalars. The optional `marks` array applies to the entire run. The format stores no text offsets or ranges.

An unmarked run omits `marks`. Otherwise the array contains one or both of the strings `"bold"` and `"italic"`. Names must be unique and in ascending byte order, so `"bold"` comes first when both are present. Adjacent runs in one block must have different mark sets.

## Canonical form

Input may vary in JSON whitespace, object member order and escape spelling of keys and strings. Compare names after decoding escapes. Reject repeated keys, unknown members, unsupported kinds and marks, empty optional arrays and any other violation of the schema. Never silently discard or repair data.

The encoder writes compact UTF-8 JSON with no extra whitespace. It writes members in the following order and omits absent optional members.

| Object | Member order |
| --- | --- |
| Document | `format`, `version`, `blocks` |
| Block | `id`, `kind`, `content` |
| Run | `text`, `marks` |

In strings, escape quotes and backslashes as `\"` and `\\`. Use `\b`, `\t`, `\n`, `\f` and `\r` for the corresponding control characters. Write other controls below U+0020 as `\u00xx` with lowercase hex digits. Write all other characters directly.

Equal documents produce identical bytes. Decoding any accepted input and encoding it produces the canonical form. Repeating that operation leaves those bytes unchanged.

## Excluded state

The document never stores focus, selection, scroll position, toolbar or feature configuration, composition state or undo history. The host owns document IDs, revisions, timestamps and authorship. None of them appear in the format.

## Error precedence

The reader returns one error with a zero-based byte offset. See the offset table on [`DecodeError`](../core/codec/decode.blood). Errors never include document text.

1. **Syntax.** Validate the whole input as one RFC 8259 value in UTF-8. Require paired surrogate escapes and at most 128 nested containers, counting the root. Report the first error in reading order. A string or key whose only fault is an unpaired surrogate gives `LoneSurrogate`. Anything but whitespace after the root value gives `TrailingContent`, even invalid UTF-8. Every other fault gives `MalformedJson`, including a leading byte order mark. Only this stage reports these three errors. A number or literal that runs straight into another byte that is not whitespace, as in `1x` or a root `1]`, may be reported as `MalformedJson` at its first byte and not as trailing content. That boundary follows the JSON parser and is not part of the format, so treat the three kinds as one class.
2. **Envelope.** Check the root object, then `format`, then `version`, regardless of their order. Only members of the root object count. For each field, validate its first value, then report a duplicate at its second occurrence, never at a later one. A different format string gives `WrongFormat`. A non-number version gives `WrongType`. A number with a minus sign (including `-0`), fraction or exponent, or above 18446744073709551615, gives `InvalidVersion`. Every other unsigned integer except 1 gives `UnsupportedVersion` carrying that integer, including 0.
3. **Schema.** Report the first error in reading order. Check members as they come, without resolving `kind` first. An unknown member gives `UnknownMember` without checking its value. An unsupported kind gives `UnknownBlock`, an unsupported mark `UnknownMark` and an empty `text` `EmptyRun`. Check an ID at its value. An invalid string gives `InvalidId` and a repeated ID gives `DuplicateId` at the second occurrence. Empty `content` or `marks` gives `EmptyOptional`. Check each mark in turn: first its name, then whether it repeats an earlier mark (`DuplicateMark`), then whether it is out of order (`MarkOrder`). Compare adjacent runs only after validating the second run. Equal mark sets give `AdjacentEqualMarks`.

At every level, a wrong JSON type gives `WrongType`. A missing required member gives `MissingMember` at the closing brace. A repeated known key gives `DuplicateKey` before checking the repeated value.

## Reserved vocabulary

Future block kinds may allow child blocks in `children` and per-kind data in `attrs`. The document reserves `attrs` and `ext`. A future mark with attributes will use an object such as `{"kind":"…","attrs":{…}}` in place of a name. An inline node with a `text` member is a text run. A future non-text inline node will be an object with a `kind`, optional `attrs` and no `text`. `kind` and `attrs` are reserved on inline nodes. Core names contain no dot. Extension names contain a dot. This reader rejects all these reserved forms and extension names. It also rejects the provisional block member `runs`.

## Examples

An empty document

```json
{"format":"bloodyrich","version":1,"blocks":[]}
```

One empty paragraph

```json
{"format":"bloodyrich","version":1,"blocks":[{"id":"b1","kind":"paragraph"}]}
```

Marked and plain text followed by an empty paragraph

```json
{"format":"bloodyrich","version":1,"blocks":[{"id":"b1","kind":"paragraph","content":[{"text":"Deadline","marks":["bold"]},{"text":": Friday"}]},{"id":"b2","kind":"paragraph"}]}
```
