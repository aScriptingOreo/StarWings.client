// Pyro's executive hangar runs on one clock: charge (five lights turn green one by one), open (they go
// out again), reset. One moment it was seen opening gives every phase after it.
// Lengths come from players' timing, not from the game files; the real cycle is a hair longer, so an old
// mark drifts. Checked by `node ui/src/lib/hangar.check.js`.
const MINUTE = 60_000;
export const OPEN = 60 * MINUTE;
export const RESET = 5 * MINUTE;
export const CHARGE = 120 * MINUTE;
export const CYCLE = OPEN + RESET + CHARGE;
export const PLACE = 'PYAM-EXHANG-0-1';
/** A mark older than this is only roughly right. */
export const STALE = 3 * 24 * 60 * MINUTE;

/**
 * The hangar at `now` (ms), from `opened` (ms, a time its doors opened): `phase` ('open' | 'reset' |
 * 'charge'), `left` until it ends (ms), `lights` lit (0-5), `next` time it opens.
 */
export function phase(opened, now) {
  const at = (((now - opened) % CYCLE) + CYCLE) % CYCLE;
  const next = now - at + CYCLE;
  if (at < OPEN) return { phase: 'open', left: OPEN - at, lights: 5 - Math.floor(at / (OPEN / 5)), next };
  if (at < OPEN + RESET) return { phase: 'reset', left: OPEN + RESET - at, lights: 0, next };
  return { phase: 'charge', left: CYCLE - at, lights: Math.floor((at - OPEN - RESET) / (CHARGE / 5)), next };
}

/** The mark to go by: the latest of yours and the server's made on this build; none is better than a wrong one. */
export function best(marks, build) {
  return marks.filter((mark) => mark && Number.isFinite(mark.opened) && (!mark.build || !build || mark.build === build)).sort((a, b) => b.opened - a.opened)[0] ?? null;
}
