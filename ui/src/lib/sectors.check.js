// node ui/src/lib/sectors.check.js
import assert from 'node:assert/strict';
import { project } from './map.js';
import { sector, sectorOf, sectorsIn } from './sectors.js';

const way = (lat, lon) => [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
const spot = (lat, lon) => way((lat * Math.PI) / 180, (lon * Math.PI) / 180);
// These never change: people write them down.
assert.equal(sectorOf(spot(89, 1)), 'A1-7-7-5');
assert.equal(sectorOf(spot(12.5, -31)), 'F22-9-6-5');
assert.equal(sectorOf(spot(-89, -10), 0), 'M24');
assert.equal(sectorOf(spot(0.1, 0.1), 1), 'F1-1');
for (const pole of [[0, 0, 1], [0, 0, -1], [-1, -0, 0], [1, -1e-20, 0]]) assert.ok(sector(sectorOf(pole)));
// Every name's middle lies in it, and every spot within half a sector of the middle it's given.
for (const row of 'ABCDEFGHJKLM') {
  for (let i = 1; i <= 24; i++) for (const rest of ['', '-5', '-1-9', '-7-3-2']) {
    const code = `${row}${i}${rest}`;
    const { lat, lon, code: same } = sector(code);
    assert.equal(same, code);
    assert.equal(sectorOf(spot(lat, lon), rest.length / 2), code);
  }
}
assert.equal(sector('d7 52').code, 'D7-5-2');
assert.equal(sector('D7-5 2-8').code, 'D7-5-2-8');
for (const bad of ['', 'i5', 'd25', 'd0', 'd7-0', 'd7-5-2-8-1', 'daymar', 'n1', 'd']) assert.equal(sector(bad), null, bad);
// Seen whole, each name is where its sector is; close up, finer names cover the view.
const body = { at: [1e10, 2e9, 0], radius: 1e6 };
const view = { x: 640, y: 400 };
const from = (scale, out) => ({ target: body.at.map((value, axis) => value + out * [1, 0, 0][axis]), yaw: -Math.PI / 2, pitch: 0, scale, focal: 965 });
const whole = sectorsIn(from(0.0004, 0), body, view);
assert.ok(whole.length > 20 && whole.every(({ code }) => !code.includes('-')), String(whole.length));
for (const scale of [0.002, 0.01, 0.03]) {
  const close = sectorsIn(from(scale, 1e6), body, view);
  assert.ok(close.length > 3 && close.length < 200 && close.every(({ code }) => code.includes('-')), `${scale}: ${close.length}`);
  for (const { code, x, y } of close) {
    // North is up here: the corner is the south-west one.
    const { lat, lon, side } = sector(code);
    const at = project(from(scale, 1e6), spot(lat - side / 2, lon - side / 2).map((value, axis) => body.at[axis] + value * body.radius));
    assert.ok(Math.hypot(at.x - x, at.y - y) < 0.01);
  }
}
console.log('sectors ok');
