// `node ui/src/lib/site.check.js`: ground, contours, meshes and boxes of the survey view.
import assert from 'node:assert/strict';
import { boxOf, contours, drawable, familiesOf, furnish, ground, nice, partsOf, reach, spacing, unpack } from './site.js';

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
const drawn = drawable(mesh);
assert.equal(drawn.solid.length, packed.count[1] * 18);
assert.equal(drawn.lines.length / 6, 24); // two boxes' 12 edges; the diagonals don't show

const site = furnish({ shapes: [{ name: 'own' }, 'f/abc', 'f/gone', 'g/x'], parts: [[0, 1], [1, 2], [2, 3], [-1, 4]] }, { f: { abc: { name: 'shared' } } });
assert.deepEqual(site.shapes.map((found) => found?.name), ['own', 'shared', undefined, undefined]);
assert.deepEqual(site.parts.map((row) => row[0]), [0, 1, -1, -1]);
assert.deepEqual(familiesOf({ shapes: [{}, 'f/a', 'f/b', 'g/c'] }), ['f', 'g']);

// One stray far away doesn't shrink the rest to a dot; one big thing among small ones counts.
const spots = rows.map(([, x]) => ({ away: Math.abs(x), weight: 1 }));
assert.ok(reach([...spots, { away: 5000, weight: 1 }]) < 200);
assert.ok(reach([...spots, { away: 900, weight: 600 }]) > 900);
assert.equal(nice(130), 100);
assert.equal(nice(70), 50);
assert.equal(nice(25), 20);
console.log('ok');
