// Battleship core rules.
// Pure logic with no browser or Node dependencies, so the same file runs in
// the browser today and on the LAN multiplayer server later.
// All game state is plain JSON-friendly data so it can be sent over a network.

export const COLUMNS = 'ABCDEFGHIJK'.split(''); // 11 columns
export const ROW_COUNT = 9; // rows 1-9
export const COL_COUNT = COLUMNS.length;

export const DEFAULT_FLEET = [5, 4, 3, 3, 2];
export const MAX_STUDS = 17;
export const MIN_SHIP_LENGTH = 2;
export const MAX_SHIP_LENGTH = 5;

export const SHIP_NAMES = {
  5: 'Carrier',
  4: 'Battleship',
  3: 'Cruiser',
  2: 'Destroyer',
};

export const HORIZONTAL = 'h';
export const VERTICAL = 'v';

// ---------- Coordinates ----------

export function toLabel(row, col) {
  return `${COLUMNS[col]}${row + 1}`;
}

export function parseLabel(label) {
  const m = /^([A-Ka-k])([1-9])$/.exec(String(label).trim());
  if (!m) return null;
  return { row: Number(m[2]) - 1, col: COLUMNS.indexOf(m[1].toUpperCase()) };
}

export function inBounds(row, col) {
  return Number.isInteger(row) && Number.isInteger(col) &&
    row >= 0 && row < ROW_COUNT && col >= 0 && col < COL_COUNT;
}

// ---------- Fleets ----------

export function studCount(fleet) {
  return fleet.reduce((sum, n) => sum + n, 0);
}

/** Checks a fleet (list of ship lengths). Returns { ok, error }. */
export function validateFleet(fleet) {
  if (!Array.isArray(fleet) || fleet.length === 0) {
    return { ok: false, error: 'The fleet needs at least one ship.' };
  }
  for (const len of fleet) {
    if (!Number.isInteger(len) || len < MIN_SHIP_LENGTH || len > MAX_SHIP_LENGTH) {
      return { ok: false, error: `Ships must be ${MIN_SHIP_LENGTH} to ${MAX_SHIP_LENGTH} studs long.` };
    }
  }
  const studs = studCount(fleet);
  if (studs > MAX_STUDS) {
    return { ok: false, error: `The fleet uses ${studs} studs; the maximum is ${MAX_STUDS}.` };
  }
  return { ok: true, error: null };
}

/** Gives each ship in a fleet a stable id and a display name. */
export function describeFleet(fleet) {
  const seen = {};
  return fleet.map((length, id) => {
    seen[length] = (seen[length] || 0) + 1;
    const total = fleet.filter((l) => l === length).length;
    const base = SHIP_NAMES[length] || `${length}-stud ship`;
    return { id, length, name: total > 1 ? `${base} ${seen[length]}` : base };
  });
}

// ---------- Boards ----------

/** Cells a ship covers. No diagonals: orientation is 'h' or 'v'. */
export function shipCells(row, col, length, orientation) {
  const cells = [];
  for (let i = 0; i < length; i++) {
    cells.push(orientation === VERTICAL ? { row: row + i, col } : { row, col: col + i });
  }
  return cells;
}

export function createBoard(fleet) {
  return {
    fleet: describeFleet(fleet),
    ships: [], // { id, row, col, orientation, cells, hits }
    shots: [], // { row, col, result, shipId }
  };
}

function shipAt(board, row, col) {
  return board.ships.find((s) => s.cells.some((c) => c.row === row && c.col === col)) || null;
}

/** Can ship `shipId` go here? Returns { ok, error }. Ships may touch but not overlap. */
export function canPlace(board, shipId, row, col, orientation) {
  const spec = board.fleet[shipId];
  if (!spec) return { ok: false, error: 'Unknown ship.' };
  if (orientation !== HORIZONTAL && orientation !== VERTICAL) {
    return { ok: false, error: 'Ships go across or down, never diagonally.' };
  }
  const cells = shipCells(row, col, spec.length, orientation);
  if (!cells.every((c) => inBounds(c.row, c.col))) {
    return { ok: false, error: 'That ship would hang off the board.' };
  }
  const others = board.ships.filter((s) => s.id !== shipId);
  for (const c of cells) {
    if (others.some((s) => s.cells.some((o) => o.row === c.row && o.col === c.col))) {
      return { ok: false, error: 'That spot overlaps another ship.' };
    }
  }
  return { ok: true, error: null };
}

/** Places (or moves) a ship. Returns a new board; throws on an illegal move. */
export function placeShip(board, shipId, row, col, orientation) {
  const check = canPlace(board, shipId, row, col, orientation);
  if (!check.ok) throw new Error(check.error);
  const spec = board.fleet[shipId];
  const ship = { id: shipId, row, col, orientation, cells: shipCells(row, col, spec.length, orientation), hits: 0 };
  return { ...board, ships: [...board.ships.filter((s) => s.id !== shipId), ship] };
}

export function removeShip(board, shipId) {
  return { ...board, ships: board.ships.filter((s) => s.id !== shipId) };
}

export function isFleetPlaced(board) {
  return board.fleet.every((spec) => board.ships.some((s) => s.id === spec.id));
}

/** Places every ship at random. `rng` returns a number in [0, 1). */
export function randomPlacement(fleet, rng = Math.random) {
  for (let attempt = 0; attempt < 200; attempt++) {
    let board = createBoard(fleet);
    let failed = false;
    // Place the longest ships first; they are hardest to fit.
    const order = [...board.fleet].sort((a, b) => b.length - a.length);
    for (const spec of order) {
      let placed = false;
      for (let tries = 0; tries < 500 && !placed; tries++) {
        const orientation = rng() < 0.5 ? HORIZONTAL : VERTICAL;
        const row = Math.floor(rng() * ROW_COUNT);
        const col = Math.floor(rng() * COL_COUNT);
        if (canPlace(board, spec.id, row, col, orientation).ok) {
          board = placeShip(board, spec.id, row, col, orientation);
          placed = true;
        }
      }
      if (!placed) { failed = true; break; }
    }
    if (!failed) return board;
  }
  throw new Error('Could not fit the fleet on the board.');
}

export function shotAt(board, row, col) {
  return board.shots.find((s) => s.row === row && s.col === col) || null;
}

export function isSunk(board, shipId) {
  const ship = board.ships.find((s) => s.id === shipId);
  return !!ship && ship.hits >= ship.cells.length;
}

export function allSunk(board) {
  return board.ships.length > 0 && board.ships.every((s) => s.hits >= s.cells.length);
}

/**
 * Fires at a cell. Returns { board, result, shipId, shipName }.
 * result is 'miss', 'hit' or 'sunk'. Throws if the cell was already shot.
 */
export function receiveShot(board, row, col) {
  if (!inBounds(row, col)) throw new Error('That cell is off the board.');
  if (shotAt(board, row, col)) throw new Error(`${toLabel(row, col)} has already been fired at.`);
  const target = shipAt(board, row, col);
  let ships = board.ships;
  let result = 'miss';
  if (target) {
    ships = ships.map((s) => (s.id === target.id ? { ...s, hits: s.hits + 1 } : s));
    const updated = ships.find((s) => s.id === target.id);
    result = updated.hits >= updated.cells.length ? 'sunk' : 'hit';
  }
  const shot = { row, col, result: result === 'miss' ? 'miss' : 'hit', shipId: target ? target.id : null };
  return {
    board: { ...board, ships, shots: [...board.shots, shot] },
    result,
    shipId: target ? target.id : null,
    shipName: target ? board.fleet[target.id].name : null,
  };
}

/** What an opponent is allowed to see of a board: shots and sunk ships only. */
export function publicView(board) {
  const sunkShips = board.ships.filter((s) => s.hits >= s.cells.length);
  const sunkIds = new Set(sunkShips.map((s) => s.id));
  return {
    fleet: board.fleet,
    // Which ship a hit belongs to stays secret until that ship sinks.
    shots: board.shots.map((s) => ({ ...s, shipId: sunkIds.has(s.shipId) ? s.shipId : null })),
    sunkShips,
    // Enhanced games only: the answers to scans made on this board.
    ...(board.intel ? { intel: board.intel } : {}),
  };
}

// ---------- Game ----------
// phase: 'placement' -> 'playing' -> 'over'

export function createGame({ fleet = DEFAULT_FLEET } = {}) {
  const check = validateFleet(fleet);
  if (!check.ok) throw new Error(check.error);
  return {
    fleet: [...fleet],
    phase: 'placement',
    boards: [createBoard(fleet), createBoard(fleet)],
    ready: [false, false],
    currentPlayer: 0,
    winner: null,
    log: [], // { player, row, col, label, result, shipName }
  };
}

/** Sets a player's board (all ships placed) and marks them ready. */
export function setPlayerBoard(game, player, board) {
  if (game.phase !== 'placement') throw new Error('Ships can only be placed before the battle.');
  if (player !== 0 && player !== 1) throw new Error('Unknown player.');
  if (!isFleetPlaced(board)) throw new Error('Place every ship first.');
  const boards = [...game.boards];
  boards[player] = board;
  const ready = [...game.ready];
  ready[player] = true;
  const both = ready[0] && ready[1];
  return { ...game, boards, ready, phase: both ? 'playing' : 'placement' };
}

/** The current player fires at the opponent. Turns alternate after every shot. */
export function fire(game, player, row, col) {
  if (game.phase !== 'playing') throw new Error('The battle is not on.');
  if (player !== game.currentPlayer) throw new Error("It's not your turn.");
  const target = 1 - player;
  const outcome = receiveShot(game.boards[target], row, col);
  const boards = [...game.boards];
  boards[target] = outcome.board;
  const won = allSunk(outcome.board);
  const entry = {
    player, row, col, label: toLabel(row, col),
    result: outcome.result, shipName: outcome.shipName,
  };
  return {
    game: {
      ...game,
      boards,
      phase: won ? 'over' : 'playing',
      winner: won ? player : null,
      currentPlayer: won ? player : target,
      log: [...game.log, entry],
    },
    ...entry,
    won,
  };
}
