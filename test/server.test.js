import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../server/app.js';
import { RoomStore, viewFor, ROOM_IDLE_MS } from '../server/rooms.js';

// Fleet [3, 2]: player 0 at A1-C1 and A2-B2, player 1 at I9-K9 and J8-K8.
const SHIPS_0 = [{ id: 0, row: 0, col: 0, orientation: 'h' }, { id: 1, row: 1, col: 0, orientation: 'h' }];
const SHIPS_1 = [{ id: 0, row: 8, col: 8, orientation: 'h' }, { id: 1, row: 7, col: 9, orientation: 'h' }];

async function startServer() {
  const server = createAppServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const get = async (path) => {
    const res = await fetch(base + path);
    return { status: res.status, body: await res.json() };
  };
  return { server, base, post, get };
}

/** Opens an event stream and returns a function that waits for the next state matching `pred`. */
async function openEvents(url) {
  const controller = new AbortController();
  const res = await fetch(url, { signal: controller.signal });
  assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const states = [];
  let waiter = null;
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let i;
        while ((i = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, i);
          buffer = buffer.slice(i + 2);
          const data = block.split('\n').find((l) => l.startsWith('data: '));
          if (block.includes('event: state') && data) {
            states.push(JSON.parse(data.slice(6)));
            waiter?.();
          }
        }
      }
    } catch { /* aborted */ }
  })();
  async function next(pred) {
    for (;;) {
      const idx = states.findIndex(pred);
      if (idx >= 0) return states.splice(0, idx + 1).pop();
      await new Promise((r) => { waiter = r; });
    }
  }
  return { next, close: () => controller.abort() };
}

test('two devices play a whole game over HTTP', async () => {
  const { server, base, post, get } = await startServer();
  try {
    const host = (await post('/api/games', { name: 'Paul', fleet: [3, 2] })).body;
    assert.match(host.code, /^[A-HJ-NP-Z]{4}$/);
    const ev0 = await openEvents(`${base}/api/games/${host.code}/events?token=${host.token}`);
    let s0 = await ev0.next(() => true);
    assert.equal(s0.opponent.joined, false);

    // Wrong code / full game / bad token
    assert.equal((await post('/api/games/ZZZZ/join', { name: 'x' })).status, 404);
    const guest = (await post(`/api/games/${host.code.toLowerCase()}/join`, { name: 'Sam' })).body;
    assert.equal(guest.seat, 1);
    assert.equal((await post(`/api/games/${host.code}/join`, { name: 'Eve' })).status, 409);
    assert.equal((await get(`/api/games/${host.code}/state?token=nope`)).status, 403);

    s0 = await ev0.next((s) => s.opponent.joined);
    assert.deepEqual(s0.names, ['Paul', 'Sam']);
    const ev1 = await openEvents(`${base}/api/games/${host.code}/events?token=${guest.token}`);
    s0 = await ev0.next((s) => s.opponent.connected);

    // Bad layout refused: overlapping ships
    const bad = await post(`/api/games/${host.code}/board`, { token: host.token, ships: [SHIPS_0[0], { ...SHIPS_0[1], row: 0 }] });
    assert.equal(bad.status, 400);
    assert.equal((await post(`/api/games/${host.code}/board`, { token: host.token, ships: SHIPS_0 })).status, 200);
    let s1 = await ev1.next((s) => s.opponent.ready);
    // Player 2 must not see player 1's ships.
    assert.equal(s1.enemyBoard.ships, undefined);
    assert.deepEqual(s1.enemyBoard.sunkShips, []);
    assert.equal(JSON.stringify(s1).includes('"orientation"'), false);

    assert.equal((await post(`/api/games/${host.code}/board`, { token: guest.token, ships: SHIPS_1 })).status, 200);
    s0 = await ev0.next((s) => s.phase === 'playing');
    assert.equal(s0.currentPlayer, 0);

    // Out of turn
    assert.equal((await post(`/api/games/${host.code}/fire`, { token: guest.token, row: 0, col: 0 })).status, 400);

    const shots0 = [[8, 8], [8, 9], [8, 10], [7, 9], [7, 10]];
    const shots1 = [[4, 4], [4, 5], [4, 6], [4, 7]];
    for (let i = 0; i < shots0.length; i++) {
      const [r, c] = shots0[i];
      assert.equal((await post(`/api/games/${host.code}/fire`, { token: host.token, row: r, col: c })).status, 200);
      if (i === 0) {
        s1 = await ev1.next((s) => s.log.length === 1);
        assert.equal(s1.log[0].result, 'hit');
        assert.equal(s1.log[0].shipName, null); // which ship stays secret
      }
      if (i < shots1.length) {
        const [r1, c1] = shots1[i];
        assert.equal((await post(`/api/games/${host.code}/fire`, { token: guest.token, row: r1, col: c1 })).status, 200);
      }
    }
    s0 = await ev0.next((s) => s.phase === 'over');
    assert.equal(s0.winner, 0);
    s1 = await ev1.next((s) => s.phase === 'over');
    assert.equal(s1.enemyBoard.ships.length, 2); // revealed at the end

    // Rematch needs both players; the loser fires first.
    await post(`/api/games/${host.code}/rematch`, { token: host.token });
    s1 = await ev1.next((s) => s.opponent.wantsRematch);
    await post(`/api/games/${host.code}/rematch`, { token: guest.token });
    s0 = await ev0.next((s) => s.round === 2);
    assert.equal(s0.phase, 'placement');
    assert.equal(s0.currentPlayer, 1);
    assert.equal(s0.myBoard, null);

    // Disconnect and leave are reported to the other player.
    ev1.close();
    s0 = await ev0.next((s) => !s.opponent.connected);
    await post(`/api/games/${host.code}/leave`, { token: guest.token });
    s0 = await ev0.next((s) => s.opponent.left);
    ev0.close();
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('static files still served, and no escaping the public folder', async () => {
  const { server, base } = await startServer();
  try {
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.equal((await fetch(`${base}/shared/game.js`)).status, 200);
    assert.equal((await fetch(`${base}/%2e%2e/server.js`)).status, 404);
    assert.equal((await fetch(`${base}/api/nope`)).status, 404);
  } finally {
    server.close();
  }
});

test('idle games are cleaned up; connected ones are kept', () => {
  let now = 0;
  const store = new RoomStore({ now: () => now });
  const a = store.create({ name: 'A' });
  const b = store.create({ name: 'B' });
  store.rooms.get(b.code).players[0].connections = 1;
  now = ROOM_IDLE_MS + 1;
  store.sweep();
  assert.equal(store.rooms.has(a.code), false);
  assert.equal(store.rooms.has(b.code), true);
});

test('names are tidied and default sensibly', () => {
  const store = new RoomStore();
  const { code } = store.create({ name: '  \u0007A very long name indeed!!  ' });
  store.join(code, { name: '' });
  const view = viewFor(store.rooms.get(code), 0);
  assert.deepEqual(view.names, ['A very long name', 'Player 2']);
});

test('a bad fleet is refused', () => {
  const store = new RoomStore();
  assert.throws(() => store.create({ fleet: [5, 5, 5, 5] }));
});
