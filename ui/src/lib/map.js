// The MAP tab's math (pages/StarMap.svelte): places from the map files, Game.log codes → places, projection.
// Positions are metres along the system's axes, z up. Checked by `node ui/src/lib/map.check.js`.

import { sectorOf } from './sectors.js';

const plainKey = (text) => text.toLowerCase().replace(/[^a-z]/g, '');

/**
 * The places known so far. `systems` (id → `system-*` file) hold bodies, what floats between them
 * and an index of the rest; `bodies` (id → `body-*` file) add where that rest is. Until a place's
 * body file is in, it's `loose`: at its body's middle.
 */
export function merge(systems, bodies) {
  const details = new Map(Object.values(bodies).flatMap((file) => file.places.map((place) => [place.id, place])));
  return Object.entries(systems).flatMap(([system, file]) => [
    ...file.places.map((place) => ({ ...place })),
    // `ground`: a close-up of ground alone (a planet's regions).
    ...file.index.map((place) => {
      const found = details.get(place.id) ?? { pos: [0, 0, 0], loose: true };
      return { ...place, ...found, ...(found.ground && { site: found.ground }), system };
    }),
  ]);
}

/** Lookup tables over `places`; each gains `at`, its position from the system's star. */
export function index(places) {
  const byId = new Map(places.map((place) => [place.id, place]));
  const at = (place) => {
    const parent = byId.get(place.parent);
    place.at ??= parent ? add(at(parent), place.pos) : place.pos;
    return place.at;
  };
  const names = new Map(); // anything the log may call a place → the places it could be
  for (const place of places) {
    at(place);
    for (const name of new Set([place.id, place.entity, place.text.name.toLowerCase()])) {
      if (!names.has(name)) names.set(name, []);
      names.get(name).push(place);
    }
  }
  return { places, byId, names };
}

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The place and everything it sits in, innermost first. */
export function chain(map, place) {
  const out = [];
  for (let spot = place; spot; spot = map.byId.get(spot.parent)) out.push(spot);
  return out;
}

/**
 * The place a Game.log code (or the readable name routes use) stands for, or null. Planets' rest
 * stops share one code: the jurisdiction you're in, then the system you were last in, decide;
 * still several means null, since a wrong pin is worse than none.
 */
export function resolve(map, code, { jurisdiction, system } = {}) {
  if (!code) return null;
  const key = code.toLowerCase().trim();
  let found = map.names.get(key) ?? map.names.get(`loc_${key}`) ?? map.names.get(key.replace(/_\d{6,}$/, '')) ?? [];
  const narrow = (test) => {
    const left = found.filter(test);
    if (left.length) found = left;
  };
  if (found.length > 1 && jurisdiction) {
    narrow((place) => chain(map, place).some((spot) => spot.jurisdiction === plainKey(jurisdiction)));
  }
  if (found.length > 1 && system) narrow((place) => place.system === system);
  return found.length === 1 ? found[0] : null;
}

/** `"StantonSolarSystem"` (telemetry), `"Stanton System"` (a route plotted from deep space): the system, when that's all the game says. */
export const systemOf = (code) => /^(stanton|pyro|nyx) ?(?:solar)?system$/i.exec(code ?? '')?.[1].toLowerCase() ?? null;

/**
 * View of `point` for a camera `{ target, yaw, pitch, scale }` (px per metre at the target's depth):
 * `x` right, `y` down, from the middle of the view; `depth` toward the viewer, all in px.
 * Pitch π/2 looks straight down on the system's plane, 0 looks along it. With `focal` (px) the view is in
 * perspective, the eye that far before the target; what's behind the eye lands far off the view.
 */
export function project(camera, point) {
  const dx = point[0] - camera.target[0];
  const dy = point[1] - camera.target[1];
  const dz = point[2] - camera.target[2];
  const cos = Math.cos(camera.yaw);
  const sin = Math.sin(camera.yaw);
  const x = dx * cos - dy * sin;
  const y = dx * sin + dy * cos;
  const up = Math.sin(camera.pitch);
  const along = Math.cos(camera.pitch);
  const over = y * up + dz * along;
  const [c, s] = [Math.cos(camera.roll ?? 0), Math.sin(camera.roll ?? 0)];
  const depth = (dz * up - y * along) * camera.scale;
  const near = nearer(camera, depth);
  if (near === null) return { x: GONE, y: GONE, depth };
  return { x: (x * c - over * s) * camera.scale * near, y: -(over * c + x * s) * camera.scale * near, depth };
}
const GONE = 1e7;
/** How much bigger `depth` (px toward the viewer) makes things; null at or behind the eye. */
function nearer({ focal }, depth) {
  if (!focal) return 1;
  return depth < focal * 0.98 ? focal / (focal - depth) : null;
}

/** The point `project` shows at `spot`. */
export function unproject(camera, spot) {
  const bigger = nearer(camera, spot.depth) ?? 1;
  const [wide, tall, near] = [spot.x / bigger, -spot.y / bigger, spot.depth].map((value) => value / camera.scale);
  const [c, s] = [Math.cos(camera.roll ?? 0), Math.sin(camera.roll ?? 0)];
  const [right, over] = [wide * c + tall * s, tall * c - wide * s];
  const up = Math.sin(camera.pitch);
  const along = Math.cos(camera.pitch);
  const ahead = over * up - near * along;
  const cos = Math.cos(camera.yaw);
  const sin = Math.sin(camera.yaw);
  return [right * cos + ahead * sin, -right * sin + ahead * cos, over * along + near * up].map((value, axis) => value + camera.target[axis]);
}

/** The target that makes `camera` show `point` at `spot`: what's held stays under the pointer. */
export function anchored(camera, point, spot) {
  const from = unproject({ ...camera, target: [0, 0, 0] }, spot);
  return point.map((value, axis) => value - from[axis]);
}

const RADIAN = Math.PI / 180;

/** Gas giants: their clouds are nothing to get hold of (Orison floats 79 km over Crusader's). Nothing in the files says which. */
export const GAS = new Set(['stanton2', 'pyro5']);
/**
 * Whether what's at `point` floats free of `body`. Nearer than this the game stands everything up straight over the ground, also in
 * orbit and over clouds (Orison, laser platforms, Nyx I's terraformers, checked in its files); stations start at 1.102.
 */
export const afloat = (body, point) => distance(point, body.at) > body.radius * 1.1;
/** 0 with a body (its radius `px` on screen) no bigger than the view's `half`, 1 from twice that: how much being near it holds the camera. */
export const closeness = (px, half) => Math.min(1, Math.max(0, Math.log2(px / half)));
/** A camera's directions in the system: to the viewer, and the screen's right and up without its `roll`. */
function facings({ yaw, pitch }) {
  const [cos, sin, up, along] = [Math.cos(yaw), Math.sin(yaw), Math.sin(pitch), Math.cos(pitch)];
  return { toward: [-sin * along, -cos * along, up], right: [cos, -sin, 0], over: [sin * up, cos * up, along] };
}
/**
 * `camera` turned by `turn` (like its yaw) and tipped by `tilt` as someone standing on the ground there would have it,
 * whose way up is `up`: it goes round that line, stays above the ground and has it upright on the screen (`roll`). `close`
 * 0 to 1 is how much the ground holds it: none far off, where the camera turns about the system's own axis.
 */
export function footed(camera, up, close, turn = 0, tilt = 0) {
  if (!close) return { ...camera, yaw: camera.yaw + turn, pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, camera.pitch + tilt)), roll: 0 };
  const { toward, right, over } = facings(camera);
  const [c, s] = [Math.cos(camera.roll ?? 0), Math.sin(camera.roll ?? 0)];
  const screen = over.map((value, axis) => value * c + right[axis] * s);
  const high = Math.max(-1, Math.min(1, dot(toward, up)));
  // Ahead along the ground: away from the viewer, or the top of the screen when looking straight down.
  let ahead = toward.map((value, axis) => screen[axis] * Math.max(0, high) - value);
  ahead = ahead.map((value, axis) => value - dot(ahead, up) * up[axis]);
  ahead = Math.hypot(...ahead) < 1e-6 ? level(up).north : unit(ahead);
  const aside = [up[1] * ahead[2] - up[2] * ahead[1], up[2] * ahead[0] - up[0] * ahead[2], up[0] * ahead[1] - up[1] * ahead[0]];
  ahead = ahead.map((value, axis) => value * Math.cos(turn) - aside[axis] * Math.sin(turn));
  const min = -Math.PI / 2 + close * (Math.PI / 2 + 0.2);
  const rise = Math.max(min, Math.min(Math.PI / 2, Math.asin(high) + tilt));
  const [x, y, z] = ahead.map((value, axis) => up[axis] * Math.sin(rise) - value * Math.cos(rise));
  const turned = { ...camera, yaw: Math.atan2(-x, -y), pitch: Math.asin(Math.max(-1, Math.min(1, z))) };
  const upright = up.map((value, axis) => value * Math.cos(rise) + ahead[axis] * Math.sin(rise));
  const now = facings(turned);
  return { ...turned, roll: Math.atan2(dot(upright, now.right), dot(upright, now.over)) * close };
}
/** The spot of a body's surface (`place` with a `radius`) under `spot` on the screen, from its middle. Null beside it. */
export function touch(camera, place, spot) {
  const middle = project({ ...camera, focal: 0 }, place.at);
  const radius = place.radius * camera.scale;
  const from = (depth) => unproject(camera, { ...spot, depth }).map((value, axis) => value - place.at[axis]);
  if (!camera.focal) {
    const near = radius ** 2 - (spot.x - middle.x) ** 2 - (spot.y - middle.y) ** 2;
    return near < 0 ? null : from(middle.depth + Math.sqrt(near));
  }
  // The line from the eye through the spot: `t` of the way from the eye to the target's depth.
  const way = [spot.x, spot.y, -camera.focal];
  const eye = [-middle.x, -middle.y, camera.focal - middle.depth];
  const [a, b, c] = [dot(way, way), dot(way, eye), dot(eye, eye) - radius ** 2];
  const under = b * b - a * c;
  const t = (-b - Math.sqrt(under)) / a;
  return under < 0 || t <= 0 ? null : from(camera.focal * (1 - t));
}

const REACH = 3; // times further than the ground at the held spot moves: near the horizon a pixel is many kilometres
/**
 * `camera` carried round a body's middle `at`, like a globe turned by hand: `held`, a spot on it the pointer had at `from`, is
 * under it at `spot`. How high the camera is and how it looks at the ground stay.
 */
export function spun(camera, at, held, from, spot) {
  const off = (point) => point.map((value, axis) => value - at[axis]);
  const ball = { at, radius: Math.hypot(...off(held)) };
  const { depth } = project(camera, held);
  const radian = camera.scale * (nearer(camera, depth) ?? 1) * ball.radius; // px the held spot moves for one
  const [dx, dy] = [spot.x - from.x, spot.y - from.y];
  const middle = project({ ...camera, focal: 0 }, at);
  const round = (view) => ({ ...view, target: anchored({ ...view, focal: 0 }, at, middle) });
  const seen = unit(touch(camera, ball, spot) ?? off(unproject(camera, { ...spot, depth })));
  const goal = unit(off(held));
  const axis = [seen[1] * goal[2] - seen[2] * goal[1], seen[2] * goal[0] - seen[0] * goal[2], seen[0] * goal[1] - seen[1] * goal[0]];
  const sine = Math.hypot(...axis);
  if (sine < 1e-12) return camera;
  const pole = axis.map((value) => value / sine);
  const angle = Math.min(Math.atan2(sine, dot(seen, goal)), (REACH * Math.hypot(dx, dy)) / radian);
  const carry = (way) => {
    const cross = [pole[1] * way[2] - pole[2] * way[1], pole[2] * way[0] - pole[0] * way[2], pole[0] * way[1] - pole[1] * way[0]];
    return way.map((value, i) => value * Math.cos(angle) + cross[i] * Math.sin(angle) + pole[i] * dot(pole, way) * (1 - Math.cos(angle)));
  };
  const { toward, right, over } = facings(camera);
  const [c, s] = [Math.cos(camera.roll ?? 0), Math.sin(camera.roll ?? 0)];
  const top = carry(over.map((value, i) => value * c + right[i] * s));
  const [x, y, z] = carry(toward);
  const turned = { ...camera, yaw: Math.atan2(-x, -y), pitch: Math.asin(Math.max(-1, Math.min(1, z))) };
  const now = facings(turned);
  return round({ ...turned, roll: Math.atan2(dot(top, now.right), dot(top, now.over)) });
}

/** `camera` with the body around `at` moved `share` (0 to 1) of the way to the middle of the view, its eye as far from it as before. */
export function centred(camera, at, share) {
  const { x, y, depth } = project({ ...camera, focal: 0 }, at);
  const left = 1 - share;
  const far = Math.sqrt((camera.focal - depth) ** 2 + (x * x + y * y) * (1 - left * left));
  return { ...camera, target: anchored({ ...camera, focal: 0 }, at, { x: x * left, y: y * left, depth: camera.focal - far }) };
}
/** How much a planet or moon `shown` times as big as the view belongs in its middle: all of it as a globe, none as a speck or as the ground. */
export const central = (shown) => Math.min(1, Math.max(0, Math.log2(shown / 0.35) / 1.5)) * Math.min(1, Math.max(0, Math.log2(6 / shown) / 1.5));

/** `camera` with its target as deep as `point`, seeing the very same picture: what's turned about or zoomed on. */
export function focused(camera, point) {
  if (!camera.focal) return camera;
  const { depth } = project(camera, point);
  const near = nearer(camera, depth);
  if (near === null) return camera;
  const { toward } = facings(camera);
  return { ...camera, target: camera.target.map((value, axis) => value + (toward[axis] * depth) / camera.scale), scale: camera.scale * near };
}

/**
 * What the pointer at `spot` has hold of, with `point` drawn there (or null): never something far behind a structure in view, or
 * the planet behind a station's edge would throw the camera past the station. Then it's the spot under the pointer as deep as the
 * structure. `structures`: `at` and `size` (m around it that are its own); `view`: half the view's width and height, px.
 */
export function within(camera, spot, point, structures, view) {
  const eye = unproject({ ...camera, focal: 0 }, { x: 0, y: 0, depth: camera.focal });
  for (const { at, size } of [...structures].sort((a, b) => distance(a.at, eye) - distance(b.at, eye))) {
    const inside = distance(at, eye) < size;
    const { x, y, depth } = project(camera, at);
    const near = nearer(camera, depth);
    const edge = near === null ? 0 : size * camera.scale * near;
    if (!inside && (near === null || Math.abs(x) > view.x + edge || Math.abs(y) > view.y + edge)) continue;
    const deep = inside ? 0 : depth;
    if (point && (distance(point, at) < size || project(camera, point).depth > deep)) return point;
    return unproject(camera, { ...spot, depth: deep });
  }
  return point;
}

/** A spot on a body as text, for org marks: `stanton1@12.3456,-67.8901` (latitude, longitude; about 10 m on a planet). */
export function groundCode(place, [x, y, z], high = null) {
  const [lat, lon] = [Math.asin(z / Math.hypot(x, y, z)), Math.atan2(y, x)].map((angle) => (angle / RADIAN).toFixed(4));
  return `${place.id}@${lat},${lon}${high == null ? '' : `,${Math.round(high)}`}`;
}

/** A spot in open space as text: `stanton~x,y,z` (km). */
export const spaceCode = (system, point) => `${system}~${point.map((value) => (value / 1000).toFixed(1)).join(',')}`;

/** The place an id, a `groundCode` or a `spaceCode` stands for; the last two come out as places of their own. */
export function locate(map, id) {
  const [, system, ...km] = /^([a-z]+)~(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)$/.exec(id ?? '') ?? [];
  if (system) {
    const at = km.map((value) => value * 1000);
    return at.every(Number.isFinite) ? { id, kind: 'poi', system, parent: null, pos: at, at, text: { name: 'Open space' } } : null;
  }
  const [, body, lat, lon, high] = /^([^@]+)@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:,(-?\d{1,6}))?$/.exec(id ?? '') ?? [];
  if (!body) return map.byId.get(id) ?? null;
  const place = map.byId.get(body);
  if (!place?.radius || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const radius = place.radius + Number(high ?? 0);
  const across = Math.cos(lat * RADIAN) * radius;
  const pos = [across * Math.cos(lon * RADIAN), across * Math.sin(lon * RADIAN), Math.sin(lat * RADIAN) * radius];
  const side = (value, plus, minus) => `${Math.abs(value).toFixed(2)}° ${value < 0 ? minus : plus}`;
  return { id, kind: 'poi', ground: true, high: high == null ? null : Number(high), system: place.system, parent: body, pos, at: add(place.at, pos), degrees: `${side(lat, 'N', 'S')} ${side(lon, 'E', 'W')}`, text: { name: `Sector ${sectorOf(pos)}` } };
}

/** What to call the place an id stands for: its name, for a spot of open ground its body and sector. Null when unknown. */
export function called(map, id) {
  const place = locate(map, id);
  if (place?.ground === true) return `${map.byId.get(place.parent).text.name} ${sectorOf(place.pos)}`;
  // Two systems have a Pyro Gateway.
  return place && (/gateway/i.test(place.text.name) ? `${place.text.name} (${place.system[0].toUpperCase()}${place.system.slice(1)})` : place.text.name);
}

/** The sector (lib/sectors.js) a place on the ground is in, with `digits` digits; null off the ground, or while where it is isn't loaded. */
export function sectorAt(map, place, digits) {
  const body = place && !place.radius && !place.loose ? bodyOf(map, place) : null;
  return body && !afloat(body, place.at) ? sectorOf(place.at.map((value, axis) => value - body.at[axis]), digits) : null;
}
/** Where an order is, to say it: `called`, a named place with its sector ("Lorville, F2-5"). */
export function ordered(map, id) {
  const place = locate(map, id);
  const sector = place?.ground === true ? null : sectorAt(map, place, 1);
  return place && called(map, id) + (sector ? `, ${sector}` : '');
}

/** The planet or moon a place is on or around, itself included; null in open space. */
export const bodyOf = (map, place) => chain(map, place).find((spot) => spot.radius && spot.kind !== 'star') ?? null;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => a.map((value) => value / Math.hypot(...a));
/** Straight up, north and east for whoever stands `offset` from a body's middle. */
export function level(offset) {
  const up = unit(offset);
  const east = unit(Math.hypot(up[0], up[1]) < 1e-9 ? [0, 1, 0] : [-up[1], up[0], 0]);
  return { up, east, north: [up[1] * east[2] - up[2] * east[1], up[2] * east[0] - up[0] * east[2], up[0] * east[1] - up[1] * east[0]] };
}
const offsetOf = (body, place) => place.at.map((value, axis) => value - body.at[axis]);

/** Over a body, from one place to another: compass `angle` in degrees and metres along the ground, `far`. */
export function bearing(body, from, to) {
  const { up, north, east } = level(offsetOf(body, from));
  const there = unit(offsetOf(body, to));
  const angle = Math.atan2(dot(there, east), dot(there, north)) / RADIAN;
  return { angle: (angle + 360) % 360, far: Math.acos(Math.min(1, Math.max(-1, dot(up, there)))) * body.radius };
}

/**
 * Where a pilot is: their estimated spot on the ground (`hud.fix`, core/src/track.rs) as a place of its own with
 * `drift` (metres it may be off), else the last place their game named, or null.
 */
export function stand(map, hud, presence, context = {}) {
  const known = { jurisdiction: presence?.jurisdiction, ...context };
  const { fix } = hud ?? {};
  const from = fix && (locate(map, fix.place) ?? resolve(map, fix.place, known));
  if (from && !fix.flown) return from;
  const body = from && !from.loose && !from.radius && bodyOf(map, from);
  if (!body) return resolve(map, presence?.placeCode, known);
  const { up, north, east } = level(offsetOf(body, from));
  const far = Math.hypot(fix.north, fix.east);
  const turn = far / body.radius;
  const spot = up.map((value, axis) => value * Math.cos(turn) + (far && ((north[axis] * fix.north + east[axis] * fix.east) / far) * Math.sin(turn)));
  const place = locate(map, groundCode(body, spot));
  // ponytail: a tenth of the way flown, a guess until flights in the game say better.
  return { ...place, drift: fix.flown / 10, text: { name: from.ground ? place.text.name : `~${length(far)} from ${from.text.name}` } };
}

/** The yaw that turns a spot `offset` from its body's middle to the viewer. */
export const facing = (offset) => Math.atan2(-offset[0], -offset[1]);

/** `830 m`, `12.4 km`, `54,321 km`, `12.85 Gm` (a Gm is a million km). */
export function length(metres) {
  if (metres < 1000) return `${Math.round(metres)} m`;
  if (metres < 1e6) return `${(metres / 1000).toFixed(1)} km`;
  if (metres < 1e9) return `${Math.round(metres / 1000).toLocaleString('en-US')} km`;
  return `${(metres / 1e9).toFixed(2)} Gm`;
}

/** Drops labels that would cover an earlier one (or a dot's own): `{ x, y, text }`, most important first. */
export function declutter(labels, width = (text) => text.length * 6.5 + 12, height = 13) {
  const taken = [];
  return labels.filter(({ x, y, text }) => {
    const box = [x, y - height / 2, x + width(text), y + height / 2];
    if (taken.some((other) => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) return false;
    taken.push(box);
    return true;
  });
}
