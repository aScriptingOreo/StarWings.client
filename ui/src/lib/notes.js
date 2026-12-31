// Your own notes on the map and spots typed in as the game writes them (`/showlocation`).
// Checked by `node ui/src/lib/notes.check.js`.
import { codeOf, over, recognise } from './spot.js';

/** The three numbers in "Coordinates: x:… y:… z:…" (metres in the star system), or null. */
export function parseSpot(text) {
  const found = ['x', 'y', 'z'].map((axis) => new RegExp(`\\b${axis}\\s*[:=]\\s*(-?\\d+(?:\\.\\d+)?)`, 'i').exec(text)?.[1]);
  const point = found.map(Number);
  return found.every(Boolean) && point.every((value) => Math.abs(value) < 1e13) ? point : null;
}

/**
 * The place id of `spot` (`{ system, point, at }`) and the `body` it's over, if any. No `code`: nobody knows yet how far
 * the body has turned. `starts` as kept by lib/spot.svelte.js. `exact`: `at` is the moment it was copied. Else a place
 * known by its latitude and height says more than a body's turning, which carries the ground 700 m further each second.
 */
export function placed(map, { system, point, at, exact }, starts) {
  const spot = { point, at };
  const body = over(map, system, point);
  const day = body && !(exact && starts[body.id]) && recognise(map, body, spot);
  return { body, code: codeOf(map, system, spot, day ? { ...starts, [body.id]: day } : starts, true) };
}
