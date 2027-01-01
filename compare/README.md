Development comparison only. It gates nothing and ships with neither the editor nor the playground.
Build once with `playground/build.sh`, then use Node 26 and npm from the repository root.
```sh
compare/run.sh size
compare/run.sh model
compare/run.sh all
```
Packages and JSON results go to `${BLOODYRICHTEXT_COMPARE_HOME:-${TMPDIR:-/tmp}/bloodyrichtext-compare}` outside the checkout.
The lead records results in [the comparison](../docs/comparison.md).

Run `compare/run.sh engine` from the repository root with Blood 0.0.26 and Node 26.
It needs neither npm packages nor a playground build. The script copies the core and
[benchmarks](engine/bench.blood) to a temporary workspace in the comparison folder.
It runs `blood --json bench` in native release mode, saves `engine.json` and prints
one Markdown table of medians and p95s. The core in the checkout never includes the bench functions.

Word and cluster reads, decoding and encoding use Blood’s batch statistics. For commands and toolbar reads, the benchmark
times only the action within each iteration, checks the result and resets outside that timer.
Blood can call the benchmark separately to obtain a checksum. Each such invocation
collects at least 24 observations, sorts the last 21 and returns median × 1,000,000,000 + p95 in nanoseconds
as the checksum. The default Bencher timing for those rows includes the reset.

The web adapter loads an ABI 5 session for each trial. It sets the selection with UTF-8
offsets and exercises commands and history. For paste it sends eight insertions and
seven splits. For undo it checks the history after each group until the trial reaches
its starting document. Only the Bloody Rich Text adapter also times a key followed by taking its change and reading save status. All four adapters must report the same remaining actions. The harness
compares saved text, marks, link destinations and block kinds outside each timer.

The native stories keep the paragraph, bold and italic inputs of earlier runs.
Setup applies any extra marks or block kinds before timing. The short note needs
eight extra items for the ten-item indent and outdent trials. The bulk indent
selection starts after one additional parent. Code conversion replaces a hard
break between two letters. Undo checks the exact history weight and original document.
The toolbar timer covers five mark reads, one link read and permission checks for
all thirteen core features together. Its short
selection crosses a bold boundary in a 100,000-character paragraph with 1,000 runs.

The instance trials use the same caret for the state, editor and restricted key.
Each refusal sample averages 128 disabled bold toggles. Alternating insertions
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

For the ABI 4 baseline, export `b9132bd` into a temporary directory with
`git archive`. Run `compare/run.sh engine` and `playground/build.sh` there using
that revision’s harness. Choose a separate comparison folder to keep both results.
The native command in both runs is

```sh
blood --json bench --samples 21 --min-ms 1 --warmup-ms 5
```

If a shared median moves more than 20% in either direction, time that row
three more times on each tree, alternating the trees. Use the middle median
and the p95 from that run together. Keep the initial values and all six
rerun medians so another reader can see the spread.
