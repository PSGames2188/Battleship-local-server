// Game rooms for separate-device play.
// The server holds the real game and only ever sends each player their own
// board plus what they are allowed to see of the opponent's.
import { randomInt, randomUUID } from 'node:crypto';
import {
  DEFAULT_FLEET, validateFleet, createBoard, placeShip, isFleetPlaced,
  createGame, setPlayerBoard, fire, publicView,
} from '../shared/game.js';
import { ENHANCED, makeEnhanced, useSpecial } from '../shared/specials.js';

function newGame(fleet, variant) {
  const game = createGame({ fleet });
  return variant === ENHANCED ? makeEnhanced(game) : game;
}

// No I, O, 0 or 1, so codes are easy to read out loud.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 4;
export const MAX_ROOMS = 200;
export const ROOM_IDLE_MS = 3 * 60 * 60 * 1000; // forget a game after 3 hours untouched

export class GameError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function cleanName(name, fallback) {
  // eslint-disable-next-line no-control-regex
  const s = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
  return s || fallback;
}

export function normaliseCode(code) {
  return String(code ?? '').trim().toUpperCase();
}

export class RoomStore {
  constructor({ now = Date.now } = {}) {
    this.rooms = new Map();
    this.now = now;
  }

  newCode() {
    for (let i = 0; i < 1000; i++) {
      let code = '';
      for (let j = 0; j < CODE_LENGTH; j++) code += CODE_LETTERS[randomInt(CODE_LETTERS.length)];
      if (!this.rooms.has(code)) return code;
    }
    throw new GameError('Could not make a game code. Try again.', 503);
  }

  /** Player 1 starts a game. Returns { code, token, seat }. */
  create({ name, fleet = DEFAULT_FLEET, variant } = {}) {
    this.sweep();
    if (this.rooms.size >= MAX_ROOMS) throw new GameError('The server has too many games open. Try again later.', 503);
    const check = validateFleet(fleet);
    if (!check.ok) throw new GameError(check.error);
    const code = this.newCode();
    const room = {
      code,
      round: 1,
      version: 1, // goes up on every change, so pages can ignore out-of-date views
      game: newGame(fleet, variant),
      players: [
        { name: cleanName(name, 'Player 1'), token: randomUUID(), connections: 0, left: false },
        null,
      ],
      rematch: [false, false],
      touched: this.now(),
    };
    this.rooms.set(code, room);
    return { code, token: room.players[0].token, seat: 0 };
  }

  /** Player 2 joins with the code. Returns { code, token, seat }. */
  join(code, { name } = {}) {
    const room = this.rooms.get(normaliseCode(code));
    if (!room) throw new GameError('There is no game with that code. Check it and try again.', 404);
    if (room.players[1]) throw new GameError('That game already has two players.', 409);
    room.players[1] = { name: cleanName(name, 'Player 2'), token: randomUUID(), connections: 0, left: false };
    room.touched = this.now();
    room.version += 1;
    return { code: room.code, token: room.players[1].token, seat: 1 };
  }

  /** Finds the room and seat for a player's token, or throws. */
  seatOf(code, token) {
    const room = this.rooms.get(normaliseCode(code));
    if (!room) throw new GameError('That game has ended or the server restarted.', 404);
    const seat = room.players.findIndex((p) => p && p.token === token);
    if (seat < 0 || !token) throw new GameError('You are not a player in that game.', 403);
    return { room, seat };
  }

  /** A player sends their finished ship layout: [{ id, row, col, orientation }]. */
  submitBoard(room, seat, ships) {
    if (room.game.phase !== 'placement') throw new GameError('Ships can only be placed before the battle.');
    if (room.game.ready[seat]) throw new GameError('Your ships are already in place.');
    if (!Array.isArray(ships) || ships.length !== room.game.fleet.length) throw new GameError('Place every ship first.');
    let board = createBoard(room.game.fleet);
    try {
      for (const s of ships) {
        board = placeShip(board, Number(s?.id), Number(s?.row), Number(s?.col), s?.orientation);
      }
    } catch (err) {
      throw new GameError(err.message);
    }
    if (!isFleetPlaced(board)) throw new GameError('Place every ship first.');
    room.game = setPlayerBoard(room.game, seat, board);
    room.touched = this.now();
    room.version += 1;
  }

  fire(room, seat, row, col) {
    if (!room.players[1]) throw new GameError('Wait for your opponent to join.');
    try {
      room.game = fire(room.game, seat, Number(row), Number(col)).game;
    } catch (err) {
      throw new GameError(err.message);
    }
    room.touched = this.now();
    room.version += 1;
  }

  /** Enhanced games: a player uses a scouting action instead of firing. */
  special(room, seat, kind, target) {
    if (!room.players[1]) throw new GameError('Wait for your opponent to join.');
    try {
      room.game = useSpecial(room.game, seat, String(kind ?? ''), target).game;
    } catch (err) {
      throw new GameError(err.message);
    }
    room.touched = this.now();
    room.version += 1;
  }

  /** Both players must ask before a new round starts with the same fleet. */
  rematch(room, seat) {
    if (room.game.phase !== 'over') throw new GameError('The game is not over yet.');
    room.rematch[seat] = true;
    if (room.rematch[0] && room.rematch[1]) {
      const loser = 1 - room.game.winner;
      room.game = { ...newGame(room.game.fleet, room.game.variant), currentPlayer: loser }; // loser goes first
      room.rematch = [false, false];
      room.round += 1;
    }
    room.touched = this.now();
    room.version += 1;
  }

  leave(room, seat) {
    room.players[seat].left = true;
    room.touched = this.now();
    room.version += 1;
    if (room.players.every((p) => !p || p.left)) this.rooms.delete(room.code);
  }

  /** Drops games nobody has touched for a while and nobody is connected to. */
  sweep() {
    const cutoff = this.now() - ROOM_IDLE_MS;
    for (const [code, room] of this.rooms) {
      const live = room.players.some((p) => p && p.connections > 0);
      if (!live && room.touched < cutoff) this.rooms.delete(code);
    }
  }
}

/** Everything one player is allowed to know about the game. */
export function viewFor(room, seat) {
  const { game } = room;
  const opp = room.players[1 - seat];
  const over = game.phase === 'over';
  const myBoard = game.ready[seat] ? game.boards[seat] : null;
  // Once the game is over there is nothing left to hide.
  const enemyBoard = over ? game.boards[1 - seat] : publicView(game.boards[1 - seat]);
  return {
    code: room.code,
    round: room.round,
    version: room.version,
    seat,
    names: room.players.map((p, i) => (p ? p.name : null) ?? `Player ${i + 1}`),
    opponent: {
      joined: !!opp,
      connected: !!opp && opp.connections > 0,
      left: !!opp && opp.left,
      ready: game.ready[1 - seat],
      wantsRematch: room.rematch[1 - seat],
    },
    wantsRematch: room.rematch[seat],
    phase: game.phase,
    variant: game.variant || 'standard',
    // Enhanced games: special actions each player has left (not secret).
    specials: game.specials || null,
    fleet: game.fleet,
    ready: game.ready[seat],
    currentPlayer: game.currentPlayer,
    winner: game.winner,
    // Which ship a plain hit landed on stays secret until it sinks.
    log: game.log.map((e) => (e.result === 'hit' && !over ? { ...e, shipName: null } : e)),
    myBoard,
    enemyBoard,
  };
}
