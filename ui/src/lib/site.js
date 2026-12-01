// The survey view's data (pages/Survey.svelte): a place's parts and their meshes from its map file, the
// ground under them, its contour lines. Metres: x east, y north, z up from the place. Checked by
// `node ui/src/lib/site.check.js`.

/**
 * `[shape, x, y, z, turn, ground]` rows → parts; shape -1 only says where the ground is. `turn` is degrees
 * left around up, or `[w, x, y, z]`. `ground` is the level the part's module stands on; off the surface
 * (stations) there's none.
 */
export const partsOf = (rows) => rows.map(([shape, x, y, z, turn, floor = null]) => ({ shape, x, y, z, floor, turn: matrix(turn) }));

/** A turn as the three axes it sends x, y and z to. */
function matrix(turn) {
  const half = typeof turn === 'number' ? (turn * Math.PI) / 360 : 0;
  const [w, x, y, z] = typeof turn === 'number' ? [Math.cos(half), 0, 0, Math.sin(half)] : turn;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)],
    [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)],
    [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)],
  ];
}

/** A place's file with its shared shapes filled in; parts of ones we don't have only mark the ground. */
export function furnish(file, families) {
  const find = (name) => {
    const [family, key] = name.split('/');
    return families[family]?.[key];
  };
  const shapes = file.shapes.map((shape) => (typeof shape === 'string' ? find(shape) : shape));
  return { ...file, shapes, parts: file.parts.map((row) => (row[0] < 0 || shapes[row[0]] ? row : [-1, ...row.slice(1)])) };
}

/** The families (shared shape files) a place's file names. */
export const familiesOf = (file) => [...new Set(file.shapes.filter((shape) => typeof shape === 'string').map((shape) => shape.split('/')[0]))];

/** A packed mesh (`pack` in server/data/sites.py) → `points` (x, y, z in metres) and `faces` (three corners each). */
export async function unpack({ low, step, count: [corners, triangles], data }) {
  const packed = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
  const bytes = new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  const value = (start, total, index) => bytes[start + index] + 256 * bytes[start + total + index];
  const points = new Float32Array(corners * 3);
  for (let axis = 0; axis < 3; axis++) {
    let at = 0;
    for (let index = 0; index < corners; index++) {
      const move = value(0, corners * 3, axis * corners + index);
      at += move > 32767 ? move - 65536 : move;
      points[index * 3 + axis] = at * step + low[axis];
    }
  }
  const faces = new Uint16Array(triangles * 3);
  let next = 0;
  for (let index = 0; index < faces.length; index++) {
    const back = value(corners * 6, triangles * 3, index);
    faces[index] = next - back;
    if (back === 0) next++;
  }
  return { points, faces };
}

/**
 * What the graphics card draws of a mesh: `solid` triangles (x, y, z and the face's direction per
 * corner) and `lines` (x, y, z) where the surface ends or turns sharply.
 */
export function drawable({ points, faces }) {
  const solid = new Float32Array(faces.length * 6);
  const edges = new Map();
  const at = (corner) => [points[corner * 3], points[corner * 3 + 1], points[corner * 3 + 2]];
  for (let face = 0; face < faces.length; face += 3) {
    const corners = [faces[face], faces[face + 1], faces[face + 2]];
    const [a, b, c] = corners.map(at);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...cross) || 1;
    const normal = cross.map((part) => part / length);
    [a, b, c].forEach((spot, index) => {
      solid.set(spot, (face + index) * 6);
      solid.set(normal, (face + index) * 6 + 3);
    });
    for (let side = 0; side < 3; side++) {
      const from = corners[side];
      const to = corners[(side + 1) % 3];
      const key = from < to ? from * 65536 + to : to * 65536 + from;
      const edge = edges.get(key);
      if (!edge) edges.set(key, { normal, alone: true, sharp: false });
      else {
        edge.alone = false;
        // Faces can be wound either way round.
        if (Math.abs(edge.normal[0] * normal[0] + edge.normal[1] * normal[1] + edge.normal[2] * normal[2]) < 0.82) edge.sharp = true;
      }
    }
  }
  const lines = [];
  for (const [key, edge] of edges) if (edge.alone || edge.sharp) lines.push(...at(Math.floor(key / 65536)), ...at(key % 65536));
  return { solid, lines: new Float32Array(lines) };
}

/** The box around a part: `low` and `high` corners on the map. */
export function boxOf(part, { low, size }) {
  const out = { low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity] };
  for (let corner = 0; corner < 8; corner++) {
    const own = low.map((value, axis) => value + ((corner >> axis) & 1) * size[axis]);
    [part.x, part.y, part.z].forEach((start, axis) => {
      const value = start + own[0] * part.turn[0][axis] + own[1] * part.turn[1][axis] + own[2] * part.turn[2][axis];
      out.low[axis] = Math.min(out.low[axis], value);
      out.high[axis] = Math.max(out.high[axis], value);
    });
  }
  return out;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/** Half the width of the square that holds `{ away, weight }` spots, some margin included; a few far strays don't count. */
export function reach(spots) {
  const sorted = [...spots].sort((a, b) => a.away - b.away);
  const all = sorted.reduce((sum, spot) => sum + spot.weight, 0);
  let sum = 0;
  const last = sorted.find((spot) => (sum += spot.weight) >= all * 0.93) ?? { away: 0 };
  return Math.max(30, last.away * 1.1);
}

/** The circle through three points: `[x, y, radius²]`. */
function circle(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const [sa, sb, sc] = [a, b, c].map(([x, y]) => x * x + y * y);
  const x = (sa * (b[1] - c[1]) + sb * (c[1] - a[1]) + sc * (a[1] - b[1])) / d;
  const y = (sa * (c[0] - b[0]) + sb * (a[0] - c[0]) + sc * (b[0] - a[0])) / d;
  return [x, y, (a[0] - x) ** 2 + (a[1] - y) ** 2];
}

/** Height of a triangle's plane at a spot, or null outside it. */
function heightIn([a, b, c], x, y) {
  const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d;
  const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
  if (!(u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9)) return null;
  return u * a[2] + v * b[2] + (1 - u - v) * c[2];
}

/**
 * The ground over ±`half` as triangles, from where the placed things stand (the game's own terrain can't
 * be read: it's generated from tiles): a corner only where the height differs by more than `detail`
 * metres from what's there already. Null with too few things. Things well off their neighbours' level
 * (on a roof, in a pit) don't count.
 */
export function ground(parts, half, detail = 0.7) {
  // Only modules themselves: what's inside them can be floors up.
  const inside = parts.filter((part) => part.floor === part.z && Math.max(Math.abs(part.x), Math.abs(part.y)) < half * 0.98);
  if (inside.length < 6) return null;
  const spots = inside
    .filter((part) => {
      const near = inside
        .map((other) => [Math.hypot(other.x - part.x, other.y - part.y), other.z])
        .sort((a, b) => a[0] - b[0])
        .slice(0, 7);
      return Math.abs(part.z - median(near.map(([, z]) => z))) < 12;
    })
    .map(({ x, y, z }) => ({ at: [x, y, z], triangle: null, off: 0 }));
  if (spots.length < 6) return null;
  const around = (x, y) => {
    let sum = 0;
    let weight = 0;
    for (const { at } of spots) {
      const w = 1 / ((at[0] - x) ** 2 + (at[1] - y) ** 2 + 1);
      sum += w * at[2];
      weight += w;
    }
    return sum / weight;
  };
  const corner = (x, y) => [x * half, y * half, around(x * half, y * half)];
  const [a, b, c, d] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  const make = (...points) => ({ points, circle: circle(...points) });
  let triangles = [make(a, b, c), make(a, c, d)];
  const settle = (spot, among) => {
    spot.triangle = among.find(({ points }) => heightIn(points, spot.at[0], spot.at[1]) !== null) ?? null;
    spot.off = spot.triangle ? Math.abs(heightIn(spot.triangle.points, spot.at[0], spot.at[1]) - spot.at[2]) : 0;
  };
  for (const spot of spots) settle(spot, triangles);
  /** Adds a corner: the triangles whose circle holds it make room (Bowyer–Watson). */
  const insert = (point) => {
    const out = new Set(triangles.filter(({ circle: [x, y, r] }) => (point[0] - x) ** 2 + (point[1] - y) ** 2 < r * (1 - 1e-9)));
    const sides = [];
    for (const { points } of out) {
      for (let side = 0; side < 3; side++) {
        const [from, to] = [points[side], points[(side + 1) % 3]];
        const back = sides.findIndex(([f, t]) => f === to && t === from);
        if (back >= 0) sides.splice(back, 1);
        else sides.push([from, to]);
      }
    }
    // A side the corner lies on (the border's) makes no triangle.
    const flat = ([f, t]) => Math.abs((t[0] - f[0]) * (point[1] - f[1]) - (point[0] - f[0]) * (t[1] - f[1])) < 1e-6 * half;
    const made = sides.filter((side) => !flat(side)).map(([from, to]) => make(from, to, point));
    triangles = [...triangles.filter((triangle) => !out.has(triangle)), ...made];
    for (const spot of spots) if (!spot.triangle || out.has(spot.triangle)) settle(spot, made);
  };
  for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) insert(corner(x, y));
  // ponytail: one corner at a time over every spot, fine for the ~850 of the largest place
  for (let count = 0; count < 160; count++) {
    const worst = spots.reduce((most, spot) => (spot.off > most.off ? spot : most));
    if (worst.off < detail) break;
    insert(worst.at);
    worst.off = 0;
  }
  return triangles.map(({ points }) => points);
}

/** Contour spacing that gives a readable handful of lines. */
export function spacing(triangles) {
  const heights = triangles.flat().map((point) => point[2]);
  const span = Math.max(...heights) - Math.min(...heights);
  return [1, 2, 5, 10, 20, 50, 100].find((metres) => span / metres <= 14) ?? 200;
}

/** Contour segments `[[x, y, z], [x, y, z]]` every `every` metres. */
export function contours(triangles, every) {
  const out = [];
  for (const points of triangles) {
    const levels = points.map((point) => point[2]);
    for (let level = Math.ceil(Math.min(...levels) / every) * every; level <= Math.max(...levels); level += every) {
      const cuts = [];
      for (let side = 0; side < 3; side++) {
        const a = points[side];
        const b = points[(side + 1) % 3];
        if (a[2] < level === b[2] < level) continue;
        const part = (level - a[2]) / (b[2] - a[2]);
        cuts.push([a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part, level]);
      }
      if (cuts.length === 2) out.push(cuts);
    }
  }
  return out;
}

/** A round length for a scale bar about `metres` long. */
export function nice(metres) {
  const power = 10 ** Math.floor(Math.log10(metres));
  return [5, 2, 1].map((factor) => factor * power).find((value) => value <= metres) ?? power;
}
