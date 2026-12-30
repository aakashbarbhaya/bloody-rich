# Architecture

Decisions cited as ADR-001 onward are recorded in the [decision log](../IMPLEMENTATION_PROGRESS.md#architectural-decision-log).

The [workspace](../workspace.blood) pins Blood 0.0.26. Its only member is [bloodyrich](../core/package.blood). Platform bridges will live in separate members (ADR-001). The core and its tests declare empty capability lists. The core has no dependencies, FFI, or host service requirements (ADR-002).

## Document boundary

The editor should return a document the host application can persist and load on any target platform. The application owns its database and synchronization. Platform-specific controls and screen layout should stay independent of stored content.

The [model](../core/model/document.blood) holds ordered paragraphs of nonempty text runs. Each run has independent bold and italic flags. Adjacent runs must differ in marks. Empty paragraphs have no runs. Plain text joins paragraphs with LF.

The [codec](../core/codec/) owns the provisional JSON field names and emits marks in bold, italic order (ADR-003). It refuses malformed, unsupported, duplicate, or noncanonical input with a typed error and byte offset (ADR-004). The versioned schema and preservation of unknown content are future work.

[Decoding](../core/codec/decode.blood) checks JSON syntax over the whole input before it reads the document shape. `MalformedJson`, `LoneSurrogate` and `TrailingContent` are reported exactly when the input is not one RFC 8259 value in UTF-8 with paired surrogate escapes and at most 128 nested containers. Any other error therefore means well-formed JSON that this reader does not support, so a host can tell damaged bytes from a schema problem (ADR-006). The first error in reading order is reported, at the offset documented on `DecodeError`. The syntax pass allocates nothing. In a release build it raised the median decode time of a 10,000-word document from about 0.17 ms to 0.31 ms on a busy Apple silicon Mac.

[Edits](../core/model/edit.blood) address one block by zero-based index and use UTF-8 byte offsets on scalar boundaries (ADR-005). Ranges are half-open. Invalid edits leave the document unchanged. An edit that breaks several rules reports the block index first, then an inverted range, then the start offset, then the end offset. Valid empty edits do nothing. Insertions inherit the left run's marks at a boundary, the first run's at the start, and no marks in an empty paragraph.
