// `node ui/src/lib/site.check.js`: ground, contours, meshes and boxes of the survey view.
import assert from 'node:assert/strict';
import { boxOf, bySize, contours, crowd, drawable, facings, familiesOf, framing, furnish, ground, inside, nice, extent, partsOf, spacing, terrain, tiles, unpack } from './site.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} != ${b}`);

// A slope rising 0.1 m per metre east with a hill on it, and one part up on a roof that must not bend it.
const rows = [];
const hill = (x, y) => x * 0.1 + Math.max(0, 6 - Math.hypot(x - 20, y + 20) * 0.2);
for (let x = -100; x <= 100; x += 10) for (let y = -100; y <= 100; y += 10) rows.push([-1, x, y, hill(x, y), 0, hill(x, y)]);
const parts = partsOf([...rows, [-1, 5, 5, 60, 0, 60], [0, 5, 5, 90, 0, 0]]);
const land = ground(parts, 120);
const corners = new Set(land.flat());
assert.ok(corners.size > 10 && corners.size < 170, `${corners.size} corners`);
assert.ok(Math.max(...land.flat().map((point) => point[2])) < 14);
// The triangles tile the square.
const area = land.reduce((sum, [a, b, c]) => sum + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2, 0);
near(area, 240 * 240, 1);
// A plain takes next to nothing: corners only where the height changes.
assert.ok(ground(partsOf(rows.map(([, x, y]) => [-1, x, y, 3, 0, 3])), 120).length < 12);
assert.equal(ground(parts.slice(0, 5), 120), null);

const every = spacing(land);
const lines = contours(land, every);
assert.ok(lines.length > 20);
for (const [a, b] of lines) {
  near(a[2] % every, 0);
  near(a[2], b[2]);
}

// A box 4 east, 2 wide, 3 tall, turned 90° left: its x axis points north. Then tipped on its side.
const shape = { low: [0, 0, 0], size: [4, 2, 3] };
const box = (turn) => boxOf(partsOf([[0, 10, 20, 5, turn]])[0], shape);
box(90).low.forEach((value, axis) => near(value, [8, 20, 5][axis]));
box(90).high.forEach((value, axis) => near(value, [10, 24, 8][axis]));
box([Math.SQRT1_2, Math.SQRT1_2, 0, 0]).high.forEach((value, axis) => near(value, [14, 20, 7][axis]));

// A mesh packed by server/data/sites.py: a box 10 × 4 × 6 m, with a deck 4 × 4 × 1 m beside it.
const packed = {"low": [-0.0, -0.0, -0.0], "size": [24.0, 4.0, 9.0], "step": 0.02, "count": [16, 24], "data": "rYq5EYAwEANX5y+hFEdELohiHRFRCjHG5skJ0NzsakYH7NPeAbVUuFVqeUyGDfIywwqd6FBHL40rbVx7PIbjnt/dGd4IIjqSKQaSgo/ychZkch9/fskJ"};
const mesh = await unpack(packed);
assert.deepEqual([mesh.points.length / 3, mesh.faces.length / 3], packed.count);
const span = (axis) => mesh.points.filter((_, index) => index % 3 === axis);
[24, 4, 9].forEach((size, axis) => near(Math.max(...span(axis)), size, 0.1));
{
  // A crumb and a slab: the slab comes first, and its two halves, a hair out of line, face the same way.
  const points = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 5, 9, 0, 5, 9, 9, 5.1, 0, 9, 5];
  const { order, sizes } = bySize(points, [0, 1, 2, 3, 4, 5, 3, 5, 6]);
  assert.deepEqual([...order], [3, 4, 5, 3, 5, 6, 0, 1, 2]);
  assert.deepEqual(sizes, [[9, 6], [1, 9]]);
  const sides = facings(points, order);
  const between = (a, b) => sides[a * 3] * sides[b * 3] + sides[a * 3 + 1] * sides[b * 3 + 1] + sides[a * 3 + 2] * sides[b * 3 + 2];
  assert.ok(between(0, 1) > 0.9999);
  // From above, a slab 9 m wide standing 100 m east is what the camera looks at.
  const part = { x: 100, y: 0, z: 0, shape: 0, turn: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
  const { target, room } = framing({ yaw: 0, pitch: Math.PI / 2 }, [[part, { low: 4, high: 6, lift: 0 }]], [{ mesh: { points } }]);
  assert.deepEqual([...target, ...room].map((value) => Math.round(value * 100) / 100), [104.5, 4.5, 5.05, 6.5, 6.5]);
}
const drawn = drawable(mesh);
assert.equal(drawn.solid.length, packed.count[1] * 18);
assert.ok([0, 1, 2].every((face) => Math.abs(Math.hypot(...drawn.solid.slice(face * 18 + 3, face * 18 + 6)) - 1) < 1e-6));

const site = furnish({ shapes: [{ name: 'own' }, 'f/abc', 'f/gone', 'g/x'], parts: [[0, 1], [1, 2], [2, 3], [-1, 4]] }, { f: { abc: { name: 'shared' } } });
assert.deepEqual(site.shapes.map((found) => found?.name), ['own', 'shared', undefined, undefined]);
assert.deepEqual(site.parts.map((row) => row[0]), [0, 1, -1, -1]);
assert.deepEqual(familiesOf({ shapes: [{}, 'f/a', 'f/b', 'g/c'] }), ['f', 'g']);

assert.deepEqual(extent([{ low: [0, 0, 0], high: [10, 10, 5] }, { low: [900, 0, 0], high: [1000, 10, 5] }]), { middle: [500, 5, 2.5], half: 530 });
assert.equal(nice(130), 100);
assert.equal(nice(70), 50);
assert.equal(nice(25), 20);
// A place's own ground: a slope rising 1 m a step to the east, one step 0.5 m.
{
  const values = [0, 2, 4, 0, 2, 4, 0, 2, 4];
  const moves = values.map((value, index) => (value - (values[index - 1] ?? 0)) & 0xffff);
  const bytes = Uint8Array.from([...moves.map((move) => move & 0xff), ...moves.map((move) => move >> 8)]);
  const packed = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const rows = await terrain({ middle: [100, 0], half: 10, cells: 2, low: -1, step: 0.5, data: btoa(String.fromCharCode(...packed)) });
  assert.deepEqual(rows[0], [[90, -10, -1], [100, -10, 0], [110, -10, 1]]);
  assert.deepEqual(rows[2][2], [110, 10, 1]);
  assert.equal(tiles(rows).length, 8);
  assert.ok(contours(tiles(rows), 0.4).every((line) => line.every(([x, , z]) => Math.abs((x - 100) / 10 - z) < 1e-9)));
}
{
  // A wing turned a quarter left at (100, 0, -10): what's east in it is north in the building.
  const [part] = inside([{ at: [100, 0, -10, 90], parts: [[0, 5, 0, 1, 0]] }]);
  assert.deepEqual([part.x, part.y, part.z, part.wing].map((value) => Math.round(value * 1e6) / 1e6), [100, 5, -9, 0]);
  assert.deepEqual(part.turn[0].map((value) => Math.round(value)), [0, 1, 0]);
}
{
  // A turbine 600 m out doesn't shrink the outpost; a hangar beside it stays.
  const at = (x, width) => ({ middle: [x, 0, 0], width });
  const outpost = [...Array.from({ length: 20 }, (_, index) => at(index * 3, 5)), at(150, 200)];
  assert.deepEqual(crowd([...outpost, at(600, 10)]), outpost);
}
console.log('ok');
