// The game's `/showlocation` → a place on the map. It gives metres in the star system, but planets turn, so a spot on the
// ground needs how far its planet has turned by then. Day lengths are the game files' (`planetRotationSpeed`); where each
// day started isn't in them, so that is measured: a `/showlocation` at a named place, whose spot the map knows, or at one
// known by its latitude and height, which don't turn (the game never names Nyx I's settlements).
// Checked by `node ui/src/lib/spot.check.js`.
import { systemIn } from './hud.js';
import { GAS, bodyOf, groundCode, spaceCode } from './map.js';

// Hours per turn, by body. ponytail: belongs in the map files (server/data/starmap.py) at the next pack build.
const DAYS = {
  stanton1: 2.48, stanton1a: 5.51, stanton1b: 2.6, stanton1c: 1.94, stanton1d: 4.85, stanton2: 5.1, stanton2a: 4.45, stanton2b: 2.48, stanton2c: 1.82,
  stanton3: 3.11, stanton3a: 6.43, stanton3b: 6.32, stanton4: 4.12, stanton4a: 4.59, stanton4b: 3.25, stanton4c: 4.28,
  pyro1: 2.42, pyro2: 3.11, pyro3: 5.03, pyro4: 4.09, pyro5: 5.1, pyro5a: 3.44, pyro5b: 3.42, pyro5c: 2.37, pyro5d: 5.08, pyro5e: 0, pyro5f: 5.16, pyro6: 2.87,
  nyx1: 2.48,
};
const EPOCH = Date.UTC(2020, 0, 1);
const NEAR = 1.5; // radii from its middle that still count as over a body
const LIKE = [300, 40]; // m north or south of a place, and above or below it, that still count as standing there
const WITHIN = 5000; // m a named place's own spot may be off for a measurement; cities are kilometres wide

const wrap = (angle) => ((((angle + 180) % 360) + 360) % 360) - 180;
const degrees = ([x, y]) => (Math.atan2(y, x) * 180) / Math.PI;
/** How far a body has turned by `at` (ms), from a start of 0. */
const turned = (id, at) => (DAYS[id] ? (((at - EPOCH) / 3_600_000 / DAYS[id]) % 1) * 360 : 0);
const spun = ([x, y, z], angle) => {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  return [x * cos - y * sin, x * sin + y * cos, z];
};

/**
 * The sun over a spot of `body` (`at`, map coordinates) at `now`: `{ day, left }`, `left` the ms until it sets or rises,
 * null where it never does; `{ unknown: true }` while nobody measured where the body's day starts; null if it doesn't turn.
 * A level horizon, no hills and no planet in the way.
 */
export function sunAt(body, at, star, starts, now) {
  if (!DAYS[body.id]) return null;
  if (!starts[body.id]) return { unknown: true };
  const tall = ([x, y, z]) => Math.atan2(z, Math.hypot(x, y));
  const [spot, sun] = [at, star].map((point) => point.map((value, axis) => value - body.at[axis]));
  const noon = wrap(degrees(spot) + starts[body.id].start + turned(body.id, now) - degrees(sun)); // degrees past it
  const edge = -Math.tan(tall(spot)) * Math.tan(tall(sun));
  if (Math.abs(edge) >= 1) return { day: edge < 0, left: null };
  const half = (Math.acos(edge) * 180) / Math.PI; // from noon to sunset
  const day = Math.abs(noon) < half;
  return { day, left: (((((day ? half : -half) - noon) % 360) + 360) % 360) / 360 * DAYS[body.id] * 3_600_000 };
}

/** The body `point` is on or low over, in `system`. */
export function over(map, system, point) {
  const far = (place) => Math.hypot(...point.map((value, axis) => value - place.at[axis])) / place.radius;
  return map.places.filter((place) => place.system === system && place.radius && place.kind !== 'star' && far(place) < NEAR).sort((a, b) => far(a) - far(b))[0] ?? null;
}

/** The system a `/showlocation` was made in: the one the place you were last at is in, or else the only one with a body right there. Null when neither says. */
export function systemAt(map, named, code, point) {
  const known = named?.system ?? systemIn(code)?.toLowerCase();
  const near = known ? [] : [...new Set(map.places.map((place) => place.system))].filter((system) => over(map, system, point));
  return known ?? (near.length === 1 ? near[0] : null);
}

/**
 * Where a day of `body` starts, measured at `place` (a named place on it, its spot known): `{ start, off }`, `off` the
 * metres north or south of the place's own spot. Null when that's too far off to be there.
 */
export function measure(body, place, { point, at }) {
  const [out, own] = [point, place.at].map((spot) => spot.map((value, axis) => value - body.at[axis]));
  const [here, there] = [out, own].map((offset) => Math.asin(offset[2] / Math.hypot(...offset)));
  const off = Math.abs(here - there) * body.radius;
  return off > WITHIN ? null : { start: wrap(degrees(out) - degrees(own) - turned(body.id, at)), off: Math.round(off) };
}

/**
 * `measure` without the game naming the place: the one on `body` as far north and as high as `spot`, as `{ start, off,
 * guess: place id }`. Null when there is none, or several that would each turn the body differently.
 */
export function recognise(map, body, spot) {
  const high = (point) => Math.hypot(...point.map((value, axis) => value - body.at[axis]));
  const found = map.places
    .filter((place) => !place.radius && !place.loose && place.system === body.system && Math.abs(high(place.at) - high(spot.point)) < LIKE[1] && bodyOf(map, place) === body)
    .map((place) => ({ ...measure(body, place, spot), guess: place.id }))
    .filter(({ off }) => off < LIKE[0])
    .sort((a, b) => a.off - b.off);
  return found.length && found.every(({ start }) => apart(body, start, found[0].start) < WITHIN) ? found[0] : null;
}
const apart = (body, one, other) => Math.abs(wrap(one - other)) * (Math.PI / 180) * body.radius;

/**
 * Whether a new measurement beats the kept one: nearer the place's own spot, or so different that a patch must have reset
 * the day. A guess never beats what was measured at a place the game named, which beats any guess.
 */
export function better(body, next, kept) {
  if (!kept || (kept.guess && !next.guess)) return true;
  if (next.guess && !kept.guess) return false;
  if (next.off <= kept.off) return true;
  return apart(body, next.start, kept.start) > 2 * WITHIN;
}

/**
 * The turns to go by: this device's own measurement, unless that is a guess or a later shared one says the day was reset.
 */
export const joined = (own, shared) => ({
  ...shared,
  ...Object.fromEntries(Object.entries(own).filter(([id, mine]) => !shared[id] || (!mine.guess && (mine.at >= shared[id].at || Math.abs(wrap(mine.start - shared[id].start)) < 2)))),
});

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
