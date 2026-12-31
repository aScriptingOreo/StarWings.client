// aUEC an hour (pages/Pay.svelte): what came in and went out of your balance, over the time you were in game.
// Checked by `node ui/src/lib/pay.check.js`.

const GAP = 90_000; // ms: a hidden window looks only once a minute; longer than this it wasn't looking
const REST = 3 * 3_600_000; // ms without the game that end a count
const LEAST = 5 * 60_000; // ms before an hourly figure means anything

/** The count `{ last, earned, spent, played (ms), at, seen }` after a look at `balance`; null for none. The game says 0 until it has loaded you. */
export function counted(pay, balance, now) {
  if (!(balance > 0)) return pay && { ...pay, at: null };
  if (!pay || now - pay.seen > REST) return { last: balance, earned: 0, spent: 0, played: 0, at: now, seen: now };
  const change = balance - pay.last;
  const passed = pay.at ? now - pay.at : 0;
  return { last: balance, earned: pay.earned + Math.max(0, change), spent: pay.spent + Math.max(0, -change), played: pay.played + (passed > 0 && passed <= GAP ? passed : 0), at: now, seen: now };
}
/** aUEC an hour, null while it's too early to say. */
export const hourly = (pay) => (pay && pay.played >= LEAST ? Math.round(((pay.earned - pay.spent) / pay.played) * 3_600_000) : null);
