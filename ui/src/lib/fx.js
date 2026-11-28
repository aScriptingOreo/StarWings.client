/**
 * One-shot NERV-style cues for things that change: a pilot linking up, dropping, entering the
 * game or changing wing, and new log lines. Brief, then gone, so they never sit on top of data.
 */

// What each pilot card last showed. Cards remount when they move (regrouped, other wing),
// so the memory lives here rather than in the component.
const last = new Map();

/**
 * What changed for this pilot since a card last showed them:
 * 'lost' | 'moved' | 'ingame' | 'online' | null (first sight, or nothing worth a cue).
 * `wing` is compared only when both sides know it (the org view does, other views don't).
 */
export function change(id, { status, inGame, wing }) {
  const before = last.get(id);
  last.set(id, { status, inGame, wing });
  if (!before) return null;
  if (status === 'OFFLINE' && before.status !== 'OFFLINE') return 'lost';
  if (wing !== undefined && before.wing !== undefined && wing !== before.wing) return 'moved';
  if (inGame && !before.inGame) return 'ingame';
  if (status !== 'OFFLINE' && before.status === 'OFFLINE') return 'online';
  return null;
}

/** Events older than this are replays (the server resends recent ones on connect), not news. */
const FRESH_MS = 30_000;
export const fresh = (event) => Date.now() - Date.parse(event.at) < FRESH_MS;

/**
 * Intro for a new log line: opens its row, prints left to right in steps like a teletype,
 * and the highlight fades out. `severe` lines blink red three times first.
 */
export function logIn(node, { severe = false } = {}) {
  const height = node.offsetHeight;
  const rgb = severe ? '255, 48, 48' : '255, 196, 0';
  return {
    duration: severe ? 1400 : 700,
    css: (t) => {
      const open = Math.min(1, t / 0.15);
      const typed = Math.min(1, Math.floor((t / 0.4) * 8) / 8);
      const blink = severe && t < 0.5 ? (Math.floor(t * 12) % 2 ? 0.15 : 0.55) : 0.4 * (1 - t);
      // While it prints, a bright cursor bar rides the leading edge.
      const edge = typed < 1 ? `, rgba(255, 255, 255, 0.9) ${typed * 100 - 2}%, rgba(255, 255, 255, 0.9) ${typed * 100}%` : '';
      return `overflow: hidden; height: ${open * height}px;
        clip-path: inset(0 ${(1 - typed) * 100}% 0 0);
        background: linear-gradient(90deg, rgba(${rgb}, ${blink}), transparent ${typed * 100 - 4}%${edge});`;
    },
  };
}
