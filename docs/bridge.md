# Bridge proof

Proof ABI **2** is unstable until Phase 4 (ADR-017, ADR-018). The [document format](format.md) has its own version. The [desktop program](../proof/desktop/main.blood) calls the core directly. The [JavaScript](../proof/wasm.mjs) and [C](../proof/native.c) hosts exercise the same [exports](../bridge/exports.blood).

No [extension registry](extensions.md) call crosses proof ABI 2.

## Run from the workspace root

Use Blood 0.0.26. The runner builds offline under `dist/proof/<target>/` once the toolchain is installed, applies the [fixture edits](../proof/fixture/README.md) and checks the exact output bytes. Each host then loads the [cluster document](../proof/fixture/clusters.json), checks the [offset table](../proof/fixture/clusters-expected.json) and the unrecognized second block, and compares the saved bytes with the input (ADR-051). JavaScript also checks the UTF-16 column against its own string. A mismatch exits nonzero.

```sh
proof/run.sh desktop
proof/run.sh node
proof/run.sh bun
proof/run.sh native
proof/run.sh native-asan
proof/run.sh header-check
proof/run.sh reads-check
```

`header-check` builds nothing. It checks which constant declarations [header.awk](../proof/header.awk) copies into the C header and which it refuses. `reads-check` builds nothing either. It tests [reads-check.awk](../proof/reads-check.awk) on small samples, then uses it to check that the [read tests](../core/reads_tests.blood) call every public read of the core.

These release proofs ran on macOS arm64 with Xcode clang, Node 26.13.0 and Bun 1.4.4. Wasm uses Homebrew LLD 23.1.8. The runner keeps a `BLOOD_WASM_LD` you set, otherwise uses the Homebrew linker if it is installed, otherwise lets `blood` find `wasm-ld` on `PATH`. Set the variable only when `wasm-ld` is not on `PATH` or an older one shadows it, such as the Android NDK's. The native library is a test of the C boundary. See the [platform matrix](platforms.md) for Linux, Rosetta, browser and mobile commands, prerequisites and results.

The [runner](../proof/run.sh) uses these builds. The native step generates the header alongside each library so declarations stay current. It adds the constants from [status.blood](../bridge/status.blood) inside the include guard before compiling the host.

```sh
mkdir -p dist/proof/{desktop,node,native}
blood build bloodyrichtext_desktop.main --offline --release -o dist/proof/desktop/desktop
blood build bloodyrichtext_bridge --offline --release --target wasm32-unknown-unknown \
  --emit cdylib -o dist/proof/node/bloodyrichtext.wasm
out=dist/proof/native
blood build bloodyrichtext_bridge --offline --release --emit cdylib \
  --emit-header "$out/bloodyrichtext.h" -o "$out/libbloodyrichtext.dylib"
awk -f proof/header.awk bridge/status.blood "$out/bloodyrichtext.h" > "$out/combined.h"
mv "$out/combined.h" "$out/bloodyrichtext.h"
clang -std=c11 -O2 -Wall -Wextra -Werror proof/native.c -I"$out" -L"$out" \
  -lbloodyrichtext -Wl,-rpath,@loader_path -o "$out/native"
```

## Calls

Each call returns an `int32_t` status. All pointers belong to the caller and are borrowed only during the call. Input and output lengths count bytes. Strings have no terminator and may contain NUL. Only the outcomes listed here write outputs.

| Function | Contract |
| --- | --- |
| `bloodyrichtext_abi_version(version)` | Write 2 to a `uint32_t` and return 1 (`OK`). |
| `bloodyrichtext_load(json_ptr, json_len, handle, offset)` | On success write a new nonzero `uint64_t` handle. On a decode error write only the zero-based byte offset as `uint64_t`. On status 6 write neither. |
| `bloodyrichtext_insert_text(handle, block, offset, text_ptr, text_len)` | Insert validated UTF-8. An empty insertion still checks the position. |
| `bloodyrichtext_add_mark(handle, block, start, end, mark)` | Add a mark to [start, end), preserving other marks and skipping inline nodes. |
| `bloodyrichtext_remove_mark(handle, block, start, end, mark)` | Remove a mark from [start, end), preserving other marks and skipping inline nodes. |
| `bloodyrichtext_host_offset(handle, block, offset, unit, result)` | Convert a UTF-8 byte offset to host units. |
| `bloodyrichtext_byte_offset(handle, block, units, unit, result)` | Convert a host offset to UTF-8 bytes. |
| `bloodyrichtext_cluster_boundary(handle, block, offset, direction, result)` | Find a cluster boundary in UTF-8 bytes. |
| `bloodyrichtext_save_length(handle, length)` | On success write the current canonical JSON byte count to a `uint64_t`. |
| `bloodyrichtext_save(handle, out_ptr, out_len, written)` | On success copy the canonical JSON and write the byte count to a `uint64_t`. Leave spare bytes untouched. A short or zero capacity returns 5 and changes neither output. |
| `bloodyrichtext_free(handle)` | Release the document once. Later calls with that handle, including another free, return 2. |

Handles, block indices and positions use `uint64_t`. Block indices are zero-based and address top-level blocks only. The core refuses edits inside an unrecognized block before validating offsets or ranges. Positions are UTF-8 byte offsets on scalar boundaries within that block. Count each inline node as the three UTF-8 bytes of U+FFFC, regardless of the label length. A position inside one gives status 203. Mark IDs use `uint32_t`, with `BLOODYRICHTEXT_MARK_BOLD` = 1 and `BLOODYRICHTEXT_MARK_ITALIC` = 2. Input pairs are `const uint8_t *` and `size_t`. The output pair is `uint8_t *` and `size_t`.

The three [text reads](editing.md#grapheme-clusters) work on unrecognized blocks too. They take a `uint64_t` offset, a `uint32_t` unit or direction and a writable `uint64_t *result`. Only success writes the result. The document stays unchanged. Prefix these constants with `BLOODYRICHTEXT_` in C.

| Selector | Values |
| --- | --- |
| Unit | `UNIT_UTF16` (1) counts UTF-16 code units. `UNIT_SCALARS` (2) counts Unicode scalars. A node counts as one in either. |
| Direction | `DIRECTION_FLOOR` (1) and `DIRECTION_CEIL` (2) include the given boundary. `DIRECTION_PREVIOUS` (3) and `DIRECTION_NEXT` (4) move strictly, staying at 0 or the block length when there is nowhere to go. |

Reads check the handle (2), unit (7) or direction (8), block index (200), then offset. Past the end gives 202. A byte inside a scalar or node, or a UTF-16 offset between surrogate halves, gives 203. A scalar boundary inside a cluster is valid. Marks leave clusters intact and inline nodes stand alone.

For edits, check the handle first, then text encoding or mark ID, then [core edit rules](../core/model/edit.blood). Failed edits leave the document unchanged. Load follows [decoder precedence](format.md#error-precedence), including malformed JSON for invalid UTF-8 within a string and trailing content for junk after a complete value. The [decoder](../core/codec/decode.blood) specifies offsets. The proof bridge calls strict `decode`. A newer version returns 129 and an older one returns 130, each with the offset of the first digit. Neither publishes a handle. Keep the original bytes and offer an application update for a newer document.

Query the length, allocate that many bytes and call save without editing between calls. Each call encodes the current document independently. After status 5, query again. There is no retained snapshot or buffer to release.

## Lifetime and host obligations

Keep a handle within its library or Wasm instance and free it before unloading. A handle identifies one generation of a shared `std.hot` box. Copying the number gives no extra ownership. Serialize calls on each handle, including reads and disposal, and avoid re-entry. Native callers may hand off between threads after a call completes. Shared boxes allow this and grant exclusive access during a borrow. Thread-pinned boxes would refuse the second thread. An already borrowed handle also returns 2. Wasm runs on one thread.

On native threads, call `blood_thread_enter()` before using the library and `blood_thread_leave()` when finished. The runtime's own `blood_thread_enter()` returns 0 on success, unlike the bridge calls.

**A zero status means the call did not complete.** The bridge never returns 0 itself. A native library returns it when a call traps, and C hosts can compare against `BLOODYRICHTEXT_CALL_NOT_COMPLETED`. Read `blood_last_trap_code()` immediately on the same thread to learn why. It is nonzero after a trap and zero after the next call that completes. Do not trust any output of a call that did not complete.

In Wasm, a wrapper trap or an out-of-bounds access throws `WebAssembly.RuntimeError` instead of returning a status. The exception is the only signal: there is no trap-code query, and later calls do not clear the internal record behind `__blood_last_trap_ptr`. Passing a JavaScript `Number` for a 64-bit argument throws `TypeError` before the call enters Wasm, which is harmless.

Treat a Wasm trap as a host bug and replace the instance: save nothing from it, create a new one and reload from the last bytes saved before the trap. An instance often keeps working after one trap, and the proof checks that it does after a refused call, but two measured limits mean a host must not depend on it:

- Each trap can leak stack space in the instance. A loop of null-pointer calls broke every later call after about 7,000 traps.
- An out-of-bounds text pointer traps while the document is borrowed. That handle then returns 2 for good and cannot be freed.

The entry wrapper can trap before any status is computed. Supply non-null, aligned, writable scalar outputs even on failure paths. A null byte pointer is valid only with length zero. Keep every writable range disjoint from all other arguments, including the other scalar output. The wrappers trap on null scalar pointers, null nonempty slices, lengths that wrap the address space and overlapping arguments involving a write. The host must also supply live storage for the full range, keep input bytes immutable and grant exclusive output access throughout. Invalid addresses and concurrent memory access can crash a host.

In Wasm call `__wasm_call_ctors` once if exported. Use `blood_alloc(n, 16) >>> 0` for scratch memory, check for zero and pair each allocation with `blood_free(ptr, n)`. Pointers and lengths are wasm32 numbers. Use BigInt for 64-bit arguments and little-endian `DataView` reads for outputs. Recreate views after possible memory growth.

## Status numbers

Prefix the names below with `BLOODYRICHTEXT_` in C. Compare with `OK` rather than testing for zero or nonzero. Exhaustive matches require a decision for each new core error. The [tests](../bridge/status_tests.blood) pin the assignments. Status 6 covers a refused box allocation or a full handle table. General process or Wasm memory exhaustion remains a runtime limit.

| Number | Name | Meaning or core case |
| --- | --- | --- |
| 0 | `CALL_NOT_COMPLETED` | Reserved. The bridge never returns it |
| 1 | `OK` | Success |
| 2 | `INVALID_HANDLE` | Unknown, freed or busy handle |
| 3 | `INVALID_UTF8` | Invalid insertion bytes |
| 4 | `INVALID_MARK` | Unknown numeric mark |
| 5 | `BUFFER_TOO_SMALL` | Insufficient save capacity |
| 6 | `HANDLE_UNAVAILABLE` | Could not publish the document |
| 7 | `INVALID_UNIT` | Unknown numeric host unit |
| 8 | `INVALID_DIRECTION` | Unknown numeric cluster direction |
| 100 | `DECODE_MALFORMED_JSON` | `MalformedJson` |
| 101 | `DECODE_LONE_SURROGATE` | `LoneSurrogate` |
| 102 | `DECODE_TRAILING_CONTENT` | `TrailingContent` |
| 103 | `DECODE_WRONG_TYPE` | `WrongType` |
| 104 | `DECODE_MISSING_MEMBER` | `MissingMember` |
| 105 | `DECODE_UNKNOWN_MEMBER` | `UnknownMember` |
| 106 | `DECODE_DUPLICATE_KEY` | `DuplicateKey` |
| 107 | `DECODE_WRONG_FORMAT` | `WrongFormat` |
| 108 | `DECODE_INVALID_VERSION` | `InvalidVersion` |
| 110 | `DECODE_INVALID_ID` | `InvalidId` |
| 111 | `DECODE_DUPLICATE_ID` | `DuplicateId` |
| 112 | `DECODE_EMPTY_OPTIONAL` | `EmptyOptional` |
| 114 | `DECODE_INVALID_NAME` | `InvalidName` |
| 115 | `DECODE_INVALID_DIRECTION` | `InvalidDirection` |
| 116 | `DECODE_INVALID_LANGUAGE` | `InvalidLanguage` |
| 117 | `DECODE_INVALID_NUMBER` | `InvalidNumber` |
| 118 | `DECODE_VALUE_TOO_DEEP` | `ValueTooDeep` |
| 121 | `DECODE_DUPLICATE_MARK` | `DuplicateMark` |
| 122 | `DECODE_MARK_ORDER` | `MarkOrder` |
| 123 | `DECODE_EMPTY_RUN` | `EmptyRun` |
| 124 | `DECODE_ADJACENT_EQUAL_MARKS` | `AdjacentEqualMarks` |
| 125 | `DECODE_DOCUMENT_TOO_LARGE` | `DocumentTooLarge` |
| 126 | `DECODE_JSON_TOO_DEEP` | `JsonTooDeep` |
| 127 | `DECODE_BLOCK_TOO_DEEP` | `BlockTooDeep` |
| 128 | `DECODE_UNEXPECTED_MEMBER` | `UnexpectedMember` |
| 129 | `DECODE_NEWER_VERSION` | `NewerVersion` |
| 130 | `DECODE_OLDER_VERSION` | `OlderVersion` |
| 200 | `EDIT_BLOCK_OUT_OF_RANGE` | `BlockOutOfRange` |
| 201 | `EDIT_DUPLICATE_ID` | `DuplicateId` |
| 202 | `EDIT_OFFSET_OUT_OF_RANGE` | `OffsetOutOfRange` |
| 203 | `EDIT_NOT_SCALAR_BOUNDARY` | `NotScalarBoundary` |
| 204 | `EDIT_INVERTED_RANGE` | `InvertedRange` |
| 205 | `EDIT_DOCUMENT_TOO_LARGE` | `DocumentTooLarge` |
| 206 | `EDIT_UNRECOGNIZED_BLOCK` | `UnrecognizedBlock` |

Statuses 109 (`DECODE_UNSUPPORTED_VERSION`), 113 (`DECODE_UNKNOWN_ATTRIBUTE`), 119 (`DECODE_UNKNOWN_BLOCK`) and 120 (`DECODE_UNKNOWN_MARK`) are retired and will never be reused. The reader now keeps well-formed names it does not define.

Edit status 201 reserves the core's duplicate paragraph ID error. ABI 2 has no paragraph insertion operation.
