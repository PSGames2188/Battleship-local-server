// Browser screens for the core game. All rules live in /shared/game.js.
import {
  COLUMNS, ROW_COUNT, COL_COUNT, DEFAULT_FLEET, MAX_STUDS, SHIP_NAMES,
  MIN_SHIP_LENGTH, MAX_SHIP_LENGTH, HORIZONTAL, VERTICAL,
  toLabel, studCount, validateFleet, createBoard, canPlace, placeShip, removeShip,
  isFleetPlaced, randomPlacement, shipCells, shotAt, createGame, setPlayerBoard, fire,
} from '/shared/game.js';

const $ = (id) => document.getElementById(id);
const HUMAN = 0;
const COMPUTER = 1;

const state = {
  fleet: [...DEFAULT_FLEET],
  customCounts: { 5: 1, 4: 1, 3: 2, 2: 1 },
  board: null, // board being placed
  selectedShip: 0,
  orientation: HORIZONTAL,
  hover: null, // { row, col }
  game: null,
  busy: false, // computer is taking its turn
};

// ---------- Helpers ----------

function show(screen) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== `screen-${screen}`;
}

/** Builds an empty grid with A-K / 1-9 labels and calls onCell for each cell button. */
function buildGrid(container, onCell) {
  container.innerHTML = '';
  container.appendChild(Object.assign(document.createElement('div'), { className: 'label' }));
  for (const letter of COLUMNS) {
    container.appendChild(Object.assign(document.createElement('div'), { className: 'label', textContent: letter }));
  }
  const cells = [];
  for (let row = 0; row < ROW_COUNT; row++) {
    container.appendChild(Object.assign(document.createElement('div'), { className: 'label', textContent: row + 1 }));
    cells.push([]);
    for (let col = 0; col < COL_COUNT; col++) {
      const btn = document.createElement('button');
      btn.className = 'cell';
      btn.setAttribute('aria-label', toLabel(row, col));
      onCell?.(btn, row, col);
      container.appendChild(btn);
      cells[row].push(btn);
    }
  }
  return cells;
}

function pips(n) { return '■'.repeat(n); }

// ---------- 1. Fleet setup ----------

function renderCustomRows() {
  const wrap = $('custom-rows');
  wrap.innerHTML = '';
  for (let len = MAX_SHIP_LENGTH; len >= MIN_SHIP_LENGTH; len--) {
    const row = document.createElement('div');
    row.className = 'custom-row';
    row.innerHTML = `
      <span class="name">${SHIP_NAMES[len]} <span class="pips">${pips(len)}</span></span>
      <button data-len="${len}" data-step="-1" aria-label="One fewer ${SHIP_NAMES[len]}">−</button>
      <span class="count">${state.customCounts[len]}</span>
      <button data-len="${len}" data-step="1" aria-label="One more ${SHIP_NAMES[len]}">+</button>`;
    wrap.appendChild(row);
  }
  const fleet = customFleet();
  $('studs-used').textContent = studCount(fleet);
  for (const btn of wrap.querySelectorAll('button')) {
    const len = Number(btn.dataset.len);
    const step = Number(btn.dataset.step);
    btn.disabled = step < 0 ? state.customCounts[len] === 0 : studCount(fleet) + len > MAX_STUDS;
  }
}

function customFleet() {
  const fleet = [];
  for (let len = MAX_SHIP_LENGTH; len >= MIN_SHIP_LENGTH; len--) {
    for (let i = 0; i < state.customCounts[len]; i++) fleet.push(len);
  }
  return fleet;
}

function fleetMode() {
  return document.querySelector('input[name="fleet-mode"]:checked').value;
}

function initSetup() {
  for (const el of document.querySelectorAll('.max-studs')) el.textContent = MAX_STUDS;
  for (const radio of document.querySelectorAll('input[name="fleet-mode"]')) {
    radio.addEventListener('change', () => {
      $('custom-fleet').hidden = fleetMode() !== 'custom';
      $('setup-error').textContent = '';
    });
  }
  $('custom-rows').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const len = Number(btn.dataset.len);
    state.customCounts[len] = Math.max(0, state.customCounts[len] + Number(btn.dataset.step));
    renderCustomRows();
  });
  $('btn-start').addEventListener('click', () => {
    const fleet = fleetMode() === 'custom' ? customFleet() : [...DEFAULT_FLEET];
    const check = validateFleet(fleet);
    if (!check.ok) { $('setup-error').textContent = check.error; return; }
    state.fleet = fleet;
    startPlacement();
  });
  renderCustomRows();
}

// ---------- 2. Placement ----------

let placeCells = [];

function startPlacement() {
  state.board = createBoard(state.fleet);
  state.selectedShip = 0;
  state.orientation = HORIZONTAL;
  state.hover = null;
  placeCells = buildGrid($('place-board'), (btn, row, col) => {
    btn.addEventListener('mouseenter', () => { state.hover = { row, col }; renderPlacement(); });
    btn.addEventListener('click', () => onPlaceClick(row, col));
  });
  show('place');
  renderPlacement();
}

function nextUnplaced(from = 0) {
  const n = state.board.fleet.length;
  for (let i = 0; i < n; i++) {
    const id = (from + i) % n;
    if (!state.board.ships.some((s) => s.id === id)) return id;
  }
  return null;
}

function onPlaceClick(row, col) {
  $('place-error').textContent = '';
  const existing = state.board.ships.find((s) => s.cells.some((c) => c.row === row && c.col === col));
  // Tapping a placed ship (when not holding a different one over it) picks it up.
  if (existing && (state.selectedShip === null || state.board.ships.some((s) => s.id === state.selectedShip))) {
    state.board = removeShip(state.board, existing.id);
    state.selectedShip = existing.id;
    state.orientation = existing.orientation;
    renderPlacement();
    return;
  }
  if (state.selectedShip === null) return;
  const check = canPlace(state.board, state.selectedShip, row, col, state.orientation);
  if (!check.ok) { $('place-error').textContent = check.error; return; }
  state.board = placeShip(state.board, state.selectedShip, row, col, state.orientation);
  state.selectedShip = nextUnplaced(state.selectedShip + 1);
  renderPlacement();
}

function rotate() {
  state.orientation = state.orientation === HORIZONTAL ? VERTICAL : HORIZONTAL;
  renderPlacement();
}

function renderPlacement() {
  const { board } = state;
  for (const row of placeCells) for (const btn of row) btn.className = 'cell';
  for (const ship of board.ships) {
    for (const c of ship.cells) placeCells[c.row][c.col].classList.add('ship');
  }
  // Preview where the selected ship would go.
  if (state.hover && state.selectedShip !== null && !board.ships.some((s) => s.id === state.selectedShip)) {
    const len = board.fleet[state.selectedShip].length;
    const ok = canPlace(board, state.selectedShip, state.hover.row, state.hover.col, state.orientation).ok;
    for (const c of shipCells(state.hover.row, state.hover.col, len, state.orientation)) {
      placeCells[c.row]?.[c.col]?.classList.add(ok ? 'preview-ok' : 'preview-bad');
    }
  }
  $('orient-label').textContent = state.orientation === HORIZONTAL ? 'across' : 'down';

  const list = $('ship-list');
  list.innerHTML = '';
  for (const spec of board.fleet) {
    const li = document.createElement('li');
    const placed = board.ships.some((s) => s.id === spec.id);
    li.className = `${placed ? 'placed' : ''} ${state.selectedShip === spec.id ? 'active' : ''}`;
    li.innerHTML = `<span>${spec.name}</span><span class="pips">${pips(spec.length)}</span>`;
    li.addEventListener('click', () => {
      if (placed) state.board = removeShip(state.board, spec.id);
      state.selectedShip = spec.id;
      renderPlacement();
    });
    list.appendChild(li);
  }
  $('btn-ready').disabled = !isFleetPlaced(board);
}

function initPlacement() {
  $('btn-rotate').addEventListener('click', rotate);
  $('place-board').addEventListener('mouseleave', () => { state.hover = null; renderPlacement(); });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'r' || e.key === 'R') && !$('screen-place').hidden) rotate();
  });
  $('btn-random').addEventListener('click', () => {
    state.board = randomPlacement(state.fleet);
    state.selectedShip = null;
    $('place-error').textContent = '';
    renderPlacement();
  });
  $('btn-clear').addEventListener('click', () => {
    state.board = createBoard(state.fleet);
    state.selectedShip = 0;
    renderPlacement();
  });
  $('btn-ready').addEventListener('click', startBattle);
}

// ---------- 3. Battle ----------

let enemyCells = [];
let ownCells = [];

function startBattle() {
  let game = createGame({ fleet: state.fleet });
  game = setPlayerBoard(game, HUMAN, state.board);
  game = setPlayerBoard(game, COMPUTER, randomPlacement(state.fleet));
  state.game = game;
  state.busy = false;
  enemyCells = buildGrid($('enemy-board'), (btn, row, col) => {
    btn.addEventListener('click', () => onFire(row, col));
  });
  ownCells = buildGrid($('own-board'), (btn) => { btn.disabled = true; });
  $('log').innerHTML = '';
  $('btn-again').hidden = true;
  setStatus('Your turn: pick a square in enemy waters.');
  show('battle');
  renderBattle();
}

function setStatus(text, kind = '') {
  const el = $('status');
  el.textContent = text;
  el.className = `status ${kind}`;
}

function describeShot(entry, who) {
  if (entry.result === 'miss') return `${who} fired at ${entry.label}: miss.`;
  if (entry.result === 'hit') return `${who} fired at ${entry.label}: hit!`;
  return `${who} fired at ${entry.label}: sunk the ${entry.shipName}!`;
}

function addLog(text) {
  const li = document.createElement('li');
  li.textContent = text;
  $('log').prepend(li);
}

function onFire(row, col) {
  const { game } = state;
  if (state.busy || game.phase !== 'playing' || game.currentPlayer !== HUMAN) return;
  if (shotAt(game.boards[COMPUTER], row, col)) return;
  const out = fire(game, HUMAN, row, col);
  state.game = out.game;
  const text = describeShot(out, 'You');
  addLog(text);
  renderBattle();
  if (out.won) { finish(true); return; }
  setStatus(`${text} The enemy is aiming…`);
  state.busy = true;
  setTimeout(computerTurn, 700);
}

// Placeholder opponent: fires at a random square it hasn't tried.
// Step 2 replaces this with the real easy and hard computer players.
function computerTurn() {
  const { game } = state;
  const target = game.boards[HUMAN];
  const open = [];
  for (let r = 0; r < ROW_COUNT; r++) {
    for (let c = 0; c < COL_COUNT; c++) if (!shotAt(target, r, c)) open.push([r, c]);
  }
  const [row, col] = open[Math.floor(Math.random() * open.length)];
  const out = fire(game, COMPUTER, row, col);
  state.game = out.game;
  state.busy = false;
  const text = describeShot(out, 'Enemy');
  addLog(text);
  renderBattle();
  if (out.won) { finish(false); return; }
  setStatus(`${text} Your turn.`);
}

function paintBoard(cells, board, { revealShips }) {
  const last = state.game.log[state.game.log.length - 1];
  for (let r = 0; r < ROW_COUNT; r++) {
    for (let c = 0; c < COL_COUNT; c++) cells[r][c].className = 'cell';
  }
  if (revealShips) {
    for (const ship of board.ships) for (const c of ship.cells) cells[c.row][c.col].classList.add('ship');
  }
  for (const shot of board.shots) {
    const btn = cells[shot.row][shot.col];
    if (shot.result === 'miss') { btn.classList.add('miss'); continue; }
    const ship = board.ships.find((s) => s.id === shot.shipId);
    btn.classList.add(ship.hits >= ship.cells.length ? 'sunk' : 'hit');
  }
  if (last && board === state.game.boards[1 - last.player]) {
    cells[last.row][last.col].classList.add('last');
  }
}

function renderFleetStatus(el, board) {
  el.innerHTML = '';
  for (const spec of board.fleet) {
    const ship = board.ships.find((s) => s.id === spec.id);
    const li = document.createElement('li');
    li.textContent = `${spec.name} (${spec.length})`;
    if (ship.hits >= ship.cells.length) li.className = 'sunk';
    el.appendChild(li);
  }
}

function renderBattle() {
  const { game } = state;
  const over = game.phase === 'over';
  paintBoard(enemyCells, game.boards[COMPUTER], { revealShips: over });
  paintBoard(ownCells, game.boards[HUMAN], { revealShips: true });
  for (let r = 0; r < ROW_COUNT; r++) {
    for (let c = 0; c < COL_COUNT; c++) {
      enemyCells[r][c].disabled = over || state.busy || !!shotAt(game.boards[COMPUTER], r, c);
    }
  }
  renderFleetStatus($('enemy-fleet'), game.boards[COMPUTER]);
  renderFleetStatus($('own-fleet'), game.boards[HUMAN]);
}

function finish(humanWon) {
  const shots = state.game.log.filter((e) => e.player === HUMAN).length;
  if (humanWon) setStatus(`You win! You sank the whole enemy fleet in ${shots} shots.`, 'win');
  else setStatus('You lose. The enemy sank your whole fleet.', 'lose');
  renderBattle();
  $('btn-again').hidden = false;
}

$('btn-again').addEventListener('click', () => show('setup'));

initSetup();
initPlacement();
show('setup');
