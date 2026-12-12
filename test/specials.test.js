import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBoard, placeShip, createGame, setPlayerBoard, fire, publicView, randomPlacement, receiveShot, allSunk, DEFAULT_FLEET } from '../shared/game.js';
import { makeEnhanced, useSpecial, normaliseTarget, specialCells, scanBoard, intelRemaining, targetLabel } from '../shared/specials.js';
import { chooseShot, chooseSpecial } from '../shared/ai.js';
import { RoomStore, viewFor } from '../server/rooms.js';

function seeded(seed) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}

// Fleet [3, 2]: cruiser at C3-E3 (row 2, cols 2-4), destroyer at J8-J9 (col 9, rows 7-8).
function boardB() {
  let b = createBoard([3, 2]);
  b = placeShip(b, 0, 2, 2, 'h');
  b = placeShip(b, 1, 7, 9, 'v');
  return b;
}

function enhancedGame() {
  let g = createGame({ fleet: [3, 2] });
  g = setPlayerBoard(g, 0, boardB());
  g = setPlayerBoard(g, 1, boardB());
  return makeEnhanced(g);
}

test('standard games refuse special actions and are unchanged', () => {
  let g = createGame({ fleet: [3, 2] });
  g = setPlayerBoard(g, 0, boardB());
  g = setPlayerBoard(g, 1, boardB());
  assert.equal(g.variant, undefined);
  assert.equal(g.specials, undefined);
  assert.throws(() => useSpecial(g, 0, 'radar', { row: 2, col: 2 }), /only in Enhanced/);
  assert.equal('intel' in publicView(g.boards[1]), false);
});

test('targets: radar is nudged to a full 3x3, flyover covers a row or column', () => {
  assert.deepEqual(normaliseTarget('radar', { row: 0, col: 10 }), { row: 1, col: 9 });
  assert.equal(specialCells('radar', { row: 4, col: 5 }).length, 9);
  assert.equal(specialCells('flyover', { line: 'row', index: 0 }).length, 11);
  assert.equal(specialCells('flyover', { line: 'col', index: 0 }).length, 9);
  assert.equal(targetLabel('radar', { row: 3, col: 3 }), 'C3–E5');
  assert.equal(targetLabel('flyover', { line: 'col', index: 5 }), 'column F');
  assert.throws(() => normaliseTarget('flyover', { line: 'row', index: 9 }));
  assert.throws(() => normaliseTarget('sonar', { row: -1, col: 0 }));
  assert.throws(() => normaliseTarget('nuke', { row: 0, col: 0 }));
});

test('scan answers count only ship sections not hit yet', () => {
  let b = boardB();
  assert.equal(scanBoard(b, 'radar', { row: 2, col: 3 }), 3);
  assert.equal(scanBoard(b, 'radar', { row: 5, col: 5 }), 0);
  assert.equal(scanBoard(b, 'flyover', { line: 'col', index: 9 }), 2);
  assert.equal(scanBoard(b, 'flyover', { line: 'row', index: 2 }), 3);
  assert.equal(scanBoard(b, 'sonar', { row: 2, col: 2 }), 0);
  assert.equal(scanBoard(b, 'sonar', { row: 0, col: 0 }), 4); // C3 is 2 across + 2 down
  b = receiveShot(b, 2, 2).board;
  assert.equal(scanBoard(b, 'radar', { row: 2, col: 3 }), 2);
  assert.equal(scanBoard(b, 'sonar', { row: 0, col: 0 }), 5); // D3 now nearest
});

test('using a special takes the turn, is single use and is logged', () => {
  let g = enhancedGame();
  const out = useSpecial(g, 0, 'radar', { row: 2, col: 3 });
  g = out.game;
  assert.equal(out.value, 3);
  assert.equal(g.currentPlayer, 1);
  assert.equal(g.specials[0].radar, 0);
  assert.equal(g.specials[1].radar, 1);
  assert.equal(g.log.at(-1).special, 'radar');
  assert.equal(g.boards[1].shots.length, 0); // a scan is not a shot
  assert.throws(() => useSpecial(g, 0, 'sonar', { row: 0, col: 0 }), /not your turn/);
  g = fire(g, 1, 0, 0).game;
  assert.throws(() => useSpecial(g, 0, 'radar', { row: 5, col: 5 }), /already used/);
  // The scanner sees the answer through publicView; ship positions stay hidden.
  const view = publicView(g.boards[1]);
  assert.equal(view.intel.length, 1);
  assert.equal(view.intel[0].value, 3);
  assert.equal(JSON.stringify(view).includes('orientation'), false);
  // Later hits inside the scanned square come off what is still hidden.
  g = fire(g, 0, 2, 3).game;
  assert.equal(intelRemaining(g.boards[1], g.boards[1].intel[0]), 2);
});

test('online: specials are server-checked and the answer only comes back as a number', () => {
  const store = new RoomStore();
  const { code } = store.create({ name: 'A', fleet: [3, 2], variant: 'enhanced' });
  store.join(code, { name: 'B' });
  const room = store.rooms.get(code);
  const ships = [{ id: 0, row: 2, col: 2, orientation: 'h' }, { id: 1, row: 7, col: 9, orientation: 'v' }];
  store.submitBoard(room, 0, ships);
  store.submitBoard(room, 1, ships);
  assert.equal(viewFor(room, 1).variant, 'enhanced');
  assert.throws(() => store.special(room, 1, 'radar', { row: 2, col: 3 }), /not your turn/);
  store.special(room, 0, 'flyover', { line: 'row', index: 2 });
  const v0 = viewFor(room, 0);
  assert.equal(v0.enemyBoard.intel[0].value, 3);
  assert.equal(v0.enemyBoard.ships, undefined);
  assert.equal(v0.specials[0].flyover, 0);
  assert.equal(v0.currentPlayer, 1);
  // Standard rooms stay standard.
  const std = store.create({ name: 'C' });
  assert.equal(viewFor(store.rooms.get(std.code), 0).variant, 'standard');
  assert.throws(() => store.special(store.rooms.get(std.code), 0, 'radar', { row: 1, col: 1 }));
});

test('hard computer uses its specials and still wins every game', () => {
  const rng = seeded(7);
  let total = 0;
  for (let i = 0; i < 20; i++) {
    let b = randomPlacement(DEFAULT_FLEET, rng);
    let g = makeEnhanced(createGame());
    const left = { ...g.specials[1] };
    let turns = 0;
    let used = 0;
    while (!allSunk(b) && turns < 99 + 3) {
      turns++;
      const view = publicView(b);
      const pick = chooseSpecial(view, left, 'hard', rng);
      if (pick) {
        const t = normaliseTarget(pick.kind, pick.target);
        left[pick.kind]--;
        used++;
        b = { ...b, intel: [...(b.intel || []), { kind: pick.kind, target: t, value: scanBoard(b, pick.kind, t), shotsBefore: b.shots.length }] };
        continue;
      }
      const { row, col } = chooseShot(view, 'hard', rng);
      b = receiveShot(b, row, col).board;
    }
    assert.ok(allSunk(b));
    assert.ok(used >= 2);
    total += turns;
  }
  assert.ok(total / 20 < 46, `hard enhanced averaged ${total / 20} turns`);
});
