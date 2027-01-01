// node ui/src/lib/spot.check.js
import assert from 'node:assert/strict';
import { better, codeOf, measure, over, recognise, systemAt } from './spot.js';
import { distance, index, locate } from './map.js';

const HURSTON = { id: 'stanton1', system: 'stanton', kind: 'planet', parent: null, pos: [12_850_457_093, 0, 0], radius: 1e6, text: { name: 'Hurston' } };
const spot = (lat, lon) => [Math.cos(lat) * Math.cos(lon) * 1e6, Math.cos(lat) * Math.sin(lon) * 1e6, Math.sin(lat) * 1e6];
const [TOWN, POST] = [[0.2, 1], [-0.4, 2.8]].map(([lat, lon], number) => ({ id: `place${number}`, system: 'stanton', kind: 'outpost', parent: 'stanton1', pos: spot(lat, lon), text: { name: `Place ${number}` } }));
const map = index([HURSTON, TOWN, POST]);

// What the game would say at a spot on the ground: turned by the day so far, from a start nobody told us.
const START = 117.4;
const says = (offset, at) => {
  const angle = ((START + ((at - Date.UTC(2020, 0, 1)) / 3_600_000 / 2.48) * 360) * Math.PI) / 180;
  const [x, y, z] = offset;
  return { at, point: [x * Math.cos(angle) - y * Math.sin(angle) + HURSTON.pos[0], x * Math.sin(angle) + y * Math.cos(angle), z] };
};
const now = Date.UTC(2026, 11, 29, 12);
assert.equal(codeOf(map, 'stanton', says(POST.pos, now), {}), null); // not measured yet
const day = measure(HURSTON, TOWN, says(TOWN.pos, now));
assert.ok(Math.abs(day.start - START) < 1e-3 && day.off === 0, day.start);
// From one place and hour to another place, half a day later.
const there = locate(map, codeOf(map, 'stanton', says(POST.pos, now + 5_000_000), { stanton1: day }));
assert.ok(distance(there.at, POST.at) < 30, distance(there.at, POST.at));
// Standing elsewhere than at the place the game last named is no measurement.
assert.equal(measure(HURSTON, TOWN, says(POST.pos, now)), null);

// Which system: by the place you're at, by what its code says, by the body below; coordinates alone don't tell in open space.
assert.equal(systemAt(map, null, 'StantonSolarSystem', [1, 2, 3]), 'stanton');
assert.equal(systemAt(map, { system: 'pyro' }, null, TOWN.pos), 'pyro');
assert.equal(systemAt(map, null, 'ObjectContainer_RestStop', HURSTON.pos), 'stanton');
assert.equal(systemAt(map, null, null, [1, 2, 3]), null);

// A place the game doesn't name, inside another one: known by its latitude and height.
{
  const hill = 1200 / 1e6;
  const inner = { id: 'inner', system: 'stanton', kind: 'outpost', parent: 'place0', pos: TOWN.pos.map((value) => value * hill), text: { name: 'Inner' } };
  const bigger = index([HURSTON, TOWN, POST, inner].map(({ at, ...place }) => place));
  const body = bigger.byId.get('stanton1');
  const found = recognise(bigger, body, says(TOWN.pos.map((value) => value * (1 + hill)), now));
  assert.ok(found.guess === 'inner' && Math.abs(found.start - START) < 1e-3, JSON.stringify(found));
  assert.equal(recognise(bigger, body, says(TOWN.pos.map((value) => value * 1.0006), now)), null); // between the two
  assert.equal(recognise(bigger, body, says(spot(0.5, 1), now)), null); // out in the wild
  // As far north and as high as another: no telling which.
  const twin = { ...POST, id: 'twin', pos: spot(-0.4, -2) };
  const twins = index([HURSTON, TOWN, POST, twin].map(({ at, ...place }) => place));
  assert.equal(recognise(twins, twins.byId.get('stanton1'), says(POST.pos, now)), null);
}
const [named, guess] = [{ start: 10, off: 50 }, { start: 90, off: 5, guess: 'inner' }];
assert.deepEqual([better(HURSTON, guess, named), better(HURSTON, named, guess), better(HURSTON, { ...guess, start: 20 }, guess)], [false, true, true]);

assert.equal(better(HURSTON, { start: 10, off: 50 }, { start: 10.01, off: 20 }), false);
assert.equal(better(HURSTON, { start: 10, off: 10 }, { start: 10.01, off: 20 }), true);
assert.equal(better(HURSTON, { start: 90, off: 50 }, { start: 10, off: 20 }), true);

// Over a gas giant: turned back by its day, the height kept.
{
  const giant = { ...HURSTON, id: 'stanton2', radius: 7e6 };
  const deck = [HURSTON.pos[0] + 7.5e6, 0, 0];
  const code = codeOf(index([giant]), 'stanton', { at: Date.UTC(2020, 0, 1), point: deck }, { stanton2: { start: 0 } });
  assert.ok(distance(locate(map, code).at, deck) < 100, code);
}

const space = { at: now, point: [5e9, -2e9, 1e6] };
assert.equal(over(map, 'stanton', space.point), null);
assert.deepEqual(locate(map, codeOf(map, 'stanton', space, {})).at, space.point);
console.log('spot ok');
