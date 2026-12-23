// The MAP tab's math (pages/StarMap.svelte): places from the map files, Game.log codes → places, projection.
// Positions are metres along the system's axes, z up. Checked by `node ui/src/lib/map.check.js`.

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

/** `"Stanton System"` (a route plotted from deep space): the system, when that's all the log says. */
export const systemOf = (code) => /^(stanton|pyro|nyx) system$/i.exec(code ?? '')?.[1].toLowerCase() ?? null;

/**
 * Orthographic view of `point` for a camera `{ target, yaw, pitch, scale }` (px per metre):
 * `x` right, `y` down, from the middle of the view; `depth` toward the viewer, all in px.
 * Pitch π/2 looks straight down on the system's plane, 0 looks along it.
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
  return { x: x * camera.scale, y: -(y * up + dz * along) * camera.scale, depth: (dz * up - y * along) * camera.scale };
}

/** The point `project` shows at `spot`. */
export function unproject(camera, spot) {
  const [right, over, near] = [spot.x, -spot.y, spot.depth].map((value) => value / camera.scale);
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

/** The yaw that turns a spot `offset` from its body's middle to the viewer. */
export const facing = (offset) => Math.atan2(-offset[0], -offset[1]);

const TURN = Math.PI * 2;
const RING = 64;
/** Circle of `radius` metres around `center` in the system's plane, as an SVG path. */
export function orbit(camera, center, radius) {
  let path = '';
  for (let i = 0; i < RING; i++) {
    const turn = (i / RING) * TURN;
    const { x, y } = project(camera, add(center, [Math.cos(turn) * radius, Math.sin(turn) * radius, 0]));
    path += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return `${path}Z`;
}

/** Wireframe sphere: `{ front, back }` SVG paths of its meridians and parallels. */
export function sphere(camera, center, radius) {
  const lines = [];
  for (let lon = 0; lon < 180; lon += 30) {
    const turn = (lon / 360) * TURN;
    lines.push((t) => [Math.cos(t) * Math.cos(turn), Math.cos(t) * Math.sin(turn), Math.sin(t)]);
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const tilt = (lat / 360) * TURN;
    lines.push((t) => [Math.cos(tilt) * Math.cos(t), Math.cos(tilt) * Math.sin(t), Math.sin(tilt)]);
  }
  const middle = project(camera, center).depth;
  const out = { front: '', back: '' };
  for (const line of lines) {
    let last = null;
    for (let i = 0; i <= RING; i++) {
      const spot = project(camera, add(center, line((i / RING) * TURN).map((part) => part * radius)));
      const here = `${spot.x.toFixed(1)} ${spot.y.toFixed(1)}`;
      if (last) {
        const side = spot.depth >= middle ? 'front' : 'back';
        out[side] += last.side === side ? `L${here}` : `M${last.here}L${here}`;
        last = { here, side };
      } else last = { here };
    }
  }
  return out;
}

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
