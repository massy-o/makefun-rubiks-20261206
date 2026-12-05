# Rubik's Cube Solver — make.fun entry

[![Competition](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/massy-o/makefun-rubiks-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/massy-o/makefun-rubiks-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

An entry for make.fun's [Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) bounty ($150 in USDC).

`main.ts` is a two-phase Rubik's Cube solver written from first principles in
plain TypeScript (Node 22, built-in modules only). Phase 1 brings the cube
into the subgroup G1 = \<U, D, R2, F2, L2, B2\> (edges oriented, corners
oriented, slice edges in the slice); phase 2 finishes inside G1. Both phases
are IDA* searches over cubie coordinates with BFS pruning tables built at
startup. On top of the first solution, a deterministic deepening loop
enumerates phase-1 endpoints at every split of a shrinking total-length
target, and the whole search is repeated on the inverse cube; the shorter
result wins. All limits are fixed node budgets, never the clock, so repeated
runs produce byte-identical answers.

## Run

The program answers every instance of a set in one run: it reads
`/input/<id>/cube.txt` (or `$MAKEFUN_INPUT_DIR`) and writes
`/output/<id>/solution.txt` (or `$MAKEFUN_OUTPUT_DIR`).

```
node main.ts
```
