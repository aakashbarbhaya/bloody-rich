# Architecture

Decisions cited as ADR-001 onward are recorded in the [decision log](decisions.md).

The [workspace](../workspace.blood) pins Blood 0.0.26. It has three members (ADR-001). Both [bloodyrichtext_bridge](../bridge/package.blood) and [bloodyrichtext_desktop](../proof/desktop/package.blood) depend directly on [bloodyrichtext](../core/package.blood). The core and its tests declare empty capability lists. The core has no dependencies, FFI, or host service requirements (ADR-002).

Only the [proof bridge](bridge.md) declares FFI. It holds documents in shared boxes and exports the same byte and handle interface to C and Wasm (ADR-017). The Blood desktop proof calls the core without crossing that interface (ADR-007). All three hosts run the [edit and cluster fixtures](../proof/fixture/README.md) and compare the saved bytes (ADR-018, ADR-051).

The npm package will use Wasm on the web and in JavaScript desktop apps. React Native will use a native module that links the bridge statically on iOS and loads it as a shared library on Android (ADR-019). The [platform proofs](platforms.md) exercise the library boundary. They do not test a React Native app or require Wasm in Hermes.

## Document boundary

The editor should return a document the host application can persist and load on any target platform. The application owns its database and synchronization. Platform-specific controls and screen layout should stay independent of stored content.

The [model](../core/model/document.blood) holds an ordered tree up to 32 levels deep (ADR-029). Each block stores an opaque kind backed by a validated name, an optional label, a list of children that is empty when it has none and a sequence of [inline elements](../core/model/inline.blood). Only paragraphs are recognized. Empty paragraphs have no content. `Block.content` lends a slice of `Inline`. Matching `Inline.view()` lends a nonempty text run or an inert node with a kind, optional label and opaque attributes. Both blocks and nodes store an absent label as an empty string. Their `label()` reads lend `None` for absence and a nonempty string otherwise (ADR-045). Callers in another package can forward these reads without copying the payload (ADR-036).

Both forms lend `Marks`, two editable bits and a vector of opaque marks sorted by name. Each opaque mark carries a name and its sorted attributes, empty for a plain mark. Adjacent text runs must differ in their full mark sets. Nodes separate runs and never merge (ADR-032, ADR-033).

Plain text visits each block before its children and joins contributions with LF. An empty paragraph contributes an empty line. An unrecognized block contributes its own content if present, otherwise its fallback label only when it has no children (ADR-027). Plain text uses each node’s label or kind name. `Block.to_text` returns just the block’s own offset space, with `INLINE_OBJECT` (U+FFFC) for each node. A literal U+FFFC remains editable text (ADR-034).

The caller supplies each block's stable `BlockId` (ADR-011). The host owns document identity and revisions. The document's private [index](../core/model/index.blood) stores one location per block in ascending byte order of ID (ADR-047). A location holds a top-level index and a path of child indexes, all 32-bit. Binary search compares IDs through the tree without copying or hashing them. With depth bounded at 32 and IDs at 64 bytes, lookup takes O(log n) time for n blocks. `block`, `block_path` and `contains_id` include descendants. `block_index` returns an edit index only for a top-level block.

All insertions and removals of top-level blocks go through one splice, whether one block changes or thousands. It takes the removed indexes and the places of the added blocks, both ascending. One pass computes the new top-level index of each block from the first change on. A second updates the locations and drops those of removed subtrees. The surviving blocks close up, then move apart from the back to admit the added ones. Once the tree is complete, the new locations are sorted by ID and merged into the index the same way. Even an append can shift entries when its ID sorts before others. Edits within a block leave its location unchanged.

The [codec](../core/codec/) owns the [version 1 format](format.md) independently of the model (ADR-003). Runs carry their own marks and store no offsets (ADR-008). It accepts JSON presentation differences but requires a single schema representation. Empty optional members must be absent. Mark names follow ascending byte order (ADR-009). The reader keeps unrecognized kinds, marks and attributes as inert data (ADR-025). It refuses unknown object members with a typed error and byte offset.

[Decoding](../core/codec/decode.blood) rejects oversized input in O(1) before checking syntax over the whole input (ADR-006, ADR-023). The parser flags nesting beyond 128 containers separately from malformed JSON, invalid UTF-8, unpaired surrogate escapes and trailing content (ADR-024). The decoder classifies the parser's diagnostic in constant time at the original offset. An allocation-free scan of the root then resolves `format` before `version`, saving the first version token's byte range. That scan accepts a range and returns the version it finds. `compatibility` stops there, classifying the envelope without constructing a document. The probe allocates only when Blood 0.0.26 formats its excess-depth diagnostic. A version outside the range retains its number and offset even when the shape is unknown or `version` repeats (ADR-010, ADR-037).

The final pass reads each block once. It checks depth at the opening brace before reading the body. Generic errors follow reading order. A block retains the offsets of `label` and `children` until its closing brace. After checking for missing fields, a paragraph rejects the label first, then children (ADR-030). The [inline reader](../core/codec/inline.blood) likewise saves offsets for members forbidden alongside `text`, and for attributes on a recognized mark. A late kind adds no extra scan. Each mark name must exceed the previous one. On the first violation the reader checks core flags or binary searches the sorted opaque prefix to distinguish a duplicate from a new name out of order. Checking name order takes linear time on valid arrays. The writer merges the two core marks into that order without sorting.

One temporary B-tree map records each ID and its location as the reader encounters the ID, even for descendants read before their parent's ID. A repeated ID fails at that token. One traversal in key order copies the locations into the document index without sorting. Temporary B-tree sets also detect repeated opaque names and map keys at the second value, without hashing untrusted input. The decoder checks the 32-container limit before descending into extension values. It sorts each set of entries once. Beyond scanning the bytes, n blocks take O(n log n) ID comparisons and each object with k opaque names or map keys takes O(k log k) comparisons. Map keys can have arbitrarily long common prefixes. Temporary storage covers all block IDs and their paths, plus the keys of open objects, including copies of long strings.

## Load safety

Private fields and checked constructors keep documents valid by construction. `Document.new()` creates a blank document. Strict `decode` reads only `FORMAT_VERSION` and fails with `DecodeError`. The proof bridge uses this entry. Hosts opening stored bytes use [`load`](../core/codec/load.blood), which returns a `Loaded` record with the document and its source version (ADR-038). On current input both paths check syntax and the envelope once, then read the shape without allocating migration buffers.

The private runner accepts an ordered list of steps, the current version and the byte limit (ADR-039, ADR-040). Subtracting the step count gives the oldest readable version. The production list is empty. Tests supply steps to the same runner. Each step borrows its input and writes the next version into an empty string. The runner checks the size, syntax and next envelope before another step runs. The final result goes through the strict reader. Moving each result into place releases the preceding one, so at most two results are live.

`LoadError.Decode` offsets refer to the caller’s bytes. `LoadError.Migration` names the failed step’s starting version. `Input` carries a refusal at an offset in that step’s input, `ResultTooLarge` signals excess output and `Result` locates an error in the output. Failure stops the chain. `Document.replace_from_bytes` uses the same runner and assigns only after success, returning the source version. The original bytes are always read-only. A failed replacement preserves the held document and its canonical bytes. A valid load with zero blocks still succeeds.

The [test checker](../core/invariants_tests.blood) inspects the stored fields after core test decodes and property steps. It walks the tree and sorts the IDs with their full paths to check each index entry independently. It also checks that canonical bytes decode to the same document and encode identically again. [Replacement tests](../core/codec/replace_tests.blood) compare both outcomes with direct decoding, including truncations and arbitrary bytes.

Blood enforces read-only borrows for accessors, returned views and encoding. The core has no storage capabilities. [Read tests](../core/reads_tests.blood) compare the document and bytes before and after reading. `proof/run.sh reads-check` compares the qualified calls in that file with the public reads that `blood map --sig core/` reports, and fails if a read is missing. It also fails on a public function whose shape it does not recognize, and on a literal in that file that it cannot scan. Bridge tests check saved bytes after reads and refused calls. The same inventory covers command preparation, availability, selection reads and mark coverage. Phase 4 will check rendering against the same guarantee.

## Attributes

[Attributes](../core/model/attributes.blood) hold just the sorted vector of opaque names and [values](../core/model/value.blood) for a document, block, inline node or mark. The document and block each store their own optional language. The block stores its direction alongside it (ADR-013, ADR-045). `Name` validates kinds, marks and attribute names. `ExtensionName` wraps a validated dotted name so extension setters cannot write undotted names (ADR-026). `opaque_attributes` and `opaque_attribute` lend the list or a single value for names the owner does not define. The document keeps `dir` there. Without an explicit direction a block follows its text. Nodes and marks interpret neither `dir` nor `lang`, so both stay in their opaque vector. A missing block language inherits the document language. The model exposes explicit overrides so that changing the document language preserves the distinction (ADR-015, ADR-016). Lookups lend what they find as `Option<view T>`, which callers can pass on without copying.

Value constructors validate safe integers, unique map keys and depth (ADR-014). Containers own their children and cache depth. All values cache their canonical byte length. A list sums child lengths. A map also measures its own escaped keys. Neither traverses child subtrees to compute the length. `Value.view` lends the payload as an enum of borrowed strings and slices, in list order and sorted key order. The owning storage stays private, so callers cannot build it or depend on its container type, and a view cannot become a `Value`. The view does commit lists and maps to contiguous slices. `Value.get_view` finds a map key in O(log k) comparisons. The encoder merges core attributes into the sorted opaque attributes as it writes, taking linear time in output bytes without sorting or copying subtrees. Opaque attribute lookup takes O(log k) comparisons. Insertion and removal can shift O(k) entries.

## Extension registry

The application owns the [registry](../core/registry/registry.blood) and passes it to reads, transactions and commands (ADR-041, ADR-058). The registry holds five sorted vectors of specs and a sixth for [command hooks](../core/command/hook.blood). Specs retain equality. A stored function has no equality, so neither hooks nor the registry derive `Eq` (ADR-057). Lookups use binary search and lend the matching spec. A registration sorts its own k attributes in O(k log k) time and checks all rules before inserting. Insertion can shift the entire category. A block kind checks its attributes against the rules for every block. Registering a rule for every block searches the attributes of each registered block kind.

[Validation](../core/registry/validate.blood) borrows the document and registry, checks only registered rules and stops at the first [violation](extensions.md#validate-a-document) (ADR-042). It visits blocks in preorder with one reusable index path, bounded by 32 block levels. Each kind and mark lookup takes logarithmic time in its category. Each registered attribute costs a binary search in the owner's sorted attributes. For a fixed registry the work is linear in document size. Only a failure copies the path and any relevant registered names.

The registry depends on the model. The model and codec have no dependency on it. Both plain-text reads use [one traversal](../core/plain_text.blood) with an optional registry (ADR-043). A stored label wins. A missing label can cost one kind lookup, and writing the result costs time proportional to its byte length. The registry stores the command layer’s hook record. Registration, lookup and invocation of hooks live in the command layer (ADR-046).

## Text

The [text layer](../core/text/) depends only on the model (ADR-046). [Cluster reads](editing.md#grapheme-clusters) find the segment containing the byte offset, borrow a single run or copy just that segment once, and use Blood's UAX #29 implementation (ADR-049). Stepping back on the prefix finds a known boundary. Stepping forward from it on the full segment distinguishes a boundary from a scalar inside a cluster. Nodes end the search on either side. Work includes the inline elements through the segment, any copied bytes and the Unicode context needed for those steps. Extra space is constant for one run and linear in segment bytes for several.

[Host conversions](editing.md#host-offsets) scan the prefix in linear time and constant extra space (ADR-050). Counting UTF-16 units adds one per four-byte scalar to Blood's scalar count. A reverse lookup counts successive disjoint prefixes that fit the remaining units, examining an individual scalar when necessary. Neither operation builds a block string or maintains an index.

With 100,000 scalars on macOS arm64, release medians for a cluster read at the end were 11–12 ns for one ASCII run and 6.8–6.9 µs for 1,000. Repeating `aé中😀` gave 33–34 ns and 10.4–10.8 µs respectively. At the same offset on mixed text, converting bytes to UTF-16 and back took 18.5 and 17.0 µs as separate calls for one run, or 44.6 and 46.0 µs for 1,000 runs.

## Positions

A [position](editing.md) names a block by ID and survives changes to other blocks. The [editing layer](../core/edit/position.blood) uses the model's index to find the path and rejects positions below unrecognized ancestors (ADR-046, ADR-048). Recognized text blocks take UTF-8 byte offsets on scalar boundaries. Validation uses the same offset walk as model edits. `Block.text_len` counts the bytes without building the text. Unrecognized blocks take only `Before` and `After`, independently of the registry.

## Edits

The proof bridge continues to call [model edits](../core/model/edit.blood). These address one top-level block by zero-based index and use UTF-8 byte offsets on scalar boundaries (ADR-005). Ranges are half-open. Invalid edits leave the document unchanged. Edits check the block index first. Every change inside a block checks recognition next, even for empty edits and attribute setters. Removal can discard an inert subtree whole (ADR-028). Paragraph insertion then checks for a duplicate ID. Range edits check for inversion, then validate the start and end in order. Valid empty edits do nothing. Each node occupies three bytes. Both interior offsets fail the scalar boundary check. Insertions inherit the entire set of the containing run. At a boundary the run ending there wins, then the run starting there. A gap next to only nodes or in an empty paragraph gets an unmarked run. To edit a run in place, move its payload out with `std.mem.replace` and restore it after insertion.

Range edits move the elements into a new vector. Deletion discards covered nodes whole. A mark edit skips nodes, even their recognized marks. Only a split clones marks. Append each fragment to the preceding run when their marks match in full (ADR-035).

Attribute setters take validated values. Pass `.None` to clear an override or remove an extension, and `.Some(Value.null())` to store null. A block attribute edit checks the index before any change. New paragraphs have no attributes. Text and mark edits leave them untouched.

Applications can also address [steps](../core/edit/step.blood) by block ID and group them in an atomic [transaction](editing.md#steps-and-transactions) (ADR-052, ADR-053). Both entry points use the same model functions for changing one block and the running canonical length. Range steps also retain the original slice for undo. Restoring a slice joins matching neighbours and measures the result with the decoder's block size function.

The [working copy](../core/edit/draft.blood) borrows the document throughout the dry run. On the first write to a block it clones that top-level block. A B-tree map records working slots, nested IDs of restored subtrees and removed IDs. Other IDs resolve through the original index. Document attributes are copied on first change. The current top-level order is a linked list laid over the document's own. An ordered map holds the neighbours only of places next to a change, keyed by number instead of ID. Other blocks keep their original neighbours. Inserting, removing and finding the next sibling, which anchors the undo of a removal, each take a few lookups in that map. Each step checks the running byte count, accounting for commas using the current top-level count.

[Registered edits](../core/edit/registered.blood) use the same attribute validation as the registry on an owner created with its attributes, a block kind before the rules for every block. Setting or clearing an attribute looks up and checks the rule for that name alone, and a language or direction needs no rule (ADR-059). A violation present on load cannot veto any other edit. The transaction keeps the slot and step of each paragraph it creates. After the last step it checks those still in place against the rules for every block, before the selection. A registered top-level block accepts attribute edits but remains atomic. Inverses bypass registry checks and retain all structural checks.

A registered mark edit clips the selected slice, removes the named mark and joins equal neighbours before copying replacement attributes onto the remaining runs. This bounds copies of a large mark by the document limit. Nodes retain their own marks. Replacing the slice joins matching outside runs and measures the result. Node insertion uses the same slice operation. Node setters update the node, block and document sizes together.

After the final selection passes, commit swaps edited blocks into their original slots, moves any changed document attributes and sets the final length. If the order changed, it reads the inserted blocks off the list in final order and calls the model's splice once. Blocks inserted and removed again never reach the document. Commit has no remaining validation. A refusal or a call to `Transaction.check` simply discards the working copy.

[Editor state](../core/edit/state.blood) applies the supplied selection or maps both ends through the forward changes (ADR-054). A state inverse remembers whether to restore an absent selection. [Commands](../core/command/) share one builder and use the same cluster range as mark coverage. Both core and extension coverage use that range, skipping inline nodes. Block insertion also accepts an atomic selection and preserves both ends. Once a command builds its transaction, matching hooks inspect the original state and command in ascending name order. The first veto stops preparation or execution before any step runs. Availability calls preparation, which ends in the dry run. Running applies the built transaction once (ADR-055, ADR-056).

## Canonical byte count

The [size rules](../core/codec/size.blood) follow the [canonical encoding](format.md#canonical-form). Each document, block, node, opaque mark and value stores its encoded length privately. A mark set caches the sum of encoded opaque mark lengths. Its count, separators and core names take constant time to add. The decoder computes lengths from the decoded content as each container closes, including separators, escaped labels and optional members. A parent adds its direct children’s cached lengths without walking their descendants. This takes linear extra work in input bytes. Accepted input already bounds the output. Cloning copies the counts, and equal content has equal counts.

An edit validates its arguments and compares the old and new contributions to the document before committing either counts or content. The first field in an attribute object carries the wrapper and later fields add one comma each. The same rule accounts for element boundaries and the optional content array. Range preflight keeps the prior fragment’s source index and two projected bits to compare full sets without copying. Two fragments of the same run share their opaque marks, so only their projected bits need comparing. A surviving node clears that index. Splits count the repeated mark bytes and joins discard one wrapper and set. Public calls always pass the format limit. Tests pass smaller byte limits to the same private functions. A limit is never stored in the document.

| Operation | Work including size accounting |
| --- | --- |
| Insert a paragraph or remove a subtree | O(log n) to check for a duplicate on insertion. O(n) worst case for index updates and moves across n blocks. Size accounting is O(1) even on removal. |
| Insert text | Locate the offset in O(r) for r elements in the target block. Measure only the inserted bytes, then append or copy the affected run. Worst case O(r + inserted bytes + run bytes), independent of other blocks. |
| Add or remove a mark | O(r + bytes compared in mark sets) to count the resulting boundaries without measuring text. Commit adds the cost of copying split and joined fragments. |
| Delete text | Same boundary and commit work, plus a scan of deleted bytes for escaping. Deletion cannot increase the size. |
| Set or clear language or direction | O(1) for either owner. The tag length is bounded. |
| Set or clear an extension | O(log k) comparisons for k entries and O(k) worst-case shifts. The cached value lengths make the size check O(1). |
| Set or clear a registered mark | A constant number of passes over the block, plus mark comparisons, copied values and size measurement. |
| Insert a registered leaf or node | Sort k supplied attributes in O(k log k), validate the owner, then update the block index for a leaf or rebuild the target paragraph for a node. |
| Check a transaction | Sum of individual edits plus cloning each touched block once, changed document attributes once and the slices, values or subtrees saved for undo. For k tracked IDs, each lookup costs O(log(k + 1)) plus O(log n) on a miss. An insertion or removal also makes a constant number of O(log(k + 1)) lookups for its neighbours. |
| Apply a transaction | Check costs plus one swap per edited original block. If the order changed, one splice of O(n + k log(n + k)) for n blocks and k added or removed ones, descendants included. |
| Map a position | O(number of map entries + IDs in removed subtrees) worst case. No document walk. |
| Prepare or run a command | Selection reads and command construction, a scan of the hooks and the cost of matching callbacks, then check or apply respectively. Mark coverage visits inline elements through the selected range. |

On macOS arm64, a release probe inserted one ASCII character at the midpoint. The medians below time only the call, excluding the deletion that resets each sample. The node case inserts between two nodes.

| Paragraph | Model insertion | Document apply | Transaction check | Command run | Availability |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100,000 ASCII characters | 4.75 µs | 6.25 µs | 10.13 µs | 6.88 µs | 10.21 µs |
| 100,000 inline nodes | 0.65 ms | 3.21 ms | 3.33 ms | 3.65 ms | 3.94 ms |

Transactions with many structural steps grow about linearly. The medians below come from the same machine in release mode and include cloning the starting document (0.33 ms at 10,000 paragraphs).

| One transaction | 2,500 blocks | 5,000 blocks | 10,000 blocks |
| --- | ---: | ---: | ---: |
| Remove every block, first to last | 1.2 ms | 2.4 ms | 4.9 ms |
| Apply the inverse of that | 1.4 ms | 3.0 ms | 6.7 ms |
| Insert registered leaves into an empty document | 1.4 ms | 3.0 ms | 6.5 ms |

A single insertion or removal in the middle of 10,000 blocks takes about 0.19 or 0.17 ms, mostly moving blocks.

Discarding owned data also costs the time to release its allocations. The [invariant tests](../core/invariants_tests.blood) compare stored counts with actual writer output at every level and independently enforce the document limit.
