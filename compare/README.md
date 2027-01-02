Development comparison only. It gates nothing and ships with neither the editor nor the playground.
Build once with `playground/build.sh`, then use Node 26 and npm from the repository root.
```sh
compare/run.sh size
compare/run.sh model
compare/run.sh clipboard
compare/run.sh all
```
Packages and JSON results go to `${BLOODYRICHTEXT_COMPARE_HOME:-${TMPDIR:-/tmp}/bloodyrichtext-compare}` outside the checkout.
The lead records results in [the comparison](../docs/comparison.md).

Run `compare/run.sh engine` from the repository root with Blood 0.0.26 and Node 26.
It needs neither npm packages nor a playground build. The script copies the core and
[benchmarks](engine/bench.blood) to a temporary workspace in the comparison folder.
It runs `blood --json bench` in native release mode, saves `engine.json` and prints
one Markdown table of medians and p95s. The core in the checkout never includes the bench functions.

Word and cluster reads and the near-limit document codec use Blood’s batch statistics. For commands, interchange and toolbar reads, the benchmark
times only the action within each iteration, checks the result and resets outside that timer.
Blood can call the benchmark separately to obtain a checksum. Each such invocation
collects at least 24 observations, sorts the last 21 and returns median × 1,000,000,000 + p95 in nanoseconds
as the checksum. The two read timers ending in `_batch` keep the full 128-call
interval until the table divides it. This avoids truncating a short read to zero.
The default Bencher timing for those rows includes the reset.

The web adapter loads an ABI 7 session for each trial. It sets the selection with UTF-8
offsets and exercises commands and history. For the historical 500-word insertion it sends eight insertions and
seven splits. For undo it checks the history after each group until the trial reaches
its starting document. Only the Bloody Rich Text adapter also times a key followed by taking its change and reading save status. All four adapters must report the same remaining actions. The harness
compares saved text, marks, link destinations and block kinds outside each timer.

The clipboard run needs Chrome (or set `CHROME_BIN` to its executable). It bundles the
browser trials with the pinned packages and the built bridge, then runs them in one
disposable tab. It never requests clipboard access. The input is the article exported
as HTML through ABI 7. Paste offers only that HTML. Copy starts from the article in
each editor, selected in full. Where possible the harness also imports the HTML and
exports it again. Slate React supplies selection copy but needs app code to import
general HTML. The editor runs in a mounted view for Quill, ProseMirror and Slate.
Lexical uses discrete updates. Bloody Rich Text runs through the page bridge with no view.

Each trial checks the text outside the timer, ignoring whitespace because separators
vary. HTML outputs must include a heading, a link and a list item. Private formats
must be present where supported. The checks guard against timing an empty result.
The host proofs test exact bytes. Chrome’s clock has coarse resolution, so each
Bloody Rich Text paste sample averages eight blank sessions. The harness also
pastes four and sixteen copies of the article and the 25,000-word report. It writes
all samples in milliseconds and Chrome’s version to `clipboard.json`.

The native stories keep the paragraph, bold and italic inputs of earlier runs.
Setup applies any extra marks or block kinds before timing. The short note needs
eight extra items for the ten-item indent and outdent trials. The bulk indent
selection starts after one additional parent. Code conversion replaces a hard
break between two letters. Undo checks the exact history weight and original document.
The toolbar timer covers five mark reads, one link read and permission checks for
all thirteen core features together. Its short
selection crosses a bold boundary in a 100,000-character paragraph with 1,000 runs.

The instance trials use the same caret for the state, editor and restricted key.
Each disabled-command sample averages 128 refused bold toggles. Alternating insertions
and deletions leave the report unchanged with 100 undo entries before the host edit.
Whole-value updates receive a fresh copy outside the timer. The changed value
replaces one byte in the final paragraph, preserving the length and block count.
The equal update includes dropping its argument. The changed update returns the
previous document, which the caller drops after timing.

The original single-key and sentence trials start with empty queues. The full-queue
trial inserts and deletes 32 times and clears history before timing the next key.
Draining and running the host loop use the same starting text, caret and empty
history with an empty queue. The host loop includes checking the debounce timer.
One take is averaged over eight independent full queues. The controller-only
timers average 128 prepared controllers per sample. The recording inputs come
from a real key and a real host insertion. Snapshot and encode use the same
document with no host name and compare the resulting bytes outside the timer.

The recovery trials use the same three stories with account `owner`, document
`notes` and base `r1`. Time wrapping a prepared snapshot and taking one
inside the timer separately. Compare loading the bare bytes with decoding the
whole draft. Matching verdicts and rebases to `r2` use 128 prepared inputs.
The save and rebase rows use short inline revisions. The allocation test in
[`controller_tests.blood`](../core/save/controller_tests.blood) moves owned
heap-backed revisions. Read-only refusal batches 128 insertions at the same
caret as the writable key.

The interchange trials prepare the selection, fragment, HTML and envelope
outside the timer. Import reads the writer’s own output. The hostile page
repeats a paragraph with nested marks, an unsafe link, references and a script.
Copy selects either the report or “garden” in its middle paragraph. Paste takes
one flavour of that word into the middle of the article or the whole article
as an envelope into a blank editor. The article policy disables just bold.
Each trial checks its output outside the timer.

The ABI 6 baseline is the saved run at `cd969df`. For shared rows whose
medians moved by more than 20%, export `c6afd89` with `git archive` and use
each tree’s own harness. Run only those rows three times on each tree,
alternating trees. Compare the middle median on each side. The native command is

```sh
blood --json bench --samples 21 --min-ms 1 --warmup-ms 5
```

Use the middle median and the p95 from that run together. For a row still
more than 20% slower under load, take seven more alternating pairs for that
row. Keep the initial values and all repeats so readers can see the spread.
