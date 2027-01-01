// `node ui/src/lib/map.check.js`: log codes → places, projection, on the sample data.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anchored, bearing, called, central, centred, closeness, bodyOf, declutter, distance, facing, focused, footed, groundCode, index, length, locate, merge, level as footing, ordered, project, resolve, spun, stand, systemOf, touch, unproject, within } from './map.js';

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
assert.equal(systemOf('StantonSolarSystem'), 'stanton', "telemetry's name for it");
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
assert.equal(called(map, 'stanton1_lorville'), 'Lorville');
assert.equal(called(map, 'stanton1@12.5,-31'), 'Hurston F22-9-6-5');
assert.match(ordered(map, 'stanton1_lorville'), /^Lorville, [A-M]\d+-\d$/);
assert.equal(ordered(map, 'stanton1'), 'Hurston');
assert.equal(ordered(map, 'nowhere'), null);
assert.equal(called(map, 'nowhere'), null);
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
// Near a body the camera stands on it: above the ground, the ground's way up upright on the screen. Far off it's free.
{
  assert.equal(closeness(100, 100), 0);
  const free = footed({ yaw: 0.3, pitch: -1 }, [0, 0, 1], 0, 0.1, -0.1);
  assert.ok(Math.abs(free.yaw - 0.4) < 1e-9 && Math.abs(free.pitch + 1.1) < 1e-9 && free.roll === 0);
  const up = [1, 0, 0]; // ground on the side of a planet
  const view = { target: [0, 0, 0], scale: 1, yaw: 0.7, pitch: -0.4 };
  const stood = footed(view, up, 1);
  const head = project(stood, up);
  assert.ok(Math.abs(head.x) < 1e-9 && head.y < 0 && head.depth > 0, JSON.stringify(head));
  const again = footed(stood, up, 1);
  for (const key of ['yaw', 'pitch', 'roll']) assert.ok(Math.abs(again[key] - stood[key]) < 1e-9, key);
  // Turning goes round the ground's up, which stays where it was; tipping can't go under.
  const turned = project(footed(stood, up, 1, 1.3, 0), up);
  assert.ok(Math.abs(turned.x) < 1e-9 && Math.abs(turned.y - head.y) < 1e-9);
  assert.ok(project(footed(stood, up, 1, 0, -3), up).depth >= Math.sin(0.2) - 1e-9);
  // Straight down stays upright too, and unproject takes roll back off.
  assert.ok(Math.abs(project(footed(stood, up, 1, 0, 3), up).x) < 1e-9);
  const spot = [3, -2, 5];
  unproject(stood, project(stood, spot)).forEach((value, axis) => assert.ok(Math.abs(value - spot[axis]) < 1e-9));
}
// Perspective: nearer is bigger, unproject takes it back, and moving the target's depth leaves the picture as it was.
{
  const eye = { target: [10, 0, 0], yaw: 0.4, pitch: 0.7, scale: 2, focal: 900 };
  const point = [40, 30, 90];
  const spot = project(eye, point);
  const flat = project({ ...eye, focal: 0 }, point);
  assert.ok(spot.depth > 0 && Math.abs(spot.x / flat.x - 900 / (900 - spot.depth)) < 1e-9);
  unproject(eye, spot).forEach((value, axis) => assert.ok(Math.abs(value - point[axis]) < 1e-9));
  const moved = focused(eye, point);
  assert.ok(Math.abs(project(moved, point).depth) < 1e-9);
  for (const other of [point, [0, 0, 0], [-50, 20, 5]]) {
    const [a, b] = [project(eye, other), project(moved, other)];
    assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6);
  }
  const ball = { at: [0, 0, 0], radius: 100 };
  const hit = touch({ ...eye, target: [0, 0, 0] }, ball, { x: 60, y: -90 });
  assert.ok(Math.abs(Math.hypot(...hit) - 100) < 1e-6);
  const back = project({ ...eye, target: [0, 0, 0] }, hit);
  assert.ok(Math.abs(back.x - 60) < 1e-6 && Math.abs(back.y + 90) < 1e-6);
}
// A globe turned by hand: the held spot follows the pointer, height and tilt stay, over the poles too.
{
  const ball = { at: [5e8, -2e8, 1e7], radius: 1e6 };
  const off = (point) => point.map((value, axis) => value - ball.at[axis]);
  const eyeOf = (view) => unproject({ ...view, focal: 0 }, { x: 0, y: 0, depth: view.focal });
  const tilt = (view) => project({ ...view, focal: 0, target: [0, 0, 0], scale: 1 }, footing(off(view.target)).up).depth;
  const upright = (view) => footed(view, footing(off(view.target)).up, closeness(ball.radius * view.scale, 400));
  for (const [scale, pitch, spot, way] of [[0.002, 1.2, [100, 50], [-160, 90]], [0.05, 0.9, [-200, 150], [300, 40]], [0.0006, 1.4, [60, 60], [90, 120]], [0.001, 1.3, [0, 0], [0, 390]]]) {
    let view = { yaw: 0.8, pitch, scale, focal: 966, target: [ball.at[0] + ball.radius * 0.6, ball.at[1], ball.at[2] + ball.radius * 0.8] };
    view = upright(view);
    const from = { x: spot[0], y: spot[1] };
    const to = { x: from.x + way[0], y: from.y + way[1] };
    const held = touch(view, ball, from).map((value, axis) => value + ball.at[axis]);
    const next = spun(view, ball.at, held, from, to);
    const seen = project(next, held);
    const wrong = `${scale}: ${JSON.stringify([seen, to, tilt(view), tilt(next)])}`;
    assert.ok(Math.hypot(seen.x - to.x, seen.y - to.y) < 1, wrong);
    assert.ok(Math.abs(distance(eyeOf(next), ball.at) - distance(eyeOf(view), ball.at)) < 1, wrong);
    assert.ok(Math.abs(tilt(next) - tilt(view)) < 1e-6, wrong);
    // Still upright: standing it on the ground again changes nothing.
    if (closeness(ball.radius * scale, 400) === 1) assert.ok(Math.abs(Math.sin(upright(next).roll - next.roll)) < 1e-6, wrong);
    assert.deepEqual(spun(view, ball.at, held, from, from), view, 'no move, no change');
  }
}
// A globe beside the middle of the view comes to it, no nearer and no further.
{
  const camera = { target: [0, 0, 0], yaw: 0.4, pitch: 0.3, roll: 0.2, scale: 0.001, focal: 1000 };
  const at = unproject({ ...camera, focal: 0 }, { x: 320, y: -140, depth: -600 });
  const eye = (view) => unproject({ ...view, focal: 0 }, { x: 0, y: 0, depth: view.focal });
  for (const [share, x] of [[0, 320], [0.5, 160], [1, 0]]) {
    const view = centred(camera, at, share);
    assert.ok(Math.abs(project({ ...view, focal: 0 }, at).x - x) < 1e-6);
    assert.ok(Math.abs(distance(eye(view), at) / distance(eye(camera), at) - 1) < 1e-9);
  }
  assert.deepEqual([0.2, 1, 2, 10].map(central), [0, 1, 1, 0]);
}
// Near a station with its planet far behind: a pointer beside the hull holds the station's depth, not the planet.
{
  const view = { x: 650, y: 400 };
  const camera = { target: [0, 0, 0], yaw: 0.4, pitch: 0.3, scale: 0.2, focal: 1000 };
  const station = { at: unproject(camera, { x: 40, y: 10, depth: -100 }), size: 1500 };
  const spot = { x: 300, y: -200 };
  const depthOf = (point) => project(camera, point).depth;
  const planet = unproject(camera, { ...spot, depth: -30000 });
  for (const point of [planet, null]) {
    const got = within(camera, spot, point, [station], view);
    const seen = project(camera, got);
    assert.ok(Math.hypot(seen.x - spot.x, seen.y - spot.y) < 0.01 && Math.abs(seen.depth + 100) < 0.01);
  }
  const hull = unproject(camera, { x: 100, y: -50, depth: -120 });
  assert.equal(within(camera, spot, hull, [station], view), hull); // the station itself
  const closer = unproject(camera, { ...spot, depth: 500 });
  assert.equal(within(camera, spot, closer, [station], view), closer); // in front of it
  const aside = { at: unproject(camera, { x: 9000, y: 0, depth: -100 }), size: 1500 };
  assert.equal(within(camera, spot, planet, [aside], view), planet); // out of view: the planet can be reached
  const around = { at: unproject(camera, { x: 0, y: 0, depth: 1100 }), size: 1500 };
  assert.ok(Math.abs(depthOf(within(camera, spot, planet, [around], view))) < 0.01); // inside it: what the camera looks at
}

console.log('ok');
