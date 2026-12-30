// node ui/src/lib/route.check.js [folder of a built pack]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groundCode, index, locate, merge, spaceCode } from './map.js';
import { closest, crossing, guide, jumps, plotted, told } from './route.js';

const R = 1e6;
const on = (lat, lon) => [Math.cos(lat) * Math.cos(lon) * R, Math.cos(lat) * Math.sin(lon) * R, Math.sin(lat) * R];
const place = (id, pos, more = {}) => ({ id, system: 'stanton', kind: 'station', parent: null, pos, text: { name: id }, ...more });
const map = index([
  place('star', [0, 0, 0], { kind: 'star', radius: 7e8 }),
  place('stanton1', [1e10, 0, 0], { kind: 'planet', radius: R }),
  place('town', on(0, 0), { parent: 'stanton1', kind: 'city' }),
  place('post', on(0, 0.5), { parent: 'stanton1', kind: 'outpost' }),
  place('cave', on(0, 0.52), { parent: 'stanton1', kind: 'outpost', hidden: true }),
  place('port', [2e10, 0, 0]),
  place('gone', [2e10, 1e5, 0], { hidden: true }),
  place('jumppoint_stanton_pyro', [0, 3e10, 0], { kind: 'jump', hidden: true }),
  place('jumppoint_pyro_stanton', [0, 0, 0], { kind: 'jump', hidden: true, system: 'pyro' }),
  place('dock', [5e9, 0, 0], { system: 'pyro' }),
]);
const at = (id) => locate(map, id);
const ground = (lat, lon, high) => at(groundCode(at('stanton1'), on(lat, lon), high));

// What the game doesn't show takes no jump, except jump points.
assert.deepEqual(['star', 'town', 'cave', 'gone', 'jumppoint_stanton_pyro'].map((id) => jumps(at(id))), [false, true, false, false, true]);
assert.equal(closest(map, at('port')).left, 0);
assert.equal(closest(map, at('cave')).place.id, 'post');

// Another system: to its jump point first.
assert.deepEqual(crossing(map, 'stanton', 'pyro'), ['stanton', 'pyro']);
assert.equal(crossing(map, 'stanton', 'nyx'), null);
let step = guide(map, at('town'), at('dock'));
assert.deepEqual([step.step, step.to.id, step.then], ['jump', 'jumppoint_stanton_pyro', 'pyro']);
assert.deepEqual(told(step), ['Quantum to jumppoint_stanton_pyro', 'then through to Pyro']);

// From space to a spot no jump goes to: the closest one that does, then the rest by hand.
step = guide(map, at('port'), at('cave'));
assert.deepEqual([step.step, step.to.id, Math.round(step.left / 1000)], ['jump', 'post', 20]);

// Over the ground: east, 20 km; a town 500 km off is worth a jump first.
step = guide(map, at('post'), at('cave'));
assert.deepEqual([step.step, Math.round(step.angle), Math.round(step.far / 1000), step.hop], ['fly', 90, 20, null]);
step = guide(map, at('town'), at('cave'));
assert.deepEqual([step.step, step.hop.place.id], ['fly', 'post']);

// Up and down: 1 km above a mark 1 km away is 45° below the horizon. No height known on either end: none told.
const [low, off] = [ground(0, 0.001, 0), ground(0, 0)];
step = guide(map, off, low, 1000);
assert.ok(Math.abs(step.lift + 45) < 0.2 && Math.abs(step.far - 1414) < 2, `${step.lift} ${step.far}`);
assert.equal(guide(map, off, low).lift, null);
assert.equal(guide(map, off, ground(0, 0.001), 1000).lift, null);
assert.equal(locate(map, 'stanton1@0,0,-250').high, -250);

// Drift: a guess worth a third of the way asks for the command.
assert.equal(guide(map, { ...off, drift: 200 }, low).ask, false);
assert.equal(guide(map, { ...off, drift: 900 }, low).ask, true);
assert.equal(guide(map, off, ground(0, 0.00005)).step, 'there');
// Only its body known: the closest jump, or the command.
step = guide(map, at('stanton1'), at('cave'));
assert.deepEqual([step.step, step.to.id, step.ask], ['jump', 'post', true]);
assert.equal(guide(map, null, at('cave')).step, 'lost');

// Open space: a jump that saves the most, then steer by the nearest marker.
const wreck = at(spaceCode('stanton', [2e10, 3e7, 0]));
assert.deepEqual([guide(map, at('town'), wreck).step, guide(map, at('town'), wreck).to.id], ['jump', 'port']);
step = guide(map, at('port'), wreck);
assert.deepEqual([step.step, step.far], ['space', 3e7]);
step = guide(map, at(spaceCode('stanton', [2e10, 5e7, 0])), wreck);
assert.deepEqual([step.by.place.id, Math.round(step.by.off), step.ask], ['port', 0, true]);

// The whole way: jumps, then by hand along the ground; through the jump points into another system.
const drawn = (from, to) => plotted(map, from, to).map((leg) => `${leg.from.id}${leg.hand ? '-' : '='}${leg.to.id}`);
assert.deepEqual(drawn(at('port'), at('cave')), ['port=post', 'post-cave']);
assert.deepEqual(drawn(at('town'), at('cave')), ['town=post', 'post-cave']);
assert.deepEqual(drawn(at('town'), at('port')), ['town=port']);
assert.deepEqual(drawn(at('town'), at('dock')), ['town=jumppoint_stanton_pyro', 'jumppoint_pyro_stanton=dock']);
assert.deepEqual(plotted(map, at('town'), at('dock')).map(({ system }) => system), ['stanton', 'pyro']);
assert.deepEqual([drawn(at('port'), at('port')), drawn(null, at('port'))], [[], []]);
// By hand over a body it follows the ground: every point as high as its ends.
const { line } = plotted(map, ground(0, -0.3), ground(0, -0.55)).at(-1);
assert.ok(line.length > 4 && line.every((spot) => Math.abs(Math.hypot(...spot.map((value, axis) => value - at('stanton1').at[axis])) - R) < 1), `${line.length}`);

if (process.argv[2]) {
  const read = (name) => JSON.parse(readFileSync(`${process.argv[2]}/${name}.json`));
  const real = index(merge(Object.fromEntries(['stanton', 'pyro', 'nyx'].map((id) => [id, read(`system-${id}`)])), { stanton1: read('body-stanton1'), pyro1: read('body-pyro1') }));
  const find = (name) => real.places.find((one) => one.text.name === name);
  const began = performance.now();
  for (const [from, to] of [['Lorville', 'Everus Harbor'], ['Everus Harbor', 'Lorville'], ['Lorville', 'Checkmate'], ['Checkmate', 'Levski'], ['Baijini Point', 'Lorville']]) {
    const next = guide(real, find(from), find(to));
    console.log(`${from} > ${to}:`, told(next).join(' | '));
  }
  console.log(`${((performance.now() - began) / 5).toFixed(1)} ms each`);
}
console.log('route ok');
