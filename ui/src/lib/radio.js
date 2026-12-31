// Radio rules without audio or sockets (lib/radio.svelte.js has those). Checked by `node ui/src/lib/radio.check.js`.

// No 0/O or 1/I: codes get read out loud. 32 letters, so 8 of them are 40 bits.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** `hotkeys` with `value` on `key` (or on frequency `id`'s talk key). One combination, one action: it comes off whatever had it. */
export function rebound(hotkeys, key, value, id = null) {
  const free = (keys) => Object.fromEntries(Object.entries(keys).map(([one, had]) => [one, typeof had === 'string' && value && had.toLowerCase() === value.toLowerCase() ? '' : had]));
  const next = { ...free(hotkeys), radioKeys: free(hotkeys.radioKeys ?? {}) };
  if (id === null) next[key] = value;
  else next.radioKeys[id] = value;
  // Frequencies without a key of their own aren't kept.
  next.radioKeys = Object.fromEntries(Object.entries(next.radioKeys).filter(([, had]) => had));
  return next;
}

const WAYS = { U: 'UP', R: 'RIGHT', D: 'DOWN', L: 'LEFT' };

/** A hotkey for people: "Alt+Joy:231D:0200:2:B5:VKB Gladiator" is "ALT+VKB GLADIATOR #2 BUTTON 5" (`written` in app/src/hotkeys.rs). */
export const hotkeyText = (value) => (value ?? '').split('+').map((part) => {
  const [, nth, button, hat, way, name] = part.match(/^joy:[^:]*:[^:]*:(\d+):(?:B(\d+)|H(\d+)([URDL])):(.*)$/i) ?? [];
  return nth ? `${name}${nth > 1 ? ` #${nth}` : ''} ${button ? `BUTTON ${button}` : `HAT ${hat} ${WAYS[way.toUpperCase()]}`}` : part;
}).join('+').toUpperCase();

/** A code with its dash back, for reading out loud. */
export const spoken = (code) => (/^[A-Z0-9]{8}$/.test(code) ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

/** A new frequency's code, `K7QM-3XWP`. */
export function newCode() {
  const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => LETTERS[byte % 32]).join('');
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** The code as the server reads it (`tuneIn` in server/src/radio.ts), or null when it can't be one. */
export function readCode(text) {
  const code = text.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z0-9]{8,40}$/.test(code) ? code : null;
}

/** Seconds of sound kept in hand, so packets that arrive late still play without a gap. */
export const DELAY = 0.15;
/** More than this in hand after a hiccup: packets are skipped until the voice is live again. */
export const BEHIND = 0.6;

/** When a packet plays: right after the one before it (`next`), `DELAY` from now for the first; null = skip it. */
export function playAt(now, next) {
  if (next <= now) return now + DELAY;
  return next > now + BEHIND ? null : next;
}

/** How loud samples are, 0 to 1 over the 60 dB a voice moves in. */
export function loudness(samples) {
  const power = samples.reduce((sum, one) => sum + one * one, 0) / samples.length;
  return Math.min(1, Math.max(0, 1 + Math.log10(power || 1e-9) / 6));
}

/** Longest single transmission. A key whose release Windows never reported can't keep the microphone open. */
export const LONGEST_MS = 120_000;
/** Kept on air after the key comes up: people let go on the last syllable. */
export const TAIL_MS = 150;

/** Wait before trying a lost frequency again, by how often it failed. */
export const retryMs = (tries) => Math.min(30_000, 1000 * 2 ** tries);
