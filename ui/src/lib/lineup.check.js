// node ui/src/lib/lineup.check.js
import assert from 'node:assert/strict';
import { PITCH, asideOf, lineup, moves } from './lineup.js';

const ship = (id, ...size) => ({ id, size });
const [small, mid, big] = [ship('gladius', 17, 21, 6), ship('cutlass', 26, 38, 10), ship('reclaimer', 62, 155, 40)];
const ids = (lane) => lane.ships.map(({ vehicle }) => vehicle.id);
const near = (a, b) => Math.abs(a - b) < 1e-9;
const box = ({ pad, wide, deep }) => [pad.x - wide / 2, pad.y - deep / 2, pad.x + wide / 2, pad.y + deep / 2];
const apart = (a, b) => a[2] <= b[0] + 1e-9 || b[2] <= a[0] + 1e-9 || a[3] <= b[1] + 1e-9 || b[3] <= a[1] + 1e-9;
/** Nothing stands on anything else, and everything is inside its lane. */
function tidy({ lanes }) {
  const floors = lanes.map((lane) => [lane.left, lane.front, lane.left + lane.wide, lane.front + lane.deep]);
  floors.forEach((a, at) => floors.slice(at + 1).forEach((b) => assert.ok(apart(a, b), 'lanes apart')));
  lanes.forEach((lane, at) => {
    const things = lane.ships.map(box);
    things.forEach((a, index) => {
      things.slice(index + 1).forEach((b) => assert.ok(apart(a, b), `${lane.name}: pads apart`));
      assert.ok(a[0] >= floors[at][0] && a[1] >= floors[at][1] + lane.strip && a[2] <= floors[at][2] + 1e-9 && a[3] <= floors[at][3] + 1e-9, `${lane.name}: inside its lane`);
    });
  });
}
// Seen at the starting tilt, what stands behind begins above everything in front of it.
const over = (y, z) => y * Math.sin(PITCH) + z * Math.cos(PITCH);

const hall = lineup([
  { id: '1', name: 'A', ships: [big, small, mid, small] },
  { id: '2', name: 'B', ships: [] },
  { id: '3', name: 'C', ships: [mid] },
]);
tidy(hall);
assert.deepEqual(hall.lanes.map((lane) => lane.id), ['1', '3'], 'nobody without ships');
assert.deepEqual(ids(hall.lanes[0]), ['gladius', 'gladius', 'cutlass', 'reclaimer'], 'small to big');
assert.ok(hall.lanes[0].ships.every((one) => !one.broad), 'no flagship unless told');
assert.ok(over(hall.lanes[1].front, 0) >= over(hall.lanes[0].front + hall.lanes[0].deep, hall.lanes[0].high) - 1e-9);

// A flagship: behind the rest, broadside, one of its kind only; a small one before them, or they'd hide it.
const flagged = (flag) => lineup([{ id: '1', name: 'A', flag, ships: [big, small, mid, small] }]);
tidy(flagged('gladius'));
tidy(flagged('reclaimer'));
assert.deepEqual([ids(flagged('gladius').lanes[0]), flagged('gladius').lanes[0].ships.map((one) => one.broad)], [['gladius', 'gladius', 'cutlass', 'reclaimer'], [true, false, false, false]]);
const [own] = flagged('reclaimer').lanes;
assert.deepEqual([ids(own), own.ships.map((one) => one.broad)], [['gladius', 'gladius', 'cutlass', 'reclaimer'], [false, false, false, true]]);
assert.ok(own.ships[3].wide === 155 && own.ships.slice(0, 3).every((one) => over(box(own.ships[3])[1], 0) >= over(box(one)[3], one.high) - 1e-9), 'nothing hides it');
assert.equal(lineup([{ id: '1', name: 'A', flag: 'gone', ships: [small] }]).lanes[0].ships[0].broad, false);

// One fleet of many: rows, small front left, big back right, the same gap in every row, owners told apart.
const owner = (id) => ({ id, name: `Pilot ${id}` });
const many = Array.from({ length: 40 }, (_, at) => ({ vehicle: ship(`s${at}`, 8 + at, 12 + at * 2, 4 + at / 4), owner: owner(at % 3) }));
const org = lineup([{ id: null, name: 'Org', flag: 's39', ships: [...many, { vehicle: small, owner: owner(1) }, { vehicle: small, owner: owner(2) }] }]);
tidy(org);
const rows = Map.groupBy(org.lanes[0].ships.filter((one) => !one.broad), (one) => Math.round(box(one)[1] * 1e6));
assert.ok(rows.size > 2 && org.wide < org.deep * 3 && org.deep < org.wide * 3, `${rows.size} rows, ${org.wide} by ${org.deep}`);
const lengths = [...rows.values()].flat().map(({ vehicle }) => Math.max(...vehicle.size));
assert.deepEqual(lengths, lengths.toSorted((a, b) => a - b));
for (const row of rows.values()) row.slice(1).forEach((one, at) => assert.ok(near(box(one)[0] - box(row[at])[2], 8), 'the same gap'));
assert.ok(org.lanes[0].ships.every((one) => one.owner.shown), 'signs say whose');

// Small hangars side by side in front, big ones behind.
const beside = lineup([...Array.from({ length: 6 }, (_, at) => ({ id: `${at}`, name: `P${at}`, ships: [small] })), { id: 'x', name: 'X', ships: Array(12).fill(mid) }], true);
tidy(beside);
assert.ok(beside.lanes.filter((lane) => !lane.front).length > 1 && beside.lanes.at(-1).front > 0);
assert.deepEqual(lineup([]).lanes, []);

// Somebody's hangar changes: who gained and lost what, and where everybody else stood before.
{
  const before = lineup([{ id: '1', name: 'A', ships: [small, big] }, { id: '2', name: 'B', ships: [big] }]);
  const after = lineup([{ id: '1', name: 'A', ships: [small, small, big] }, { id: '3', name: 'C', ships: [small] }]);
  const { was, gone, news } = moves(before, after);
  assert.deepEqual(news, [{ name: 'A', vehicles: [small], came: true }, { name: 'C', vehicles: [small], came: true }, { name: 'B', vehicles: [big], came: false }]);
  assert.deepEqual([was.size, gone.length, gone[0].one.owner.id], [2, 1, '2']);
  assert.deepEqual([moves(null, after).gone, moves(after, after).news], [[], []]);
  // Sorted another way, everybody's ships are still the same ones.
  const pooled = lineup([{ id: null, name: 'Org', flag: 'reclaimer', ships: [{ vehicle: small, owner: { id: '1', name: 'A' } }, { vehicle: big, owner: { id: '1', name: 'A' } }, { vehicle: big, owner: { id: '2', name: 'B' } }] }]);
  assert.deepEqual([moves(before, pooled).news, moves(before, pooled).was.size], [[], 3]);
}
// Someone landing in a ship ends up beside it, on the near side; who stands clear stays.
{
  const ship = { vehicle: { size: [10, 40, 5] }, broad: true, x: 100, y: 50 }; // 40 m along x, 10 m along y
  assert.deepEqual(asideOf([ship], 103, 48).map(Math.round), [103, 43]);
  assert.deepEqual(asideOf([ship], 119, 50).map(Math.round), [122, 50]);
  assert.deepEqual(asideOf([ship], 103, 40), [103, 40]);
  assert.deepEqual(asideOf([{ ...ship, y: 200 }, ship], 103, 52).map(Math.round), [103, 57]);
}
console.log('lineup ok');
