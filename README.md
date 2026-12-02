# Nonogram Solver — exact line solving, probing, and search

[![make.fun bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/alwi-betcoin/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/alwi-betcoin/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

Entry for the make.fun bounty [Build the best nonogram solver, 2 December 2026](https://make.fun/bounty/nonogram-solver-01-run-20261202): a program that answers all 10 puzzles of a set in one run.

## Strategy

Line solving alone cannot finish these puzzles (the generator keeps only
puzzles it leaves unsolved), so the solver layers three exact techniques:

- **Line solving**: each row and column is solved exactly by a
  forward/backward dynamic program over its block placements; every cell all
  placements agree on is fixed, and the process repeats to a fixed point.
- **Probing**: every still-unknown cell is tried both filled and empty with
  full propagation; a value that contradicts is ruled out, and cells both
  trials agree on are fixed. This is what the house baseline (line solving
  plus at most 100 shallow, non-nested guesses) does not do.
- **Search**: depth-first backtracking over the most constrained line
  (fewest unknown cells), branching filled first, with full propagation at
  every node.

The search budget is counted in line solves, never in wall-clock time, so
two runs produce byte-identical output. A puzzle still unsolved when the
budget runs out is answered with its best partial grid, so every instance
is always answered in the stated format.

On the practice set the solver scores **600,000 / 1,000,000** (6 of 10
puzzles solved: i001–i006; i007–i010 are 60–70-side random puzzles whose
every line holds over 100,000 placements, beyond exact search in budget),
in about 13 s of the 60 s wall per execution, with both executions
byte-identical. The house baseline (line-guess 1.0.0) scores 200,000 on
the same set.

## Layout

- `main.ts` — the solver (Node 22, TypeScript, standard library only).

Run locally with the kit: `node cli/makefun.mjs grade-local --kit . --bot <this repo> --driver process`.
