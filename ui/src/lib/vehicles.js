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
