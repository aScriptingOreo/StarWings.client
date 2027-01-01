// `node ui/src/lib/planet.check.js`: planets' files unpacked, and places set on them.
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { grid, heightAt, lined, relief, settle, struck, tile } from './planet.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} != ${b}`);
/** `pack` in server/data/surfaces.py. */
function pack(values, across, channels = 1, wide = true) {
  const moves = [];
  const at = (row, column, channel) => (row < 0 || column < 0 ? 0 : values[(row * across + column) * channels + channel]);
  for (let channel = 0; channel < channels; channel++) {
    for (let row = 0; row < values.length / across / channels; row++) {
      for (let column = 0; column < across; column++) moves.push((at(row, column, channel) - at(row, column - 1, channel) - at(row - 1, column, channel) + at(row - 1, column - 1, channel)) & 0xffff);
    }
  }
  return deflateRawSync(Uint8Array.from([...moves.map((move) => move & 255), ...(wide ? moves.map((move) => move >> 8) : [])])).toString('base64');
}
const wide = [5, 60000, 3, 12, 700, 65535];
assert.deepEqual([...(await grid(pack(wide, 3), [3, 2]))], wide);
const pairs = [1, 250, 2, 3, 255, 0, 9, 8];
assert.deepEqual([...(await grid(pack(pairs, 2, 2, false), [2, 2], 2))], pairs);
assert.deepEqual([...(await relief({ size: [3, 1], low: -10, step: 2, data: pack([0, 5, 300], 3) })).metres], [-10, 0, 590]);
const made = await tile({ size: 2, air: 2, most: 4, heights: pack([0, 1000, 2000, 1000], 2), climate: pack([10, 20, 30, 40, 50, 60, 70, 80], 2, 2, false) });
assert.deepEqual([made.heights[0][1], made.heights[1][0]], [250, 250]);
assert.deepEqual([...made.climate[1]], [40, 50]);

// A hut 3 km east of a place on the equator, 100 m up: over the curve it's 100 m above the globe there too.
const hut = { low: [-1, -1, 0], size: [2, 2, 3] };
const place = { id: 'here', pos: [250000, 0, 0] };
const flat = [-1, 0, 1].map((y) => [-1, 0, 1].map((x) => [x * 4000, y * 4000, 20]));
const site = settle(place.id, place.pos, { parts: [[0, 3000, 0, 100, 0, 0], [-1, 0, 0, 0, 0, 0]], shapes: [hut], terrain: flat });
assert.equal(site.parts.length, 1);
near(Math.hypot(...site.parts[0].at.map((value, axis) => value + place.pos[axis])), 250100, 1e-6);
near(site.parts[0].at[1], 3000);
assert.equal(site.patch[2], 4000);
for (let corner = 0; corner < 6 * 6; corner += 6) near(Math.hypot(site.land[corner], site.land[corner + 1], 250000 + site.land[corner + 2]), 250020, 0.05);
assert.ok(site.land[5] > 0.99);
// In space nothing bends; of several places sharing a close-up, each is its own middle.
const paf = settle(place.id, null, { parts: [[0, 10, 20, 30, 0]], shapes: [hut], space: true, marks: [['here', 1, 2, 3], ['roof', 0, 0, 900]] });
assert.deepEqual(paf.parts[0].at, [9, 18, 27]);
// Close over a planet it stands up straight: its own up is away from the middle, and it still doesn't bend.
const hung = settle(place.id, place.pos, { parts: [[0, 3000, 0, 30, 0]], shapes: [hut], space: true });
hung.parts[0].at.forEach((value, axis) => near(value, [30, 3000, 0][axis], 1e-6));
assert.equal(paf.land, undefined);
assert.equal(lined(0.5), 5);
assert.equal(lined(1e5), 0);

// The body of `check` in server/data/terrain.py: the same heights come out.
const bump = new Float32Array(256).fill(0.5);
bump[3 * 16 + 5] = 0.75;
const whole = {
  ground: {
    heights: { size: [4, 4], metres: new Float32Array(16).fill(25) }, kinds: { size: [8, 8], data: new Uint8Array(64) },
    shift: { size: [8, 8], data: new Uint8Array(128).map((_, index) => (index % 2 ? 3 : 5) * 16) }, tiling: 2, stretch: 2.22, local: 2000,
  },
  tiles: [{ size: 16, heights: [bump] }],
};
near(heightAt(whole, [1, 0, 0]), 525, 1e-3);
near(heightAt({ ...whole, turn: 90 }, [0, 1, 0]), 525, 1e-3);
assert.equal(heightAt({ ...whole, ground: { ...whole.ground, sea: 600 } }, [1, 0, 0]), 600); // under water
near(heightAt(whole, [0.9, Math.sqrt(1 - 0.81), 0]), 25, 200);
near(struck(whole, 1e5, [1e5, 0, 0], [1, 0, 0]), 525, 1);
near(struck({ relief: { size: [1, 1], metres: [70] } }, 1e6, [1e6 + 300, 0, 0], [Math.SQRT1_2, Math.SQRT1_2, 0]), 70, 0.5);
assert.equal(struck(whole, 1e5, [2e5, 0, 0], [0, 1, 0]), null);
console.log('ok');
