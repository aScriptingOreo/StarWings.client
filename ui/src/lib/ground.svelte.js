// The map's places for the overlay: the systems, and what's on the body you're over. One copy for every strip of
// the visor (overlay/Widget.svelte), loaded once something asks.
import { index, merge } from './map.js';
import { mapFile } from './store.svelte.js';

let map = $state.raw(null);
let version = null;
let systems = {};
let bodies = {};
let asked = new Set();

/** The places known so far, or null; asks for them the first time, and again with a newer pack. */
export function groundMap(now) {
  if (version !== now) {
    version = now;
    load(now).catch((error) => console.error('ground', error));
  }
  return map;
}
async function load(now) {
  const root = await mapFile('map');
  const files = await Promise.all(Object.entries(root?.systems ?? {}).map(async ([id, link]) => [id, await mapFile(...link)]));
  if (now !== version) return;
  systems = Object.fromEntries(files.filter(([, file]) => file));
  [bodies, asked] = [{}, new Set()];
  map = Object.keys(systems).length ? index(merge(systems, bodies)) : null;
}
/** Fetches what's on `body`, once. */
export async function needBody(body) {
  const link = Object.values(systems).find((file) => file.bodies[body])?.bodies[body];
  if (!link || asked.has(body)) return;
  asked.add(body);
  const now = version;
  const file = await mapFile(...link).catch(() => null);
  if (now !== version) return;
  if (!file) return void setTimeout(() => asked.delete(body), 10_000); // offline: try again later
  bodies = { ...bodies, [body]: file };
  map = index(merge(systems, bodies));
}
