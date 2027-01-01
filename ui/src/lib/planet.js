// Planets on the MAP (pages/MapScene.svelte): their files (server/data/surfaces.py) unpacked, and how a place's
// close-up sits on them. Checked by `node ui/src/lib/planet.check.js`.
import { level } from './map.js';
import { boxOf, inflate, partsOf, tiles } from './site.js';

/** `pack` in surfaces.py undone: `channels` values a cell, rows from the top; 16 bits each if there are that many. */
export async function grid(data, [across, down], channels = 1) {
  const bytes = await inflate(data);
  const count = across * down * channels;
  const wide = bytes.length >= count * 2;
  const out = wide ? new Uint16Array(count) : new Uint8Array(count);
  let at = 0;
  for (let channel = 0; channel < channels; channel++) {
    for (let row = 0; row < down; row++) {
      let left = 0;
      for (let column = 0; column < across; column++, at++) {
        left += wide ? bytes[at] + 256 * bytes[count + at] : bytes[at];
        const here = (row * across + column) * channels + channel;
        out[here] = left + (row ? out[here - across * channels] : 0); // wraps like it was packed
      }
    }
  }
  return out;
}

/** Heights as metres: `size` and `metres`, north to south from longitude 0, and the level of its `sea` if it has one. */
export async function relief({ size, low, step, data, sea }) {
  return { size, sea, metres: Float32Array.from(await grid(data, size), (value) => value * step + low) };
}

/** A body's `ground-*` file, ready for `skin.detail` in lib/scene.js; its tiles come apart (`tile`). */
export async function ground(file) {
  const { climate, kinds, shift } = file;
  const [heights, hues, table, which, shifts] = await Promise.all([
    relief(file.heights),
    grid(climate.data, climate.size, 2),
    grid(file.table, [128, 128], 3),
    grid(kinds.data, kinds.size),
    grid(shift.data, shift.size),
  ]);
  // One number a cell, moving a tile both ways: a half each, or all of it.
  const moved = new Uint8Array(shifts.length * 2);
  shifts.forEach((value, index) => moved.set(shift.two ? [(value % 16) * 16, value >> 4 << 4] : [value, value], index * 2));
  return { ...file, heights, climate: { ...climate, data: hues }, table, kinds: { ...kinds, data: which }, shift: { ...shift, data: moved }, stretch: file.tiling * (shift.two ? 1.11 : 1) };
}

/** Halved over and over, down to one: what a tile looks like from further away. */
function levels(first, side, channels) {
  const out = [first];
  for (let half = side / 2; half >= 1; half /= 2) {
    const from = out.at(-1);
    const next = new first.constructor(half * half * channels);
    for (let row = 0; row < half; row++) {
      for (let column = 0; column < half; column++) {
        for (let channel = 0; channel < channels; channel++) {
          const at = (y, x) => from[((row * 2 + y) * half * 2 + column * 2 + x) * channels + channel];
          next[(row * half + column) * channels + channel] = (at(0, 0) + at(0, 1) + at(1, 0) + at(1, 1)) / 4;
        }
      }
    }
    out.push(next);
  }
  return out;
}
/** A `tile-*` file: `heights` (0 to 1, `size` a side) and `climate` (humidity, temperature, `air` a side), each at every size. */
export async function tile({ size, air, most, heights, climate }) {
  const [high, hues] = await Promise.all([grid(heights, [size, size]), grid(climate, [air, air], 2)]);
  return { size, air, heights: levels(Float32Array.from(high, (value) => value / most), size, 1), climate: levels(hues, air, 2) };
}

/** The shaders' `ASinEst`: metres off, and the tiles lie by it. */
function bow(value) {
  const size = Math.min(1, Math.abs(value));
  return Math.sign(value) * (1.570796327 - (((-0.0188236 * size + 0.0747737) * size - 0.2125329) * size + 1.570796327) * Math.sqrt(1 - size));
}
/** A repeating map's value at `u`, `v` (turns); a cell's value sits on its corner. */
function blended(values, [across, down], u, v, wraps = true) {
  const [x, y] = [u * across, v * down];
  const [left, top] = [Math.floor(x), Math.floor(y)];
  const at = (row, column) => values[(wraps ? ((row % down) + down) % down : Math.min(down - 1, row)) * across + (((column % across) + across) % across)];
  const [right, low] = [x - left, y - top];
  return (at(top, left) * (1 - right) + at(top, left + 1) * right) * (1 - low) + (at(top + 1, left) * (1 - right) + at(top + 1, left + 1) * right) * low;
}
/**
 * Metres above its radius of a body's ground, or of the sea over it, toward `n`: the math of `Ground.height` in server/data/terrain.py, and of
 * lib/scene.js on the graphics card. `whole`: a body's `ground` and `tiles`, or its coarse `relief` alone, and the
 * degrees it's turned in its system.
 */
export function heightAt({ relief, ground, tiles, turn = 0 }, [ahead, aside, z]) {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const [x, y] = [ahead * cos + aside * sin, aside * cos - ahead * sin];
  const [u, v] = [(Math.atan2(y, x) / (2 * Math.PI) + 1) % 1, 0.5 - bow(z) / Math.PI];
  if (!ground) return relief ? Math.max(blended(relief.metres, relief.size, u, v, false), relief.sea ?? -Infinity) : 0;
  let high = blended(ground.heights.metres, ground.heights.size, u, v, false);
  const polar = Math.min(1, Math.max(0, z * z * 10 - 1.5));
  const flat = [x, y].map((value) => ((value / (1 + Math.abs(z))) * 0.5 + 0.5) * ground.stretch);
  const ways = [[1 - polar, u * 2 * ground.tiling, v * ground.tiling], [polar, ...flat]].filter(([share]) => share > 0);
  const { kinds, shift } = ground;
  const [across, down] = kinds.size;
  const [left, top] = [Math.floor(u * across), Math.floor(v * down)];
  const ease = (part) => part ** 3 * (part * (part * 6 - 15) + 10);
  const [east, south] = [ease(u * across - left), ease(v * down - top)];
  for (let corner = 0; corner < 4; corner++) {
    const weight = (corner & 1 ? east : 1 - east) * (corner >> 1 ? south : 1 - south);
    const [row, column] = [Math.min(down - 1, top + (corner >> 1)), Math.min(across - 1, left + (corner & 1))];
    const { size, heights } = tiles[kinds.data[row * across + column]];
    const cell = (Math.floor((row * shift.size[1]) / down) * shift.size[0] + Math.floor((column * shift.size[0]) / across)) * 2;
    for (const [share, a, b] of ways) high += ground.local * weight * share * (blended(heights[0], [size, size], a + shift.data[cell] / 256, b + shift.data[cell + 1] / 256) - 0.5);
  }
  return Math.max(high, ground.sea ?? -Infinity);
}
const HIGHEST = 9000; // m: no ground reaches further from its body's radius
/**
 * How high the ground is that stands in the middle of the view, m: `eye` is the point looked at from the body's middle, `toward`
 * the way to the viewer. Null when the view goes past the body.
 */
export function struck(whole, radius, eye, toward) {
  const along = eye.reduce((sum, value, axis) => sum + value * toward[axis], 0);
  const beside = Math.max(0, eye.reduce((sum, value) => sum + value * value, 0) - along * along);
  const reach = (metres) => Math.sqrt(Math.max(0, metres * metres - beside));
  if (beside > radius * radius) return null;
  /** The ground's height over the line of sight, `near` m toward the viewer. */
  const over = (near) => {
    const spot = eye.map((value, axis) => value + (near - along) * toward[axis]);
    const far = Math.hypot(...spot);
    return [heightAt(whole, spot.map((value) => value / far)), far - radius];
  };
  let [from, to] = [reach(radius + HIGHEST), reach(radius - HIGHEST)];
  const step = (from - to) / 150;
  for (let near = from; near >= to; near -= step) {
    const [ground, line] = over(near);
    if (line > ground) continue;
    let [out, under] = [near + step, near];
    for (let count = 0; count < 12; count++) {
      const middle = (out + under) / 2;
      const [high, here] = over(middle);
      if (here > high) out = middle;
      else under = middle;
    }
    return over(under)[0];
  }
  return over(to)[0];
}

const still = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/**
 * A place's close-up as `place` in lib/scene.js wants it. On a body, x and y lie flat at the place while heights count
 * from the body's middle: `curved` puts them where they really are. `id` is the place's, `offset` where it is from that middle (null afloat). `parts`: `at` from the place, in the system's axes.
 */
export function settle(id, offset, { parts: rows, shapes, terrain, marks, space }) {
  const flat = space || !offset;
  const { east, north, up } = offset ? level(offset) : {};
  const axes = offset ? [east, north, up] : still;
  const far = flat ? 0 : Math.hypot(...offset);
  const [mx, my, mz] = marks?.find(([one]) => one === id)?.slice(1) ?? [0, 0, 0]; // several places can share a close-up
  const curved = ([x, y, z]) => (flat ? [x, y, z] : [x, y, Math.sqrt(Math.max(0, (far + z) ** 2 - x * x - y * y)) - far]);
  const turned = ([x, y, z]) => still.map((_, axis) => x * axes[0][axis] + y * axes[1][axis] + z * axes[2][axis]);
  const parts = partsOf(rows).filter(({ shape }) => shape >= 0).map((part) => {
    const own = { ...part, x: part.x - mx, y: part.y - my, z: part.z - (space ? mz : 0) };
    [own.x, own.y, own.z] = curved([own.x, own.y, own.z]);
    const { low, high } = boxOf(own, shapes[part.shape]);
    return {
      shape: part.shape,
      at: turned([own.x, own.y, own.z]),
      axes: part.turn.flatMap(turned),
      width: Math.max(...low.map((value, axis) => high[axis] - value)) + 0.1,
      top: turned([(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, high[2]]),
    };
  });
  const land = terrain && !flat ? soil(terrain, curved, [mx, my]) : null;
  const wide = Math.max(land ? land.half : 0, ...parts.map(({ at, width }) => Math.hypot(...at) + width));
  return { parts, axes, wide, land: land?.corners, patch: land && [land.middle[0], land.middle[1], land.half], away: far };
}

/** A place's own ground as corners: x, y, z, then the way up there, evened out over the corners around it. */
function soil(rows, curved, [mx, my]) {
  const spots = rows.map((row) => row.map(([x, y, z]) => curved([x - mx, y - my, z])));
  const ways = spots.map((row, r) => row.map((_, c) => {
    const [west, easts] = [row[Math.max(0, c - 1)], row[Math.min(row.length - 1, c + 1)]];
    const [south, norths] = [spots[Math.max(0, r - 1)][c], spots[Math.min(spots.length - 1, r + 1)][c]];
    const [dx, dy] = [(easts[2] - west[2]) / (easts[0] - west[0]), (norths[2] - south[2]) / (norths[1] - south[1])];
    const long = Math.hypot(dx, dy, 1);
    return [-dx / long, -dy / long, 1 / long];
  }));
  const way = new Map(spots.flatMap((row, r) => row.map((spot, c) => [spot, ways[r][c]])));
  const half = (spots[0].at(-1)[0] - spots[0][0][0]) / 2;
  const corners = [];
  for (const triangle of tiles(spots)) for (const spot of triangle) corners.push(...spot, ...way.get(spot));
  return { corners: new Float32Array(corners), half, middle: [(spots[0].at(-1)[0] + spots[0][0][0]) / 2, (spots.at(-1)[0][1] + spots[0][0][1]) / 2] };
}

/** Metres between contour lines when a pixel is `mpp` metres. */
export const lined = (mpp) => [5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((every) => every >= mpp * 6) ?? 0;
