// node ui/src/lib/pilots.check.js
import assert from 'node:assert/strict';
import { along, chart, chevrons, clock, convoys, follow, heading, online, running, seat, vessels } from './pilots.js';

assert.deepEqual(running({ eta: 100, left: 1000 }, 25_000), { eta: 75, left: 750 });
assert.deepEqual(running({ eta: 5, left: 10 }, 60_000), { eta: 0, left: 0 });
assert.deepEqual(running({ eta: null, left: 10 }, 60_000), { eta: null, left: 10 });

assert.deepEqual(along([0, 0, 0], [100, 0, 0], 25), [75, 0, 0]);
assert.deepEqual(along([0, 0, 0], [100, 0, 0], 900), [0, 0, 0]); // further than the line is long: at its start
assert.deepEqual(along([0, 0, 0], [100, 0, 0], null), [100, 0, 0]);
assert.deepEqual(along([5, 5, 5], [5, 5, 5], 3), [5, 5, 5]);

// The way on the small map runs along x, whichever way it goes in the system.
const spots = [['star', 'star', [0, 0, 0], null], ['here', 'planet', [0, -100, 0], 'star'], ['there', 'planet', [0, 100, 0], 'star'], ['up', 'planet', [1, -100, 90], 'star']].map(([id, kind, at, parent]) => ({ id, kind, at, parent, system: 'x', radius: 5 }));
const sky = { byId: new Map(spots.map((spot) => [spot.id, spot])) };
const { long, bodies } = chart(sky, spots[1], spots[2]);
assert.deepEqual([long, ...bodies.slice(0, 3).map(({ x, y }) => [Math.round(x), Math.round(y) + 0])], [200, [100, 0], [0, 0], [200, 0]]);
assert.deepEqual([bodies[1].orbit.x, bodies[1].orbit.r], [100, 100]);
assert.equal(chart(sky, spots[1], spots[3]), null);
assert.deepEqual([follow(100, null, 1), follow(100, 0, 4), follow(100, 50, 4), follow(100, 90, 4), follow(100, 100, 900)], [[50, 62], [0, 4], [50, 65], [90, 13], [100, 50]]);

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
// Chevrons point to the far end, and only the part in view has them.
const count = (path) => path.split('M').length - 1;
const [zero, right] = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
assert.match(chevrons([[zero, right]], 400, 300), /^M20\.0 -7\.0L25\.0 -7\.0L31\.0 0\.0L25\.0 7\.0L20\.0 7\.0L26\.0 0\.0Z/);
assert.equal(count(chevrons([[zero, right]], 400, 300)), 4);
assert.equal(count(chevrons([[zero, { x: 1e9, y: 0 }]], 400, 300)), 10);
assert.equal(count(chevrons([[{ x: -1e9, y: 0 }, right]], 400, 300)), 16);
assert.equal(chevrons([[{ x: 0, y: 500 }, { x: 100, y: 500 }]], 400, 300), '');
assert.equal(chevrons([[zero, zero]], 400, 300), '');
assert.equal(chevrons([], 400, 300), '');
// Cut into short parts, a way has the same ones.
const cut = Array.from({ length: 25 }, (_, index) => [{ x: index * 4, y: 0 }, { x: index * 4 + 4, y: 0 }]);
assert.equal(chevrons(cut, 400, 300), chevrons([[zero, right]], 400, 300));
// Side by side on one way: one picture, yours.
const flies = (id, x, own = false, to = 'a') => ({ id, x, y: 0, own, to: { id: to } });
assert.deepEqual(convoys([flies('one', 0), flies('you', 20, true), flies('far', 90), flies('other', 5, false, 'b')], 48).map(({ id }) => id), ['you', 'far', 'other']);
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
