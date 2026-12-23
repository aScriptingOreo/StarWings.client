// DATABASE > VEHICLES: owned marks and the list's filter. Checked by `node ui/src/lib/vehicles.check.js`.
import { plain } from './markup.js';

/** How a vehicle is owned, as settings store it, and how it reads. */
export const HOW = { pledge: 'PLEDGE', auec: 'aUEC' };

/** The marks in settings (`fleet`: id -> how), only the known kinds. */
export const fleetOf = (settings) => Object.fromEntries(Object.entries(settings?.fleet ?? {}).filter(([, how]) => how in HOW));

/** Every typed word in the name, career or role. */
export function matches(vehicle, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [vehicle.text.name, vehicle.career?.name, vehicle.role?.name].map((part) => plain(part ?? '')).join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
}

const words = (name) => plain(name).toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
const within = (small, big) => small.every((word) => big.includes(word));

/**
 * Where each vehicle sells or rents for aUEC: id -> offers, from FINDER's data (`index` in lib/finder.js;
 * ships, vehicles and modules from UEX). Same name first; otherwise the one finder ship whose words hold the
 * vehicle's, or the other way round (UEX's "Origin 600i Explorer" is the game's "Origin 600i").
 */
export function shopsFor(finder, list) {
  const ships = (finder?.items ?? []).filter((item) => ['Ship', 'Vehicle', 'Module'].includes(item.kind) && item.offers?.some((offer) => offer.buy || offer.rent));
  const byName = new Map(ships.map((item) => [words(item.text.name).join(' '), item]));
  const out = {};
  const used = new Set();
  const loose = [];
  for (const vehicle of list ?? []) {
    const item = byName.get(words(vehicle.text.name).join(' '));
    if (item) ((out[vehicle.id] = item.offers.filter((offer) => offer.buy || offer.rent)), used.add(item));
    else loose.push(vehicle);
  }
  const left = ships.filter((item) => !used.has(item)).map((item) => [item, words(item.text.name)]);
  for (const vehicle of loose) {
    const mine = words(vehicle.text.name);
    const found = left.filter(([, theirs]) => theirs[0] === mine[0] && (within(mine, theirs) || within(theirs, mine)));
    if (found.length === 1) out[vehicle.id] = found[0][0].offers.filter((offer) => offer.buy || offer.rent);
  }
  return out;
}

const MAKERS = /^(aegis( dynamics)?|anvil( aerospace)?|aopoa|argo( astronautics)?|banu|c\.?o\.?|cnou|consolidated outland|crusader( industries)?|drake( interplanetary)?|esperia|gatac( manufacture)?|greycat( industrial)?|kruger( intergalactic)?|mirai|misc|musashi industrial (&|and) starflight concern|origin( jumpworks)?|rsi|roberts space industries|tumbril( land systems)?|vanduul) /i;
/** A ship's name without its maker and generation, so stores' and exports' shorter names fit too. */
const bare = (name) => words(plain(name).trim().replace(MAKERS, '')).join(' ');
const noMark = (name) => name.replace(/ mk (\d+|[iv]+)\b/, '');

/**
 * The ships an export of someone's RSI hangar names: `{ ids, unknown }`. Exports differ by tool and none is
 * documented, so any JSON or CSV goes: every value (or column) that is exactly a vehicle's name counts, loaners
 * don't. `unknown` are named entries that match none (skins, gear, ships not in the game files).
 */
export function hangarShips(text, list) {
  const byName = new Map();
  const put = (key, id) => byName.set(key, byName.has(key) && byName.get(key) !== id ? null : id); // null: could be either
  list = [...new Map(list.map((one) => [one.text.name, one]).reverse()).values()].reverse(); // same name twice: the first
  for (const { id, text: { name } } of list) put(bare(name), id);
  const exact = new Set(byName.keys());
  for (const { id, text: { name } } of list) if (!exact.has(noMark(bare(name)))) put(noMark(bare(name)), id);
  const ids = new Set();
  const unknown = new Set();
  const see = (value) => {
    const id = byName.get(bare(value)) ?? byName.get(noMark(bare(value)));
    if (id) ids.add(id);
    return Boolean(id);
  };
  const walk = (node) => {
    if (typeof node === 'string') return void see(node);
    if (!node || typeof node !== 'object' || node.loaner) return;
    const before = ids.size;
    const known = Object.values(node).some((value) => typeof value === 'string' && see(value));
    if (!known && ids.size === before && typeof node.name === 'string') unknown.add(node.name);
    Object.values(node).forEach(walk);
  };
  try {
    walk(JSON.parse(text));
  } catch {
    text.split(/["',;\t\r\n]+/).forEach(see);
  }
  return { ids: [...ids], unknown: [...unknown] };
}
