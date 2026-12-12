import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COLUMNS, ROW_COUNT, DEFAULT_FLEET, MAX_STUDS,
  toLabel, parseLabel, validateFleet, describeFleet, createBoard, canPlace, placeShip,
  isFleetPlaced, randomPlacement, receiveShot, allSunk, publicView,
  createGame, setPlayerBoard, fire,
} from '../shared/game.js';

function seeded(seed) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}

test('board is A-K by 1-9', () => {
  assert.equal(COLUMNS.length, 11);
  assert.equal(COLUMNS[10], 'K');
  assert.equal(ROW_COUNT, 9);
  assert.equal(toLabel(0, 0), 'A1');
  assert.equal(toLabel(8, 10), 'K9');
  assert.deepEqual(parseLabel('k9'), { row: 8, col: 10 });
  assert.equal(parseLabel('L1'), null);
  assert.equal(parseLabel('A10'), null);
});

test('fleet rules', () => {
  assert.deepEqual(DEFAULT_FLEET, [5, 4, 3, 3, 2]);
  assert.equal(MAX_STUDS, 17);
  assert.ok(validateFleet(DEFAULT_FLEET).ok);
  assert.ok(validateFleet([5, 5, 5, 2]).ok); // exactly 17
  assert.ok(!validateFleet([5, 5, 5, 3]).ok); // 18
  assert.ok(!validateFleet([]).ok);
  assert.ok(!validateFleet([1]).ok);
  assert.ok(!validateFleet([6]).ok);
  assert.ok(validateFleet([2]).ok);
});

test('duplicate ships get numbered names', () => {
  const names = describeFleet([3, 3, 2]).map((s) => s.name);
  assert.deepEqual(names, ['Cruiser 1', 'Cruiser 2', 'Destroyer']);
});

test('placement: bounds, overlap, no diagonals, touching allowed', () => {
  let b = createBoard(DEFAULT_FLEET);
  assert.ok(canPlace(b, 0, 0, 6, 'h').ok); // G1-K1
  assert.ok(!canPlace(b, 0, 0, 7, 'h').ok); // off the right edge
  assert.ok(!canPlace(b, 0, 5, 0, 'v').ok); // rows 6-10, off the bottom
  assert.ok(!canPlace(b, 0, 0, 0, 'd').ok); // diagonal refused
  b = placeShip(b, 0, 0, 0, 'h'); // A1-E1
  assert.ok(!canPlace(b, 1, 0, 4, 'v').ok); // overlaps E1
  assert.ok(canPlace(b, 1, 1, 0, 'h').ok); // touching row below is fine
  assert.ok(canPlace(b, 0, 4, 4, 'v').ok); // moving the same ship is fine
  assert.throws(() => placeShip(b, 1, 0, 2, 'v'));
});

test('random placement fits the full 17-stud fleet', () => {
  for (let s = 1; s < 50; s++) {
    const b = randomPlacement([5, 5, 5, 2], seeded(s));
    assert.ok(isFleetPlaced(b));
    const cells = new Set(b.ships.flatMap((sh) => sh.cells.map((c) => `${c.row},${c.col}`)));
    assert.equal(cells.size, 17);
  }
});

test('shots: miss, hit, sunk, repeat refused', () => {
  let b = placeShip(createBoard([2]), 0, 0, 0, 'h'); // A1-B1
  let r = receiveShot(b, 5, 5);
  assert.equal(r.result, 'miss');
  r = receiveShot(r.board, 0, 0);
  assert.equal(r.result, 'hit');
  assert.throws(() => receiveShot(r.board, 0, 0));
  r = receiveShot(r.board, 0, 1);
  assert.equal(r.result, 'sunk');
  assert.equal(r.shipName, 'Destroyer');
  assert.ok(allSunk(r.board));
  assert.equal(publicView(r.board).sunkShips.length, 1);
});

test('a full game: turns alternate and the winner is detected', () => {
  let g = createGame({ fleet: [2] });
  assert.equal(g.phase, 'placement');
  g = setPlayerBoard(g, 0, placeShip(createBoard([2]), 0, 0, 0, 'h'));
  assert.equal(g.phase, 'placement');
  assert.throws(() => setPlayerBoard(g, 1, createBoard([2]))); // not all placed
  g = setPlayerBoard(g, 1, placeShip(createBoard([2]), 0, 8, 9, 'h')); // J9-K9
  assert.equal(g.phase, 'playing');

  let out = fire(g, 0, 8, 9); g = out.game;
  assert.equal(out.result, 'hit');
  assert.equal(g.currentPlayer, 1);
  assert.throws(() => fire(g, 0, 8, 10)); // not player 0's turn
  g = fire(g, 1, 4, 4).game;
  out = fire(g, 0, 8, 10); g = out.game;
  assert.equal(out.result, 'sunk');
  assert.ok(out.won);
  assert.equal(g.phase, 'over');
  assert.equal(g.winner, 0);
  assert.equal(g.log.length, 3);
  assert.throws(() => fire(g, 1, 0, 0));
});

test('createGame refuses an oversized fleet', () => {
  assert.throws(() => createGame({ fleet: [5, 5, 5, 5] }));
});
