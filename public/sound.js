// Sound effects: real recordings in public/sounds/ (CC0, see sounds/CREDITS.md),
// played with the Web Audio API.
//
//   import { play } from './sound.js';
//   play('hit');
//
// Names: fire, miss, hit, sunk, win, lose, place, rotate, turn.
// To add a sound (for example a new special action), put the file in
// public/sounds/ and add it to SOUNDS. A name with several files plays one of
// them at random each time, so repeated shots don't all sound the same.
//
// Browsers (iOS Safari in particular) only allow audio after the player taps
// or presses a key, so audio starts on the first tap and the files load then.
// Sounds asked for before that are skipped. The mute choice is kept in
// localStorage.

const SOUNDS = {
  fire: { files: ['fire-1', 'fire-2', 'fire-3'], volume: 0.8 },
  miss: { files: ['miss-1', 'miss-2', 'miss-3'], volume: 0.9 },
  hit: { files: ['hit-1', 'hit-2'], volume: 1 },
  sunk: { files: ['sunk'], volume: 1 },
  win: { files: ['win'], volume: 0.7 },
  lose: { files: ['lose'], volume: 0.6 },
  place: { files: ['place'], volume: 0.6 },
  rotate: { files: ['rotate'], volume: 0.5 },
  turn: { files: ['turn'], volume: 0.5 },
};

const STORAGE_KEY = 'battleship.muted';
const buffers = new Map(); // file name -> decoded AudioBuffer
let ctx = null;
let master = null;
let loading = null;
let muted = false;
try { muted = localStorage.getItem(STORAGE_KEY) === '1'; } catch { /* private mode */ }

function ensureContext() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);
  return ctx;
}

async function loadFile(name) {
  try {
    const res = await fetch(`sounds/${name}.mp3`);
    if (!res.ok) return;
    const data = await res.arrayBuffer();
    // Older Safari only has the callback form of decodeAudioData.
    const buffer = await new Promise((resolve, reject) => ctx.decodeAudioData(data, resolve, reject));
    buffers.set(name, buffer);
  } catch { /* a missing sound must never break the game */ }
}

function loadAll() {
  if (!loading) {
    const names = [...new Set(Object.values(SOUNDS).flatMap((s) => s.files))];
    loading = Promise.all(names.map(loadFile));
  }
  return loading;
}

function unlock() {
  const c = ensureContext();
  if (!c) return;
  if (c.state !== 'running') c.resume().catch(() => {});
  loadAll();
}
for (const type of ['pointerdown', 'touchend', 'keydown']) {
  window.addEventListener(type, unlock, { capture: true, passive: true });
}

/**
 * Plays a sound by name, optionally after a delay in seconds.
 * Does nothing when muted, before the first tap, or for unknown names.
 */
export function play(name, delay = 0) {
  const sound = SOUNDS[name];
  if (muted || !sound) return;
  const c = ensureContext();
  if (!c || c.state !== 'running') return;
  const file = sound.files[Math.floor(Math.random() * sound.files.length)];
  const buffer = buffers.get(file);
  if (!buffer) { loadAll(); return; }
  try {
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 0.95 + Math.random() * 0.1; // a little variety
    const gain = c.createGain();
    gain.gain.value = sound.volume;
    src.connect(gain).connect(master);
    src.start(c.currentTime + delay);
  } catch { /* never let a sound break the game */ }
}

/** A shot: the cannon, then where it lands ('miss', 'hit' or 'sunk'). */
export function playShot(result, delay = 0) {
  play('fire', delay);
  play(result, delay + 0.45);
}

export function isMuted() { return muted; }

export function setMuted(value) {
  muted = !!value;
  try { localStorage.setItem(STORAGE_KEY, muted ? '1' : '0'); } catch { /* private mode */ }
}

/** Makes a button toggle sound on and off, and keeps its label in step. */
export function bindMuteButton(btn) {
  const label = () => {
    btn.textContent = muted ? '🔇' : '🔊';
    btn.title = muted ? 'Sound off (tap to turn on)' : 'Sound on (tap to turn off)';
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', String(muted));
  };
  btn.addEventListener('click', () => {
    setMuted(!muted);
    label();
    play('place');
  });
  label();
}
