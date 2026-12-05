// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261206.
//
// A two-phase solver written from first principles for this entry:
// phase 1 brings the cube into the subgroup G1 = <U, D, R2, F2, L2, B2>
// (all edges oriented, all corners oriented, the four middle-slice edges in
// the slice), phase 2 finishes inside G1. On top of the plain first-solution
// search, a deterministic deepening loop keeps looking for strictly shorter
// solutions under a fixed node budget (never the clock), so the two graded
// executions always agree byte for byte.
//
// The cube model and notation are the competition's: facelet strings in
// Kociemba's order (faces U, R, F, D, L, B), corners numbered
// URF UFL ULB UBR DFR DLF DBL DRB, edges UR UF UL UB DR DF DL DB FR FL BL BR,
// moves numbered face * 3 + power (0 quarter, 1 half, 2 counter-quarter),
// the half-turn metric throughout.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cubie cube core
// ---------------------------------------------------------------------------

// The six clockwise quarter turns as cubie permutations with orientation
// deltas, in the competition's numbering (order U, R, F, D, L, B).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

// A cube is four small arrays: corner permutation/orientation, edge
// permutation/orientation. Plain arrays of numbers, copied on write.
function solvedCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  };
}

// c := c * m under the competition's multiply convention:
// new.cp[to] = c.cp[m.cp[to]], orientations add modulo 3 / 2.
function multiply(c, m) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) {
    const from = m.cp[to];
    cp[to] = c.cp[from];
    co[to] = (c.co[from] + m.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = m.ep[to];
    ep[to] = c.ep[from];
    eo[to] = (c.eo[from] + m.eo[to]) & 1;
  }
  return { cp, co, ep, eo };
}

// All 18 moves as cubie turns: MOVES[m] applies move m to a cube.
const MOVES = [];
for (let face = 0; face < 6; face++) {
  let cur = BASIC[face];
  MOVES.push(cur);                    // quarter turn
  cur = multiply(cur, BASIC[face]);
  MOVES.push(cur);                    // half turn
  cur = multiply(cur, BASIC[face]);
  MOVES.push(cur);                    // counter-quarter turn
}

function applyMoves(cube, moves) {
  let c = cube;
  for (const m of moves) c = multiply(c, MOVES[m]);
  return c;
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Facelet string -> cubie cube (the competition's facelet layout)
// ---------------------------------------------------------------------------

const FACES = 'URFDLB';
const faceletIndex = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [faceletIndex('U', 9), faceletIndex('R', 1), faceletIndex('F', 3)],
  [faceletIndex('U', 7), faceletIndex('F', 1), faceletIndex('L', 3)],
  [faceletIndex('U', 1), faceletIndex('L', 1), faceletIndex('B', 3)],
  [faceletIndex('U', 3), faceletIndex('B', 1), faceletIndex('R', 3)],
  [faceletIndex('D', 3), faceletIndex('F', 9), faceletIndex('R', 7)],
  [faceletIndex('D', 1), faceletIndex('L', 9), faceletIndex('F', 7)],
  [faceletIndex('D', 7), faceletIndex('B', 9), faceletIndex('L', 7)],
  [faceletIndex('D', 9), faceletIndex('R', 9), faceletIndex('B', 7)]
];
const EDGE_FACELET = [
  [faceletIndex('U', 6), faceletIndex('R', 2)], [faceletIndex('U', 8), faceletIndex('F', 2)],
  [faceletIndex('U', 4), faceletIndex('L', 2)], [faceletIndex('U', 2), faceletIndex('B', 2)],
  [faceletIndex('D', 6), faceletIndex('R', 8)], [faceletIndex('D', 2), faceletIndex('F', 8)],
  [faceletIndex('D', 4), faceletIndex('L', 8)], [faceletIndex('D', 8), faceletIndex('B', 8)],
  [faceletIndex('F', 6), faceletIndex('R', 4)], [faceletIndex('F', 4), faceletIndex('L', 6)],
  [faceletIndex('B', 6), faceletIndex('L', 4)], [faceletIndex('B', 4), faceletIndex('R', 6)]
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  const c = solvedCube();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const a = s[CORNER_FACELET[i][ori]];
    const b = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const d = s[CORNER_FACELET[i][(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) {
      if (CORNER_COLOR[k][0] === a && CORNER_COLOR[k][1] === b && CORNER_COLOR[k][2] === d) { j = k; break; }
    }
    if (j < 0) return null;
    c.cp[i] = j;
    c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = -1, o = 0;
    for (let k = 0; k < 12; k++) {
      if (EDGE_COLOR[k][0] === a && EDGE_COLOR[k][1] === b) { j = k; o = 0; break; }
      if (EDGE_COLOR[k][0] === b && EDGE_COLOR[k][1] === a) { j = k; o = 1; break; }
    }
    if (j < 0) return null;
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

const MOVE_NAME = [];
for (let face = 0; face < 6; face++) {
  MOVE_NAME.push(FACES[face], FACES[face] + '2', FACES[face] + "'");
}

// ---------------------------------------------------------------------------
// Coordinates. Each coordinate is a bijection onto a small range, extracted
// from the cubie form; move tables give each coordinate's transition under
// every move, so the searches never touch the cubie form except to seed a
// phase and to read off a phase-1 endpoint.
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([]);
  for (let k = 0; k <= 12; k++) {
    BINOM[n][k] = (k < 0 || k > n) ? 0 : (k === 0 || k === n) ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}

// twist: corner orientations of the first seven corners, base 3 (0..2186).
function twistCoord(c) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + c.co[i];
  return t;
}
// flip: edge orientations of the first eleven edges, base 2 (0..2047).
function flipCoord(c) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + c.eo[i];
  return f;
}
// slice: which four of the twelve edge positions hold the slice edges
// (cubies 8..11), ranked combinatorially (0..494). The solved combination
// {8, 9, 10, 11} ranks 494; that is the phase-1 goal.
const SLICE_GOAL = 494;
function sliceCoord(c) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  let r = 0;
  for (let k = 0; k < 4; k++) r += BINOM[pos[k]][k + 1];
  return r;
}
// Factorial rank of a permutation of 0..n-1 held in the first n slots.
function permRank(p, n) {
  let r = 0;
  for (let i = 0; i < n - 1; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    r += smaller * FACT[n - 1 - i];
  }
  return r;
}
function permUnrank(rank, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = Math.floor(rank / f);
    rank -= idx * f;
    p[i] = avail.splice(idx, 1)[0];
  }
  return p;
}
// Phase-2 coordinates, meaningful inside G1: corner permutation (0..40319),
// permutation of the eight U/D edges (0..40319), permutation of the four
// slice edges inside the slice (0..23).
function cornerPermCoord(c) { return permRank(c.cp, 8); }
function edgePermCoord(c) { return permRank(c.ep, 8); }
function slicePermCoord(c) {
  const rel = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  return permRank(rel, 4);
}

// Representative cubes: a cube carrying exactly one coordinate's value.
function twistRep(t) {
  const c = solvedCube();
  let sum = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; sum += c.co[i]; t = Math.floor(t / 3); }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
function flipRep(f) {
  const c = solvedCube();
  let sum = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = f % 2; sum += c.eo[i]; f = Math.floor(f / 2); }
  c.eo[11] = sum % 2;
  return c;
}
function sliceRep(r) {
  // Unrank the combination: positions p0 < p1 < p2 < p3 with
  // r = C(p0,1) + C(p1,2) + C(p2,3) + C(p3,4).
  const pos = [0, 0, 0, 0];
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (BINOM[p + 1][k + 1] <= r) p++;
    pos[k] = p;
    r -= BINOM[p][k + 1];
  }
  const c = solvedCube();
  const inSlice = new Set(pos);
  let nextSlice = 8, nextOther = 0;
  for (let i = 0; i < 12; i++) c.ep[i] = inSlice.has(i) ? nextSlice++ : nextOther++;
  return c;
}
function cornerPermRep(r) {
  const c = solvedCube();
  c.cp = permUnrank(r, 8);
  return c;
}
function edgePermRep(r) {
  const c = solvedCube();
  const p = permUnrank(r, 8);
  for (let i = 0; i < 8; i++) c.ep[i] = p[i];
  return c;
}
function slicePermRep(r) {
  const c = solvedCube();
  const p = permUnrank(r, 4);
  for (let i = 0; i < 4; i++) c.ep[8 + i] = 8 + p[i];
  return c;
}

// Move tables, built once at startup by turning representative cubes.
const TWIST_MOVE = new Uint16Array(2187 * 18);
const FLIP_MOVE = new Uint16Array(2048 * 18);
const SLICE_MOVE = new Uint16Array(495 * 18);
const CORNER_PERM_MOVE = new Uint16Array(40320 * 18);
const EDGE_PERM_MOVE = new Uint16Array(40320 * 18);   // phase-2 moves only
const SLICE_PERM_MOVE = new Uint8Array(24 * 18);      // phase-2 moves only

// The moves allowed in phase 2: U, U2, U', D, D2, D' and the four half turns.
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
const PHASE2_FACES = PHASE2_MOVES.map((m) => (m / 3) | 0);

// Corner-only and edge-only turns, for table generation: turning a
// representative cube needs just the half that carries the coordinate.
function cornerTurn(cp, co, m) {
  const ncp = new Array(8), nco = new Array(8);
  for (let to = 0; to < 8; to++) {
    const from = m.cp[to];
    ncp[to] = cp[from];
    nco[to] = (co[from] + m.co[to]) % 3;
  }
  return [ncp, nco];
}
function edgeTurn(ep, eo, m) {
  const nep = new Array(12), neo = new Array(12);
  for (let to = 0; to < 12; to++) {
    const from = m.ep[to];
    nep[to] = ep[from];
    neo[to] = (eo[from] + m.eo[to]) & 1;
  }
  return [nep, neo];
}

function buildMoveTables() {
  for (let t = 0; t < 2187; t++) {
    const rep = twistRep(t);
    for (let m = 0; m < 18; m++) TWIST_MOVE[t * 18 + m] = twistCoord(multiply(rep, MOVES[m]));
  }
  for (let f = 0; f < 2048; f++) {
    const rep = flipRep(f);
    for (let m = 0; m < 18; m++) FLIP_MOVE[f * 18 + m] = flipCoord(multiply(rep, MOVES[m]));
  }
  for (let s = 0; s < 495; s++) {
    const rep = sliceRep(s);
    for (let m = 0; m < 18; m++) SLICE_MOVE[s * 18 + m] = sliceCoord(multiply(rep, MOVES[m]));
  }
  for (let p = 0; p < 40320; p++) {
    const rep = cornerPermRep(p);
    for (let m = 0; m < 18; m++) {
      const [ncp] = cornerTurn(rep.cp, rep.co, MOVES[m]);
      CORNER_PERM_MOVE[p * 18 + m] = permRank(ncp, 8);
    }
  }
  for (const m of PHASE2_MOVES) {
    for (let p = 0; p < 40320; p++) {
      const rep = edgePermRep(p);
      const [nep] = edgeTurn(rep.ep, rep.eo, MOVES[m]);
      EDGE_PERM_MOVE[p * 18 + m] = permRank(nep, 8);
    }
    for (let p = 0; p < 24; p++) {
      const rep = slicePermRep(p);
      const [nep] = edgeTurn(rep.ep, rep.eo, MOVES[m]);
      SLICE_PERM_MOVE[p * 18 + m] = slicePermCoord({ ep: nep });
    }
  }
}

// ---------------------------------------------------------------------------
// Pruning tables: exact distances in coordinate projections, by breadth
// first search from the goal. Phase 1 projects onto (slice, flip) and
// (slice, twist); phase 2 onto (cornerPerm, slicePerm) and (edgePerm,
// slicePerm). A search node's heuristic is the max of its two projections.
// ---------------------------------------------------------------------------

const PRUNE_SLICE_FLIP = new Uint8Array(495 * 2048);
const PRUNE_SLICE_TWIST = new Uint8Array(495 * 2187);
const PRUNE_CORNER_SLICE = new Uint8Array(40320 * 24);
const PRUNE_EDGE_SLICE = new Uint8Array(40320 * 24);

function bfs(table, start, expand) {
  table.fill(255);
  const queue = new Int32Array(table.length);
  let head = 0, tail = 0;
  table[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur] + 1;
    expand(cur, (next) => {
      if (table[next] === 255) {
        table[next] = d;
        queue[tail++] = next;
      }
    });
  }
}

function buildPruningTables() {
  bfs(PRUNE_SLICE_FLIP, SLICE_GOAL * 2048 + 0, (cur, emit) => {
    const slice = Math.floor(cur / 2048), flip = cur % 2048;
    for (let m = 0; m < 18; m++) {
      emit(SLICE_MOVE[slice * 18 + m] * 2048 + FLIP_MOVE[flip * 18 + m]);
    }
  });
  bfs(PRUNE_SLICE_TWIST, SLICE_GOAL * 2187 + 0, (cur, emit) => {
    const slice = Math.floor(cur / 2187), twist = cur % 2187;
    for (let m = 0; m < 18; m++) {
      emit(SLICE_MOVE[slice * 18 + m] * 2187 + TWIST_MOVE[twist * 18 + m]);
    }
  });
  bfs(PRUNE_CORNER_SLICE, 0, (cur, emit) => {
    const cp = Math.floor(cur / 24), sp = cur % 24;
    for (const m of PHASE2_MOVES) {
      emit(CORNER_PERM_MOVE[cp * 18 + m] * 24 + SLICE_PERM_MOVE[sp * 18 + m]);
    }
  });
  bfs(PRUNE_EDGE_SLICE, 0, (cur, emit) => {
    const ep = Math.floor(cur / 24), sp = cur % 24;
    for (const m of PHASE2_MOVES) {
      emit(EDGE_PERM_MOVE[ep * 18 + m] * 24 + SLICE_PERM_MOVE[sp * 18 + m]);
    }
  });
}

function heuristic1(twist, flip, slice) {
  const a = PRUNE_SLICE_FLIP[slice * 2048 + flip];
  const b = PRUNE_SLICE_TWIST[slice * 2187 + twist];
  return a > b ? a : b;
}
function heuristic2(cPerm, ePerm, sPerm) {
  const a = PRUNE_CORNER_SLICE[cPerm * 24 + sPerm];
  const b = PRUNE_EDGE_SLICE[ePerm * 24 + sPerm];
  return a > b ? a : b;
}

// ---------------------------------------------------------------------------
// Search. A single node counter budgets all work; the budget is a fixed
// number of expanded nodes per cube, so results depend only on the cube.
// ---------------------------------------------------------------------------

let nodeBudget = 0;
let nodesUsed = 0;
let aborted = false;

// Move-order pruning shared by both phases: never turn the same face twice
// in a row, and on one axis take the two opposite faces in a fixed order
// (opposite turns commute, so no reachable state is lost).
const FACE_AXIS = [0, 1, 2, 0, 1, 2]; // U/D = 0, R/L = 1, F/B = 2
function moveAllowed(face, lastFace) {
  if (lastFace < 0) return true;
  if (face === lastFace) return false;
  if (FACE_AXIS[face] === FACE_AXIS[lastFace] && face < lastFace) return false;
  return true;
}

const path1 = new Int8Array(32);
const path2 = new Int8Array(32);

// Depth-first phase 1: returns true when a G1 state is reached within
// `depth` moves; the moves are left in path1[0..depth).
function dfs1(twist, flip, slice, depth, lastFace, at) {
  if (depth === 0) return twist === 0 && flip === 0 && slice === SLICE_GOAL;
  if (heuristic1(twist, flip, slice) > depth) return false;
  if (++nodesUsed > nodeBudget) { aborted = true; return false; }
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (!moveAllowed(face, lastFace)) continue;
    path1[at] = m;
    if (dfs1(TWIST_MOVE[twist * 18 + m], FLIP_MOVE[flip * 18 + m], SLICE_MOVE[slice * 18 + m], depth - 1, face, at + 1)) return true;
    if (aborted) return false;
  }
  return false;
}

// Depth-first phase 2 within G1: true when the cube is solved within
// `depth` phase-2 moves; the moves are left in path2[0..depth).
function dfs2(cPerm, ePerm, sPerm, depth, lastFace, at) {
  if (cPerm === 0 && ePerm === 0 && sPerm === 0) { found2 = at; return true; }
  if (depth === 0) return false;
  if (heuristic2(cPerm, ePerm, sPerm) > depth) return false;
  if (++nodesUsed > nodeBudget) { aborted = true; return false; }
  for (let i = 0; i < PHASE2_MOVES.length; i++) {
    const m = PHASE2_MOVES[i];
    const face = PHASE2_FACES[i];
    if (!moveAllowed(face, lastFace)) continue;
    path2[at] = m;
    if (dfs2(CORNER_PERM_MOVE[cPerm * 18 + m], EDGE_PERM_MOVE[ePerm * 18 + m], SLICE_PERM_MOVE[sPerm * 18 + m], depth - 1, face, at + 1)) return true;
    if (aborted) return false;
  }
  return false;
}

// Enumerating phase 1: like dfs1, but calls visit(path length) at every G1
// state reached at exactly `depth` moves instead of stopping at the first.
function enum1(twist, flip, slice, depth, lastFace, at, visit) {
  if (aborted) return;
  if (depth === 0) {
    if (twist === 0 && flip === 0 && slice === SLICE_GOAL) visit(at);
    return;
  }
  if (heuristic1(twist, flip, slice) > depth) return;
  if (++nodesUsed > nodeBudget) { aborted = true; return; }
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (!moveAllowed(face, lastFace)) continue;
    path1[at] = m;
    enum1(TWIST_MOVE[twist * 18 + m], FLIP_MOVE[flip * 18 + m], SLICE_MOVE[slice * 18 + m], depth - 1, face, at + 1, visit);
    if (aborted) return;
  }
}

// ---------------------------------------------------------------------------
// The solver: first a plain two-phase solution, then a deepening loop that
// enumerates phase-1 endpoints at every split of a shrinking total-length
// target and finishes each with phase 2, keeping the best solution seen.
// All limits are node counts, never time, so runs are reproducible.
// ---------------------------------------------------------------------------

let found2 = -1; // phase-2 length found by the current dfs2 call

function phase2Coords(cube) {
  return [cornerPermCoord(cube), edgePermCoord(cube), slicePermCoord(cube)];
}

// Merge adjacent turns of one face (they arise across the phase boundary):
// quarter + half = counter-quarter, quarter + counter = nothing, and so on.
function mergeMoves(moves) {
  const stack = [];
  for (const m of moves) {
    const face = (m / 3) | 0;
    const power = (m % 3) + 1; // quarter turns clockwise: 1, 2 or 3
    if (stack.length > 0 && ((stack[stack.length - 1] / 3) | 0) === face) {
      const prev = stack.pop();
      const sum = ((prev % 3) + 1 + power) % 4;
      if (sum !== 0) stack.push(face * 3 + (sum - 1));
    } else {
      stack.push(m);
    }
  }
  return stack;
}

const IMPROVE_NODE_BUDGET = 2000000;  // per cube across both directions

// The inverse of a cubie cube: solving it and inverting the solution back
// gives an independent second shot at a short solution of the original.
function invertCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}
function invertSolution(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const face = (moves[i] / 3) | 0, p = moves[i] % 3;
    out.push(face * 3 + (p === 1 ? 1 : p === 0 ? 2 : 0));
  }
  return out;
}

function solveWithBudget(cube, improveBudget) {
  const twist = twistCoord(cube), flip = flipCoord(cube), slice = sliceCoord(cube);
  const h1 = heuristic1(twist, flip, slice);

  // First solution: deepen phase 1, then phase 2, take the first endpoint.
  nodeBudget = Number.MAX_SAFE_INTEGER;
  nodesUsed = 0;
  aborted = false;
  let best = null;
  for (let d1 = h1; best === null; d1++) {
    if (!dfs1(twist, flip, slice, d1, -1, 0)) continue;
    const mid = applyMoves(cube, Array.from(path1.slice(0, d1)));
    const [cp, ep, sp] = phase2Coords(mid);
    const h2 = heuristic2(cp, ep, sp);
    for (let d2 = h2; ; d2++) {
      found2 = -1;
      if (dfs2(cp, ep, sp, d2, -1, 0)) {
        best = Array.from(path1.slice(0, d1)).concat(Array.from(path2.slice(0, found2 < 0 ? d2 : found2)));
        break;
      }
    }
  }
  best = mergeMoves(best);

  // Deepening improvement: for target = best - 1, best - 2, ... enumerate
  // every phase-1 endpoint at every split of the target and finish each
  // with phase 2 inside the moves left. A target that is enumerated in
  // full without success and without spending the budget proves nothing
  // shorter exists in this decomposition; stop there.
  const improveStart = nodesUsed;
  nodeBudget = nodesUsed + improveBudget;
  aborted = false;
  let target = best.length - 1;
  while (!aborted && target >= h1) {
    let improved = false;
    for (let d1 = h1; d1 <= target && !aborted && !improved; d1++) {
      enum1(twist, flip, slice, d1, -1, 0, (len) => {
        if (improved || aborted) return;
        const mid = applyMoves(cube, Array.from(path1.slice(0, len)));
        const [cp, ep, sp] = phase2Coords(mid);
        if (d1 + heuristic2(cp, ep, sp) > target) return;
        found2 = -1;
        if (dfs2(cp, ep, sp, target - d1, -1, 0)) {
          const sol = Array.from(path1.slice(0, len)).concat(Array.from(path2.slice(0, found2)));
          const merged = mergeMoves(sol);
          if (merged.length < best.length) { best = merged; improved = true; }
        }
      });
    }
    if (!improved) break;
    target = best.length - 1;
  }
  return { sol: best, used: nodesUsed - improveStart };
}

function solveCube(cube) {
  const fwd = solveWithBudget(cube, 1200000);
  let best = fwd.sol;
  const remaining = IMPROVE_NODE_BUDGET - fwd.used;
  if (remaining > 200000) {
    const inv = solveWithBudget(invertCube(cube), remaining);
    const invSol = mergeMoves(invertSolution(inv.sol));
    if (invSol.length < best.length) best = invSol;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Main: answer every instance of the set in one run.
// ---------------------------------------------------------------------------

function main() {
  buildMoveTables();
  buildPruningTables();
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(inputDir).sort()) {
    const text = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(text);
    let answer = '';
    if (cube !== null) {
      if (isSolved(cube)) {
        answer = '';
      } else {
        answer = solveCube(cube).map((m) => MOVE_NAME[m]).join(' ');
      }
    }
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), answer + '\n');
  }
}

main();
