// Marks members share with their org: vehicles they own, blueprints they own or want.
import { base } from './garage.js';
import { plain } from './markup.js';

/** Who in the org marked each id: id -> `[{ id, name, how, count, you }]` (`count`: how many of it, lib/garage.js), from `orgFleet` / `orgBlueprints` (lib/store.svelte.js). */
export function owners(shared, field) {
  const out = {};
  for (const member of shared?.members ?? []) {
    for (const [key, how] of Object.entries(member[field])) {
      const list = (out[base(key)] ??= []);
      const known = list.find((one) => one.id === member.discordId);
      if (known) known.count += 1;
      else list.push({ id: member.discordId, name: member.name, how, count: 1, you: member.discordId === shared.you });
    }
  }
  return out;
}

/** Whether you share your marks with the org now. */
export const sharing = (shared) => Boolean(shared?.members?.some((member) => member.discordId === shared.you));

const NEXT = { undefined: 'want', want: 'owned' };
/** The marks with one blueprint moved on: none → want → owned → none. */
export function cycled(marks, id) {
  const { [id]: now, ...rest } = marks;
  const next = NEXT[now];
  return next ? { ...rest, [id]: next } : rest;
}

/** The ids of blueprints the game calls by these names (`[{ id, text }]`): a name can fit several recipes, or none. */
export function named(blueprints, names) {
  const flat = (name) => plain(name).replace(/\s+/g, ' ').trim().toLowerCase();
  const byName = new Map();
  for (const { id, text } of blueprints) {
    const name = flat(text.name);
    byName.set(name, [...(byName.get(name) ?? []), id]);
  }
  const wanted = [...new Set(names.map(flat))];
  return { ids: wanted.flatMap((name) => byName.get(name) ?? []), unknown: names.filter((name) => !byName.has(flat(name))) };
}

/** Which blueprints a filter keeps, by your mark and the org's. `trade`: you want it and someone else owns it, or the reverse. */
export const KEEP = {
  '': () => true,
  owned: (mark) => mark === 'owned',
  want: (mark) => mark === 'want',
  org: (mark, held) => held.length > 0,
  trade: (mark, held) => held.some((one) => !one.you && ((mark === 'want' && one.how === 'owned') || (mark === 'owned' && one.how === 'want'))),
};

/** Runs `then` once, `wait` ms after the last call. */
export function lately(then, wait) {
  let timer;
  return () => (clearTimeout(timer), (timer = setTimeout(then, wait)));
}
