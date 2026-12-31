// The org board (server/src/board.ts) worked out for OPS and the MAP: supply, refinery jobs, hauls, map marks.
// Checked by `node ui/src/lib/board.check.js`.
import { plain } from './markup.js';

const key = (item) => item.trim().toLowerCase();

/**
 * The org's master list: needs against stock, one row per material, biggest shortfall first:
 * `[{ item, need, have, short, quality, best, holders, needs, stock }]`. `have` counts all of it; `short` is what the
 * needs still lack when each takes lots of its quality or better, the worst that will do first (a lot of unknown quality
 * counts as good enough). `quality` is the highest any need asks for, `best` the best lot. `extra` are needs nobody
 * typed (`[{ item, qty, quality, author }]`, what open requests take).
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
      const left = [...stock].sort((a, b) => (a.quality ?? 1001) - (b.quality ?? 1001)).map((one) => ({ quality: one.quality ?? 1001, qty: one.qty }));
      let short = 0;
      for (const need of [...needs].sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0))) {
        let missing = need.qty;
        for (const lot of left) {
          if (lot.quality < (need.quality ?? 0)) continue;
          const taken = Math.min(lot.qty, missing);
          lot.qty -= taken;
          missing -= taken;
        }
        short += missing;
      }
      // Who can cover it first: best quality, then most of it.
      stock = stock.map((one) => ({ ...one, fits: one.quality == null || one.quality >= quality })).sort((a, b) => (b.quality ?? -1) - (a.quality ?? -1) || b.qty - a.qty);
      const best = stock[0]?.quality ?? null;
      return { item, need: sum(needs), have: sum(stock), short: +short.toFixed(6), quality, best, holders: new Set(stock.map((one) => one.authorId ?? one.author)).size, needs, stock };
    })
    .sort((a, b) => b.short - a.short || b.need - a.need || a.item.localeCompare(b.item));
}

/** The board as it will be once the server took `change` (`BoardChange` in core/src/auth.rs), for lib/synced.svelte.js. `me`: your name. */
export function applied(data, change, me) {
  const { you, entries } = data;
  const next = (list) => ({ ...data, entries: list });
  const altered = (id, to) => next(entries.map((one) => (one.id === id ? { ...one, ...to(one) } : one)));
  if (change.type === 'remove') return next(entries.filter((one) => one.id !== change.id));
  if (change.type === 'edit') return altered(change.id, () => ({ quality: null, place: null, note: null, ...change.entry }));
  if (change.type === 'move') {
    return altered(change.id, (one) => ({
      take: { state: 'taken', takerId: you, taker: me },
      drop: { state: one.targetId === you ? 'declined' : 'open', takerId: null, taker: null },
      done: { state: 'done' },
    })[change.action]);
  }
  const blank = { qty: 1, quality: null, place: null, note: null, ends: null, parts: null, targetId: null, target: null, takerId: null, taker: null, state: 'open', authorId: you, author: me, at: Date.now() };
  const lines = change.entries.map((entry) => ({ ...blank, ...entry, target: change.names?.[entry.targetId] ?? null }));
  // A need of the same material replaces the one before; lots of stock stand side by side.
  const replaced = (one) => one.kind === 'need' && one.authorId === you && lines.some((line) => line.kind === 'need' && key(line.item) === key(one.item));
  return next([...entries.filter((one) => !replaced(one)), ...lines.filter((line) => line.qty > 0)]);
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

/** Map marks: the note's first word says which. A `note` (kept until deleted) is all text; its `place` is the server it's about. */
export const MARKS = { RALLY: 'var(--green)', HOSTILE: 'var(--red)', LOOT: 'var(--amber)' };
export function mark({ kind: entry, note, own }) {
  if (entry === 'note') return { kind: own ? 'MY NOTE' : 'NOTE', text: note, color: own ? 'var(--cyan)' : 'var(--white)' };
  const [, kind, text] = /^(\S*)\s*(.*)$/.exec(note ?? '');
  return Object.hasOwn(MARKS, kind) ? { kind, text, color: MARKS[kind] } : { kind: 'MARK', text: note ?? '', color: 'var(--white)' };
}

/** Whether a note is about another server than `shard`, the one you're on (none: not in game). Without a server it counts everywhere. */
export const elsewhere = ({ kind, place }, shard) => kind === 'note' && Boolean(place) && place !== shard;
