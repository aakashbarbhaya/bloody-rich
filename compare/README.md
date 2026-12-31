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

Word, cluster and decode reads use Blood’s batch statistics. For edits, the benchmark
times only the action within each iteration, checks the result and resets outside that timer.
Blood can call the benchmark separately to obtain a checksum. Each such invocation
collects at least 24 observations, sorts the last 21 and returns median × 1,000,000,000 + p95 in nanoseconds
as the checksum. The default Bencher timing for those rows includes the reset.
