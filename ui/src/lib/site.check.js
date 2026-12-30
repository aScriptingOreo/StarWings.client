// `node ui/src/lib/site.check.js`: a place's ground, meshes and boxes.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, EdgesGeometry } from 'three';
import { boxOf, bySize, creases, drawable, familiesOf, framing, furnish, inside, nice, extent, partsOf, terrain, tiles, unpack } from './site.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} != ${b}`);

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
  // A crumb and a slab: the slab comes first, and its two halves, a hair out of line, have no line between them.
  const points = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 5, 9, 0, 5, 9, 9, 5.1, 0, 9, 5];
  const { order, sizes } = bySize(points, [0, 1, 2, 3, 4, 5, 3, 5, 6]);
  assert.deepEqual([...order], [3, 4, 5, 3, 5, 6, 0, 1, 2]);
  assert.deepEqual(sizes, [[9, 6], [1, 9]]);
  assert.equal(creases(points, order).length / 2, 4 + 3);
  // From above, a slab 9 m wide standing 100 m east is what the camera looks at.
  const part = { x: 100, y: 0, z: 0, shape: 0, turn: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
  const { target, room } = framing({ yaw: 0, pitch: Math.PI / 2 }, [[part, { low: 4, high: 6, lift: 0 }]], [{ mesh: { points } }]);
  assert.deepEqual([...target, ...room].map((value) => Math.round(value * 100) / 100), [104.5, 4.5, 5.05, 6.5, 6.5]);
}
const drawn = drawable(mesh);
assert.equal(drawn.faces.length, packed.count[1] * 3);
assert.equal(drawable(mesh), drawn, 'made once');
/** The lines as three.js finds them, and ours, in an order that can be compared. */
function lines({ points, faces, edges }) {
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(points, 3)).setIndex(new BufferAttribute(faces, 1));
  const theirs = new EdgesGeometry(geometry, 30).attributes.position.array;
  const spot = (values, at) => [...values.slice(at, at + 3)].map((value) => Math.round(value * 1e4)).join();
  const sorted = (count, end) => Array.from({ length: count }, (_, index) => [end(index * 2), end(index * 2 + 1)].sort().join(' ')).sort();
  const own = edges();
  return [sorted(own.length / 2, (at) => spot(points, own[at] * 3)), sorted(theirs.length / 6, (at) => spot(theirs, at * 3))];
}
assert.deepEqual(...lines(drawn));
assert.equal(drawn.edges().length / 2, 24, 'two boxes of 12 edges');
// Packed models on the command line (`node …/site.check.js ship-aegs-gladius.json`) are held against three.js too.
for (const file of process.argv.slice(2)) {
  const [ours, theirs] = lines(drawable(await unpack(JSON.parse(readFileSync(file, 'utf8')).mesh)));
  const both = new Set(theirs);
  const off = ours.filter((line) => !both.has(line)).length + Math.abs(ours.length - theirs.length);
  assert.ok(off <= ours.length * 0.001, `${file}: ${off} of ${ours.length} lines differ`);
}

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
}
{
  // A wing turned a quarter left at (100, 0, -10): what's east in it is north in the building.
  const [part] = inside([{ at: [100, 0, -10, 90], parts: [[0, 5, 0, 1, 0]] }]);
  assert.deepEqual([part.x, part.y, part.z, part.wing].map((value) => Math.round(value * 1e6) / 1e6), [100, 5, -9, 0]);
  assert.deepEqual(part.turn[0].map((value) => Math.round(value)), [0, 1, 0]);
}
console.log('ok');
