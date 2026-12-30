// The game's `/showlocation` → a place on the map. It gives metres in the star system, but planets turn, so a spot on the
// ground needs how far its planet has turned by then. Day lengths are the game files' (`planetRotationSpeed`); where each
// day started isn't in them, so that is measured: a `/showlocation` at a named place, whose spot the map knows.
// Checked by `node ui/src/lib/spot.check.js`.
import { GAS, groundCode, spaceCode } from './map.js';

// Hours per turn, by body. ponytail: belongs in the map files (server/data/starmap.py) at the next pack build.
const DAYS = {
  stanton1: 2.48, stanton1a: 5.51, stanton1b: 2.6, stanton1c: 1.94, stanton1d: 4.85, stanton2: 5.1, stanton2a: 4.45, stanton2b: 2.48, stanton2c: 1.82,
  stanton3: 3.11, stanton3a: 6.43, stanton3b: 6.32, stanton4: 4.12, stanton4a: 4.59, stanton4b: 3.25, stanton4c: 4.28,
  pyro1: 2.42, pyro2: 3.11, pyro3: 5.03, pyro4: 4.09, pyro5: 5.1, pyro5a: 3.44, pyro5b: 3.42, pyro5c: 2.37, pyro5d: 5.08, pyro5e: 0, pyro5f: 5.16, pyro6: 2.87,
  nyx1: 2.48,
};
const EPOCH = Date.UTC(2020, 0, 1);
const NEAR = 1.5; // radii from its middle that still count as over a body
const WITHIN = 5000; // m a named place's own spot may be off for a measurement; cities are kilometres wide

const wrap = (angle) => ((((angle + 180) % 360) + 360) % 360) - 180;
const degrees = ([x, y]) => (Math.atan2(y, x) * 180) / Math.PI;
/** How far a body has turned by `at` (ms), from a start of 0. */
const turned = (id, at) => (DAYS[id] ? (((at - EPOCH) / 3_600_000 / DAYS[id]) % 1) * 360 : 0);
const spun = ([x, y, z], angle) => {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  return [x * cos - y * sin, x * sin + y * cos, z];
};

/** The body `point` is on or low over, in `system`. */
export function over(map, system, point) {
  const far = (place) => Math.hypot(...point.map((value, axis) => value - place.at[axis])) / place.radius;
  return map.places.filter((place) => place.system === system && place.radius && place.kind !== 'star' && far(place) < NEAR).sort((a, b) => far(a) - far(b))[0] ?? null;
}

/**
 * Where a day of `body` starts, measured at `place` (a named place on it, its spot known): `{ start, off }`, `off` the
 * metres north or south of the place's own spot. Null when that's too far off to be there.
 */
export function measure(body, place, { point, at }) {
  const out = point.map((value, axis) => value - body.at[axis]);
  const [here, there] = [out, place.pos].map((offset) => Math.asin(offset[2] / Math.hypot(...offset)));
  const off = Math.abs(here - there) * body.radius;
  return off > WITHIN ? null : { start: wrap(degrees(out) - degrees(place.pos) - turned(body.id, at)), off: Math.round(off) };
}

/** Whether a new measurement beats the kept one: nearer the place's own spot, or so different that a patch must have reset the day. */
export function better(body, next, kept) {
  if (!kept || next.off <= kept.off) return true;
  return Math.abs(wrap(next.start - kept.start)) * (Math.PI / 180) * body.radius > 2 * WITHIN;
}

/**
 * The spot as a place's id (`locate` in lib/map.js): on the ground, or in open space; null over a body whose day isn't
 * known. `high`: with its height over sea level, which clients up to v0.1.17 can't read.
 */
export function codeOf(map, system, { point, at }, starts, high = false) {
  const body = over(map, system, point);
  if (!body) return spaceCode(system, point);
  if (!starts[body.id]) return null;
  const offset = spun(point.map((value, axis) => value - body.at[axis]), -starts[body.id].start - turned(body.id, at));
  // A gas giant has no ground to put them on: they keep their height, as what floats there does.
  return GAS.has(body.id) ? spaceCode(system, offset.map((value, axis) => value + body.at[axis])) : groundCode(body, offset, high ? Math.hypot(...offset) - body.radius : null);
}
