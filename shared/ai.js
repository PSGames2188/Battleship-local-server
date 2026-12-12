// Computer opponent.
// Like game.js this is pure logic with no browser or Node dependencies, so the
// LAN server can reuse it later. The AI only ever sees what a human opponent
// would see: publicView(board), i.e. the shots so far and the ships already sunk.
// It never peeks at where the unsunk ships are.

import { ROW_COUNT, COL_COUNT, HORIZONTAL, VERTICAL, shipCells, inBounds } from './game.js';

export const DIFFICULTIES = ['easy', 'hard'];

const key = (row, col) => row * COL_COUNT + col;

function pick(list, rng) {
  return list[Math.floor(rng() * list.length)];
}

/** Sorts what the AI knows about the board into sets of cell keys. */
function readView(view) {
  const shot = new Set();
  const misses = new Set();
  const sunkCells = new Set();
  for (const s of view.sunkShips) for (const c of s.cells) sunkCells.add(key(c.row, c.col));
  const openHits = []; // hits on ships that are still afloat
  for (const s of view.shots) {
    const k = key(s.row, s.col);
    shot.add(k);
    if (s.result === 'miss') misses.add(k);
    else if (!sunkCells.has(k)) openHits.push({ row: s.row, col: s.col });
  }
  const sunkIds = new Set(view.sunkShips.map((s) => s.id));
  const remaining = view.fleet.filter((spec) => !sunkIds.has(spec.id)).map((spec) => spec.length);
  return { shot, misses, sunkCells, openHits, remaining };
}

function untried(shot) {
  const cells = [];
  for (let row = 0; row < ROW_COUNT; row++) {
    for (let col = 0; col < COL_COUNT; col++) if (!shot.has(key(row, col))) cells.push({ row, col });
  }
  return cells;
}

const NEIGHBOURS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

/**
 * Easy: mostly fires at random. After a hit it only sometimes remembers to
 * try the squares next to it, so it is slow to finish ships off.
 */
function easyShot(view, rng) {
  const { shot, openHits } = readView(view);
  if (openHits.length && rng() < 0.5) {
    const near = [];
    for (const h of openHits) {
      for (const [dr, dc] of NEIGHBOURS) {
        const row = h.row + dr;
        const col = h.col + dc;
        if (inBounds(row, col) && !shot.has(key(row, col))) near.push({ row, col });
      }
    }
    if (near.length) return pick(near, rng);
  }
  return pick(untried(shot), rng);
}

/**
 * How likely each untried square is to hold a ship, found by counting every
 * way each remaining ship could still fit on the board.
 * In target mode (there are hits on ships still afloat) only placements that
 * pass through those hits count, weighted heavily by how many they cover.
 */
export function probabilityMap(view) {
  const { shot, misses, sunkCells, openHits, remaining } = readView(view);
  const openHitKeys = new Set(openHits.map((h) => key(h.row, h.col)));
  const targeting = openHitKeys.size > 0;
  const scores = new Array(ROW_COUNT * COL_COUNT).fill(0);

  for (const length of remaining) {
    for (const orientation of [HORIZONTAL, VERTICAL]) {
      for (let row = 0; row < ROW_COUNT; row++) {
        for (let col = 0; col < COL_COUNT; col++) {
          const cells = shipCells(row, col, length, orientation);
          let fits = true;
          let hitsCovered = 0;
          for (const c of cells) {
            if (!inBounds(c.row, c.col)) { fits = false; break; }
            const k = key(c.row, c.col);
            if (misses.has(k) || sunkCells.has(k)) { fits = false; break; }
            if (openHitKeys.has(k)) hitsCovered++;
          }
          if (!fits) continue;
          if (targeting && hitsCovered === 0) continue;
          const weight = targeting ? 20 ** hitsCovered : 1;
          for (const c of cells) {
            const k = key(c.row, c.col);
            if (!shot.has(k)) scores[k] += weight;
          }
        }
      }
    }
  }
  return { scores, targeting, remaining, shot };
}

/**
 * Hard: hunts with a probability map and checkerboard-style parity (every
 * ship must cross a square where (row + col) is a multiple of the smallest
 * ship still afloat), then switches to targeting as soon as it scores a hit.
 */
function hardShot(view, rng) {
  const { scores, targeting, remaining, shot } = probabilityMap(view);
  let candidates = untried(shot);
  if (!targeting && remaining.length) {
    const step = Math.min(...remaining);
    // Choose the parity stripe with the most total probability.
    let bestStripe = 0;
    let bestTotal = -1;
    for (let stripe = 0; stripe < step; stripe++) {
      let total = 0;
      for (const c of candidates) if ((c.row + c.col) % step === stripe) total += scores[key(c.row, c.col)];
      if (total > bestTotal) { bestTotal = total; bestStripe = stripe; }
    }
    const onStripe = candidates.filter((c) => (c.row + c.col) % step === bestStripe);
    if (onStripe.some((c) => scores[key(c.row, c.col)] > 0)) candidates = onStripe;
  }
  let best = -1;
  let top = [];
  for (const c of candidates) {
    const s = scores[key(c.row, c.col)];
    if (s > best) { best = s; top = [c]; } else if (s === best) top.push(c);
  }
  return pick(top, rng);
}

/**
 * Picks the computer's next shot. `view` is publicView() of the board being
 * fired at. Returns { row, col }.
 */
export function chooseShot(view, difficulty = 'hard', rng = Math.random) {
  if (difficulty === 'easy') return easyShot(view, rng);
  return hardShot(view, rng);
}
