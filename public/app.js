// Browser screens. All rules live in /shared/game.js and the computer
// opponent in /shared/ai.js. For separate-device games the server runs the
// same rules and this page only sends placements and shots (see "Online").
import {
  COLUMNS, ROW_COUNT, COL_COUNT, DEFAULT_FLEET, MAX_STUDS, SHIP_NAMES,
  MIN_SHIP_LENGTH, MAX_SHIP_LENGTH, HORIZONTAL, VERTICAL,
  toLabel, studCount, validateFleet, createBoard, canPlace, placeShip, removeShip,
  isFleetPlaced, randomPlacement, shipCells, shotAt, createGame, setPlayerBoard, fire, publicView,
} from '/shared/game.js';
import { chooseShot } from '/shared/ai.js';
import { play, playShot, bindMuteButton } from './sound.js';

const $ = (id) => document.getElementById(id);
const HUMAN = 0;
const COMPUTER = 1;
const RESULT_DELAY = 2; // seconds from the last shot to the win/lose music or turn bell

const state = {
  mode: 'ai', // 'ai' (vs computer), 'hotseat' (two players, one device) or 'online' (separate devices)
  difficulty: 'hard',
  names: ['Player 1', 'Player 2'],
  placingPlayer: 0,
  boards: [null, null], // finished placements, before the battle starts
  viewer: 0, // whose boards are on screen during the battle
  fleet: [...DEFAULT_FLEET],
  customCounts: { 5: 1, 4: 1, 3: 2, 2: 1 },
  board: null, // board being placed
  selectedShip: 0,
  orientation: HORIZONTAL,
  hover: null, // { row, col }
  game: null,
  busy: false, // computer is thinking, or a hotseat shot is waiting for the handoff
  online: null, // { code, token, seat, view, es, placingRound, battleRound, pending } in online games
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

/**
 * Adds the classes that draw a ship's hull on the board: its direction (h or v)
 * and whether each square is the bow, the middle or the stern. `only` limits
 * which of the ship's squares are marked.
 */
function markHull(grid, cells, orientation, cls, only = cells) {
  cells.forEach((c, i) => {
    if (!only.includes(c)) return;
    const part = i === 0 ? 'bow' : i === cells.length - 1 ? 'stern' : 'mid';
    grid[c.row][c.col].classList.add(cls, orientation === VERTICAL ? 'v' : 'h', part);
  });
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

function checkedValue(name) {
  return document.querySelector(`input[name="${name}"]:checked`).value;
}

function initSetup() {
  for (const el of document.querySelectorAll('.max-studs')) el.textContent = MAX_STUDS;
  for (const radio of document.querySelectorAll('input[name="game-mode"]')) {
    radio.addEventListener('change', () => {
      $('ai-options').hidden = checkedValue('game-mode') !== 'ai';
      $('hotseat-options').hidden = checkedValue('game-mode') !== 'hotseat';
      $('online-options').hidden = checkedValue('game-mode') !== 'online';
      updateSetupForm();
    });
  }
  for (const radio of document.querySelectorAll('input[name="online-action"]')) {
    radio.addEventListener('change', updateSetupForm);
  }
  for (const id of ['join-code', 'quick-code']) {
    $(id).addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
    });
  }
  $('online-name').value = $('quick-name').value = localStorage.getItem(NAME_KEY) || '';
  $('quick-join').addEventListener('submit', (e) => {
    e.preventDefault();
    $('quick-error').textContent = '';
    joinOnline($('quick-code').value, $('quick-name').value, $('btn-quick-join'), $('quick-error'));
  });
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
    $('setup-error').textContent = '';
    const joining = checkedValue('game-mode') === 'online' && checkedValue('online-action') === 'join';
    const fleet = fleetMode() === 'custom' ? customFleet() : [...DEFAULT_FLEET];
    const check = validateFleet(fleet);
    if (!joining && !check.ok) { $('setup-error').textContent = check.error; return; }
    if (checkedValue('game-mode') === 'online') { startOnlineFromSetup(fleet, joining); return; }
    state.fleet = fleet;
    state.mode = checkedValue('game-mode');
    state.difficulty = checkedValue('difficulty');
    state.names = [0, 1].map((i) => $(`name-${i}`).value.trim() || `Player ${i + 1}`);
    state.boards = [null, null];
    startPlacement(0);
  });
  renderCustomRows();
  // A shared link like http://server:3000/?join=ABCD fills in the code.
  const joinCode = new URLSearchParams(location.search).get('join');
  if (joinCode) {
    document.querySelector('input[name="game-mode"][value="online"]').checked = true;
    document.querySelector('input[name="online-action"][value="join"]').checked = true;
    $('join-code').value = $('quick-code').value = joinCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    $('ai-options').hidden = true;
    $('online-options').hidden = false;
    history.replaceState(null, '', location.pathname);
  }
  updateSetupForm();
}

/** Joining uses the host's fleet, so the fleet choice is hidden then. */
function updateSetupForm() {
  const online = checkedValue('game-mode') === 'online';
  const joining = online && checkedValue('online-action') === 'join';
  $('join-code-field').hidden = !joining;
  $('fleet-section').hidden = joining;
  $('btn-start').textContent = joining ? 'Join game' : 'Next: place ships';
}

// ---------- Handoff (pass-and-play) ----------

/** Hides everything behind a screen until the next player taps the button. */
function handoff(title, text, buttonLabel, onReady) {
  $('handoff-title').textContent = title;
  $('handoff-text').textContent = text;
  const btn = $('btn-handoff');
  btn.textContent = buttonLabel;
  btn.onclick = onReady;
  show('handoff');
}

// ---------- 2. Placement ----------
// Ships are dragged with pointer events, which work the same for a mouse and a
// finger (HTML5 drag-and-drop does not work on iPhone Safari). Drag a ship from
// the dock onto the board, drag a placed ship to move it, drag it off the board
// to put it back, and tap it to turn it. Tapping a ship in the dock and then a
// square still works, and so does the keyboard.

let placeCells = [];
// The ship being dragged: { shipId, orientation, grab (which square was grabbed),
// pointerId, startX, startY, moved, anchor ({row, col} or null), ghost, fromBoard }
let drag = null;
const DRAG_THRESHOLD = 6; // pixels a press must move before it counts as a drag
const flip = (o) => (o === HORIZONTAL ? VERTICAL : HORIZONTAL);
const placedShip = (id) => (id === null ? null : state.board.ships.find((s) => s.id === id) || null);
const shipAtCell = (row, col) => state.board.ships.find((s) => s.cells.some((c) => c.row === row && c.col === col)) || null;

function startPlacement(player) {
  state.placingPlayer = player;
  $('place-title').textContent = state.mode === 'hotseat'
    ? `${state.names[player]}, place your ships` : 'Place your ships';
  $('place-error').textContent = '';
  state.board = createBoard(state.fleet);
  state.selectedShip = 0;
  state.orientation = HORIZONTAL;
  state.hover = null;
  cancelDrag();
  placeCells = buildGrid($('place-board'), (btn, row, col) => {
    btn.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' && !drag) { state.hover = { row, col }; renderBoardCells(); }
    });
    btn.addEventListener('pointerdown', (e) => {
      const ship = shipAtCell(row, col);
      if (!ship) return; // empty square: handled by click (tap to place)
      const grab = ship.orientation === VERTICAL ? row - ship.row : col - ship.col;
      beginDrag(e, ship.id, ship.orientation, grab, true);
    });
    btn.addEventListener('click', (e) => onCellClick(e, row, col));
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

// ----- Dragging -----

function beginDrag(e, shipId, orientation, grab, fromBoard, fromDock = false) {
  if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault(); // no text selection, no long-press menu
  drag = {
    shipId, orientation, grab, fromBoard, fromDock, startEl: e.currentTarget, pointerId: e.pointerId,
    startX: e.clientX, startY: e.clientY, moved: false, anchor: null, ghost: null,
  };
}

function onDragMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
    drag.moved = true;
    state.hover = null;
    $('place-error').textContent = '';
    drag.ghost = makeGhost();
    document.body.appendChild(drag.ghost);
    document.body.classList.add('dragging');
  }
  e.preventDefault();
  drag.x = e.clientX;
  drag.y = e.clientY;
  updateDrag();
}

/** Works out which squares the dragged ship covers and redraws the preview. */
function updateDrag() {
  const len = state.board.fleet[drag.shipId].length;
  const cell = cellAtPoint(drag.x, drag.y);
  if (cell) {
    // Line the grabbed square up with the square under the pointer, then nudge
    // the ship back inside the board so dropping near an edge is easy.
    const vertical = drag.orientation === VERTICAL;
    let row = cell.row - (vertical ? drag.grab : 0);
    let col = cell.col - (vertical ? 0 : drag.grab);
    row = Math.max(0, Math.min(row, ROW_COUNT - (vertical ? len : 1)));
    col = Math.max(0, Math.min(col, COL_COUNT - (vertical ? 1 : len)));
    drag.anchor = { row, col };
  } else {
    drag.anchor = null;
  }
  styleGhost();
  renderBoardCells();
}

function onDragEnd(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const d = drag;
  if (!d.moved) { // a tap, not a drag
    drag = null;
    if (d.fromBoard && !d.fromDock) rotatePlaced(placedShip(d.shipId));
    else selectFromDock(d.shipId);
    suppressClick(d);
    return;
  }
  const name = state.board.fleet[d.shipId].name;
  cancelDrag();
  if (d.anchor) {
    const check = canPlace(state.board, d.shipId, d.anchor.row, d.anchor.col, d.orientation);
    if (check.ok) {
      state.board = placeShip(state.board, d.shipId, d.anchor.row, d.anchor.col, d.orientation);
      play('place');
      state.selectedShip = d.shipId;
      state.orientation = d.orientation;
    } else {
      $('place-error').textContent = check.error;
    }
  } else if (d.fromBoard) {
    // Dropped off the board: back to the dock.
    state.board = removeShip(state.board, d.shipId);
    state.selectedShip = d.shipId;
    $('place-error').textContent = `${name} is back in the dock.`;
  }
  suppressClick(d);
  renderPlacement();
}

function cancelDrag() {
  drag?.ghost?.remove();
  document.body.classList.remove('dragging');
  drag = null;
}

function cellAtPoint(x, y) {
  const el = document.elementFromPoint(x, y);
  for (let row = 0; row < placeCells.length; row++) {
    const col = placeCells[row].indexOf(el);
    if (col !== -1) return { row, col };
  }
  return null;
}

/** The floating ship that follows the pointer while it is off the board. */
function makeGhost() {
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  for (let i = 0; i < state.board.fleet[drag.shipId].length; i++) ghost.appendChild(document.createElement('span'));
  return ghost;
}

function styleGhost() {
  const { ghost } = drag;
  const size = placeCells[0][0].getBoundingClientRect().width;
  const step = size + 2; // board gap
  ghost.style.setProperty('--size', `${size}px`);
  ghost.classList.toggle('vertical', drag.orientation === VERTICAL);
  // Over the board the green/red preview shows the ship, so hide the ghost.
  ghost.classList.toggle('over-board', !!drag.anchor);
  const dx = drag.orientation === VERTICAL ? size / 2 : drag.grab * step + size / 2;
  const dy = drag.orientation === VERTICAL ? drag.grab * step + size / 2 : size / 2;
  ghost.style.transform = `translate(${drag.x - dx}px, ${drag.y - dy}px)`;
}

// ----- Taps, rotation and keyboard -----

// The browser sends a click after a tap or drag that started on a square. The
// pointer handlers have already dealt with it, so that click is ignored.
let suppressed = { el: null, until: 0 };
function suppressClick(d) {
  suppressed = d.fromBoard && !d.fromDock ? { el: d.startEl, until: Date.now() + 500 } : { el: null, until: 0 };
}

function onCellClick(e, row, col) {
  if (e.currentTarget === suppressed.el && Date.now() < suppressed.until && e.detail !== 0) return;
  suppressed = { el: null, until: 0 };
  $('place-error').textContent = '';
  const ship = shipAtCell(row, col);
  if (ship) { rotatePlaced(ship); return; } // keyboard Enter on a ship
  const id = state.selectedShip;
  if (id === null || placedShip(id)) return;
  const check = canPlace(state.board, id, row, col, state.orientation);
  if (!check.ok) { $('place-error').textContent = check.error; return; }
  state.board = placeShip(state.board, id, row, col, state.orientation);
  play('place');
  state.selectedShip = nextUnplaced(id + 1);
  renderPlacement();
}

function selectFromDock(id) {
  $('place-error').textContent = '';
  state.selectedShip = id;
  renderPlacement();
}

/** Turns a placed ship. If it would not fit, slides it along to find room. */
function rotatePlaced(ship) {
  if (!ship) return;
  $('place-error').textContent = '';
  state.selectedShip = ship.id;
  const o = flip(ship.orientation);
  const len = state.board.fleet[ship.id].length;
  for (let k = 0; k < len; k++) {
    const row = o === VERTICAL ? ship.row - k : ship.row;
    const col = o === VERTICAL ? ship.col : ship.col - k;
    if (canPlace(state.board, ship.id, row, col, o).ok) {
      state.board = placeShip(state.board, ship.id, row, col, o);
      state.orientation = o;
      play('rotate');
      renderPlacement();
      return;
    }
  }
  $('place-error').textContent = `No room to turn the ${state.board.fleet[ship.id].name} here. Drag it somewhere with more space.`;
  renderPlacement();
}

function rotate() {
  if (drag?.moved) { drag.orientation = flip(drag.orientation); play('rotate'); updateDrag(); return; }
  const ship = placedShip(state.selectedShip);
  if (ship) { rotatePlaced(ship); return; }
  state.orientation = flip(state.orientation);
  play('rotate');
  renderPlacement();
}

// ----- Drawing -----

function renderPlacement() {
  renderBoardCells();
  renderDock();
  $('btn-ready').disabled = !isFleetPlaced(state.board);
}

function renderBoardCells() {
  const { board } = state;
  const moving = drag?.moved ? drag.shipId : null;
  for (const row of placeCells) for (const btn of row) btn.className = 'cell';
  for (const ship of board.ships) {
    if (ship.id === moving) continue; // shown as the preview instead
    markHull(placeCells, ship.cells, ship.orientation, 'ship');
    if (ship.id === state.selectedShip) for (const c of ship.cells) placeCells[c.row][c.col].classList.add('selected');
  }
  let preview = null;
  if (drag?.moved && drag.anchor) {
    preview = { id: drag.shipId, ...drag.anchor, orientation: drag.orientation };
  } else if (!drag && state.hover && state.selectedShip !== null && !placedShip(state.selectedShip)) {
    preview = { id: state.selectedShip, ...state.hover, orientation: state.orientation };
  }
  if (preview) {
    const len = board.fleet[preview.id].length;
    const ok = canPlace(board, preview.id, preview.row, preview.col, preview.orientation).ok;
    const cells = shipCells(preview.row, preview.col, len, preview.orientation)
      .filter((c) => placeCells[c.row]?.[c.col]);
    // Where it overlaps a ship, tint that ship red rather than drawing two hulls.
    const free = cells.filter((c) => !placeCells[c.row][c.col].classList.contains('ship'));
    for (const c of cells) if (!free.includes(c)) placeCells[c.row][c.col].classList.add('preview-bad');
    markHull(placeCells, cells, preview.orientation, ok ? 'preview-ok' : 'preview-bad', free);
  }
  const selected = placedShip(state.selectedShip);
  $('btn-rotate').textContent = selected
    ? `Turn ${board.fleet[selected.id].name} (R)`
    : `Rotate (R): ${state.orientation === HORIZONTAL ? 'across' : 'down'}`;
}

function renderDock() {
  const { board } = state;
  const list = $('ship-list');
  list.innerHTML = '';
  for (const spec of board.fleet) {
    const li = document.createElement('li');
    const ship = placedShip(spec.id);
    li.className = `${ship ? 'placed' : ''} ${state.selectedShip === spec.id ? 'active' : ''}`;
    const name = Object.assign(document.createElement('span'), {
      className: 'ship-name', textContent: ship ? `✓ ${spec.name}` : spec.name,
    });
    const shape = document.createElement('span');
    shape.className = 'dock-ship';
    shape.title = ship ? 'Drag to move' : 'Drag onto the board';
    for (let i = 0; i < spec.length; i++) shape.appendChild(document.createElement('span'));
    li.append(name, shape);
    li.addEventListener('pointerdown', (e) => {
      const seg = [...shape.children].indexOf(e.target);
      const grab = Math.max(0, seg);
      if (ship) {
        // Dragging a placed ship from the dock moves it, keeping its direction.
        beginDrag(e, spec.id, ship.orientation, ship.orientation === VERTICAL ? 0 : grab, true, true);
      } else {
        beginDrag(e, spec.id, state.orientation, state.orientation === VERTICAL ? 0 : grab, false);
      }
    });
    list.appendChild(li);
  }
}

function initPlacement() {
  $('btn-rotate').addEventListener('click', rotate);
  $('place-board').addEventListener('mouseleave', () => { state.hover = null; if (!drag) renderBoardCells(); });
  window.addEventListener('pointermove', onDragMove, { passive: false });
  // iPhone Safari can still treat the first touch as the start of a scroll or a
  // text selection, which cancels the drag. Blocking the touch itself once a
  // ship has been pressed makes press-and-drag work first time.
  for (const el of [$('ship-list'), $('place-board')]) {
    el.addEventListener('touchstart', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  }
  window.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  window.addEventListener('pointerup', onDragEnd);
  window.addEventListener('pointercancel', (e) => {
    if (drag && e.pointerId === drag.pointerId) { cancelDrag(); renderPlacement(); }
  });
  document.addEventListener('keydown', (e) => {
    if ($('screen-place').hidden || e.target.matches?.('input')) return;
    if (e.key === 'r' || e.key === 'R') rotate();
    if (e.key === 'Escape' && drag) { cancelDrag(); renderPlacement(); }
  });
  $('btn-random').addEventListener('click', () => {
    cancelDrag();
    state.board = randomPlacement(state.fleet);
    play('place');
    state.selectedShip = null;
    $('place-error').textContent = '';
    renderPlacement();
  });
  $('btn-clear').addEventListener('click', () => {
    cancelDrag();
    state.board = createBoard(state.fleet);
    state.selectedShip = 0;
    $('place-error').textContent = '';
    renderPlacement();
  });
  $('btn-ready').addEventListener('click', onPlacementDone);
}

// ---------- 3. Battle ----------

let enemyCells = [];
let ownCells = [];

function onPlacementDone() {
  if (state.mode === 'online') { submitOnlineBoard(); return; }
  state.boards[state.placingPlayer] = state.board;
  if (state.mode === 'ai') {
    state.boards[COMPUTER] = randomPlacement(state.fleet);
    startBattle();
  } else if (state.placingPlayer === 0) {
    const next = state.names[1];
    handoff(`Pass the device to ${next}`, `${state.names[0]}'s ships are hidden. No peeking!`,
      `I'm ${next}: place my ships`, () => startPlacement(1));
  } else {
    const first = state.names[0];
    handoff(`Pass the device to ${first}`, `Both fleets are ready. ${first} fires first.`,
      `I'm ${first}: start the battle`, startBattle);
  }
}

function startBattle() {
  let game = createGame({ fleet: state.fleet });
  game = setPlayerBoard(game, 0, state.boards[0]);
  game = setPlayerBoard(game, 1, state.boards[1]);
  state.game = game;
  state.busy = false;
  state.viewer = 0;
  buildBattleBoards();
  $('battle-note').textContent = state.mode === 'ai'
    ? `Computer opponent: ${state.difficulty === 'easy' ? 'Easy' : 'Hard'}.`
    : 'Pass-and-play: hand the device over when prompted.';
  showTurn();
}

function buildBattleBoards() {
  enemyCells = buildGrid($('enemy-board'), (btn, row, col) => {
    btn.addEventListener('click', () => onFire(row, col));
  });
  ownCells = buildGrid($('own-board'), (btn) => { btn.disabled = true; });
  $('log').innerHTML = '';
  $('btn-again').hidden = true;
  $('btn-pass').hidden = true;
}

/** Who a player is called in messages: "You"/"The computer", or their name. */
function nameOf(player) {
  if (state.mode === 'ai') return player === HUMAN ? 'You' : 'The computer';
  if (state.mode === 'online') return player === state.online.seat ? 'You' : state.online.view.names[player];
  return state.names[player];
}

/** Shows the battle from the current player's side, ready for their shot. */
function showTurn() {
  state.viewer = state.game.currentPlayer;
  state.busy = false;
  $('btn-pass').hidden = true;
  if (state.mode === 'ai') {
    $('enemy-title').textContent = 'Enemy waters';
    $('own-title').textContent = 'Your fleet';
  } else {
    $('enemy-title').textContent = `${state.names[1 - state.viewer]}'s waters`;
    $('own-title').textContent = `${state.names[state.viewer]}'s fleet`;
  }
  const last = state.game.log[state.game.log.length - 1];
  const lead = last ? `${describeShot(last)} ` : '';
  const who = state.mode === 'ai' ? 'Your turn' : `${state.names[state.viewer]}, your turn`;
  setStatus(`${lead}${who}: pick a square in enemy waters.`);
  show('battle');
  renderBattle();
}

function setStatus(text, kind = '') {
  const el = $('status');
  el.textContent = text;
  el.className = `status ${kind}`;
}

function describeShot(entry) {
  const who = nameOf(entry.player);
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
  const shooter = state.viewer;
  if (state.busy || game.phase !== 'playing' || game.currentPlayer !== shooter) return;
  if (shotAt(game.boards[1 - shooter], row, col)) return;
  if (state.mode === 'online') { fireOnline(row, col); return; }
  const out = fire(game, shooter, row, col);
  playShot(out.result);
  state.game = out.game;
  const text = describeShot(out);
  addLog(text);
  state.busy = true;
  renderBattle();
  if (out.won) { finish(shooter); return; }
  if (state.mode === 'ai') {
    setStatus(`${text} The computer is aiming…`);
    setTimeout(computerTurn, 700);
  } else {
    // Let the shooter see the result, then hand over.
    const next = state.names[1 - shooter];
    setStatus(text);
    const btn = $('btn-pass');
    btn.textContent = `Done: pass to ${next}`;
    btn.hidden = false;
    btn.onclick = () => handoff(`Pass the device to ${next}`, text,
      `I'm ${next}: show my boards`, showTurn);
  }
}

function computerTurn() {
  const { game } = state;
  const { row, col } = chooseShot(publicView(game.boards[HUMAN]), state.difficulty);
  const out = fire(game, COMPUTER, row, col);
  playShot(out.result);
  state.game = out.game;
  addLog(describeShot(out));
  if (out.won) { renderBattle(); finish(COMPUTER); return; }
  showTurn();
}

/** Ids of sunk ships, for a full board or for the opponent's public view of one. */
function sunkIds(board) {
  const sunk = board.ships ? board.ships.filter((s) => s.hits >= s.cells.length) : board.sunkShips;
  return new Set(sunk.map((s) => s.id));
}

function paintBoard(cells, board, { revealShips }) {
  const last = state.game.log[state.game.log.length - 1];
  const sunk = sunkIds(board);
  for (let r = 0; r < ROW_COUNT; r++) {
    for (let c = 0; c < COL_COUNT; c++) cells[r][c].className = 'cell';
  }
  // Your own ships are always drawn; the enemy's only once sunk.
  const ships = board.ships
    ? board.ships.filter((s) => revealShips || sunk.has(s.id))
    : board.sunkShips;
  for (const ship of ships) markHull(cells, ship.cells, ship.orientation, 'ship');
  for (const shot of board.shots) {
    const btn = cells[shot.row][shot.col];
    if (shot.result === 'miss') { btn.classList.add('miss'); continue; }
    btn.classList.add(sunk.has(shot.shipId) ? 'sunk' : 'hit');
  }
  if (last && board === state.game.boards[1 - last.player]) {
    cells[last.row][last.col].classList.add('last');
  }
}

function renderFleetStatus(el, board) {
  el.innerHTML = '';
  const sunk = sunkIds(board);
  for (const spec of board.fleet) {
    const li = document.createElement('li');
    li.textContent = `${spec.name} (${spec.length})`;
    if (sunk.has(spec.id)) li.className = 'sunk';
    el.appendChild(li);
  }
}

function renderBattle() {
  const { game } = state;
  const over = game.phase === 'over';
  const me = state.viewer;
  const enemy = game.boards[1 - me];
  paintBoard(enemyCells, enemy, { revealShips: over });
  paintBoard(ownCells, game.boards[me], { revealShips: true });
  for (let r = 0; r < ROW_COUNT; r++) {
    for (let c = 0; c < COL_COUNT; c++) {
      enemyCells[r][c].disabled = over || state.busy || !!shotAt(enemy, r, c);
    }
  }
  renderFleetStatus($('enemy-fleet'), enemy);
  renderFleetStatus($('own-fleet'), game.boards[me]);
}

function finish(winner) {
  const shots = state.game.log.filter((e) => e.player === winner).length;
  play(state.mode === 'ai' && winner === COMPUTER ? 'lose' : 'win', RESULT_DELAY);
  if (state.mode === 'ai') {
    if (winner === HUMAN) setStatus(`You win! You sank the whole enemy fleet in ${shots} shots.`, 'win');
    else setStatus(`You lose. The computer sank your whole fleet in ${shots} shots.`, 'lose');
  } else {
    setStatus(`${state.names[winner]} wins! The whole enemy fleet sank in ${shots} shots.`, 'win');
  }
  $('btn-pass').hidden = true;
  renderBattle();
  $('btn-again').hidden = false;
}

bindMuteButton($('btn-sound'));

$('btn-again').addEventListener('click', () => {
  if (state.mode === 'online') requestRematch();
  else show('setup');
});

// ---------- Online (separate devices) ----------
// The server holds the real game. This page sends placements and shots, and
// redraws whenever the server pushes a new view over Server-Sent Events.

const SESSION_KEY = 'battleship-online';
const NAME_KEY = 'battleship-name';

async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: res.status });
  return data;
}

async function startOnlineFromSetup(fleet, joining) {
  const name = $('online-name').value;
  if (joining) { joinOnline($('join-code').value, name, $('btn-start'), $('setup-error')); return; }
  localStorage.setItem(NAME_KEY, name.trim());
  const btn = $('btn-start');
  btn.disabled = true;
  try {
    startOnline(await api('/api/games', { name: name.trim(), fleet }));
  } catch (err) {
    $('setup-error').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
}

/** Joins a friend's game by code. Used by the quick-join box and the full setup form. */
async function joinOnline(rawCode, rawName, btn, errorEl) {
  const name = rawName.trim();
  const code = rawCode.trim().toUpperCase();
  localStorage.setItem(NAME_KEY, name);
  $('online-name').value = $('quick-name').value = name;
  if (!/^[A-Z]{4}$/.test(code)) { errorEl.textContent = 'Enter the 4-letter code from your friend\'s screen.'; return; }
  btn.disabled = true;
  try {
    startOnline(await api(`/api/games/${code}/join`, { name }));
  } catch (err) {
    errorEl.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
}

function startOnline({ code, token, seat }) {
  state.mode = 'online';
  state.online = { code, token, seat, view: null, es: null, placingRound: 0, battleRound: 0, pending: false, connected: false };
  localStorage.setItem(SESSION_KEY, JSON.stringify({ code, token, seat }));
  $('wait-title').textContent = 'Connecting…';
  $('wait-text').textContent = '';
  show('wait');
  connectEvents();
}

function connectEvents() {
  const o = state.online;
  if (!o) return;
  o.es?.close();
  const es = new EventSource(`/api/games/${o.code}/events?token=${encodeURIComponent(o.token)}`);
  o.es = es;
  es.addEventListener('state', (e) => {
    if (state.online !== o) return;
    o.connected = true;
    onOnlineState(JSON.parse(e.data));
  });
  es.onerror = () => {
    if (state.online !== o || o.es !== es) return;
    o.connected = false;
    if (o.view) renderOnlineBar(o.view);
    // The browser retries by itself after a dropped connection, but gives up
    // if the server answers with an error, e.g. the game no longer exists.
    if (es.readyState === EventSource.CLOSED) checkGameStillThere(o, es);
  };
}

async function checkGameStillThere(o, es) {
  try {
    const res = await fetch(`/api/games/${o.code}/state?token=${encodeURIComponent(o.token)}`);
    if (res.status === 404 || res.status === 403) {
      endOnline('That game has ended. The server may have restarted. Start a new one below.');
      return;
    }
  } catch { /* server unreachable: keep trying */ }
  setTimeout(() => { if (state.online === o && o.es === es) connectEvents(); }, 3000);
}

// Phones drop connections in the background; reconnect when the page is back.
document.addEventListener('visibilitychange', () => {
  const o = state.online;
  if (document.visibilityState === 'visible' && o && (!o.es || o.es.readyState === EventSource.CLOSED)) connectEvents();
});

function endOnline(message = '') {
  const o = state.online;
  o?.es?.close();
  state.online = null;
  state.mode = 'ai';
  localStorage.removeItem(SESSION_KEY);
  $('online-bar').hidden = true;
  document.title = 'Battleship';
  $('setup-error').textContent = message;
  show('setup');
}

$('btn-leave').addEventListener('click', async () => {
  const o = state.online;
  if (!o) return;
  const playing = o.view && o.view.phase !== 'over' && o.view.opponent.joined && !o.view.opponent.left;
  if (playing && !window.confirm('Leave this game? Your opponent will be told you left.')) return;
  try { await api(`/api/games/${o.code}/leave`, { token: o.token }); } catch { /* leaving anyway */ }
  endOnline();
});

function opponentName(view) {
  return view.opponent.joined ? view.names[1 - view.seat] : 'your friend';
}

function renderOnlineBar(view) {
  const o = state.online;
  const bar = $('online-info');
  bar.textContent = '';
  const add = (text, cls) => bar.appendChild(Object.assign(document.createElement('span'), { textContent: text, className: cls || '' }));
  const opp = opponentName(view);
  if (!view.opponent.joined) {
    add('Game code ');
    add(view.code, 'code');
    bar.appendChild(document.createElement('br'));
    add('Give your friend this code, or send them ', 'muted');
    const link = `${location.origin}/?join=${view.code}`;
    bar.appendChild(Object.assign(document.createElement('a'), { href: link, textContent: link }));
  } else {
    add(`Game ${view.code} · You vs ${opp} `);
    if (view.opponent.left) add(`· ${opp} left the game`, 'warn');
    else if (!view.opponent.connected) add(`· ${opp} is offline, waiting for them to come back`, 'warn');
  }
  if (!o.connected) {
    bar.appendChild(document.createElement('br'));
    add('Lost connection to the server. Reconnecting…', 'warn');
  }
  $('online-bar').hidden = false;
}

function showWait(title, text) {
  $('wait-title').textContent = title;
  $('wait-text').textContent = text;
  show('wait');
}

function onOnlineState(view) {
  const o = state.online;
  if (o.view && view.version < o.view.version) return; // an older update arrived late
  o.view = view;
  state.names = view.names;
  renderOnlineBar(view);
  const opp = opponentName(view);

  if (view.opponent.left && view.phase !== 'over') {
    showWait(`${opp} left the game`, 'Tap "Leave game" to go back and start a new one.');
    return;
  }
  if (view.phase === 'placement') {
    document.title = 'Battleship';
    if (!view.ready) {
      if (o.placingRound !== view.round) {
        o.placingRound = view.round;
        state.fleet = view.fleet;
        startPlacement(view.seat);
      }
      return;
    }
    if (!view.opponent.joined) showWait('Waiting for your friend to join', 'Your ships are in place. The battle starts when your friend joins and places theirs.');
    else showWait(`Waiting for ${opp}`, `Your ships are in place. ${opp} is still placing theirs.`);
    return;
  }
  syncOnlineBattle(view);
}

async function submitOnlineBoard() {
  const o = state.online;
  const btn = $('btn-ready');
  btn.disabled = true;
  $('place-error').textContent = '';
  try {
    const ships = state.board.ships.map(({ id, row, col, orientation }) => ({ id, row, col, orientation }));
    const { view } = await api(`/api/games/${o.code}/board`, { token: o.token, ships });
    if (state.online === o) onOnlineState(view);
  } catch (err) {
    $('place-error').textContent = err.message;
    btn.disabled = false;
  }
}

function syncOnlineBattle(view) {
  const o = state.online;
  const me = view.seat;
  const opp = opponentName(view);
  if (o.battleRound !== view.round) {
    o.battleRound = view.round;
    o.heardShots = view.log.length; // don't replay old shots after a reconnect
    buildBattleBoards();
    $('battle-note').textContent = 'Playing on separate devices. Shots appear on both screens.';
  }
  const boards = [];
  boards[me] = view.myBoard;
  boards[1 - me] = view.enemyBoard;
  state.game = { phase: view.phase, log: view.log, boards, currentPlayer: view.currentPlayer, winner: view.winner };
  state.viewer = me;
  const myTurn = view.phase === 'playing' && view.currentPlayer === me;
  state.busy = o.pending || !myTurn;
  $('enemy-title').textContent = `${opp}'s waters`;
  $('own-title').textContent = 'Your fleet';

  $('log').innerHTML = '';
  for (const entry of view.log) addLog(describeShot(entry));
  playNewOnlineShot(view, myTurn);

  const last = view.log[view.log.length - 1];
  const lead = last ? `${describeShot(last)} ` : '';
  const again = $('btn-again');
  if (view.phase === 'over') {
    const shots = view.log.filter((e) => e.player === view.winner).length;
    if (view.winner === me) setStatus(`You win! You sank ${opp}'s whole fleet in ${shots} shots.`, 'win');
    else setStatus(`${opp} wins. They sank your whole fleet in ${shots} shots.`, 'lose');
    again.hidden = view.opponent.left;
    again.disabled = view.wantsRematch;
    again.textContent = view.wantsRematch ? `Waiting for ${opp} to accept…`
      : view.opponent.wantsRematch ? `${opp} wants a rematch: play again` : 'Rematch';
    $('battle-note').textContent = view.opponent.left ? `${opp} left, so there is no rematch this time.` : '';
    document.title = 'Battleship';
  } else {
    again.hidden = true;
    setStatus(myTurn ? `${lead}Your turn: pick a square in enemy waters.` : `${lead}Waiting for ${opp} to fire…`);
    document.title = myTurn ? 'Your turn! · Battleship' : 'Battleship';
  }
  show('battle');
  renderBattle();
}

/** Sounds for a shot that has just arrived from the server (yours or your friend's). */
function playNewOnlineShot(view, myTurn) {
  const o = state.online;
  if (view.log.length <= o.heardShots) return;
  o.heardShots = view.log.length;
  playShot(view.log[view.log.length - 1].result);
  if (view.phase === 'over') play(view.winner === view.seat ? 'win' : 'lose', RESULT_DELAY);
  else if (myTurn) play('turn', RESULT_DELAY);
}

async function fireOnline(row, col) {
  const o = state.online;
  o.pending = true;
  state.busy = true;
  renderBattle();
  let error = null;
  let view = o.view;
  try {
    ({ view } = await api(`/api/games/${o.code}/fire`, { token: o.token, row, col }));
  } catch (err) {
    error = err.message;
  }
  o.pending = false;
  if (state.online !== o || !o.view) return;
  onOnlineState(view.version >= o.view.version ? view : o.view);
  if (error) setStatus(error, 'lose');
}

async function requestRematch() {
  const o = state.online;
  $('btn-again').disabled = true;
  try {
    const { view } = await api(`/api/games/${o.code}/rematch`, { token: o.token });
    if (state.online === o) onOnlineState(view);
  } catch (err) {
    setStatus(err.message, 'lose');
    $('btn-again').disabled = false;
  }
}

/** After a refresh, go straight back into an online game that is still running. */
function resumeOnline() {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (saved?.code && saved?.token) { startOnline(saved); return true; }
  } catch { /* ignore a broken saved session */ }
  return false;
}

initSetup();
initPlacement();
if (!resumeOnline()) show('setup');
