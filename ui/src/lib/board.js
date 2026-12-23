// The org board (server/src/board.ts) worked out for OPS and the MAP: supply, refinery jobs, hauls, map marks.
// Checked by `node ui/src/lib/board.check.js`.
import { plain } from './markup.js';

const key = (item) => item.trim().toLowerCase();

/**
 * Needs against stock, one row per material, biggest shortfall first:
 * `[{ item, need, have, short, quality, needs, stock }]`. `quality` is the highest any need asks for; stock known to
 * be below it doesn't count as had. `extra` are needs nobody typed (`[{ item, qty, quality, author }]`, what open requests take).
 */
export function supply(entries, extra = []) {
  const rows = new Map();
  const row = (item) => rows.get(key(item)) ?? rows.set(key(item), { item, needs: [], stock: [] }).get(key(item));
  for (const one of [...entries, ...extra.map((need) => ({ ...need, kind: 'need', state: 'open' }))]) {
    if (one.kind === 'need' && one.state !== 'done') row(one.item).needs.push(one);
    if (one.kind === 'stock') row(one.item).stock.push(one);
  }
  const sum = (list) => list.reduce((total, one) => total + one.qty, 0);
  return [...rows.values()]
    .map(({ item, needs, stock }) => {
      const quality = Math.max(0, ...needs.map((one) => one.quality ?? 0));
      const fits = (one) => one.quality == null || one.quality >= quality;
      const [need, have] = [sum(needs), sum(stock.filter(fits))];
      // Who can cover it first: most of what fits.
      stock = stock.map((one) => ({ ...one, fits: fits(one) })).sort((a, b) => b.fits - a.fits || b.qty - a.qty);
      return { item, need, have, short: Math.max(0, need - have), quality, needs, stock };
    })
    .sort((a, b) => b.short - a.short || b.need - a.need || a.item.localeCompare(b.item));
}

/** Refinery jobs summed by ore or by member: `[[name, SCU]]`, most first. */
export function totals(jobs, by) {
  const sums = new Map();
  for (const job of jobs) sums.set(job[by], (sums.get(job[by]) ?? 0) + job.qty);
  return [...sums].sort((a, b) => b[1] - a[1]);
}

const MINERS = /prospector|\bmole\b|golem|\broc\b|orion|arrastra/i;
export const mines = (model) => MINERS.test(model ?? '');

const DELIVER = /^Deliver (?:(\d+)\/(\d+) SCU of )?(.+?) to (.+?)(?:: (\d+)\/(\d+) SCU)?\.?$/i;
/**
 * Where a hauling contract goes, from its title (`… | From > To`) and objective (`Deliver 0/8 SCU of X to Y`):
 * `{ from, to, cargo, done, total }`, or null when neither reads like a haul.
 */
export function haul({ title, objective }) {
  const name = plain(title).replace(/\[[^\]]*\]\*?/g, '').trim();
  const said = DELIVER.exec(plain(objective ?? '').trim());
  if (!said && !/\bhaul|cargo|deliver|courier|shipment|pickup/i.test(name)) return null;
  const end = name.split('|').at(-1).trim();
  const [from, to] = end.includes('>') ? end.split('>').map((part) => part.trim()) : [/\bfrom (.+)$/i.exec(end)?.[1], /\bto (.+)$/i.exec(end)?.[1]];
  const [done, total] = said ? [said[1] ?? said[5], said[2] ?? said[6]].map((n) => (n == null ? null : Number(n))) : [null, null];
  return { from: from || null, to: said?.[4] ?? (to || null), cargo: said?.[3] ?? null, done, total };
}

/** Everyone's hauls, by destination (most carriers first, unknown last): `[{ to, runs: [{ member, mission, from, cargo, done, total }] }]`. */
export function hauls(members) {
  const stops = new Map();
  for (const member of members) {
    for (const mission of member.missions ?? []) {
      const { to, ...run } = haul(mission) ?? {};
      if (to === undefined) continue;
      if (!stops.has(to)) stops.set(to, { to, runs: [] });
      stops.get(to).runs.push({ member, mission, ...run });
    }
  }
  const carriers = ({ runs }) => new Set(runs.map((run) => run.member.memberId)).size;
  return [...stops.values()].map((stop) => ({ ...stop, carriers: carriers(stop) })).sort((a, b) => !a.to - !b.to || b.carriers - a.carriers || b.runs.length - a.runs.length);
}

/** Map marks: the note's first word says which. */
export const MARKS = { RALLY: 'var(--green)', HOSTILE: 'var(--red)', LOOT: 'var(--amber)' };
export function mark({ note }) {
  const [, kind, text] = /^(\S*)\s*(.*)$/.exec(note ?? '');
  return Object.hasOwn(MARKS, kind) ? { kind, text, color: MARKS[kind] } : { kind: 'MARK', text: note ?? '', color: 'var(--white)' };
}
