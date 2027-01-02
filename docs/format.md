# Bloody Rich Text document format, version 1

This format stores the content, formatting and block identities needed to reopen and edit a document across devices. Version 1 is unreleased. Its vocabulary may grow until the first public release.

The format never depends on an [extension registry](extensions.md). A registry can check a loaded document and supply fallback labels for display. Its rules and labels never change which bytes the reader accepts or the canonical bytes the writer saves.

## Envelope

A document is one UTF-8 JSON object. Only `attrs` is optional.

| Member | Value |
| --- | --- |
| `format` | The string `"bloodyrichtext"` |
| `version` | The integer token `1` |
| `attrs` | Document attributes, when present |
| `blocks` | An array of blocks in document order. The empty document has zero blocks. |

The reader resolves `format` and `version` before interpreting `blocks` or any other member. This applies even when the envelope fields come last.

## Versions

`FORMAT_VERSION` is the version this reader writes. `OLDEST_READABLE_VERSION` is the earliest version it can open. Both are 1 today. There are no production migrations. A new name in version 1 stays in the document as inert data. A different version can change the structure itself.

`compatibility(bytes)` checks the byte limit, JSON syntax and envelope. It builds no document and makes no claim about the shape of the content. For example, a version 1 envelope with `"blocks":false` is `Current`. A full read still fails.

| Class | Meaning | Action |
| --- | --- | --- |
| `Current` | The version is `FORMAT_VERSION` | Read and validate the document directly. |
| `Migratable(n)` | The version is at least `OLDEST_READABLE_VERSION` and below `FORMAT_VERSION` | Use `load` to convert each version to its successor, then validate the current document. |
| `TooOld(n)` | The version is below `OLDEST_READABLE_VERSION` | Refuse the load. Keep the original for a reader that supports it. |
| `TooNew(n)` | The version exceeds `FORMAT_VERSION` | Refuse the load. Ask the user to update the application and never save over the original. |

`decode` accepts exactly `FORMAT_VERSION`. `load` accepts the whole readable range and reports the source version on success. Above the accepted range the reader reports `NewerVersion(n)`, below it `OlderVersion(n)`. Both point to the first byte of the number. These errors replace the retired `UnsupportedVersion`. They take precedence over a second `version` and every shape error, after syntax and `format` have passed. A repeated readable version fails before any migration starts.

A migration never changes its input bytes. Each step writes separate bytes, subject to the same size limit. Its result must be one well-formed JSON value with the next version’s envelope. The final result must pass the full reader. Keep the original bytes until a successful save. A failed replacement preserves the held document.

## Limits

These limits are part of the format and fixed across devices. Hosts cannot raise them. Every document the model can build fits the limits and can be saved and loaded again. Standalone values may be larger than a document. The edit that would attach one checks the resulting document size.

| Limit | Inclusive value | Error on load | Error on edit or construction |
| --- | --- | --- | --- |
| Input and canonical encoding | 16,777,216 UTF-8 bytes (16 MiB) each | `DocumentTooLarge` | `DocumentTooLarge` |
| JSON nesting, counting the root | 128 open arrays and objects | `JsonTooDeep` | Unreachable with this schema |
| Block levels, counting a top-level block as 1 | 32 | `BlockTooDeep` | No edit nests blocks |
| Kind, mark or attribute name length | 1–64 bytes | `InvalidName` | `InvalidName` |
| Containers on a path in an extension value | 32 | `ValueTooDeep` | `ValueTooDeep` |
| Block ID length | 1–64 bytes | `InvalidId` | `InvalidBlockId` |
| Language length | 1–64 bytes | `InvalidLanguage` | `InvalidLanguage` |
| Language subtag length | 1–8 bytes | `InvalidLanguage` | `InvalidLanguage` |
| Extension name length | 3–64 bytes | `InvalidName` | `InvalidExtensionName` |
| Version token | 0–18446744073709551615, only 1 readable today | `InvalidVersion` for other number spellings or overflow, `OlderVersion` below the readable range, `NewerVersion` above it | Encoder writes `FORMAT_VERSION` |
| Extension integer | −9007199254740991 through 9007199254740991 | `InvalidNumber` | `InvalidNumber` |
| Occurrences of a block ID | One per document | `DuplicateId` | `DuplicateId` |
| Occurrences of an object key | One per object | `DuplicateKey` | `DuplicateKey` for maps, setters replace attributes |

String limits count decoded bytes. Document size counts the complete JSON, including escaping and punctuation. The reader checks the input length before parsing, even if removing whitespace would make the document fit. Edits check the exact resulting canonical size after validating the arguments. A refused edit changes nothing. Even removing a mark can increase the size by splitting a run.

The deepest valid path uses 102 JSON containers. The envelope and `blocks` take two. At level 32 there are 32 block objects and 31 `children` arrays. Add the `content` array, one element, its `marks` array, a mark object, its `attrs` object and 32 containers in a value. Exceeding either schema depth by one still fits the parser and gives `BlockTooDeep` or `ValueTooDeep`.

## Names

Block kinds, inline kinds, marks and attribute names use the same grammar. After unescaping, a name has 1 to 64 bytes from `a-z`, `0-9`, `_`, `-` and `.`. A dot cannot be first, last or adjacent to another dot. A name without a dot is core vocabulary. A name with a dot belongs to an extension. A reader keeps well-formed names it does not define. Object members are fixed by the format version.

## Blocks and IDs

Each block is an object with the following members. Only `id` and `kind` are required.

| Member | Value |
| --- | --- |
| `id` | A block ID string |
| `kind` | A name string |
| `label` | A nonempty string of Unicode scalars for readers that do not recognize the kind |
| `attrs` | A nonempty attributes object |
| `content` | A nonempty array of inline elements in reading order |
| `children` | A nonempty array of blocks, each following all these rules |

Core blocks are flat. None allows `label` or `children`. Omit `content` for an empty text block. All eight accept `dir`, `lang` and other attributes.

| Kind | Content | Own attributes |
| --- | --- | --- |
| `paragraph` | Text runs and inline nodes | None |
| `heading` | As for a paragraph | Required integer `level` from 1 through 6 |
| `quote` | As for a paragraph. Use successive blocks for several quoted paragraphs. | None |
| `code` | Text runs without core marks and inline nodes other than `break` | None |
| `bullet` | As for a paragraph | Optional `indent` |
| `numbered` | As for a paragraph | Optional `indent` |
| `task` | As for a paragraph | Optional `indent` and `checked` |
| `divider` | Atomic leaf. Omit `content`. | None |

Consecutive list items form a list. Each item is a sibling, including an indented item. A list may start at any level and skip levels. Derive ordinals in document order with [`ListCounter`](editing.md#numbering-with-listcounter). No ordinal is stored.

A code block preserves spaces, tabs and blank lines. Only U+000A (LF) ends a line. Keep every other stored terminator as text. The six marks forbidden on its runs are `bold`, `code`, `italic`, `link`, `strikethrough` and `underline`. Keep all other marks and all data on non-break nodes, including the nodes' own marks.

Any other well-formed kind, including a future core kind, can carry all six members. Check the same shapes at every depth, even for a core block inside a `callout`. Keep the block and its descendants as inert data. An edit inside one fails with `UnrecognizedBlock`. A caller can remove the whole top-level block.

A block's fallback label is its explicit label if present, otherwise its kind name. Plain text visits blocks depth first, parent before children, joining contributions with a single LF. A block with content contributes its own text. An empty text block contributes one empty line. A divider contributes `---` in [plain text](interchange.md#plain-text). An unrecognized block without content contributes its fallback label if it has no children and contributes no line of its own if it has children.

An ID contains 1 to 64 characters from `A-Z`, `a-z`, `0-9`, `_` and `-`. Compare decoded IDs byte for byte, including case. Each ID must be unique across the entire tree. IDs are opaque and imply no order.

The caller supplies an ID when inserting a block by step. An ID stays with its block through text and mark edits, insertion or removal of other blocks, and save and load. Removing a block frees its ID and those of all its descendants for reuse.

Blocks occur by value. There are no references between blocks, so cycles cannot be written. Any future reference by ID must be checked for cycles.

## Attributes

The document, a block, an inline node or an attributed mark can carry one nonempty `attrs` object. Omit it when there are no attributes. Compare names after unescaping. They must be unique within the object.

Validate these names on the indicated owners, including blocks of every kind.

| Name | Where | Value |
| --- | --- | --- |
| `checked` | `task` | Only `true`. Omit for an open task. |
| `dir` | Block | The string `"ltr"` or `"rtl"`. If absent, direction follows the block's text. |
| `href` | `link` mark | A required string. Preserve even an empty string or a destination the editor would refuse to open. |
| `indent` | `bullet`, `numbered` or `task` | Integer 1 to 8. Omit for the top level. |
| `lang` | Document or block | A lowercase language tag. A block without one inherits the document's language. |
| `level` | `heading` | Required integer 1 to 6. On any other owner it is an extension value. |

Check only the shape of a BCP 47 tag, without consulting the IANA registry. The string contains one or more subtags joined by single hyphens, at most 64 bytes in all. Each subtag has 1 to 8 characters. The first uses only `a-z`. Later subtags may also use `0-9`. Preserve an explicit block tag even when it matches the document's.

Every other well-formed name holds an [extension value](#extension-values). Keep it intact without interpretation, including `indent` on a paragraph, `checked` on a bullet, `dir` on the document and both `dir` and `lang` on nodes and marks. An extension writes its own attributes under dotted names.

## Extension values

An extension value is one of the following.

- JSON `null`, `true` or `false`.
- An integer from -9007199254740991 to 9007199254740991 inclusive. Use a plain decimal integer token. Reject `-0`, fractions and exponents.
- A string of any Unicode scalars, including the empty string.
- An array of values in order.
- An object mapping arbitrary strings to values. Keys must be unique after unescaping. Attribute name rules do not apply to map keys.

Arrays and maps may be empty. Each path through a value may contain at most 32 arrays and maps combined. A scalar has depth 0, `[]` has depth 1 and `[[]]` has depth 2. Start counting at the extension value itself.

## Inline content

Each element of `content` is one object. There are two forms wherever content is allowed.

| Form | Required member | Optional members |
| --- | --- | --- |
| Text run | `text`, a nonempty string of Unicode scalars | `marks` |
| Inline node | `kind`, a name string | `label`, a nonempty string of Unicode scalars, `attrs` and `marks` |

Preserve text exactly, including a literal U+FFFC. In a paragraph, heading, quote or list item a raw U+000A, U+000D, U+2028 or U+2029 is white space. Render it as a space. It never ends a logical line.

Outside code, for a hard line break write the bare inline node `{"kind":"break"}` without a label, attributes or marks. A reader recognizes the kind alone and preserves any label, attributes and marks already stored on it. Plain text writes one LF (`\n`) for each break in any block, regardless of its label.

Keep all other inline kinds as inert data. A node's fallback label is its explicit label if present, otherwise its kind name. In plain text substitute this label for each node other than a break, including in a block whose only content is nodes.

Omit `marks` when there are none. Otherwise it is a nonempty array applying to the whole element. A mark without attributes is a name string. A mark with attributes is an object with exactly two required members, `kind` (its name string) and `attrs` (a nonempty attributes object). The five plain core marks `bold`, `code`, `italic`, `strikethrough` and `underline` are always plain strings. They combine freely. The object form of any of the five gives `UnexpectedMember` at the first byte of the `attrs` value.

The sixth core mark, `link`, always takes the object form, for example `{"kind":"link","attrs":{"href":"/guide"}}`. Its label is the text it covers. Keep every other attribute as an extension value. The reader checks that `href` is a string and preserves it verbatim. Scheme and character checks belong to [link commands and reads](editing.md#links). Keep all other well-formed mark names in either form, including their attributes, without interpretation.

Compare the decoded names in ascending byte order across both forms. Each name may appear once per array. For example, `["bold","code","italic",{"kind":"link","attrs":{"href":"/"}},"strikethrough","underline"]` is in canonical order. Adjacent text runs must have different marks. Compare the full sets, including attribute names and values. Inline nodes never merge and separate the runs on their two sides.

### Offsets and edits

The format stores no offsets. Edit spans are half-open UTF-8 byte ranges within one block. `Block.to_text` writes one U+FFFC (three bytes) per node. Inverted ranges give `InvertedRange`, offsets past the end give `OffsetOutOfRange` and offsets inside a scalar, including either interior byte of a node, give `NotScalarBoundary`.

For a model edit or `Step.insert_text`, insert inside a run or join the run ending at the boundary, otherwise the run starting there. Take the whole mark set of the joined run. With no adjacent run, insert a new unmarked run. Deletion removes any covered node whole. [Typing commands](editing.md#what-typed-text-takes) also account for mark edges and pending marks. Adding or removing any of the six core marks affects only the text in range, leaving every node and its marks intact. A split retains all other marks on both parts. Join neighboring text runs whenever their mark sets become equal.

## Canonical form

Input may vary in JSON whitespace, object member order and escape spelling of keys and strings. Compare names after decoding escapes. Reject repeated keys, unknown members, empty optional members and any other violation of the schema. Never silently discard or repair data.

The encoder writes compact UTF-8 JSON with no extra whitespace. It writes members in the following order and omits absent optional members.

| Object | Member order |
| --- | --- |
| Document | `format`, `version`, `attrs`, `blocks` |
| Block | `id`, `kind`, `label`, `attrs`, `content`, `children` |
| Text run | `text`, `marks` |
| Inline node | `kind`, `label`, `attrs`, `marks` |
| Attributed mark | `kind`, `attrs` |
| Marks array | Ascending byte order of decoded names, plain strings and attributed marks together |
| Attributes | Ascending UTF-8 byte order of unescaped names, core and extension names together |
| Extension map | Ascending UTF-8 byte order of unescaped keys |

In strings, escape quotes and backslashes as `\"` and `\\`. Use `\b`, `\t`, `\n`, `\f` and `\r` for the corresponding control characters. Write other controls below U+0020 as `\u00xx` with lowercase hex digits. Write all other characters directly.

Equal documents produce identical bytes. Decoding any accepted input and encoding it produces the canonical form. Repeating that operation leaves those bytes unchanged.

Canonical output is never longer than accepted input. The schema requires the same members and tokens, integer spellings are unique and reordering keys changes no lengths. Whitespace disappears. For each scalar the encoder uses the shortest permitted representation. Raw UTF-8 takes at most four bytes, a Unicode escape takes six and an escaped surrogate pair takes twelve. Where escaping is mandatory, the encoder uses a two-byte escape whenever one exists. This applies equally to keys and string values.

## Excluded state

The document never stores focus, selection, scroll position, toolbar or feature configuration, composition state or undo history. The writer omits [block stamps](editing.md#which-blocks-changed), which belong to the editing session. The host owns document IDs, revisions, timestamps and authorship. None of them appear in the format.

## Error precedence

The reader returns one error with a zero-based byte offset. See the offset table on [`DecodeError`](../core/codec/decode.blood). Errors never include document text.

1. **Size.** More than 16,777,216 input bytes gives `DocumentTooLarge` at offset 16,777,216, the first excess byte. This check precedes even invalid UTF-8.
2. **Syntax.** Validate the whole input as one RFC 8259 value in UTF-8. Require paired surrogate escapes and at most 128 nested containers, counting the root. Report the first error in reading order. The opening bracket or brace of container 129 gives `JsonTooDeep`, even in an unknown member. A string or key whose only fault is an unpaired surrogate gives `LoneSurrogate`. Anything but whitespace after the root value gives `TrailingContent`, even invalid UTF-8. Every other fault gives `MalformedJson`, including a leading byte order mark. Only this stage reports these four errors. A number or literal that runs straight into another byte that is not whitespace, as in `1x` or a root `1]`, may be reported as `MalformedJson` at its first byte and not as trailing content. That boundary follows the JSON parser and is not part of the format, so treat both as invalid syntax.
3. **Envelope.** Check the root object, then `format`, then `version`, regardless of their order. Only members of the root object count. For each field, validate its first value, then report a duplicate at its second occurrence, never at a later one. A different format string gives `WrongFormat`. A non-number version gives `WrongType`. A number with a minus sign (including `-0`), fraction or exponent, or above 18446744073709551615, gives `InvalidVersion`. Compare the first unsigned value to the accepted range. Report `NewerVersion(n)` above it or `OlderVersion(n)` below it, including `OlderVersion(0)` today. Only for a readable value does a repeated `version` give `DuplicateKey` at the second value.
4. **Schema.** Report the first error in reading order. Check members as they come, without resolving `kind` first. An unknown member gives `UnknownMember` at the start of its value without checking that value. A malformed kind gives `InvalidName` at the opening quote. A block at level 33 gives `BlockTooDeep` at its opening brace. Empty `text` gives `EmptyRun` at its opening quote. Check an ID at its value. An invalid string gives `InvalidId` and a repeated ID gives `DuplicateId` at the second occurrence. Empty `attrs`, `content`, `marks`, `label` or `children` gives `EmptyOptional` at the opening brace, bracket or quote.

Within a content element, check each member in reading order, including the contents of `attrs` and `marks`. A non-object element gives `WrongType` at its first byte. At the closing brace, if `text` was present, report `UnexpectedMember` at the first byte of the value of `kind` if present, otherwise `label` if present, otherwise `attrs` if present. Without `text` require `kind`, giving `MissingMember` at the closing brace. Compare neighboring text runs only after the second element is valid. Equal marks give `AdjacentEqualMarks` at the second opening brace.

Within `marks` take one element at a time.

1. Require a string or object. Any other element gives `WrongType` at its first byte. An invalid name in either form gives `InvalidName` at its opening quote.
2. In an object check members in reading order. At its closing brace report `MissingMember` there if either `kind` or `attrs` is absent. Then for any of the five plain core marks report `UnexpectedMember` at the opening brace of the `attrs` value.
3. A plain string `"link"` gives `WrongType` at its opening quote. For an object named `link`, check `href` at the mark's closing brace, after the ordinary member and attribute checks. An absent `href` gives `MissingMember` there. A non-string `href` gives `WrongType` at the first byte of its value, even if `attrs` came before `kind`.
4. After validating the element, report `DuplicateMark` if any earlier name matches, otherwise `MarkOrder` if the name sorts before its predecessor. Both point to the opening quote or brace of the offending element.

Within `attrs`, check each name first, then uniqueness, then its value. A malformed name gives `InvalidName` at the first byte of the member’s value. An invalid direction or language string gives `InvalidDirection` or `InvalidLanguage` at its opening quote.

In an extension value, an invalid number gives `InvalidNumber` at its first byte. Report `ValueTooDeep` at the opening bracket or brace of the 33rd container on a path. Check each map key for repetition before reading its value.

At every level, a wrong JSON type gives `WrongType` at the first byte of the value. A missing required member gives `MissingMember` at the closing brace. A repeated key gives `DuplicateKey` at the first byte of the second value, before checking that value.

At a block's closing brace check for missing `id` and `kind` first. Then apply the following checks in order, even when `kind` comes last. An earlier error inside the block, including a child's closing-brace error, wins. The ordinary integer grammar therefore reports `InvalidNumber` at the first byte of `2.0` even for a heading level or list indent.

| Member | Refusal and byte offset |
| --- | --- |
| `label` | On any core block, `UnexpectedMember` at the value's opening quote. |
| `attrs` | On a heading with no `level`, `MissingMember` at the block's closing brace. For a present value other than an integer from 1 through 6, `InvalidAttribute` at the first byte of that value. This includes strings, null, 0 and 7. |
| `attrs.checked` | On a task, `InvalidAttribute` at the first byte of any value except `true`, including `false`, `1`, `"true"` and `null`. Check this before `indent` regardless of input order. |
| `attrs.indent` | On a list item, `InvalidAttribute` at the first byte of any value outside integers 1 to 8, including `0`, `9`, `-1`, strings and `null`. |
| `content` | On a divider, `UnexpectedMember` at the opening bracket. An empty array already gives `EmptyOptional` there. In code, `InvalidContent` points to the opening quote or brace of the first forbidden mark on a text run, or the opening brace of a `break` node, whichever comes first. |
| `children` | On any core block, `UnexpectedMember` at the opening bracket. |

The former errors `UnknownBlock` (at the kind's opening quote), `UnknownAttribute` (at the start of its value) and `UnknownMark` (at its opening quote) are retired. A valid new name alone is never a reason to refuse a document.

## Reserved vocabulary

Undotted names remain reserved for the core. Extensions use dotted names. Future kinds and marks must fit the shapes above. No additional inline members are reserved. The old `runs` and `ext` members still give `UnknownMember`.

The value of every future attribute, core or extension, must be one of the [extension values](#extension-values), within the same limits. `dir` and `lang` already are. A later reader can then keep the value of a core attribute it does not recognize.

## Examples

An empty document (51 bytes). A leading space counts toward the input limit but disappears on save.

```json
{"format":"bloodyrichtext","version":1,"blocks":[]}
```

A refused newer document. Despite the unfamiliar member, the reader reports `NewerVersion(2)` at byte 11. The compatibility probe returns `TooNew(2)`.

```json
{"version":2,"format":"bloodyrichtext","future":[]}
```

A numbered list with a nested bullet and two tasks. The last numbered item displays 2.

```json
{"format":"bloodyrichtext","version":1,"blocks":[{"id":"a","kind":"numbered","content":[{"text":"Plan"}]},{"id":"b","kind":"bullet","attrs":{"indent":1},"content":[{"text":"Draft"}]},{"id":"c","kind":"task","attrs":{"checked":true,"indent":2},"content":[{"text":"Review"}]},{"id":"d","kind":"task","attrs":{"indent":2},"content":[{"text":"Publish"}]},{"id":"e","kind":"numbered","content":[{"text":"Follow up"}]}]}
```

A heading, a quote, two lines of code and a divider

```json
{"format":"bloodyrichtext","version":1,"blocks":[{"id":"h","kind":"heading","attrs":{"level":2},"content":[{"text":"Example"}]},{"id":"q","kind":"quote","content":[{"text":"Keep the indentation."}]},{"id":"c","kind":"code","content":[{"text":"first\n\tsecond\n"}]},{"id":"d","kind":"divider"}]}
```

One empty paragraph

```json
{"format":"bloodyrichtext","version":1,"blocks":[{"id":"b1","kind":"paragraph"}]}
```

Marked and plain text followed by an empty paragraph

```json
{"format":"bloodyrichtext","version":1,"blocks":[{"id":"b1","kind":"paragraph","content":[{"text":"Deadline","marks":["bold"]},{"text":": Friday"}]},{"id":"b2","kind":"paragraph"}]}
```

A document language and a right-to-left paragraph

```json
{"format":"bloodyrichtext","version":1,"attrs":{"lang":"ar"},"blocks":[{"id":"b1","kind":"paragraph","attrs":{"dir":"rtl"},"content":[{"text":"مرحبا"}]}]}
```

An extension with nested maps in canonical order

```json
{"format":"bloodyrichtext","version":1,"attrs":{"app.meta":{"flags":[true,null,{"a":"","z":-2}],"title":"é"}},"blocks":[]}
```

A poll with an editable neighboring paragraph. The poll and both children survive edits to that paragraph. The opaque document attribute `dir` has no effect on direction.

```json
{"format":"bloodyrichtext","version":1,"attrs":{"dir":1},"blocks":[{"id":"p","kind":"paragraph","attrs":{"align":"left"}},{"id":"q","kind":"app.poll","label":"Lunch?","attrs":{"app.votes":3,"closed":false},"children":[{"id":"a","kind":"paragraph","content":[{"text":"Soup"}]},{"id":"b","kind":"map"}]}]}
```

A refused block. The error points at the quote before `Lunch?`, even though `children` comes first and `kind` comes last.

```json
{"id":"q","children":[{"id":"a","kind":"paragraph"}],"label":"Lunch?","kind":"paragraph"}
```

A paragraph with a link, underline and a mention. The node occupies bytes [3, 6) and plain text reads `Hi @Zoë`. Both marks on the text survive a split.

```json
{"format":"bloodyrichtext","version":1,"blocks":[{"id":"p","kind":"paragraph","content":[{"text":"Hi ","marks":[{"kind":"link","attrs":{"href":"https://example.org/café"}},"underline"]},{"kind":"app.mention","label":"@Zoë","attrs":{"app.user":42},"marks":["app.pin"]}]}]}
```

A refused content element. The reader reports `UnexpectedMember` at the opening brace of the mark’s `attrs` value because `bold` must be a string.

```json
{"text":"Hi","marks":[{"attrs":{"weight":700},"kind":"bold"}]}
```
