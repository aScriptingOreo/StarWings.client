// Session recaps from Game.log tallies (core/src/gamelog.rs `Tally`): the one running, and the old logs the game keeps.

const LISTS = ['completed', 'kills', 'losses', 'blueprints'];
const NUMBERS = ['accepted', 'failed', 'downs', 'jumps', 'spent', 'sold'];

/** Tallies added up, with `sessions` and `minutes` played (a running one counts up to `now`). */
export function summed(tallies, now = Date.now()) {
  const sum = { sessions: tallies.length, minutes: 0 };
  for (const key of LISTS) sum[key] = tallies.flatMap((tally) => tally[key]);
  for (const key of NUMBERS) sum[key] = tallies.reduce((total, tally) => total + tally[key], 0);
  for (const { started, ended } of tallies) {
    const minutes = ((ended ? Date.parse(ended) : now) - Date.parse(started)) / 60_000;
    if (minutes > 0) sum.minutes += minutes;
  }
  return sum;
}

/** Tallies that started within `days` calendar days, today being 1 (local time). */
export function since(tallies, days, now = new Date()) {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1).getTime();
  return tallies.filter((tally) => Date.parse(tally.started) >= from);
}

/** `['a', 'b', 'a']` → `[['a', 2], ['b', 1]]`, most first. */
export function folded(names) {
  const count = new Map();
  for (const name of names) count.set(name, (count.get(name) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export const spent = (minutes) => (minutes < 60 ? `${Math.round(minutes)} min` : `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`);
