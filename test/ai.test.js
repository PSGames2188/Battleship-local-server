import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FLEET, createBoard, placeShip, randomPlacement, receiveShot, allSunk, publicView } from '../shared/game.js';
import { chooseShot, probabilityMap } from '../shared/ai.js';

function seeded(seed) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}

/** Plays the AI against a board until every ship sinks; returns the shot count. */
function shotsToWin(board, difficulty, rng) {
  let n = 0;
  while (!allSunk(board)) {
    const { row, col } = chooseShot(publicView(board), difficulty, rng);
    board = receiveShot(board, row, col).board; // throws if the AI repeats a square
    n++;
    if (n > 99) throw new Error('AI took more shots than there are squares');
  }
  return n;
}

test('both levels always finish a game without repeating a square', () => {
  for (const difficulty of ['easy', 'hard']) {
    for (let s = 1; s <= 20; s++) {
      const rng = seeded(s);
      shotsToWin(randomPlacement(DEFAULT_FLEET, rng), difficulty, rng);
      shotsToWin(randomPlacement([5, 5, 5, 2], rng), difficulty, rng);
    }
  }
});

test('hard is clearly stronger than easy', () => {
  let easy = 0;
  let hard = 0;
  const games = 40;
  for (let s = 1; s <= games; s++) {
    const rng = seeded(s * 7);
    const board = randomPlacement(DEFAULT_FLEET, rng);
    easy += shotsToWin(board, 'easy', rng);
    hard += shotsToWin(board, 'hard', rng);
  }
  assert.ok(hard / games < easy / games - 15, `hard ${hard / games} vs easy ${easy / games}`);
});

test('hard follows up a hit next to it', () => {
  let b = placeShip(createBoard([3]), 0, 4, 4, 'h'); // E5-G5
  b = receiveShot(b, 4, 5).board; // hit F5
  for (let s = 1; s <= 10; s++) {
    const { row, col } = chooseShot(publicView(b), 'hard', seeded(s));
    assert.equal(Math.abs(row - 4) + Math.abs(col - 5), 1);
  }
});

test('hard extends a line of hits along its direction', () => {
  let b = placeShip(createBoard([4]), 0, 4, 3, 'h'); // D5-G5
  b = receiveShot(b, 4, 4).board; // E5
  b = receiveShot(b, 4, 5).board; // F5
  for (let s = 1; s <= 10; s++) {
    const { row, col } = chooseShot(publicView(b), 'hard', seeded(s));
    assert.equal(row, 4);
    assert.ok(col === 3 || col === 6);
  }
});

test('the AI cannot see unsunk ships: publicView hides which ship was hit', () => {
  let b = placeShip(createBoard([2, 2]), 0, 0, 0, 'h');
  b = receiveShot(b, 0, 0).board;
  const view = publicView(b);
  assert.equal(view.shots[0].shipId, null);
  assert.equal(view.sunkShips.length, 0);
  assert.equal(JSON.stringify(view).includes('"ships"'), false);
});

test('probability map ignores squares a ship cannot fit', () => {
  let b = createBoard([5]);
  b = placeShip(b, 0, 8, 6, 'h');
  // Misses boxing in A1 on both sides leave no room for a 5-stud ship there.
  b = receiveShot(b, 0, 1).board;
  b = receiveShot(b, 1, 0).board;
  const { scores } = probabilityMap(publicView(b));
  assert.equal(scores[0], 0);
});
