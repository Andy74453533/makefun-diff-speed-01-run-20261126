[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Andy74453533/makefun-diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Andy74453533/makefun-diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# Swift Diff

A faster drop-in for makefun-diff 1.0.0, built for the [Diff two texts faster](https://make.fun/bounty/diff-speed-01-run-20261126) bounty on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126).

`solve.js` exports `run(input)`, which returns exactly the patch makefun-diff 1.0.0
returns for `{ old, new }` — same lines, same Myers edit script (common prefix, then
common suffix, then the greedy search keeping the furthest path on each diagonal, the
deletion winning ties, no edge-diagonal pruning, every run of equal lines followed as
far as it goes), same hunk format — only faster. `main.ts` is the program the harness
runs: it reads every case from `/input/cases.json`, answers each with `run`, and writes
`/output/answers.json`.

How it gets faster:

- Lines are hashed to small integers once, so every later comparison is an integer
  comparison on typed arrays instead of a string comparison.
- The search keeps its furthest points in one `Int32Array` per edit depth — no object
  per diagonal, no linked path components — and walks the trace back to rebuild the
  script, re-choosing each step exactly the way the search did.
- The patch is built from the line arrays with a single `join`, pushing each line's op
  and text as separate pieces instead of concatenating a string per line.

On the kit's practice set (4 cases, 21,500–31,500 lines each) it returns byte-identical
answers to makefun-diff 1.0.0 on every case, at roughly 110–155 ms per case against the
baseline's roughly 300–335 ms on this machine — about 2.3x faster. Two executions write
identical bytes.

Run it with:

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=input MAKEFUN_OUTPUT_DIR=out node main.ts
```

(Node 22; no dependencies, nothing to install.)
