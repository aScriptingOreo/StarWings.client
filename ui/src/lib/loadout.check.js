// node ui/src/lib/loadout.check.js [vehicles.json parts.json]: the loadout rules on a tiny fit, and, given
// real files, that every default module fits its port (or is the game's own uneditable pick).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { best, choices, every, facts, fits, slots, totals } from './loadout.js';

const parts = {
  gimbal: { text: { key: 'k', name: 'Gimbal' }, type: 'Turret', sub: 'GunTurret', size: 3, ports: [{ n: 'gun', min: 3, max: 3, t: [['WeaponGun', ['Gun']]], e: true, d: 'laser' }] },
  laser: { text: { key: 'k', name: 'Laser' }, type: 'WeaponGun', sub: 'Gun', size: 3, stats: { dmg: { energy: 40 }, rate: 600 } },
  cannon: { text: { key: 'k', name: 'Cannon' }, type: 'WeaponGun', sub: 'Gun', size: 3, stats: { dmg: { phys: 100 }, rate: 120 } },
  small: { text: { key: 'k', name: 'Small' }, type: 'WeaponGun', sub: 'Gun', size: 1, stats: { dmg: { phys: 1 }, rate: 60 } },
  blade: { text: { key: 'k', name: 'Blade' }, type: 'FlightController', size: 1, req: ['Ship_Blade'], stats: { scm: 200, rise: [2, 1, 2], fall: [2, 2, 2], spin: [50, 100, 40] } },
  turret: { text: { key: 'k', name: 'Turret' }, type: 'TurretBase', sub: 'MannedTurret', size: 4, ports: [{ n: 'g', min: 3, max: 3, t: [['WeaponGun', []]], d: 'cannon' }] },
  shield: { text: { key: 'k', name: 'Shield' }, type: 'Shield', size: 1, power: 3, stats: { hp: 1000, regen: 100 } },
};
const vehicle = {
  tags: ['Ship_Blade'],
  hull: 5000,
  ports: [
    { n: 'nose', min: 3, max: 3, t: [['Turret', ['GunTurret']], ['WeaponGun', ['Gun']]], e: true, d: 'gimbal', c: { gun: { d: 'cannon' } } },
    { n: 'blade', min: 1, max: 1, t: [['FlightController', []]], d: 'blade' },
    { n: 'top', min: 4, max: 4, t: [['TurretBase', []]], d: 'turret' },
    { n: 'shield', min: 1, max: 1, t: [['Shield', []]], e: true, d: 'shield' },
  ],
};

assert.ok(fits(parts.laser, vehicle.ports[0], vehicle));
assert.deepEqual(facts(parts.shield), [['Shield HP', '1,000'], ['Regen', '100 /s'], ['Power draw', '3']]);
assert.deepEqual(facts(null), []);
assert.ok(!fits(parts.small, vehicle.ports[0], vehicle), 'too small');
assert.ok(fits(parts.blade, vehicle.ports[1], vehicle));
assert.ok(!fits(parts.blade, vehicle.ports[1], { tags: [] }), 'blade needs the ship tag');
assert.deepEqual(choices(parts, vehicle.ports[0], vehicle).map(([id]) => id), ['cannon', 'gimbal', 'laser']);

// The vehicle's own default (cannon) holds while the gimbal stays; a new gimbal brings its own (laser).
let tree = slots(vehicle, parts);
assert.equal(tree[0].children[0].id, 'cannon');
let sum = totals(vehicle, tree);
assert.equal(sum.pilotDps, 200);
assert.equal(sum.crewDps, 200, 'turret guns are crew');
assert.equal(sum.shieldHp, 1000);
assert.equal(sum.accel.forward, 200 / 1 / 9.81);
tree = slots(vehicle, parts, { 'nose/gun': 'laser' });
assert.equal(totals(vehicle, tree).pilotDps, 400);
tree = slots(vehicle, parts, { nose: 'laser' });
assert.equal(tree[0].children.length, 0, 'a gun straight in the port');
assert.equal(totals(vehicle, slots(vehicle, parts, { shield: '' })).shieldHp, 0);

assert.equal(best([1, 3, 2], 'high'), 1);
assert.equal(best([1, 3, 2], 'low'), 0);
assert.equal(best([2, 2], 'high'), -1);
assert.equal(best([2, null], 'high'), -1);

const [vehiclesFile, partsFile] = process.argv.slice(2);
if (vehiclesFile) {
  const real = JSON.parse(readFileSync(partsFile, 'utf8')).parts;
  const { vehicles } = JSON.parse(readFileSync(vehiclesFile, 'utf8'));
  let ports = 0;
  const misfits = [];
  for (const ship of vehicles) {
    for (const node of every(slots(ship, real))) {
      ports += 1;
      if (node.port.e && node.part && !fits(node.part, node.port, ship)) misfits.push(`${ship.id} ${node.path} ${node.id}`);
    }
  }
  console.log(`${vehicles.length} vehicles, ${ports} ports, ${misfits.length} editable defaults that don't fit`);
  console.log(misfits.slice(0, 15).join('\n'));
  const gladius = vehicles.find((ship) => ship.id === 'aegs-gladius');
  if (gladius) console.log('gladius', JSON.stringify(totals(gladius, slots(gladius, real)), (key, value) => (key === 'stats' || key === 'ports' ? undefined : value)).slice(0, 900));
}
console.log('loadout ok');

// Hover card rows: the hovered module against the fitted one, empty rows dropped.
{
  const { brief, shown, versus } = await import('./loadout.js');
  const a = { type: 'Cooler', cool: 10, hp: 100, em: 5 };
  const b = { type: 'Cooler', cool: 14, hp: 80 };
  assert.deepEqual(versus(a, b).map((row) => [row.label, row.now, row.then]), [['Cooling', 10, 14], ['Hull HP', 100, 80], ['EM', 5, null]]);
  assert.deepEqual(versus(null, b).map((row) => row.label), ['Cooling', 'Hull HP']);
  // Mining gear: a factor reads as a change, and one that's missing as none.
  const focus = { type: 'MiningModifier', stats: { power: 0.85, window: 1.3 } };
  const surge = { type: 'MiningModifier', stats: { power: 1.5, resistance: 0.85, life: 15 } };
  assert.deepEqual(versus(focus, surge).map((row) => [row.label, shown(row.now, row.unit), shown(row.then, row.unit)]),
    [['Power', '-15 %', '+50 %'], ['Resistance', '0 %', '-15 %'], ['Window', '+30 %', '0 %'], ['Lasts', '–', '15 s']]);
  assert.equal(brief(surge), 'power +50 % · resistance -15 %');
  assert.equal(brief({ type: 'MiningModifier' }), '', 'packs from before say nothing');
  console.log('versus ok');
}
