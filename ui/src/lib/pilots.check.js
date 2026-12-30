// node ui/src/lib/pilots.check.js
import assert from 'node:assert/strict';
import { arrows, along, clock, heading, online, running, seat, vessels } from './pilots.js';

assert.deepEqual(running({ eta: 100, left: 1000 }, 25_000), { eta: 75, left: 750 });
assert.deepEqual(running({ eta: 5, left: 10 }, 60_000), { eta: 0, left: 0 });
assert.deepEqual(running({ eta: null, left: 10 }, 60_000), { eta: null, left: 10 });

assert.deepEqual(along([0, 0, 0], [100, 0, 0], 25), [75, 0, 0]);
assert.deepEqual(along([0, 0, 0], [100, 0, 0], 900), [0, 0, 0]); // further than the line is long: at its start
assert.deepEqual(along([0, 0, 0], [100, 0, 0], null), [100, 0, 0]);
assert.deepEqual(along([5, 5, 5], [5, 5, 5], 3), [5, 5, 5]);

const dot = (a, b) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
for (const way of [[0, 3, 0], [1, 2, 3], [0, 0, 5], [0, 0, -5]]) {
  const axes = heading(way);
  axes.forEach((axis, index) => axes.forEach((other, second) => assert.ok(Math.abs(dot(axis, other) - (index === second ? 1 : 0)) < 1e-9)));
  assert.ok(Math.abs(dot(axes[1], way) - Math.hypot(...way)) < 1e-9);
}
heading([0, 1, 0]).flat().forEach((value, index) => assert.equal(value + 0, [1, 0, 0, 0, 1, 0, 0, 0, 1][index]));

assert.equal(clock(102.9), '1:42');
const card = { w: 100, h: 40, gap: 20 };
assert.deepEqual(seat([{ id: 'a', x: 0, y: 0, ...card }], 800, 600).get('a'), [-50, -60]);
assert.deepEqual(seat([{ id: 'a', x: 0, y: -280, ...card }], 800, 600).get('a'), [-50, -260]); // no room above
assert.deepEqual(seat([{ id: 'a', x: 0, y: 0, ...card }], 800, 600, [[0, -50, 30, 30]]).get('a'), [-50, 20]); // a flag above
const two = seat([{ id: 'a', x: 0, y: 0, ...card }, { id: 'b', x: 10, y: 0, ...card }], 800, 600);
assert.ok(two.size < 2 || Math.abs(two.get('a')[1] - two.get('b')[1]) >= 40 || Math.abs(two.get('a')[0] - two.get('b')[0]) >= 100);
assert.equal(seat([{ id: 'a', x: 2000, y: 0, ...card }], 800, 600).size, 0);
// Arrowheads point to the far end, and only the part in view has them.
assert.match(arrows({ x: 0, y: 0 }, { x: 100, y: 0 }, 400, 300), /^M28\.0 4\.0L34\.0 0\.0L28\.0 -4\.0/);
assert.equal(arrows({ x: 0, y: 0 }, { x: 1e7, y: 0 }, 400, 300).split('M').length - 1, 5);
assert.equal(arrows({ x: 0, y: 500 }, { x: 100, y: 500 }, 400, 300), '');
assert.equal(arrows({ x: 5, y: 5 }, { x: 5, y: 5 }, 400, 300), '');
// Who is online, by wing: only linked ones, the org's order, a wing we don't know counts as none.
const crew = [['a', 'w2', true], ['b', 'w1', false], ['c', null, true], ['d', 'gone', true]].map(([id, wingId, online]) => ({ id, wingId, online }));
assert.deepEqual(online(crew, [{ id: 'w1', name: 'One' }, { id: 'w2', name: 'Two' }]).map(({ name, people }) => [name, people.map(({ id }) => id).join()]), [['Two', 'a'], ['Unassigned', 'c,d']]);
// One ship per crew: the pilot first, at the place someone aboard knows. Never two pilots, two servers or people on foot.
const seated = (id, role, extra = {}) => ({ id, crew: 'k', shard: 's', ship: { role }, own: false, place: null, ...extra });
const drawn = (...pilots) => vessels(pilots).map(({ people }) => people.map(({ id }) => id).join('+')).join();
const [vessel] = vessels([seated('gun', 'Gunner', { own: true, place: { id: 'port' } }), seated('fly', 'Pilot')]);
assert.deepEqual([vessel.place.id, vessel.own, vessel.people.map(({ id, aboard }) => [id, aboard])], ['port', true, [['fly', false], ['gun', true]]]);
assert.equal(drawn(seated('a', 'Pilot'), seated('b', 'Pilot')), 'a,b');
assert.equal(drawn(seated('a', 'Pilot'), seated('b', 'Gunner', { shard: 't' })), 'a,b');
assert.equal(drawn(seated('a', 'Pilot'), seated('b', null, { ship: null }), seated('c', 'Crew', { crew: null })), 'a,b,c');
console.log('pilots ok');
