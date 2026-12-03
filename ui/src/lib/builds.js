// Vehicle builds as share strings (DATABASE > VEHICLES > BUILDS). Checked by `node ui/src/lib/builds.check.js`.
//
// A string is `SWB<version>.<base64url>`. Version 1's payload is deflated JSON `[vehicle, name, [[path, part], …]]`:
// only the ports changed from stock, by the game's own names (port paths, part ids), never by list positions,
// so a string survives patches that add or reorder ships and modules. A later version may append fields to
// the array; this decoder ignores what it doesn't know. Strings from a newer major version are refused.
import { every, slots } from './loadout.js';

const VERSION = 1;
const PREFIX = /^SWB(\d{1,3})\.([A-Za-z0-9_-]+)$/;

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unbase64url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0));

/** `{ vehicle, name, picks }` → share string. */
export async function encode({ vehicle, name, picks }) {
  const payload = JSON.stringify([vehicle, name ?? '', Object.entries(picks ?? {})]);
  return `SWB${VERSION}.${base64url(await pipe(new TextEncoder().encode(payload), new CompressionStream('deflate-raw')))}`;
}

/** Share string → `{ vehicle, name, picks }`; throws a readable Error on anything else. */
export async function decode(code) {
  const found = PREFIX.exec(String(code ?? '').trim());
  if (!found) throw new Error('Not a StarWing build string.');
  if (Number(found[1]) > VERSION) throw new Error('This build comes from a newer StarWing. Update to import it.');
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(await pipe(unbase64url(found[2]), new DecompressionStream('deflate-raw'))));
  } catch {
    throw new Error('This build string is damaged.');
  }
  const [vehicle, name, entries] = Array.isArray(data) ? data : [];
  const text = (value) => typeof value === 'string';
  if (!text(vehicle) || !Array.isArray(entries) || !entries.every((entry) => Array.isArray(entry) && text(entry[0]) && text(entry[1]))) {
    throw new Error('This build string is damaged.');
  }
  return { vehicle, name: text(name) ? name.slice(0, 60) : '', picks: Object.fromEntries(entries) };
}

/**
 * The picks that still apply to this vehicle in this build of the game: ports that exist and modules that
 * exist ('' = empty). `dropped` counts the rest (a patch renamed or removed them).
 */
export function usable(vehicle, parts, picks) {
  const paths = new Set([...every(slots(vehicle, parts, picks))].map((node) => node.path));
  const kept = Object.fromEntries(Object.entries(picks).filter(([path, id]) => paths.has(path) && (id === '' || parts[id])));
  return { picks: kept, dropped: Object.keys(picks).length - Object.keys(kept).length };
}
