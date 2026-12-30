# Architecture

Decisions cited as ADR-001 onward are recorded in the [decision log](../IMPLEMENTATION_PROGRESS.md#architectural-decision-log).

The [workspace](../workspace.blood) pins Blood 0.0.26. Its only member is [bloodyrich](../core/package.blood). Platform bridges will live in separate members (ADR-001). The core and its tests declare empty capability lists. The core has no dependencies, FFI, or host service requirements (ADR-002).

## Document boundary

The editor should return a document the host application can persist and load on any target platform. The application owns its database and synchronization. Platform-specific controls and screen layout should stay independent of stored content.

The [model](../core/model/document.blood) holds ordered paragraphs of nonempty text runs. Each run has independent bold and italic flags. Adjacent runs must differ in marks. Empty paragraphs have no runs. Plain text joins paragraphs with LF.

The caller supplies each paragraph's stable `BlockId` (ADR-011). The host owns document identity and revisions. ID lookup and the duplicate check on insertion scan the block vector in O(n) time with constant extra space. Inserting or removing a block can already shift O(n) entries. Keeping a separate index would require updating those positions too.

The [codec](../core/codec/) owns the [version 1 format](format.md) independently of the model (ADR-003). Runs carry their own marks and store no offsets (ADR-008). It accepts JSON presentation differences but requires a single schema representation. Empty optional arrays must be absent. Mark names follow ascending byte order (ADR-009). The reader refuses unsupported content with a typed error and byte offset (ADR-004). Child blocks, attributes and extension names are reserved (ADR-012).

[Decoding](../core/codec/decode.blood) checks syntax over the whole input first (ADR-006). Only malformed JSON, invalid UTF-8, unpaired surrogate escapes, trailing content or nesting beyond 128 containers produce syntax errors. An allocation-free scan of the root then resolves `format` before `version`, saving the first version token's byte range. An unsupported unsigned version retains its number even if the shape is unknown (ADR-010).

The final pass reports schema errors in reading order. A temporary B-tree set detects duplicate IDs at the second value without hashing untrusted input. For n blocks and m input bytes, decoding takes O(m + n log n) time and O(n) auxiliary space for bounded IDs, in addition to the document.

[Edits](../core/model/edit.blood) address one block by zero-based index and use UTF-8 byte offsets on scalar boundaries (ADR-005). Ranges are half-open. Invalid edits leave the document unchanged. Edits check the block index first. Paragraph insertion then checks for a duplicate ID. Range edits check for inversion, then validate the start and end in order. Valid empty edits do nothing. Insertions inherit the left run's marks at a boundary, the first run's at the start, and no marks in an empty paragraph.
