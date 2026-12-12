// Enhanced game: single-use scouting actions.
// Like game.js this is pure logic with no browser or Node dependencies, so the
// browser (vs computer, pass-and-play) and the server (separate devices) run
// exactly the same rules. A Standard game never touches anything in here.
//
// Each player gets one use of each action. Using one takes your whole turn.
// A scan is not a shot: the cells it covers can still be fired at. Scans count
// only ship sections that have not been hit yet, so they always tell you
// something new.

import { ROW_COUNT, COL_COUNT, COLUMNS, inBounds, toLabel, allSunk } from './game.js';

export const STANDARD = 'standard';
export const ENHANCED = 'enhanced';
export const VARIANTS = [STANDARD, ENHANCED];

export const SPECIALS = {
  radar: { name: 'Radar scan', uses: 1, help: 'Pick the middle of a 3×3 square: shows how many hidden ship sections are in it.' },
  flyover: { name: 'Air flyover', uses: 1, help: 'Pick a row or column: shows how many hidden ship sections lie under the flight path.' },
  sonar: { name: 'Sonar ping', uses: 1, help: 'Pick one square: shows how many steps away (across and down) the nearest hidden ship section is.' },
};
export const SPECIAL_KINDS = Object.keys(SPECIALS);

export function startingSpecials() {
  return Object.fromEntries(SPECIAL_KINDS.map((k) => [k, SPECIALS[k].uses]));
}

/** Turns a fresh game from createGame() into an Enhanced one. */
export function makeEnhanced(game) {
  return { ...game, variant: ENHANCED, specials: [startingSpecials(), startingSpecials()] };
}

/**
 * Cleans up a target sent by a player or the computer. Returns a new object or
 * throws. radar/sonar: { row, col }; flyover: { line: 'row'|'col', index }.
 * A radar square is nudged inwards so it always covers a full 3×3 on the board.
 */
export function normaliseTarget(kind, target) {
  if (!SPECIALS[kind]) throw new Error('Unknown special action.');
  const t = target || {};
  if (kind === 'flyover') {
    const line = t.line === 'col' ? 'col' : t.line === 'row' ? 'row' : null;
    const index = Number(t.index);
    const max = line === 'row' ? ROW_COUNT : COL_COUNT;
    if (!line || !Number.isInteger(index) || index < 0 || index >= max) throw new Error('Pick a row or column for the flyover.');
    return { line, index };
  }
  const row = Number(t.row);
  const col = Number(t.col);
  if (!inBounds(row, col)) throw new Error('That square is off the board.');
  if (kind === 'radar') {
    return { row: Math.min(Math.max(row, 1), ROW_COUNT - 2), col: Math.min(Math.max(col, 1), COL_COUNT - 2) };
  }
  return { row, col };
}

/** The squares an action covers (for sonar, just the square pinged). */
export function specialCells(kind, target) {
  const cells = [];
  if (kind === 'radar') {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) cells.push({ row: target.row + dr, col: target.col + dc });
  } else if (kind === 'flyover') {
    if (target.line === 'row') for (let col = 0; col < COL_COUNT; col++) cells.push({ row: target.index, col });
    else for (let row = 0; row < ROW_COUNT; row++) cells.push({ row, col: target.index });
  } else {
    cells.push({ row: target.row, col: target.col });
  }
  return cells;
}

/** A short name for where an action was used, e.g. "C3–E5", "row 4", "column F". */
export function targetLabel(kind, target) {
  if (kind === 'radar') return `${toLabel(target.row - 1, target.col - 1)}–${toLabel(target.row + 1, target.col + 1)}`;
  if (kind === 'flyover') return target.line === 'row' ? `row ${target.index + 1}` : `column ${COLUMNS[target.index]}`;
  return toLabel(target.row, target.col);
}

/** Ship sections on a full board that have not been hit yet. */
function hiddenSections(board) {
  const hit = new Set(board.shots.filter((s) => s.result !== 'miss').map((s) => s.row * COL_COUNT + s.col));
  const out = [];
  for (const ship of board.ships) for (const c of ship.cells) if (!hit.has(c.row * COL_COUNT + c.col)) out.push(c);
  return out;
}

/** Works out an action's answer from the full (secret) board. */
export function scanBoard(board, kind, target) {
  const hidden = hiddenSections(board);
  if (kind === 'sonar') {
    let best = Infinity;
    for (const c of hidden) best = Math.min(best, Math.abs(c.row - target.row) + Math.abs(c.col - target.col));
    return best === Infinity ? -1 : best;
  }
  const area = new Set(specialCells(kind, target).map((c) => c.row * COL_COUNT + c.col));
  return hidden.filter((c) => area.has(c.row * COL_COUNT + c.col)).length;
}

/** In plain words, e.g. "2 ship sections", "Contact!", "3 steps away". */
export function describeValue(kind, value) {
  if (kind === 'sonar') {
    if (value === 0) return 'Contact! A ship is right there';
    if (value < 0) return 'nothing left to find';
    return `nearest ship section is ${value} step${value === 1 ? '' : 's'} away`;
  }
  return value === 0 ? 'all clear, no ship sections' : `${value} ship section${value === 1 ? '' : 's'}`;
}

/**
 * The current player uses a special action on the opponent's board.
 * Returns { game, entry, value }. The answer is stored on the target board's
 * `intel` list, which publicView passes on, so the scanner can see it.
 * Throws on anything illegal (not Enhanced, not your turn, none left...).
 */
export function useSpecial(game, player, kind, rawTarget) {
  if (game.variant !== ENHANCED) throw new Error('Special actions are only in Enhanced games.');
  if (game.phase !== 'playing') throw new Error('The battle is not on.');
  if (player !== game.currentPlayer) throw new Error("It's not your turn.");
  if (!SPECIALS[kind]) throw new Error('Unknown special action.');
  const left = game.specials?.[player]?.[kind] ?? 0;
  if (left <= 0) throw new Error(`You have already used your ${SPECIALS[kind].name}.`);
  const target = normaliseTarget(kind, rawTarget);
  const opp = 1 - player;
  const board = game.boards[opp];
  if (allSunk(board)) throw new Error('The battle is over.');
  const value = scanBoard(board, kind, target);
  const label = targetLabel(kind, target);
  // shotsBefore lets a reader tell which hits came after the scan.
  const intel = { kind, target, label, value, shotsBefore: board.shots.length };
  const boards = [...game.boards];
  boards[opp] = { ...board, intel: [...(board.intel || []), intel] };
  const specials = game.specials.map((s, i) => (i === player ? { ...s, [kind]: s[kind] - 1 } : s));
  const entry = { player, special: kind, target, label, value };
  return {
    game: { ...game, boards, specials, currentPlayer: opp, log: [...game.log, entry] },
    entry,
    value,
  };
}

/** How many of a board's scans still say "there's something here" once later hits are taken off. */
export function intelRemaining(board, intel) {
  if (intel.kind === 'sonar') return null;
  const area = new Set(specialCells(intel.kind, intel.target).map((c) => c.row * COL_COUNT + c.col));
  const later = board.shots.slice(intel.shotsBefore)
    .filter((s) => s.result !== 'miss' && area.has(s.row * COL_COUNT + s.col)).length;
  return Math.max(0, intel.value - later);
}
