// Sound effects, made on the fly with the Web Audio API (no audio files).
//
//   import { play } from './sound.js';
//   play('hit');
//
// Names: fire, miss, hit, sunk, win, lose, place, rotate, turn.
// To add a sound (for example a new special action), add a function to SOUNDS.
//
// Browsers (iOS Safari in particular) only allow audio after the player taps
// or presses a key, so the audio context is created and resumed on the first
// tap. Sounds asked for before that are silently skipped. The mute choice is
// kept in localStorage.

const STORAGE_KEY = 'battleship.muted';
let ctx = null;
let master = null;
let noiseBuffer = null;
let muted = false;
try { muted = localStorage.getItem(STORAGE_KEY) === '1'; } catch { /* private mode */ }

function ensureContext() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  // One second of white noise, reused for splashes and explosions.
  noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return ctx;
}

function unlock() {
  const c = ensureContext();
  if (c && c.state !== 'running') c.resume().catch(() => {});
}
for (const type of ['pointerdown', 'touchend', 'keydown']) {
  window.addEventListener(type, unlock, { capture: true, passive: true });
}

// ----- Building blocks -----

/** A gain envelope: quick attack to peak, then exponential decay to silence. */
function envelope(t, peak, attack, decay) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(master);
  return g;
}

/** A tone whose pitch slides from f1 to f2. */
function tone(t, { type = 'sine', f1, f2 = f1, peak = 0.3, attack = 0.005, decay = 0.2 }) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f1, t);
  if (f2 !== f1) osc.frequency.exponentialRampToValueAtTime(f2, t + attack + decay);
  osc.connect(envelope(t, peak, attack, decay));
  osc.start(t);
  osc.stop(t + attack + decay + 0.05);
}

/** Filtered noise; the filter frequency slides from f1 to f2. */
function noise(t, { filter = 'lowpass', f1, f2 = f1, q = 1, peak = 0.5, attack = 0.005, decay = 0.3 }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const biquad = ctx.createBiquadFilter();
  biquad.type = filter;
  biquad.Q.value = q;
  biquad.frequency.setValueAtTime(f1, t);
  if (f2 !== f1) biquad.frequency.exponentialRampToValueAtTime(f2, t + attack + decay);
  src.connect(biquad).connect(envelope(t, peak, attack, decay));
  src.start(t);
  src.stop(t + attack + decay + 0.05);
}

function notes(t, freqs, { gap = 0.12, type = 'triangle', peak = 0.25, decay = 0.25 } = {}) {
  freqs.forEach((f, i) => tone(t + i * gap, { type, f1: f, peak, decay }));
}

// ----- The sounds -----

const SOUNDS = {
  // Cannon shot: a short low thump.
  fire(t) {
    noise(t, { f1: 1800, f2: 200, peak: 0.5, decay: 0.18 });
    tone(t, { f1: 160, f2: 50, peak: 0.4, decay: 0.15 });
  },
  // Splash: hissy noise that rises then falls away.
  miss(t) {
    noise(t, { filter: 'bandpass', f1: 900, f2: 2500, q: 0.8, peak: 0.45, attack: 0.04, decay: 0.45 });
    noise(t + 0.05, { filter: 'highpass', f1: 3000, peak: 0.12, attack: 0.02, decay: 0.3 });
  },
  // Explosion: loud low boom.
  hit(t) {
    noise(t, { f1: 2500, f2: 120, peak: 0.9, decay: 0.6 });
    tone(t, { f1: 110, f2: 35, peak: 0.6, decay: 0.5 });
  },
  // Bigger explosion, then a sinking groan.
  sunk(t) {
    noise(t, { f1: 3000, f2: 80, peak: 1, decay: 0.9 });
    tone(t, { f1: 120, f2: 30, peak: 0.6, decay: 0.8 });
    tone(t + 0.45, { type: 'sawtooth', f1: 220, f2: 70, peak: 0.08, attack: 0.1, decay: 0.9 });
  },
  // Rising fanfare.
  win(t) {
    notes(t, [523, 659, 784], { gap: 0.13 });
    tone(t + 0.39, { type: 'triangle', f1: 1047, peak: 0.3, decay: 0.7 });
  },
  // Falling, downbeat notes.
  lose(t) {
    notes(t, [392, 330, 262], { gap: 0.22, type: 'sine', decay: 0.3 });
    tone(t + 0.66, { type: 'sine', f1: 196, f2: 180, peak: 0.25, decay: 0.8 });
  },
  // Ship set down on the board: a soft wooden knock.
  place(t) {
    tone(t, { f1: 320, f2: 140, peak: 0.35, decay: 0.08 });
    noise(t, { filter: 'bandpass', f1: 1200, q: 2, peak: 0.15, decay: 0.04 });
  },
  // Ship turned: a quick double tick.
  rotate(t) {
    tone(t, { type: 'square', f1: 900, peak: 0.06, decay: 0.03 });
    tone(t + 0.06, { type: 'square', f1: 1200, peak: 0.06, decay: 0.03 });
  },
  // Your turn (games on separate devices): a gentle two-note chime.
  turn(t) {
    tone(t, { f1: 880, peak: 0.15, decay: 0.25 });
    tone(t + 0.14, { f1: 1175, peak: 0.15, decay: 0.35 });
  },
};

/**
 * Plays a sound by name, optionally after a delay in seconds.
 * Does nothing when muted, before the first tap, or for unknown names.
 */
export function play(name, delay = 0) {
  if (muted || !SOUNDS[name]) return;
  const c = ensureContext();
  if (!c || c.state !== 'running') return;
  try { SOUNDS[name](c.currentTime + delay + 0.01); } catch { /* never let a sound break the game */ }
}

/** A shot: the cannon, then its result ('miss', 'hit' or 'sunk'). */
export function playShot(result, delay = 0) {
  play('fire', delay);
  play(result, delay + 0.22);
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
