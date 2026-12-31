// node ui/src/lib/notes.check.js
import assert from 'node:assert/strict';
import { parseSpot, placed } from './notes.js';
import { distance, index, locate } from './map.js';

assert.deepEqual(parseSpot('Coordinates: x:6468738689.353188 y:-3794760049.602257 z:-727461.222541'), [6468738689.353188, -3794760049.602257, -727461.222541]);
assert.deepEqual(parseSpot(' x: 1 y: -2 z: 0 '), [1, -2, 0]);
for (const wrong of ['', 'x:1 y:2', 'x:1 y:2 z:NaN', 'x:1e99 y:a z:3', `x:${'9'.repeat(20)} y:1 z:1`]) assert.equal(parseSpot(wrong), null, wrong);

const [R, HOUR] = [1e6, 3_600_000];
const body = { id: 'nyx1', system: 'nyx', kind: 'planet', parent: null, pos: [6e9, 0, 0], radius: R, text: { name: 'Nyx I' } };
const spot = (lat, lon) => [Math.cos(lat) * Math.cos(lon) * R, Math.cos(lat) * Math.sin(lon) * R, Math.sin(lat) * R];
const town = { id: 'town', system: 'nyx', kind: 'outpost', parent: 'nyx1', pos: spot(0.3, 1), text: { name: 'Town' } };
const map = index([body, town]);
const at = Date.UTC(2026, 11, 31);
// As the game says it, the body turned from a start of 50 degrees.
const says = ([x, y, z], when) => {
  const angle = ((50 + ((when - Date.UTC(2020, 0, 1)) / HOUR / 2.48) * 360) * Math.PI) / 180;
  return [x * Math.cos(angle) - y * Math.sin(angle) + 6e9, x * Math.sin(angle) + y * Math.cos(angle), z];
};
const off = ({ code }, pos) => distance(locate(map, code).at, [pos[0] + 6e9, pos[1], pos[2]]);
const wild = spot(-0.5, 2);
assert.equal(placed(map, { system: 'nyx', point: says(wild, at), at, exact: true }, {}).code, null); // nobody knows its turn
assert.ok(off(placed(map, { system: 'nyx', point: says(wild, at), at, exact: true }, { nyx1: { start: 50 } }), wild) < 100);
// In a settlement the hour doesn't matter, nor whether its turn is known.
assert.ok(off(placed(map, { system: 'nyx', point: says(town.pos, at), at: at + 7 * HOUR }, { nyx1: { start: 50 } }), town.pos) < 100);
assert.ok(off(placed(map, { system: 'nyx', point: says(town.pos, at), at: at + 7 * HOUR }, {}), town.pos) < 100);
// Open space doesn't turn.
const open = placed(map, { system: 'nyx', point: [1e9, 2e9, 3e6], at }, {});
assert.ok(!open.body && distance(locate(map, open.code).at, [1e9, 2e9, 3e6]) < 1000);
console.log('notes ok');
