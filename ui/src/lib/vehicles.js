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

/** Who in the org owns each vehicle: id -> `[{ name, how, you }]`, from `orgFleet` (lib/store.svelte.js). */
export function owners(shared) {
  const out = {};
  for (const member of shared?.members ?? []) {
    for (const [id, how] of Object.entries(member.vehicles)) (out[id] ??= []).push({ name: member.name, how, you: member.discordId === shared.you });
  }
  return out;
}

/** Whether you share your fleet with the org now. */
export const sharing = (shared) => Boolean(shared?.members?.some((member) => member.discordId === shared.you));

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
