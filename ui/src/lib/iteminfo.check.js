// `node ui/src/lib/iteminfo.check.js`
import assert from 'node:assert/strict';
import { described, forged, kills, numbers, volume } from './iteminfo.js';

const { facts, prose } = described('Item Type: Heavy Armor\nTemp. Rating: -70 / 100 °C\n\nWhen it counts: wear it.\nReally.');
assert.deepEqual(facts, [['Item Type', 'Heavy Armor'], ['Temp. Rating', '-70 / 100 °C'], ['When it counts', 'wear it.']]);
assert.deepEqual(prose, ['Really.']);
assert.deepEqual(described(undefined), { facts: [], prose: [] });
assert.equal(volume(10500), '10,500 µSCU');
assert.equal(volume(2_000_000), '2 SCU');

const rifle = Object.fromEntries(numbers({ mass: 2.65, gun: { dmg: { phys: 12 }, rate: 600, range: 1100, ammo: 40, modes: ['Rapid', 'Single'] } }));
assert.equal(rifle.DPS, '120');
assert.equal(rifle['Damage type'], 'physical');
assert.equal(rifle['Fire modes'], 'Rapid, Single');
assert.equal(rifle.Mass, '2.65 kg');
const core = Object.fromEntries(numbers({ resist: { phys: 0.4, energy: 0.4, stun: 0.6 }, temp: [-70, 100], slots: { Magazines: 8, Backpack: 1 } }));
assert.equal(core['Stops physical, energy'], '40%');
assert.equal(core['Stops stun'], '60%');
assert.equal(core['Room for'], '8 magazines, 1 backpack');
const shield = Object.fromEntries(numbers({ volume: 5 }, { type: 'Shield', hp: 1300, mass: 10, stats: { hp: 120000, regen: 9 } }));
assert.equal(shield['Shield HP'], '120,000');
assert.equal(shield.Mass, '10 kg');
const p4 = kills({ dmg: { phys: 12 }, rate: 600 });
assert.deepEqual(p4.rows[0], ['No armor', [{ shots: 3, seconds: 0.2 }, { shots: 5, seconds: 0.4 }, { shots: 6, seconds: 0.5 }]]);
assert.deepEqual(p4.rows[3][1].map((cell) => cell.shots), [10, 14, 18]); // 10.8, 7.2 and 5.76 a shot
assert.equal(kills({ dmg: { stun: 50 } }), null);
assert.equal(kills({ dmg: { phys: 90 }, radius: 5 }), null);
// Crafted: 12 × 1.1 = 13.2 a shot takes an unarmored torso in 4 instead of 5, at 660 a minute.
const better = [{ property: 'gpp_weapon_damage', kind: 'mul', value: 1.1 }, { property: 'gpp_weapon_firerate', kind: 'mul', value: 1.1 }];
const crafted = kills(forged({ dmg: { phys: 12 }, rate: 600 }, better)).rows[0][1][1];
assert.equal(crafted.shots, 4);
assert.ok(Math.abs(crafted.seconds - 180 / 660) < 1e-9);
assert.deepEqual(kills(forged({ dmg: { phys: 12 }, rate: 600 }, [])), p4);
assert.equal(kills(forged({ dmg: { energy: 75 } }, better)).rows[0][1][1].seconds, null); // charged: no rate
console.log('ok');
