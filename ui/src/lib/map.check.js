// `node ui/src/lib/map.check.js`: log codes → places, projection, on the sample data.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anchored, bearing, bodyOf, declutter, distance, facing, groundCode, index, length, locate, merge, project, resolve, sphere, stand, systemOf, touch, unproject } from './map.js';

// A folder of map files as the argument checks that too.
const folder = process.argv[2] ?? newest(fileURLToPath(new URL('../../../../server/datapack', import.meta.url)));
function newest(packs) {
  const builds = existsSync(packs) ? readdirSync(packs).filter((name) => existsSync(join(packs, name, 'map.json'))) : [];
  if (!builds.length) throw new Error('No map files: build a data pack in the server repo or name a folder.');
  return join(packs, builds.sort().at(-1));
}
const file = ([name]) => JSON.parse(readFileSync(join(folder, `${name}.json`), 'utf8'));
const systems = Object.fromEntries(Object.entries(file(['map']).systems).map(([id, link]) => [id, file(link)]));
const links = Object.assign({}, ...Object.values(systems).map((system) => system.bodies));
// The sample leaves most bodies out, like a client that hasn't opened them.
const bodies = Object.fromEntries(Object.entries(links).filter(([, [name]]) => existsSync(join(folder, `${name}.json`))).map(([id, link]) => [id, file(link)]));
const map = index(merge(systems, bodies));
// Before any body file: everything still resolves, at its body's middle.
const bare = index(merge(systems, {}));
assert.equal(resolve(bare, 'Stanton1_Lorville').loose, true);
assert.deepEqual(bare.byId.get('stanton1_lorville').at, bare.byId.get('stanton1').at);
assert.equal(map.byId.get('stanton1_lorville').loose, undefined);
assert.equal(bare.places.length, map.places.length);
const id = (code, context) => resolve(map, code, context)?.id ?? null;

// The shapes Game.log writes: record, entity, `LOC_` entity, entity without its prefix, readable name.
assert.equal(id('Stanton1_Lorville'), 'stanton1_lorville');
assert.equal(id('OOC_Stanton_3_ArcCorp'), 'stanton3');
assert.equal(id('LOC_rs_ext_stan-pyro_jp1'), 'rr_jp_stantonpyro');
assert.equal(id('rs_ext_stan-pyro_jp1'), 'rr_jp_stantonpyro');
assert.equal(id('Everus Harbor'), 'rr_hur_leo');
assert.equal(id('GrimHEX_OC'), 'grimhex');
// Unknown or ambiguous: no pin rather than a wrong one. The jurisdiction settles rest stops.
assert.equal(id('MISSION_QT_Quantum_Beacon_927908815340'), null);
assert.equal(id(null), null);
assert.equal(id('ObjectContainer_RestStop'), null);
assert.equal(id('ObjectContainer_RestStop', { jurisdiction: 'Hurston Dynamics' }), 'rr_hur_leo');
assert.equal(id('ObjectContainer_RestStop', { jurisdiction: 'microTech' }), 'rr_mic_leo');
assert.equal(id('ObjectContainer_RestStop', { jurisdiction: 'UEE' }), null);
assert.equal(systemOf('Stanton System'), 'stanton');
assert.equal(systemOf('Stanton'), null);

// Nested positions add up: Lorville is on Hurston's surface, Calliope where the game shows it.
const at = (key) => map.byId.get(key).at;
assert.ok(Math.abs(distance(at('stanton1_lorville'), at('stanton1')) / map.byId.get('stanton1').radius - 1) < 0.02);
assert.deepEqual(at('stanton4a'), [22398369308, 37168840679, 0]);

// Looking down: +x right, +y up the screen, +z toward you. Level: +z up, +y away.
const close = (spot, x, y, depth) => {
  for (const [a, b] of [[spot.x, x], [spot.y, y], [spot.depth, depth]]) assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
};
const top = { target: [0, 0, 0], yaw: 0, pitch: Math.PI / 2, scale: 2 };
close(project(top, [1, 0, 0]), 2, 0, 0);
close(project(top, [0, 1, 0]), 0, -2, 0);
close(project(top, [0, 0, 1]), 0, 0, 2);
const level = { ...top, pitch: 0 };
close(project(level, [0, 0, 1]), 0, -2, 0);
close(project(level, [0, 1, 0]), 0, 0, -2);
assert.ok(sphere(top, [0, 0, 0], 5).front.startsWith('M'));

// Faced spots come out on the near side, in the middle.
for (const spot of [[3, 4, 0], [-5, 2, 0], [0, -1, 0]]) {
  const { x, depth } = project({ target: [0, 0, 0], yaw: facing(spot), pitch: 0, scale: 1 }, spot);
  close({ x, y: 0, depth }, 0, 0, Math.hypot(...spot));
}

assert.equal(length(830), '830 m');
assert.equal(length(54_321_000), '54,321 km');
assert.equal(length(12_850_457_093), '12.85 Gm');
assert.equal(declutter([{ x: 0, y: 0, text: 'abc' }, { x: 5, y: 3, text: 'def' }, { x: 0, y: 40, text: 'ghi' }]).length, 2);
// Turning around a held point keeps it where it is on the screen.
{
  const camera = { target: [5, -3, 2], yaw: 0.7, pitch: 0.4, scale: 3 };
  const point = [12, 8, -4];
  const spot = project(camera, point);
  unproject(camera, spot).forEach((value, axis) => assert.ok(Math.abs(value - point[axis]) < 1e-9));
  const turned = { ...camera, yaw: 2.1, pitch: 1.2 };
  const after = project({ ...turned, target: anchored(turned, point, spot) }, point);
  for (const key of ['x', 'y', 'depth']) assert.ok(Math.abs(after[key] - spot[key]) < 1e-9);
}
// A spot clicked on a body: on its surface, under the pointer, and the same after its trip through a mark's text.
{
  const body = map.byId.get('stanton1');
  const camera = { target: body.at, yaw: 0.7, pitch: 0.4, scale: 200 / body.radius };
  const offset = touch(camera, body, { x: 60, y: -90 });
  assert.ok(Math.abs(Math.hypot(...offset) / body.radius - 1) < 1e-6);
  const place = locate(map, groundCode(body, offset));
  const seen = project(camera, place.at);
  assert.ok(Math.abs(seen.x - 60) < 0.01 && Math.abs(seen.y + 90) < 0.01 && seen.depth > 0);
  assert.equal(place.parent, 'stanton1');
  assert.ok(groundCode(body, offset).length <= 100);
  assert.equal(touch(camera, body, { x: 150, y: 150 }), null);
}
assert.equal(locate(map, 'stanton1').id, 'stanton1');
for (const bad of [null, '', 'nowhere', 'nowhere@1,2', 'stanton1@91,0', 'stanton1@1', 'stanton1_lorville@1,2']) assert.equal(locate(map, bad), null);
// The way flown from a named place: as far off as flown, in the direction flown, and the bearing back is the reverse.
{
  const town = map.byId.get('stanton1_lorville');
  const body = bodyOf(map, town);
  assert.equal(body.id, 'stanton1');
  for (const [north, east, angle] of [[50_000, 0, 0], [0, 50_000, 90], [-30_000, -30_000, 225]]) {
    const place = stand(map, { fix: { place: 'Stanton1_Lorville', north, east, flown: 60_000 } }, {});
    const way = bearing(body, town, place);
    assert.ok(Math.abs(way.far - Math.hypot(north, east)) < 40, way.far);
    assert.ok(Math.abs(((way.angle - angle + 540) % 360) - 180) < 0.1, way.angle);
    assert.ok(Math.abs(((bearing(body, place, town).angle - angle + 360) % 360) - 180) < 5);
    assert.equal(place.drift, 6000);
  }
  // Without a way flown, or from no spot on the ground: the place the game named.
  assert.equal(stand(map, {}, { placeCode: 'Stanton1_Lorville' }).id, town.id);
  assert.equal(stand(map, { fix: { place: 'OOC_Stanton_1_Hurston', north: 1, east: 1, flown: 5 } }, { placeCode: 'Stanton1_Lorville' }).id, town.id);
  assert.equal(stand(map, null, null), null);
}
console.log('ok');
