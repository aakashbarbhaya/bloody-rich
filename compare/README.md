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

The web adapter loads an ABI 3 session for each trial. It sets the selection with UTF-8
offsets and exercises commands and history. For paste it sends eight insertions and
seven splits. For undo it checks the history after each group until the trial reaches
its starting document. The four adapters must report the same actions. The harness
compares saved text, marks, link destinations and block kinds outside each timer.

The native stories keep the paragraph, bold and italic inputs of earlier runs.
Setup applies any extra marks or block kinds before timing. The short note needs
eight extra items for the ten-item indent and outdent trials. The bulk indent
selection starts after one additional parent. Code conversion replaces a hard
break between two letters. Undo checks the exact history weight and original document.
The toolbar timer covers five mark reads and one link read together. Its short
selection crosses a bold boundary in a 100,000-character paragraph with 1,000 runs.

For a baseline, export the old commit into a temporary directory with `git archive`.
Copy the original native harness there and add the current `bench_encode_near_limit`
and `bench_report_key` functions. Keep only the benchmark entry points shared by the
two versions that you want to compare. Run the same release command in that copy.

```sh
blood --json bench --samples 21 --min-ms 1 --warmup-ms 5
```
