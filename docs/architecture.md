# Architecture

Decisions cited as ADR-001 onward are recorded in the [decision log](decisions.md).

The [workspace](../workspace.blood) pins Blood 0.0.26. It has three members (ADR-001). Both [bloodyrichtext_bridge](../bridge/package.blood) and [bloodyrichtext_desktop](../proof/desktop/package.blood) depend directly on [bloodyrichtext](../core/package.blood). The core and its tests declare empty capability lists. The core has no dependencies, FFI, or host service requirements (ADR-002).

Only the [proof bridge](bridge.md) declares FFI. It holds documents in shared boxes and exports the same byte and handle interface to C and Wasm (ADR-017). The Blood desktop proof calls the core without crossing that interface (ADR-007). All three hosts run one [fixture](../proof/fixture/README.md) and compare the saved bytes (ADR-018).

The npm package will use Wasm on the web and in JavaScript desktop apps. React Native will use a native module that links the bridge statically on iOS and loads it as a shared library on Android (ADR-019). The [platform proofs](platforms.md) exercise the library boundary. They do not test a React Native app or require Wasm in Hermes.

## Document boundary

The editor should return a document the host application can persist and load on any target platform. The application owns its database and synchronization. Platform-specific controls and screen layout should stay independent of stored content.

The [model](../core/model/document.blood) holds ordered paragraphs of nonempty text runs. Each run has independent bold and italic flags. Adjacent runs must differ in marks. Empty paragraphs have no runs. Plain text joins paragraphs with LF.

The caller supplies each paragraph's stable `BlockId` (ADR-011). The host owns document identity and revisions. ID lookup and the duplicate check on insertion scan the block vector in O(n) time with constant extra space. Inserting or removing a block can already shift O(n) entries. Keeping a separate index would require updating those positions too.

The [codec](../core/codec/) owns the [version 1 format](format.md) independently of the model (ADR-003). Runs carry their own marks and store no offsets (ADR-008). It accepts JSON presentation differences but requires a single schema representation. Empty optional members must be absent. Mark names follow ascending byte order (ADR-009). The reader refuses unsupported content with a typed error and byte offset (ADR-004). Child blocks and attributed marks remain reserved (ADR-012).

[Decoding](../core/codec/decode.blood) rejects oversized input in O(1) before checking syntax over the whole input (ADR-006, ADR-023). The parser flags nesting beyond 128 containers separately from malformed JSON, invalid UTF-8, unpaired surrogate escapes and trailing content (ADR-024). The decoder classifies the parser's diagnostic in constant time at the original offset. An allocation-free scan of the root then resolves `format` before `version`, saving the first version token's byte range. An unsupported unsigned version retains its number even if the shape is unknown (ADR-010).

The final pass reports schema errors in reading order. Temporary B-tree sets detect repeated block IDs, extension names and map keys at the second value, without hashing untrusted input. The decoder checks the 32-container limit before descending into extension values. It sorts each set of entries once. Beyond scanning the bytes, n blocks take O(n log n) ID comparisons and each object with k extension names or map keys takes O(k log k) comparisons. Map keys can have arbitrarily long common prefixes. Auxiliary storage covers the IDs and keys of open objects, including copies of long strings.

## Load safety

Private fields and checked constructors keep documents valid by construction. `Document.new()` creates a blank document. The decoder builds a document only after validating its input. [`Document.replace_from_bytes`](../core/codec/decode.blood) assigns that result only on success. A failure returns the original decode error and preserves the previous document and its canonical bytes. No error path substitutes a blank document. A valid load with zero blocks still succeeds.

The [test checker](../core/invariants_tests.blood) inspects the stored fields after core test decodes and property steps, then checks that canonical bytes decode to the same document and encode identically again. [Replacement tests](../core/codec/replace_tests.blood) compare both outcomes with direct decoding, including truncations and arbitrary bytes.

Blood enforces read-only borrows for accessors, returned views and encoding. The core has no storage capabilities. [Read tests](../core/reads_tests.blood) compare the document and bytes before and after reading. `proof/run.sh reads-check` compares the qualified calls in that file with the public reads that `blood map --sig core/` reports, and fails if a read is missing. It also fails on a public function whose shape it does not recognize, and on a literal in that file that it cannot scan. Bridge tests check saved bytes after reads and refused calls. Selection and rendering do not exist yet. P2-03 will check selection changes and Phase 4 will check rendering against the same guarantee.

## Attributes

[Attributes](../core/model/attributes.blood) hold a language and a sorted vector of extension names and [values](../core/model/value.blood) on each document and block (ADR-013). Only a block can store a direction. Its absence follows the text. A missing block language inherits the document language. The model exposes explicit overrides so that changing the document language preserves the distinction (ADR-015, ADR-016). Lookups lend what they find as `Option<view T>`, which callers can pass on without copying.

Value constructors validate safe integers, unique map keys and depth (ADR-014). Containers own their children and cache depth. All values cache their canonical byte length. A list sums child lengths. A map also measures its own escaped keys. Neither traverses child subtrees to compute the length. `Value.view` lends the payload as an enum of borrowed strings and slices, in list order and sorted key order. The owning storage stays private, so callers cannot build it or depend on its container type, and a view cannot become a `Value`. The view does commit lists and maps to contiguous slices. `Value.get_view` finds a map key in O(log k) comparisons. The encoder merges core attributes into the sorted extensions as it writes, taking linear time in output bytes without sorting or copying subtrees. Extension lookup takes O(log k) comparisons. Insertion and removal can shift O(k) entries.

## Edits

[Edits](../core/model/edit.blood) address one block by zero-based index and use UTF-8 byte offsets on scalar boundaries (ADR-005). Ranges are half-open. Invalid edits leave the document unchanged. Edits check the block index first. Paragraph insertion then checks for a duplicate ID. Range edits check for inversion, then validate the start and end in order. Valid empty edits do nothing. Insertions inherit the left run's marks at a boundary, the first run's at the start, and no marks in an empty paragraph.

Attribute setters take validated values. Pass `.None` to clear an override or remove an extension, and `.Some(Value.null())` to store null. A block attribute edit checks the index before any change. New paragraphs have no attributes. Text and mark edits leave them untouched.

## Canonical byte count

The [size rules](../core/codec/size.blood) follow the [canonical encoding](format.md#canonical-form). Each document, block and value stores its encoded length privately. The decoder computes lengths from the decoded content as each container closes, including separators and optional members. This takes linear extra work in input bytes. Accepted input already bounds the output. Cloning copies the counts, and equal content has equal counts.

An edit validates its arguments and compares the old and new contributions to the document before committing either counts or content. The first field in an attribute object carries the wrapper and later fields add one comma each. The same rule accounts for run boundaries and the optional content array. Public calls always pass the format limit. Tests pass smaller byte limits to the same private functions. A limit is never stored in the document.

| Operation | Work including size accounting |
| --- | --- |
| Insert or remove a paragraph | O(n) for n blocks, including the duplicate scan on insertion and vector shifts. Size accounting is O(1) even on removal. |
| Insert text | Locate the offset in O(r) for r runs in the target block. Measure only the inserted bytes, then append or copy the affected run. Worst case O(r + inserted bytes + run bytes), independent of other blocks. |
| Add or remove a mark | O(r) to count the resulting run boundaries, merging equal neighbors without measuring text. Commit in O(r + bytes copied in splits and joins). |
| Delete text | Same boundary and commit work, plus a scan of deleted bytes for escaping. Deletion cannot increase the size. |
| Set or clear language or direction | O(1) for either owner. The tag length is bounded. |
| Set or clear an extension | O(log k) comparisons for k entries and O(k) worst-case shifts. The cached value lengths make the size check O(1). |

Discarding owned data also costs the time to release its allocations. The [invariant tests](../core/invariants_tests.blood) compare stored counts with actual writer output at every level and independently enforce the document limit.
