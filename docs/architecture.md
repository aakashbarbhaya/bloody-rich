# Architecture

Decisions cited as ADR-001 onward are recorded in the [decision log](decisions.md).

The [workspace](../workspace.blood) pins Blood 0.0.26. It has three members (ADR-001). Both [bloodyrichtext_bridge](../bridge/package.blood) and [bloodyrichtext_desktop](../proof/desktop/package.blood) depend directly on [bloodyrichtext](../core/package.blood). The core and its tests declare empty capability lists. The core has no dependencies, FFI, or host service requirements (ADR-002).

Only the [proof bridge](bridge.md) declares FFI. It holds documents in shared boxes and exports the same byte and handle interface to C and Wasm (ADR-017). The Blood desktop proof calls the core without crossing that interface (ADR-007). All three hosts run one [fixture](../proof/fixture/README.md) and compare the saved bytes (ADR-018).

The npm package will use Wasm on the web and in JavaScript desktop apps. React Native will use a native module that links the bridge statically on iOS and loads it as a shared library on Android (ADR-019). The [platform proofs](platforms.md) exercise the library boundary. They do not test a React Native app or require Wasm in Hermes.

## Document boundary

The editor should return a document the host application can persist and load on any target platform. The application owns its database and synchronization. Platform-specific controls and screen layout should stay independent of stored content.

The [model](../core/model/document.blood) holds an ordered tree up to 32 levels deep (ADR-029). Each block stores an opaque kind backed by a validated name, an optional label, a list of children that is empty when it has none and a sequence of [inline elements](../core/model/inline.blood). Only paragraphs are recognized. Empty paragraphs have no content. `Block.content` lends a slice of `Inline`. Matching `Inline.view()` lends a nonempty text run or an inert node with a kind, optional label and opaque attributes. Callers in another package can forward these reads without copying the payload (ADR-036).

Both forms lend `Marks`, two editable bits and a vector of opaque marks sorted by name. Each opaque mark carries a name and its sorted attributes, empty for a plain mark. Adjacent text runs must differ in their full mark sets. Nodes separate runs and never merge (ADR-032, ADR-033).

Plain text visits each block before its children and joins contributions with LF. An empty paragraph contributes an empty line. An unrecognized block contributes its own content if present, otherwise its fallback label only when it has no children (ADR-027). Plain text uses each node’s label or kind name. `Block.to_text` returns just the block’s own offset space, with `INLINE_OBJECT` (U+FFFC) for each node. A literal U+FFFC remains editable text (ADR-034).

The caller supplies each block's stable `BlockId` (ADR-011). The host owns document identity and revisions. `block_index` searches only the top-level vector. `contains_id` and the duplicate check on insertion scan the whole tree in O(n) time with at most 32 stack frames for blocks. Inserting or removing a block can already shift O(n) entries. Keeping a separate index would require updating those positions too.

The [codec](../core/codec/) owns the [version 1 format](format.md) independently of the model (ADR-003). Runs carry their own marks and store no offsets (ADR-008). It accepts JSON presentation differences but requires a single schema representation. Empty optional members must be absent. Mark names follow ascending byte order (ADR-009). The reader keeps unrecognized kinds, marks and attributes as inert data (ADR-025). It refuses unknown object members with a typed error and byte offset.

[Decoding](../core/codec/decode.blood) rejects oversized input in O(1) before checking syntax over the whole input (ADR-006, ADR-023). The parser flags nesting beyond 128 containers separately from malformed JSON, invalid UTF-8, unpaired surrogate escapes and trailing content (ADR-024). The decoder classifies the parser's diagnostic in constant time at the original offset. An allocation-free scan of the root then resolves `format` before `version`, saving the first version token's byte range. An unsupported unsigned version retains its number even if the shape is unknown (ADR-010).

The final pass reads each block once. It checks depth at the opening brace before reading the body. Generic errors follow reading order. A block retains the offsets of `label` and `children` until its closing brace. After checking for missing fields, a paragraph rejects the label first, then children (ADR-030). The [inline reader](../core/codec/inline.blood) likewise saves offsets for members forbidden alongside `text`, and for attributes on a recognized mark. A late kind adds no extra scan. Each mark name must exceed the previous one. On the first violation the reader checks core flags or binary searches the sorted opaque prefix to distinguish a duplicate from a new name out of order. Checking name order takes linear time on valid arrays. The writer merges the two core marks into that order without sorting.

One B-tree set spans all block IDs, including descendants read before their parent’s ID. Temporary B-tree sets also detect repeated opaque names and map keys at the second value, without hashing untrusted input. The decoder checks the 32-container limit before descending into extension values. It sorts each set of entries once. Beyond scanning the bytes, n blocks take O(n log n) ID comparisons and each object with k opaque names or map keys takes O(k log k) comparisons. Map keys can have arbitrarily long common prefixes. Auxiliary storage covers the IDs and keys of open objects, including copies of long strings.

## Load safety

Private fields and checked constructors keep documents valid by construction. `Document.new()` creates a blank document. The decoder builds a document only after validating its input. [`Document.replace_from_bytes`](../core/codec/decode.blood) assigns that result only on success. A failure returns the original decode error and preserves the previous document and its canonical bytes. No error path substitutes a blank document. A valid load with zero blocks still succeeds.

The [test checker](../core/invariants_tests.blood) inspects the stored fields after core test decodes and property steps, then checks that canonical bytes decode to the same document and encode identically again. [Replacement tests](../core/codec/replace_tests.blood) compare both outcomes with direct decoding, including truncations and arbitrary bytes.

Blood enforces read-only borrows for accessors, returned views and encoding. The core has no storage capabilities. [Read tests](../core/reads_tests.blood) compare the document and bytes before and after reading. `proof/run.sh reads-check` compares the qualified calls in that file with the public reads that `blood map --sig core/` reports, and fails if a read is missing. It also fails on a public function whose shape it does not recognize, and on a literal in that file that it cannot scan. Bridge tests check saved bytes after reads and refused calls. Selection and rendering do not exist yet. P2-03 will check selection changes and Phase 4 will check rendering against the same guarantee.

## Attributes

[Attributes](../core/model/attributes.blood) hold a language and a sorted vector of opaque names and [values](../core/model/value.blood) on each document and block (ADR-013). `Name` validates kinds, marks and attribute names. `ExtensionName` wraps a validated dotted name so extension setters cannot write undotted names (ADR-026). `opaque_attributes` and `opaque_attribute` lend the list or a single value for names the owner does not define. The document keeps `dir` there. Without an explicit direction a block follows its text. Nodes and marks interpret neither `dir` nor `lang`, so both stay in their opaque vector. A missing block language inherits the document language. The model exposes explicit overrides so that changing the document language preserves the distinction (ADR-015, ADR-016). Lookups lend what they find as `Option<view T>`, which callers can pass on without copying.

Value constructors validate safe integers, unique map keys and depth (ADR-014). Containers own their children and cache depth. All values cache their canonical byte length. A list sums child lengths. A map also measures its own escaped keys. Neither traverses child subtrees to compute the length. `Value.view` lends the payload as an enum of borrowed strings and slices, in list order and sorted key order. The owning storage stays private, so callers cannot build it or depend on its container type, and a view cannot become a `Value`. The view does commit lists and maps to contiguous slices. `Value.get_view` finds a map key in O(log k) comparisons. The encoder merges core attributes into the sorted opaque attributes as it writes, taking linear time in output bytes without sorting or copying subtrees. Opaque attribute lookup takes O(log k) comparisons. Insertion and removal can shift O(k) entries.

## Edits

[Edits](../core/model/edit.blood) address one top-level block by zero-based index and use UTF-8 byte offsets on scalar boundaries (ADR-005). Ranges are half-open. Invalid edits leave the document unchanged. Edits check the block index first. Every change inside a block checks recognition next, even for empty edits and attribute setters. Removal can discard an inert subtree whole (ADR-028). Paragraph insertion then checks for a duplicate ID. Range edits check for inversion, then validate the start and end in order. Valid empty edits do nothing. Each node occupies three bytes. Both interior offsets fail the scalar boundary check. Insertions inherit the entire set of the containing run. At a boundary the run ending there wins, then the run starting there. A gap next to only nodes or in an empty paragraph gets an unmarked run. To edit a run in place, move its payload out with `std.mem.replace` and restore it after insertion.

Range edits move the elements into a new vector. Deletion discards covered nodes whole. A mark edit skips nodes, even their recognized marks. Only a split clones marks. Append each fragment to the preceding run when their marks match in full (ADR-035).

Attribute setters take validated values. Pass `.None` to clear an override or remove an extension, and `.Some(Value.null())` to store null. A block attribute edit checks the index before any change. New paragraphs have no attributes. Text and mark edits leave them untouched.

## Canonical byte count

The [size rules](../core/codec/size.blood) follow the [canonical encoding](format.md#canonical-form). Each document, block, node, opaque mark and value stores its encoded length privately. A mark set caches the sum of encoded opaque mark lengths. Its count, separators and core names take constant time to add. The decoder computes lengths from the decoded content as each container closes, including separators, escaped labels and optional members. A parent adds its direct children’s cached lengths without walking their descendants. This takes linear extra work in input bytes. Accepted input already bounds the output. Cloning copies the counts, and equal content has equal counts.

An edit validates its arguments and compares the old and new contributions to the document before committing either counts or content. The first field in an attribute object carries the wrapper and later fields add one comma each. The same rule accounts for element boundaries and the optional content array. Range preflight keeps the prior fragment’s source index and two projected bits to compare full sets without copying. A surviving node clears that index. Splits count the repeated mark bytes and joins discard one wrapper and set. Public calls always pass the format limit. Tests pass smaller byte limits to the same private functions. A limit is never stored in the document.

| Operation | Work including size accounting |
| --- | --- |
| Insert a paragraph or remove a subtree | O(n) for n blocks, including the duplicate scan on insertion and vector shifts. Size accounting is O(1) even on removal. |
| Insert text | Locate the offset in O(r) for r elements in the target block. Measure only the inserted bytes, then append or copy the affected run. Worst case O(r + inserted bytes + run bytes), independent of other blocks. |
| Add or remove a mark | O(r + bytes compared in mark sets) to count the resulting boundaries without measuring text. Commit adds the cost of copying split and joined fragments. |
| Delete text | Same boundary and commit work, plus a scan of deleted bytes for escaping. Deletion cannot increase the size. |
| Set or clear language or direction | O(1) for either owner. The tag length is bounded. |
| Set or clear an extension | O(log k) comparisons for k entries and O(k) worst-case shifts. The cached value lengths make the size check O(1). |

Discarding owned data also costs the time to release its allocations. The [invariant tests](../core/invariants_tests.blood) compare stored counts with actual writer output at every level and independently enforce the document limit.
