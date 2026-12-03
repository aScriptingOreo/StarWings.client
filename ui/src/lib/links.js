// "[Name]" links in chat (hud/Chat.svelte): anything FINDER lists (items, armor, ship components, commodities,
// ships) or VEHICLES has. Chat carries plain text, so a link is just its name in brackets: older clients
// show the brackets, newer ones a link. Checked by `node ui/src/lib/links.check.js`.
import { plain } from './markup.js';

const key = (name) => plain(name).toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Everything linkable, `{ name, kind, key, vehicle? }`, one per name: a vehicle (opens VEHICLES) wins over
 * FINDER's ship of that name, FINDER's first entry over later ones.
 */
export function linkables(finder, vehicles) {
  const out = new Map();
  for (const vehicle of vehicles ?? []) {
    const name = plain(vehicle.text.name);
    if (!out.has(key(name))) out.set(key(name), { name, kind: 'Vehicle', key: key(name), vehicle: vehicle.id });
  }
  for (const item of finder?.items ?? []) {
    const name = plain(item.text.name);
    if (name && !out.has(key(name))) out.set(key(name), { name, kind: item.kind, key: key(name) });
  }
  return out;
}

/** The unfinished "[..." at the end of a draft: its start and the words typed, or null. */
export function opened(draft) {
  const at = draft.lastIndexOf('[');
  if (at < 0 || draft.includes(']', at)) return null;
  return { at, query: draft.slice(at + 1) };
}

/** Up to `most` links holding every typed word (anywhere in the name): whole-name starts first, then word starts, then shorter. */
export function suggest(links, query, most = 8) {
  const words = key(query).split(' ').filter(Boolean);
  if (!words.length || words.join('').length < 2) return [];
  const rank = (link) => (link.key.startsWith(words[0]) ? 0 : (' ' + link.key).includes(' ' + words[0]) ? 1 : 2);
  const found = [];
  for (const link of links.values()) if (words.every((word) => link.key.includes(word))) found.push(link);
  return found.sort((a, b) => rank(a) - rank(b) || a.key.length - b.key.length || a.key.localeCompare(b.key)).slice(0, most);
}

/** A chat line cut into text and links: `[{ text }, { text, link }]`; brackets naming nothing stay text. */
export function pieces(text, links) {
  const out = [];
  let last = 0;
  for (const found of text.matchAll(/\[([^[\]]{1,100})\]/g)) {
    const link = links?.get(key(found[1]));
    if (!link) continue;
    if (found.index > last) out.push({ text: text.slice(last, found.index) });
    out.push({ text: link.name, link });
    last = found.index + found[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
