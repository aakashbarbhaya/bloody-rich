# Bloody Rich Text document format, version 1

This format stores the content, formatting and block identities needed to reopen and edit a document across devices. Version 1 is unreleased. Its vocabulary may grow until the first public release. Later changes will follow the compatibility rules to be defined before release.

## Envelope

A document is one UTF-8 JSON object. Only `attrs` is optional.

| Member | Value |
| --- | --- |
| `format` | The string `"bloodyrich"` (unchanged for version 1 documents) |
| `version` | The integer token `1` |
| `attrs` | Document attributes, when present |
| `blocks` | An array of blocks in document order. The empty document has zero blocks. |

The reader resolves `format` and `version` before interpreting `blocks` or any other member. This applies even when the envelope fields come last.

## Limits

These limits are part of the format and fixed across devices. Hosts cannot raise them. Every document the model can build fits the limits and can be saved and loaded again. Standalone values may be larger than a document. The edit that would attach one checks the resulting document size.

| Limit | Inclusive value | Error on load | Error on edit or construction |
| --- | --- | --- | --- |
| Input and canonical encoding | 16,777,216 UTF-8 bytes (16 MiB) each | `DocumentTooLarge` | `DocumentTooLarge` |
| JSON nesting, counting the root | 128 open arrays and objects | `JsonTooDeep` | Unreachable with this schema |
| Block levels, counting a top-level block as 1 | 32 | `BlockTooDeep` | No edit nests blocks |
| Kind or attribute name length | 1–64 bytes | `InvalidName` | `InvalidName` |
| Containers on a path in an extension value | 32 | `ValueTooDeep` | `ValueTooDeep` |
| Block ID length | 1–64 bytes | `InvalidId` | `InvalidBlockId` |
| Language length | 1–64 bytes | `InvalidLanguage` | `InvalidLanguage` |
| Language subtag length | 1–8 bytes | `InvalidLanguage` | `InvalidLanguage` |
| Extension name length | 3–64 bytes | `InvalidName` | `InvalidExtensionName` |
| Version token | 0–18446744073709551615, only 1 supported | `InvalidVersion` outside the range, `UnsupportedVersion` for other unsigned versions | Encoder always writes 1 |
| Extension integer | −9007199254740991 through 9007199254740991 | `InvalidNumber` | `InvalidNumber` |
| Occurrences of a block ID | One per document | `DuplicateId` | `DuplicateId` |
| Occurrences of an object key | One per object | `DuplicateKey` | `DuplicateKey` for maps, setters replace attributes |

String limits count decoded bytes. Document size counts the complete JSON, including escaping and punctuation. The reader checks the input length before parsing, even if removing whitespace would make the document fit. Edits check the exact resulting canonical size after validating the arguments. A refused edit changes nothing. Even removing a mark can increase the size by splitting a run.

## Names

Block kinds and attribute names use the same grammar. After unescaping, a name has 1 to 64 bytes from `a-z`, `0-9`, `_`, `-` and `.`. A dot cannot be first, last or adjacent to another dot. A name without a dot is core vocabulary. A name with a dot belongs to an extension. A reader keeps well-formed names it does not define. Object members are fixed by the format version.

## Blocks and IDs

Each block is an object with the following members. Only `id` and `kind` are required.

| Member | Value |
| --- | --- |
| `id` | A block ID string |
| `kind` | A name string |
| `label` | A nonempty string of Unicode scalars for readers that do not recognize the kind |
| `attrs` | A nonempty attributes object |
| `content` | A nonempty array of inline nodes in reading order |
| `children` | A nonempty array of blocks, each following all these rules |

The only recognized kind is `paragraph`. It allows neither `label` nor `children`. An empty paragraph omits `content`. Any other well-formed kind, including a future core kind, can carry all six members. Keep the block and its descendants as inert data. An edit inside one fails with `UnrecognizedBlock`. A caller can remove the whole top-level block.

A block's fallback label is its explicit label if present, otherwise its kind name. Plain text visits blocks depth first, parent before children, joining contributions with a single LF. A block with content contributes its own text. An empty paragraph contributes an empty line. An unrecognized block without content contributes its fallback label if it has no children and contributes no line of its own if it has children.

An ID contains 1 to 64 characters from `A-Z`, `a-z`, `0-9`, `_` and `-`. Compare decoded IDs byte for byte, including case. Each ID must be unique across the entire tree. IDs are opaque and imply no order.

The caller supplies an ID when inserting a paragraph. An ID stays with its block through text and mark edits, insertion or removal of other blocks, and save and load. Removing a block frees its ID and those of all its descendants for reuse.

Blocks occur by value. There are no references between blocks, so cycles cannot be written. Any future reference by ID must be checked for cycles.

## Attributes

The document and each block may carry one nonempty `attrs` object. Omit it when there are no attributes. Compare names after unescaping. They must be unique within the object.

Validate these names on the indicated owners, including blocks of every kind.

| Name | Where | Value |
| --- | --- | --- |
| `dir` | Block | The string `"ltr"` or `"rtl"`. If absent, direction follows the block's text. |
| `lang` | Document or block | A lowercase language tag. A block without one inherits the document's language. |

Check only the shape of a BCP 47 tag, without consulting the IANA registry. The string contains one or more subtags joined by single hyphens, at most 64 bytes in all. Each subtag has 1 to 8 characters. The first uses only `a-z`. Later subtags may also use `0-9`. Preserve an explicit block tag even when it matches the document's.

Every other well-formed name holds an [extension value](#extension-values). Keep it intact without interpretation, including `dir` on the document. An extension writes its own attributes under dotted names.

## Extension values

An extension value is one of the following.

- JSON `null`, `true` or `false`.
- An integer from -9007199254740991 to 9007199254740991 inclusive. Use a plain decimal integer token. Reject `-0`, fractions and exponents.
- A string of any Unicode scalars, including the empty string.
- An array of values in order.
- An object mapping arbitrary strings to values. Keys must be unique after unescaping. Attribute name rules do not apply to map keys.

Arrays and maps may be empty. Each path through a value may contain at most 32 arrays and maps combined. A scalar has depth 0, `[]` has depth 1 and `[[]]` has depth 2. Start counting at the extension value itself.

## Inline content

The only inline node is a text run. Each run is an object with a required nonempty string `text`. Preserve the exact sequence of Unicode scalars. The optional `marks` array applies to the entire run. The format stores no text offsets or ranges.

An unmarked run omits `marks`. Otherwise the array contains one or both of the strings `"bold"` and `"italic"`. Names must be unique and in ascending byte order, so `"bold"` comes first when both are present. Adjacent runs in one block must have different mark sets.

Stored spans are runs. The reader rejects empty runs, adjacent runs with equal marks and malformed mark lists. Edit spans are half-open UTF-8 byte ranges within a single block. Inverted ranges give `InvertedRange`, offsets past the end give `OffsetOutOfRange` and offsets inside a scalar give `NotScalarBoundary`.

## Canonical form

Input may vary in JSON whitespace, object member order and escape spelling of keys and strings. Compare names after decoding escapes. Reject repeated keys, unknown members, unsupported marks, empty optional members and any other violation of the schema. Never silently discard or repair data.

The encoder writes compact UTF-8 JSON with no extra whitespace. It writes members in the following order and omits absent optional members.

| Object | Member order |
| --- | --- |
| Document | `format`, `version`, `attrs`, `blocks` |
| Block | `id`, `kind`, `label`, `attrs`, `content`, `children` |
| Run | `text`, `marks` |
| Attributes | Ascending UTF-8 byte order of unescaped names, core and extension names together |
| Extension map | Ascending UTF-8 byte order of unescaped keys |

In strings, escape quotes and backslashes as `\"` and `\\`. Use `\b`, `\t`, `\n`, `\f` and `\r` for the corresponding control characters. Write other controls below U+0020 as `\u00xx` with lowercase hex digits. Write all other characters directly.

Equal documents produce identical bytes. Decoding any accepted input and encoding it produces the canonical form. Repeating that operation leaves those bytes unchanged.

Canonical output is never longer than accepted input. The schema requires the same members and tokens, integer spellings are unique and reordering keys changes no lengths. Whitespace disappears. For each scalar the encoder uses the shortest permitted representation. Raw UTF-8 takes at most four bytes, a Unicode escape takes six and an escaped surrogate pair takes twelve. Where escaping is mandatory, the encoder uses a two-byte escape whenever one exists. This applies equally to keys and string values.

## Excluded state

The document never stores focus, selection, scroll position, toolbar or feature configuration, composition state or undo history. The host owns document IDs, revisions, timestamps and authorship. None of them appear in the format.

## Error precedence

The reader returns one error with a zero-based byte offset. See the offset table on [`DecodeError`](../core/codec/decode.blood). Errors never include document text.

1. **Size.** More than 16,777,216 input bytes gives `DocumentTooLarge` at offset 16,777,216, the first excess byte. This check precedes even invalid UTF-8.
2. **Syntax.** Validate the whole input as one RFC 8259 value in UTF-8. Require paired surrogate escapes and at most 128 nested containers, counting the root. Report the first error in reading order. The opening bracket or brace of container 129 gives `JsonTooDeep`, even in an unknown member. A string or key whose only fault is an unpaired surrogate gives `LoneSurrogate`. Anything but whitespace after the root value gives `TrailingContent`, even invalid UTF-8. Every other fault gives `MalformedJson`, including a leading byte order mark. Only this stage reports these four errors. A number or literal that runs straight into another byte that is not whitespace, as in `1x` or a root `1]`, may be reported as `MalformedJson` at its first byte and not as trailing content. That boundary follows the JSON parser and is not part of the format, so treat both as invalid syntax.
3. **Envelope.** Check the root object, then `format`, then `version`, regardless of their order. Only members of the root object count. For each field, validate its first value, then report a duplicate at its second occurrence, never at a later one. A different format string gives `WrongFormat`. A non-number version gives `WrongType`. A number with a minus sign (including `-0`), fraction or exponent, or above 18446744073709551615, gives `InvalidVersion`. Every other unsigned integer except 1 gives `UnsupportedVersion` carrying that integer, including 0.
4. **Schema.** Report the first error in reading order. Check members as they come, without resolving `kind` first. An unknown member gives `UnknownMember` without checking its value. A malformed kind gives `InvalidName` at the opening quote. A block at level 33 gives `BlockTooDeep` at its opening brace. An unsupported mark gives `UnknownMark` and an empty `text` gives `EmptyRun`. Check an ID at its value. An invalid string gives `InvalidId` and a repeated ID gives `DuplicateId` at the second occurrence. Empty `attrs`, `content`, `marks`, `label` or `children` gives `EmptyOptional` at the opening brace, bracket or quote. Check each mark in turn: first its name, then whether it repeats an earlier mark (`DuplicateMark`), then whether it is out of order (`MarkOrder`). Compare adjacent runs only after validating the second run. Equal mark sets give `AdjacentEqualMarks`.

Within `attrs`, check each name first, then uniqueness, then its value. A malformed name gives `InvalidName` at the first byte of the member’s value. An invalid direction or language string gives `InvalidDirection` or `InvalidLanguage` at its opening quote.

In an extension value, an invalid number gives `InvalidNumber` at its first byte. Report `ValueTooDeep` at the opening bracket or brace of the 33rd container on a path. Check each map key for repetition before reading its value.

At every level, a wrong JSON type gives `WrongType`. A missing required member gives `MissingMember` at the closing brace. A repeated key gives `DuplicateKey` at the first byte of the second value, before checking that value.

At a block's closing brace check for missing required members first. Then check restrictions of the kind in canonical member order. For a paragraph report `UnexpectedMember` at the first byte of the `label` value if present, otherwise at the opening bracket of `children` if present. An earlier error inside the block, including a child's closing-brace error, wins even when the parent kind appears first.

The former errors `UnknownBlock` (at the kind's opening quote) and `UnknownAttribute` (at the start of its value) are retired. A valid new name alone is never a reason to refuse a document.

## Reserved vocabulary

A future mark with attributes will use an object such as `{"kind":"…","attrs":{…}}` in place of a name. An inline node with `text` is a text run. A future non-text inline node will carry `kind`, optional `attrs` and no `text`. In every block this reader refuses attributed marks, `kind` or `attrs` on inline nodes and marks other than `bold` and `italic`. It treats `ext` and the provisional block member `runs` as unknown members.

The value of every future attribute, core or extension, must be one of the [extension values](#extension-values), within the same limits. `dir` and `lang` already are. A later reader can then keep the value of a core attribute it does not recognize.

## Examples

An empty document (47 bytes). A leading space counts toward the input limit but disappears on save.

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

A document language and a right-to-left paragraph

```json
{"format":"bloodyrich","version":1,"attrs":{"lang":"ar"},"blocks":[{"id":"b1","kind":"paragraph","attrs":{"dir":"rtl"},"content":[{"text":"مرحبا"}]}]}
```

An extension with nested maps in canonical order

```json
{"format":"bloodyrich","version":1,"attrs":{"app.meta":{"flags":[true,null,{"a":"","z":-2}],"title":"é"}},"blocks":[]}
```

A poll with an editable neighboring paragraph. The poll and both children survive edits to that paragraph. The opaque document attribute `dir` has no effect on direction.

```json
{"format":"bloodyrich","version":1,"attrs":{"dir":1},"blocks":[{"id":"p","kind":"paragraph","attrs":{"align":"left"}},{"id":"q","kind":"app.poll","label":"Lunch?","attrs":{"app.votes":3,"closed":false},"children":[{"id":"a","kind":"paragraph","content":[{"text":"Soup"}]},{"id":"b","kind":"map"}]}]}
```

A refused block. The error points at the quote before `Lunch?`, even though `children` comes first and `kind` comes last.

```json
{"id":"q","children":[{"id":"a","kind":"paragraph"}],"label":"Lunch?","kind":"paragraph"}
```
