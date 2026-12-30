// DATABASE > VEHICLES: owned marks and the list's filter. Checked by `node ui/src/lib/vehicles.check.js`.
import { plain } from './markup.js';

/** How a vehicle is owned, as settings store it, and how it reads. */
export const HOW = { pledge: 'PLEDGE', auec: 'IN-GAME' };

/** The marks in settings (`fleet`: id -> how), only the known kinds. */
export const fleetOf = (settings) => Object.fromEntries(Object.entries(settings?.fleet ?? {}).filter(([, how]) => how in HOW));

/** Every typed word in the name, career or role. */
export function matches(vehicle, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [vehicle.text.name, vehicle.career?.name, vehicle.role?.name].map((part) => plain(part ?? '')).join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
}

export const words = (name) => plain(name).toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
const within = (small, big) => small.every((word) => big.includes(word));

/**
 * What UEX says of each vehicle: id -> value, from `rows` of `[UEX's name, value]`. Same name first; otherwise the one
 * row whose words hold the vehicle's, or the other way round (UEX's "Origin 600i Explorer" is the game's "Origin 600i").
 */
function named(rows, list) {
  const byName = new Map(rows.map((row) => [words(row[0]).join(' '), row]));
  const out = {};
  const used = new Set();
  const loose = [];
  for (const vehicle of list ?? []) {
    const row = byName.get(words(vehicle.text.name).join(' '));
    if (row) ((out[vehicle.id] = row[1]), used.add(row));
    else loose.push(vehicle);
  }
  const left = rows.filter((row) => !used.has(row)).map((row) => [row, words(row[0])]);
  for (const vehicle of loose) {
    const mine = words(vehicle.text.name);
    const found = left.filter(([, theirs]) => theirs[0] === mine[0] && (within(mine, theirs) || within(theirs, mine)));
    if (found.length === 1) out[vehicle.id] = found[0][0][1];
  }
  return out;
}

/** Where each vehicle sells or rents for aUEC: id -> offers, from FINDER's data (`index` in lib/finder.js; ships, vehicles and modules from UEX). */
export function shopsFor(finder, list) {
  const offers = (item) => (item.offers ?? []).filter((offer) => offer.buy || offer.rent);
  return named((finder?.items ?? []).filter((item) => ['Ship', 'Vehicle', 'Module'].includes(item.kind) && offers(item).length).map((item) => [item.text.name, offers(item)]), list);
}

/** What RSI's store asks for each, in US dollars, without warbond: id -> price. */
export const dollarsFor = (finder, list) => named(Object.entries(finder?.usd ?? {}), list);
