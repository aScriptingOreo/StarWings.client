// node ui/src/lib/builds.check.js
import assert from 'node:assert/strict';
import { decode, encode, usable } from './builds.js';

const build = { vehicle: 'aegs-gladius', name: 'Brawler', picks: { hardpoint_weapon_left: 'gun-a', 'hardpoint_weapon_left/mag': '', hardpoint_shield: 'shield-b' } };
const code = await encode(build);
assert.match(code, /^SWB1\.[A-Za-z0-9_-]+$/);
assert.deepEqual(await decode(code), build);
assert.deepEqual(await decode(`  ${code}\n`), build);
await assert.rejects(decode('hello'), /Not a StarWing/);
await assert.rejects(decode('SWB9.abc'), /newer StarWing/);
await assert.rejects(decode('SWB1.abc'), /damaged/);

// Ports and modules a patch took away are dropped, the rest kept.
const parts = { 'gun-a': { type: 'WeaponGun', size: 1 }, 'gun-b': { type: 'WeaponGun', size: 1 } };
const vehicle = { ports: [{ n: 'hardpoint_weapon_left', min: 1, max: 1, t: [['WeaponGun', []]], d: 'gun-b' }] };
assert.deepEqual(usable(vehicle, parts, build.picks), { picks: { hardpoint_weapon_left: 'gun-a' }, dropped: 2 });
console.log('builds ok', code.length, 'chars');
