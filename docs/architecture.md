# Architecture

Decisions cited as ADR-001 onward are recorded in the [decision log](../IMPLEMENTATION_PROGRESS.md#architectural-decision-log).

The [workspace](../workspace.blood) pins Blood 0.0.26. It has three members (ADR-001). Both [bloodyrich_bridge](../bridge/package.blood) and [bloodyrich_desktop](../proof/desktop/package.blood) depend directly on [bloodyrich](../core/package.blood). The core and its tests declare empty capability lists. The core has no dependencies, FFI, or host service requirements (ADR-002).

Only the [proof bridge](bridge.md) declares FFI. It holds documents in shared boxes and exports the same byte and handle interface to C and Wasm (ADR-017). The Blood desktop proof calls the core without crossing that interface (ADR-007). All three hosts run one [fixture](../proof/fixture/README.md) and compare the saved bytes (ADR-018).

The npm package will use Wasm on the web and in JavaScript desktop apps. React Native will use a native module that links the bridge statically on iOS and loads it as a shared library on Android (ADR-019). The [platform proofs](platforms.md) exercise the library boundary. They do not test a React Native app or require Wasm in Hermes.

## Document boundary

The editor should return a document the host application can persist and load on any target platform. The application owns its database and synchronization. Platform-specific controls and screen layout should stay independent of stored content.

The [model](../core/model/document.blood) holds ordered paragraphs of nonempty text runs. Each run has independent bold and italic flags. Adjacent runs must differ in marks. Empty paragraphs have no runs. Plain text joins paragraphs with LF.

The caller supplies each paragraph's stable `BlockId` (ADR-011). The host owns document identity and revisions. ID lookup and the duplicate check on insertion scan the block vector in O(n) time with constant extra space. Inserting or removing a block can already shift O(n) entries. Keeping a separate index would require updating those positions too.

The [codec](../core/codec/) owns the [version 1 format](format.md) independently of the model (ADR-003). Runs carry their own marks and store no offsets (ADR-008). It accepts JSON presentation differences but requires a single schema representation. Empty optional members must be absent. Mark names follow ascending byte order (ADR-009). The reader refuses unsupported content with a typed error and byte offset (ADR-004). Child blocks and attributed marks remain reserved (ADR-012).

[Decoding](../core/codec/decode.blood) checks syntax over the whole input first (ADR-006). Only malformed JSON, invalid UTF-8, unpaired surrogate escapes, trailing content or nesting beyond 128 containers produce syntax errors. An allocation-free scan of the root then resolves `format` before `version`, saving the first version token's byte range. An unsupported unsigned version retains its number even if the shape is unknown (ADR-010).

The final pass reports schema errors in reading order. Temporary B-tree sets detect repeated block IDs, extension names and map keys at the second value, without hashing untrusted input. The decoder checks the 32-container limit before descending into extension values. It sorts each set of entries once. Beyond scanning the bytes, n blocks take O(n log n) ID comparisons and each object with k extension names or map keys takes O(k log k) comparisons. Map keys can have arbitrarily long common prefixes. Auxiliary storage covers the IDs and keys of open objects, including copies of long strings.

## Attributes

[Attributes](../core/model/attributes.blood) hold a language and a sorted vector of extension names and [values](../core/model/value.blood) on each document and block (ADR-013). Only a block can store a direction. Its absence follows the text. A missing block language inherits the document language. The model exposes explicit overrides so that changing the document language preserves the distinction (ADR-015, ADR-016). Lookups lend what they find as `Option<view T>`, which callers can pass on without copying.

Value constructors validate safe integers, unique map keys and depth (ADR-014). Containers cache depth and own their children. `Value.view` lends the payload as an enum of borrowed strings and slices, in list order and sorted key order. The owning storage stays private, so callers cannot build it or depend on its container type, and a view cannot become a `Value`. The view does commit lists and maps to contiguous slices. `Value.get_view` finds a map key in O(log k) comparisons. The encoder merges core attributes into the sorted extensions as it writes, taking linear time in output bytes without sorting or copying subtrees. Extension lookup takes O(log k) comparisons. Insertion and removal can shift O(k) entries.

## Edits

[Edits](../core/model/edit.blood) address one block by zero-based index and use UTF-8 byte offsets on scalar boundaries (ADR-005). Ranges are half-open. Invalid edits leave the document unchanged. Edits check the block index first. Paragraph insertion then checks for a duplicate ID. Range edits check for inversion, then validate the start and end in order. Valid empty edits do nothing. Insertions inherit the left run's marks at a boundary, the first run's at the start, and no marks in an empty paragraph.

Attribute setters take validated values. Pass `.None` to clear an override or remove an extension, and `.Some(Value.null())` to store null. A block attribute edit checks the index before any change. Its only possible failure is `BlockOutOfRange`. New paragraphs have no attributes. Text and mark edits leave them untouched.
