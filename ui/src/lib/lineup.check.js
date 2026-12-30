// node ui/src/lib/lineup.check.js
import assert from 'node:assert/strict';
import { PITCH, lineup } from './lineup.js';

const ship = (id, ...size) => ({ id, size });
const [small, mid, big] = [ship('gladius', 17, 21, 6), ship('cutlass', 26, 38, 10), ship('reclaimer', 62, 155, 40)];
const { lanes, wide } = lineup([
  { id: '1', name: 'A', ships: [big, small, mid, small] },
  { id: '2', name: 'B', ships: [] },
  { id: '3', name: 'C', ships: [mid] },
]);
assert.deepEqual(lanes.map((lane) => lane.id), ['1', '3'], 'nobody without ships');
assert.deepEqual(lanes[0].ships.map(({ vehicle }) => vehicle.id), ['gladius', 'gladius', 'cutlass', 'reclaimer'], 'small to big');
const near = (a, b) => Math.abs(a - b) < 1e-9;
const row = lanes[0].ships;
const gaps = row.slice(1).map((one, at) => one.x - one.wide / 2 - (row[at].x + row[at].wide / 2));
assert.ok(gaps.every((gap) => near(gap, gaps[0]) && gap > 0), 'the same gap everywhere');
assert.ok(row.every((one) => near(one.y - one.deep / 2, row[0].y - row[0].deep / 2)), 'fronts in line');
assert.ok(row.at(-1).x + row.at(-1).wide / 2 <= wide);
assert.ok(row.every((one) => one.plate.wide < one.wide + gaps[0] && one.plate.y < one.y - one.deep / 2), 'a plate before each ship, none touching');
// Seen at the starting tilt, the lane behind begins above everything in the one before it.
const over = (y, z) => y * Math.sin(PITCH) + z * Math.cos(PITCH);
assert.ok(over(lanes[1].front, 0) >= over(lanes[0].front + lanes[0].deep, lanes[0].high) - 1e-9);
assert.deepEqual(lineup([]).lanes, []);
console.log('lineup ok');
