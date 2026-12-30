// What stands at a place on the MAP: its parts and their meshes from its map file, and the ground under them.
// Metres: x east, y north, z up from the place. Checked by
// `node ui/src/lib/site.check.js`.
import { project, unproject } from './map.js';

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

/** Where a wing of a building (`at`: x, y, z, turn) puts one of its spots, in the building's axes. */
export function within({ at: [x, y, z, turn] }) {
  const axes = matrix(turn);
  return (spot) => [x, y, z].map((start, axis) => start + spot[0] * axes[0][axis] + spot[1] * axes[1][axis] + spot[2] * axes[2][axis]);
}

/** The parts of a building's wings (server/data/interiors.py) in the building's axes, each with its `wing`. */
export function inside(wings) {
  return wings.flatMap((wing, index) => {
    const place = within(wing);
    const turned = within({ at: [0, 0, 0, wing.at[3]] });
    return partsOf(wing.parts).map((part) => {
      const [x, y, z] = place([part.x, part.y, part.z]);
      return { ...part, x, y, z, wing: index, turn: part.turn.map(turned) };
    });
  });
}

/** A place's file with its shared shapes filled in; parts of ones we don't have only mark the ground. */
export function furnish(file, families) {
  const find = (name) => {
    const [family, key] = name.split('/');
    return families[family]?.[key];
  };
  // Nyx I's building tiles are named after their set ("Ht Plaza 64x64").
  const plainly = (shape) => shape && { ...shape, name: shape.name?.replace(/^(tile )?ht /i, '') };
  const shapes = file.shapes.map((shape) => plainly(typeof shape === 'string' ? find(shape) : shape));
  return { ...file, shapes, parts: file.parts.map((row) => (row[0] < 0 || shapes[row[0]] ? row : [-1, ...row.slice(1)])) };
}

/** The families (shared shape files) a place's file names. */
export const familiesOf = (file) => [...new Set(file.shapes.filter((shape) => typeof shape === 'string').map((shape) => shape.split('/')[0]))];

/**
 * A place's own ground (`patch` in server/data/terrain.py) as rows of points, south to north, each west
 * to east.
 */
export async function terrain({ middle, half, cells, low, step, data }) {
  const bytes = await inflate(data);
  const side = cells + 1;
  const rows = [];
  let at = 0;
  const spot = (number, axis) => middle[axis] - half + (2 * half * number) / cells;
  for (let index = 0; index < side * side; index++) {
    at = (at + bytes[index] + 256 * bytes[side * side + index]) & 0xffff;
    if (index % side === 0) rows.push([]);
    rows.at(-1).push([spot(index % side, 0), spot(Math.floor(index / side), 1), at * step + low]);
  }
  return rows;
}

/** Its triangles: each square cut along the diagonal whose ends are closer in height. */
export function tiles(rows) {
  const out = [];
  for (let row = 1; row < rows.length; row++) {
    for (let column = 1; column < rows[row].length; column++) {
      const [a, b, c, d] = [rows[row - 1][column - 1], rows[row - 1][column], rows[row][column], rows[row][column - 1]];
      if (Math.abs(a[2] - c[2]) < Math.abs(b[2] - d[2])) out.push([a, b, c], [a, c, d]);
      else out.push([a, b, d], [b, c, d]);
    }
  }
  return out;
}

/** Deflated base64 → bytes. */
export async function inflate(data) {
  const packed = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
  return new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}

/** A packed mesh (`pack` in server/data/sites.py) → `points` (x, y, z in metres) and `faces` (three corners each). */
export async function unpack({ low, step, count: [corners, triangles], data }) {
  const bytes = await inflate(data);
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

/** What a shape can be: what it's called, and its colour. */
export const KINDS = {
  building: ['BUILDINGS', '#ff9900'],
  pad: ['LANDING', '#39ff14'],
  cargo: ['CARGO', '#00e6ff'],
  power: ['UTILITIES', '#ffc400'],
  defence: ['WALLS / DEFENCE', '#ff3030'],
  road: ['ROADS', '#8a8a8a'],
  rock: ['ROCKS', '#6b5a43'],
};

/** What the graphics card draws of a mesh: triangles (x, y, z and the face's direction per corner). */
export function drawable({ points, faces }) {
  const { order, sizes } = bySize(points, faces);
  faces = order;
  const solid = new Float32Array(faces.length * 6);
  const sides = facings(points, faces);
  for (let corner = 0; corner < faces.length; corner++) {
    const [from, side] = [faces[corner] * 3, Math.floor(corner / 3) * 3];
    for (let axis = 0; axis < 3; axis++) {
      solid[corner * 6 + axis] = points[from + axis];
      solid[corner * 6 + 3 + axis] = sides[side + axis];
    }
  }
  return { solid, sizes };
}

/**
 * The faces with the biggest loose parts first, and how big: `sizes` are `[m across, corners so far]`. So a view can
 * leave out what's too small to read (`draw` in lib/scene.js), and show it once you're close.
 */
export function bySize(points, faces) {
  const root = Uint32Array.from({ length: points.length / 3 }, (_, index) => index);
  const find = (at) => {
    while (root[at] !== at) at = root[at] = root[root[at]];
    return at;
  };
  for (let face = 0; face < faces.length; face += 3) {
    const own = find(faces[face]);
    root[find(faces[face + 1])] = own;
    root[find(faces[face + 2])] = own;
  }
  const parts = new Map();
  for (let face = 0; face < faces.length; face += 3) {
    const own = find(faces[face]);
    let part = parts.get(own);
    if (!part) parts.set(own, (part = { low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity], faces: [] }));
    part.faces.push(face);
    for (let corner = 0; corner < 3; corner++) {
      for (let axis = 0; axis < 3; axis++) {
        const value = points[faces[face + corner] * 3 + axis];
        if (value < part.low[axis]) part.low[axis] = value;
        if (value > part.high[axis]) part.high[axis] = value;
      }
    }
  }
  const sorted = [...parts.values()].map((part) => ({ ...part, size: Math.max(...part.high.map((value, axis) => value - part.low[axis])) })).sort((a, b) => b.size - a.size);
  const order = new Uint32Array(faces.length);
  const sizes = [];
  let at = 0;
  for (const part of sorted) {
    for (const face of part.faces) {
      order.set(faces.subarray ? faces.subarray(face, face + 3) : faces.slice(face, face + 3), at);
      at += 3;
    }
    sizes.push([part.size, at]);
  }
  return { order, sizes };
}

const SMOOTH = Math.cos((28 * Math.PI) / 180);
/**
 * Where each face looks, evened out with the faces around it that look nearly the same way (bigger ones count more).
 * Simplified meshes have panels in slivers a few degrees apart: each its own tone and crease, they read as noise.
 */
export function facings(points, faces, rounds = 3) {
  const count = faces.length / 3;
  let now = new Float32Array(count * 3);
  const area = new Float32Array(count);
  for (let face = 0; face < count; face++) {
    const [a, b, c] = [faces[face * 3] * 3, faces[face * 3 + 1] * 3, faces[face * 3 + 2] * 3];
    const [ux, uy, uz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]];
    const [vx, vy, vz] = [points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.sqrt(x * x + y * y + z * z) || 1;
    now.set([x / length, y / length, z / length], face * 3);
    area[face] = length;
  }
  // The faces at each corner, one list after the other.
  const starts = new Uint32Array(points.length / 3 + 1);
  for (const corner of faces) starts[corner + 1]++;
  for (let corner = 1; corner < starts.length; corner++) starts[corner] += starts[corner - 1];
  const next = starts.slice();
  const around = new Uint32Array(faces.length);
  faces.forEach((corner, index) => (around[next[corner]++] = Math.floor(index / 3)));
  const own = now;
  for (let round = 0; round < rounds; round++) {
    const out = new Float32Array(now.length);
    for (let face = 0; face < count; face++) {
      const [ox, oy, oz] = [own[face * 3], own[face * 3 + 1], own[face * 3 + 2]];
      let [x, y, z] = [0, 0, 0];
      for (let corner = 0; corner < 3; corner++) {
        const spot = faces[face * 3 + corner];
        for (let at = starts[spot]; at < starts[spot + 1]; at++) {
          const other = around[at] * 3;
          const same = ox * now[other] + oy * now[other + 1] + oz * now[other + 2];
          if (Math.abs(same) < SMOOTH) continue;
          const weight = Math.sign(same) * area[around[at]]; // wound the other way round: turned
          x += now[other] * weight;
          y += now[other + 1] * weight;
          z += now[other + 2] * weight;
        }
      }
      const length = Math.sqrt(x * x + y * y + z * z);
      out.set(length ? [x / length, y / length, z / length] : [ox, oy, oz], face * 3);
    }
    now = out;
  }
  return now;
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

/**
 * Where a camera turned by `tilt` looks to have all of `seen` in the middle: `[part, band]`, a band (`low` to `high`,
 * drawn `lift` higher) cutting what's counted, or null. By what is really there, not the boxes around it, which are
 * mostly air. `room` is half of what it takes up on screen, in metres across and down.
 */
export function framing(tilt, seen, shapes) {
  const flat = { ...tilt, target: [0, 0, 0], scale: 1 };
  // Every few corners are plenty.
  const every = Math.max(1, Math.ceil(seen.reduce((sum, [part]) => sum + shapes[part.shape].mesh.points.length / 3, 0) / 150_000)) * 3;
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const [{ x, y, z, turn, shape }, band] of seen) {
    const { points } = shapes[shape].mesh;
    for (let at = 0; at < points.length; at += every) {
      const [a, b, c] = [points[at], points[at + 1], points[at + 2]];
      const up = z + a * turn[0][2] + b * turn[1][2] + c * turn[2][2];
      if (band && (up <= band.low || up >= band.high)) continue;
      const spot = project(flat, [x + a * turn[0][0] + b * turn[1][0] + c * turn[2][0], y + a * turn[0][1] + b * turn[1][1] + c * turn[2][1], up + (band?.lift ?? 0)]);
      [spot.x, spot.y, spot.depth].forEach((value, axis) => {
        if (value < low[axis]) low[axis] = value;
        if (value > high[axis]) high[axis] = value;
      });
    }
  }
  if (low[0] > high[0]) return { ...tilt, target: [0, 0, 0], room: [3, 3] };
  const [x, y, depth] = low.map((value, axis) => (value + high[axis]) / 2);
  return { ...tilt, target: unproject(flat, { x, y, depth }), room: [(high[0] - low[0]) / 2 + 2, (high[1] - low[1]) / 2 + 2] };
}

/** The middle of all these boxes, and half the width of the cube that holds them, some margin included. */
export function extent(boxes) {
  const low = [0, 1, 2].map((axis) => boxes.reduce((least, box) => Math.min(least, box.low[axis]), Infinity));
  const high = [0, 1, 2].map((axis) => boxes.reduce((most, box) => Math.max(most, box.high[axis]), -Infinity));
  return { middle: low.map((value, axis) => (value + high[axis]) / 2), half: Math.max(30, Math.max(...low.map((value, axis) => high[axis] - value)) * 0.53) };
}

/** A round length for a scale bar about `metres` long. */
export function nice(metres) {
  const power = 10 ** Math.floor(Math.log10(metres));
  return [5, 2, 1].map((factor) => factor * power).find((value) => value <= metres) ?? power;
}
