// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Node 22, built-in modules only, fully deterministic: every budget is
// counted in line solves, never in wall-clock time, so two runs agree byte
// for byte. Strategy: exact DP line solving to a fixed point, then full
// probing (each unknown cell tried both ways), then depth-first search that
// branches on a whole line — trying each feasible placement of the most
// constrained line — with single-cell branching as a fallback. A puzzle
// still unsolved when the budget runs out is answered with its best partial
// grid, so every instance is always answered in the stated format.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// Deterministic work budgets, counted in line solves (one solveLine call).
// Practice puzzles either collapse quickly or not at all, so a modest cap
// per puzzle keeps the whole set far inside the 60 s wall on one CPU.
const WORK_PER_PUZZLE = 150000;
const WORK_TOTAL = 900000;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Scratch space reused by every line solve, sized to the longest line seen.
const scratch = {
  fwd: new Uint8Array(0),
  bwd: new Uint8Array(0),
  canEmpty: new Uint8Array(0),
  fillMark: new Int32Array(0),
  empPre: new Int32Array(0),
  filPre: new Int32Array(0),
};

function ensureScratch(L, k) {
  if (scratch.fwd.length < (k + 1) * (L + 1)) scratch.fwd = new Uint8Array((k + 1) * (L + 1));
  if (scratch.bwd.length < (k + 1) * (L + 2)) scratch.bwd = new Uint8Array((k + 1) * (L + 2));
  if (scratch.canEmpty.length < L) scratch.canEmpty = new Uint8Array(L);
  if (scratch.fillMark.length < L + 1) scratch.fillMark = new Int32Array(L + 1);
  if (scratch.empPre.length < L + 1) scratch.empPre = new Int32Array(L + 1);
  if (scratch.filPre.length < L + 1) scratch.filPre = new Int32Array(L + 1);
}

/**
 * Solve one line exactly against its clue: every placement of the blocks
 * consistent with the known cells is weighed, and `out` receives the cells
 * every placement agrees on (UNKNOWN where placements disagree). Returns
 * false when no placement fits (contradiction).
 */
function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  ensureScratch(L, k);
  const { fwd, bwd, canEmpty, fillMark, empPre, filPre } = scratch;
  for (let i = 0; i < L; i++) {
    empPre[i + 1] = empPre[i] + (line[i] === EMPTY ? 1 : 0);
    filPre[i + 1] = filPre[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => empPre[b] - empPre[a] === 0;
  const noFilled = (a, b) => filPre[b] - filPre[a] === 0;

  // fwd[j * (L+1) + i]: blocks 0..j-1 fit inside [0, i).
  const W1 = L + 1;
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  // Boundary entries the recurrence reads but never writes: no block fits
  // in zero cells, so they must be 0 (the scratch buffers are reused).
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = 0;
      if (fwd[base + i - 1] === 1 && line[i - 1] !== FILLED) ok = 1;
      else {
        const s = i - len;
        if (s >= 0 && noEmpty(s, i)) {
          if (j === 1) ok = fwd[s] === 1 ? 1 : 0;
          else if (s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1) ok = 1;
        }
      }
      fwd[base + i] = ok;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  // bwd[j * (L+2) + i]: blocks j..k-1 fit inside [i, L).
  const W2 = L + 2;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  // Boundary: with blocks still to place, no cells left means no fit.
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = 0;
      if (line[i] !== FILLED && bwd[base + i + 1] === 1) ok = 1;
      else {
        const e = i + len;
        if (e <= L && noEmpty(i, e)) {
          if (j === k - 1) ok = bwd[k * W2 + e] === 1 ? 1 : 0;
          else if (e < L && line[e] !== FILLED && bwd[next + e + 1] === 1) ok = 1;
        }
      }
      bwd[base + i] = ok;
    }
  }

  // A cell may be empty when some split of the blocks leaves it uncovered.
  for (let c = 0; c < L; c++) {
    canEmpty[c] = 0;
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  // A cell is forced filled when a block placement covering it is feasible.
  fillMark.fill(0, 0, L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right =
        j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  for (let x = 0; x < W; x++) {
    if (!same(lineClue(Array.from({ length: H }, (_, y) => grid[y * W + x])), cols[x])) return false;
  }
  return true;
}

// Buffers reused by every lineSolve call. They are sized to the largest
// puzzle seen, so every use goes through a subarray of exactly the current
// line's length: solveLine reads line.length, and stale cells past it would
// corrupt the solve.
const lsBuf = {
  rowDirty: new Uint8Array(0),
  colDirty: new Uint8Array(0),
  rowBuf: new Int8Array(0),
  rowOut: new Int8Array(0),
  colBuf: new Int8Array(0),
  colOut: new Int8Array(0),
};

function ensureLs(W, H) {
  if (lsBuf.rowDirty.length < H) lsBuf.rowDirty = new Uint8Array(H);
  if (lsBuf.colDirty.length < W) lsBuf.colDirty = new Uint8Array(W);
  if (lsBuf.rowBuf.length < W) {
    lsBuf.rowBuf = new Int8Array(W);
    lsBuf.rowOut = new Int8Array(W);
  }
  if (lsBuf.colBuf.length < H) {
    lsBuf.colBuf = new Int8Array(H);
    lsBuf.colOut = new Int8Array(H);
  }
}

/**
 * Line solving to a fixed point on `grid` (changed in place), starting from
 * the dirty lines given (all of them by default). Work is counted in line
 * solves and capped by `budget`; hitting it stops with status 'stuck'.
 */
function lineSolve(puzzle, grid, budget, state, dirtyRows, dirtyCols) {
  const { width: W, height: H, rows, cols } = puzzle;
  ensureLs(W, H);
  const rowDirty = dirtyRows ?? lsBuf.rowDirty.subarray(0, H).fill(1);
  const colDirty = dirtyCols ?? lsBuf.colDirty.subarray(0, W).fill(1);
  const rowBuf = lsBuf.rowBuf.subarray(0, W);
  const rowOut = lsBuf.rowOut.subarray(0, W);
  const colBuf = lsBuf.colBuf.subarray(0, H);
  const colOut = lsBuf.colOut.subarray(0, H);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++state.work > budget) return 'stuck';
      if (!solveLine(rowBuf, rows[y], rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++state.work > budget) return 'stuck';
      if (!solveLine(colBuf, cols[x], colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

/** Line solving with one cell set, on a copy: the copy and its status. */
function trial(puzzle, grid, cell, value, budget, state) {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = puzzle;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[(cell / W) | 0] = 1;
  dc[cell % W] = 1;
  const status = lineSolve(puzzle, g, budget, state, dr, dc);
  return { grid: g, status };
}

/**
 * Probing on `grid` (changed in place): line solving, then every unknown
 * cell tried filled and empty; a value that contradicts is ruled out, the
 * cells both trials agree on are set, and it repeats until a full pass
 * moves nothing.
 */
function probe(puzzle, grid, budget, state) {
  let status = lineSolve(puzzle, grid, budget, state);
  if (status !== 'stuck' || state.work > budget) return status;
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (state.work > budget) return 'stuck';
      const a = trial(puzzle, grid, cell, FILLED, budget, state);
      if (a.status === 'solved') {
        grid.set(a.grid);
        return 'solved';
      }
      const b = trial(puzzle, grid, cell, EMPTY, budget, state);
      if (state.work > budget) return 'stuck';
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return 'solved';
      }
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
          }
        }
        if (changed) {
          status = lineSolve(puzzle, grid, budget, state);
          if (status !== 'stuck') return status;
        }
      }
      if (changed) moved = true;
    }
  }
  return 'stuck';
}

/**
 * Enumerate the placements of `clue` on `line` consistent with its known
 * cells. Each placement is an Int8Array of FILLED/EMPTY. Stops early and
 * reports overflow=true once more than `cap` placements exist.
 */
function enumPlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  const list = [];
  let overflow = false;
  const cur = new Int8Array(L).fill(EMPTY);
  // suffixMin[j]: cells the blocks j..k-1 need at minimum (blocks + gaps).
  const suffixMin = new Int32Array(k + 1);
  for (let j = k - 1; j >= 0; j--) suffixMin[j] = suffixMin[j + 1] + clue[j] + 1;
  const rec = (j, pos) => {
    if (overflow) return;
    if (j === k) {
      // Tail after the last block must hold no FILLED cell.
      for (let c = pos; c < L; c++) if (line[c] === FILLED) return;
      list.push(cur.slice());
      if (list.length > cap) overflow = true;
      return;
    }
    const len = clue[j];
    // Latest start: this block plus everything after it must fit in [st, L).
    const lastStart = L - len - suffixMin[j + 1];
    for (let st = pos; st <= lastStart; st++) {
      // The gap [pos, st) must hold no FILLED cell; once one appears, every
      // later start keeps it in the gap, so stop.
      let clean = true;
      for (let c = pos; c < st; c++) if (line[c] === FILLED) {
        clean = false;
        break;
      }
      if (!clean) break;
      // The cell just before the block must not be FILLED.
      if (st > 0 && line[st - 1] === FILLED) continue;
      // The block itself must hold no EMPTY cell.
      let ok = true;
      for (let c = st; c < st + len; c++) if (line[c] === EMPTY) {
        ok = false;
        break;
      }
      if (!ok) continue;
      for (let c = st; c < st + len; c++) cur[c] = FILLED;
      rec(j + 1, st + len + 1);
      for (let c = st; c < st + len; c++) cur[c] = EMPTY;
      if (overflow) return;
    }
  };
  rec(0, 0);
  return { list, overflow };
}

/** Pick the line (row/col) with the fewest feasible placements (>1). */
function pickBranchLine(puzzle, grid, state) {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowBuf = new Int8Array(W);
  const colBuf = new Int8Array(H);
  let best = null;
  let bestCount = 33; // cap: never enumerate more than 32 placements per line
  for (let y = 0; y < H; y++) {
    let unk = 0;
    for (let x = 0; x < W; x++) {
      rowBuf[x] = grid[y * W + x];
      if (rowBuf[x] === UNKNOWN) unk++;
    }
    if (unk === 0) continue;
    const { list, overflow } = enumPlacements(rowBuf, rows[y], bestCount - 1);
    state.work += list.length + 1;
    if (overflow || list.length >= bestCount) continue;
    if (list.length <= 1) continue; // a solved line would already be fixed
    if (list.length < bestCount) {
      bestCount = list.length;
      best = { isRow: true, idx: y, list };
      if (bestCount === 2) return best;
    }
  }
  for (let x = 0; x < W; x++) {
    let unk = 0;
    for (let y = 0; y < H; y++) {
      colBuf[y] = grid[y * W + x];
      if (colBuf[y] === UNKNOWN) unk++;
    }
    if (unk === 0) continue;
    const { list, overflow } = enumPlacements(colBuf, cols[x], bestCount - 1);
    state.work += list.length + 1;
    if (overflow || list.length >= bestCount) continue;
    if (list.length <= 1) continue;
    if (list.length < bestCount) {
      bestCount = list.length;
      best = { isRow: false, idx: x, list };
      if (bestCount === 2) return best;
    }
  }
  return best;
}

/** The unknown cell to branch on: first unknown cell of the line with the fewest unknown cells. */
function branchCell(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

/**
 * Depth-first search for one solution. Each node settles by line solving,
 * then branches on a whole line: every feasible placement of the most
 * constrained line is tried in turn. One branch fixes dozens of cells at
 * once, so the tree stays shallow where single-cell branching explodes.
 * Falls back to single-cell branching when no line has few placements.
 */
function search(puzzle, start, budget, state) {
  let solvedGrid = null;
  const visit = (grid) => {
    if (solvedGrid || state.work > budget) return;
    const status = lineSolve(puzzle, grid, budget, state);
    if (state.work > budget || status === 'contradiction') return;
    if (status === 'solved') {
      solvedGrid = grid;
      return;
    }
    const branch = pickBranchLine(puzzle, grid, state);
    if (!branch || state.work > budget) {
      const cell = branchCell(puzzle, grid);
      if (cell < 0) return;
      for (const v of [FILLED, EMPTY]) {
        const g = grid.slice();
        g[cell] = v;
        visit(g);
        if (solvedGrid || state.work > budget) return;
      }
      return;
    }
    const { width: W, height: H } = puzzle;
    for (const placement of branch.list) {
      const g = grid.slice();
      if (branch.isRow) {
        for (let x = 0; x < W; x++) g[branch.idx * W + x] = placement[x];
      } else {
        for (let y = 0; y < H; y++) g[y * W + branch.idx] = placement[y];
      }
      visit(g);
      if (solvedGrid || state.work > budget) return;
    }
  };
  visit(start.slice());
  return solvedGrid;
}

function solvePuzzle(puzzle, state) {
  const budget = Math.min(WORK_PER_PUZZLE, WORK_TOTAL - state.work);
  const cap = state.work + budget;
  const grid = new Int8Array(puzzle.width * puzzle.height);
  const status = probe(puzzle, grid, cap, state);
  if (status === 'solved') return { grid, solved: true };
  if (status === 'stuck') {
    const found = search(puzzle, grid, cap, state);
    if (found) return { grid: found, solved: true };
  }
  return { grid, solved: false };
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

const state = { work: 0 };
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const { grid } = solvePuzzle(puzzle, state);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
