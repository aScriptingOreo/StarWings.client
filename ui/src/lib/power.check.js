// node ui/src/lib/power.check.js [vehicles.json parts.json]: the power rules on a tiny ship, and, given real files,
// what erkul.games' calculator showed for five stock ships on game build 13486822 (read off its screen, 2026-12-30).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { every, slots } from './loadout.js';
import { auto, columns, duel, generated, gun, pierce, press, settle, simulate } from './power.js';

const near = (a, b, share = 0.002) => Math.abs(a - b) <= Math.abs(b) * share + 1e-9;
const text = { key: 'k', name: 'Part' };
const steps = [[1, 0.7], [2, 0.85], [3, 1]];
const parts = {
  plant: { text, type: 'PowerPlant', size: 1, gen: 10, em: 1000, cooled: true },
  gun: { text, type: 'WeaponGun', size: 3, power: 2, em: 100, stats: { dmg: { energy: 100 }, rate: 60, cap: 10, regen: 2, regenDelay: 1 } },
  shield: { text, type: 'Shield', size: 1, power: 3, minPower: 0.333, em: 300, cooled: true, ranges: steps, stats: { hp: 1000, regen: 100, resist: [[0, 0.5]], absorb: [[0, 0.8], [1, 1]] } },
  cooler: { text, type: 'Cooler', size: 1, power: 3, minPower: 0.333, cool: 20, ir: 1000, em: 90, ranges: steps },
  drive: { text, type: 'QuantumDrive', size: 1, power: 2, minPower: 1, em: 5000, cooled: true, stats: { speed: 1 } },
  armor: { text, type: 'Armor', size: 1, hp: 100, stats: { sig: [2, 2, 2], deflect: { phys: 15, energy: 5 }, dmg: { phys: 1, energy: 1 }, own: { phys: 1, energy: 1 } } },
};
const ship = { vital: 500, cs: [10, 20, 30], ports: Object.keys(parts).map((id) => ({ n: id, max: 3, t: [[parts[id].type, []]], d: id })) };
const tree = slots(ship, parts);

const list = columns(ship, tree);
assert.deepEqual(list.map((column) => [column.id, column.min, column.max, column.off]), [['weapons', 1, 2, false], ['shields', 1, 3, false], ['quantum', 2, 2, true], ['cooler:cooler', 1, 3, false]]);
assert.deepEqual(auto(list, 10), { weapons: 2, shields: 3, quantum: 0, 'cooler:cooler': 2 }, 'as few cooler pips as keep up with the heat');
const nav = simulate(ship, tree, { nav: true });
assert.deepEqual([nav.pips.weapons, nav.pips.shields, nav.pips.quantum], [0, 0, 2], 'NAV: drive on, guns and shields off');
assert.equal(nav.total.sustained, 0);
assert.equal(nav.shield.on, false);

// Pips the player set: held to what the columns take.
assert.deepEqual(settle(list, 10, { weapons: 9, shields: 1, quantum: 2 }), { weapons: 2, shields: 1, quantum: 0, 'cooler:cooler': 0 });
assert.deepEqual([press(list[0], 2, 2), press(list[0], 0, 2), press(list[0], 1, 1), press({ min: 2, max: 5 }, 2, 1)], [1, 2, 0, 0]);

const sim = simulate(ship, tree, { pips: { weapons: 1, shields: 2, 'cooler:cooler': 3 } });
assert.equal(sim.share, 0.5);
assert.deepEqual([sim.guns[0].rounds, sim.guns[0].fire, sim.guns[0].rest], [5, 5, 6], 'half the power: half the rounds, refilled half as fast');
assert.ok(near(sim.guns[0].sustained, (100 * 5) / 11));
assert.ok(near(sim.shield.strength, (2 / 3) * 0.85));
assert.equal(sim.load, 8 / 20);
assert.ok(near(sim.ir, 1000 * 0.4 * 2));
assert.ok(near(sim.em, (1000 * 0.6 + 100 / 2 + 300 * (2 / 3) + 90) * 2));
assert.deepEqual(sim.cs, [20, 40, 60]);
assert.equal(generated([{ gen: 24, size: 3 }, { gen: 24, size: 3 }]), 30);
assert.equal(generated([20, 20, 20].map((gen) => ({ gen, size: 2 }))), 33);
assert.equal(generated([{ gen: 23, size: 3 }, { gen: 24, size: 3 }]), 30);

// Overheating guns fire until hot, then wait.
const hot = gun({ stats: { dmg: { phys: 10 }, rate: 600, overheat: 9, fix: 1 } });
assert.ok(near(hot.sustained, 90));

// Shields stop energy whole and let a fifth of ballistic damage by; armour turns away the weak.
const slug = gun({ stats: { dmg: { phys: 200 }, rate: 60 } });
const beam = gun({ stats: { dmg: { energy: 200 }, rate: 60 } });
const full = simulate(ship, tree);
assert.ok(near(pierce(slug, full).through, 200 * 0.2 * 0.5));
assert.equal(pierce(slug, full).pierces, true);
assert.equal(pierce(beam, full).pierces, false);
assert.equal(pierce(beam, full, false).pierces, true);
const bare = { ...full, shield: null };
const fight = duel([slug], bare, ship);
assert.ok(near(fight.kill, 2.5, 0.05), `500 HP at 200 a second: ${fight.kill}`);
assert.equal(fight.shield, 0);
assert.equal(duel([], bare, ship).kill, null);

const [vehiclesFile, partsFile] = process.argv.slice(2);
if (vehiclesFile) {
  const real = JSON.parse(readFileSync(partsFile, 'utf8')).parts;
  const { vehicles } = JSON.parse(readFileSync(vehiclesFile, 'utf8'));
  // Pips as erkul dealt them; `c` its coolers'. Signatures it cuts to 0.1k; ours may be 1.5% off.
  const seen = {
    'aegs-avenger-stalker': [{ weapons: 4, engines: 2, shields: 2, radar: 3, life: 1, c: [2, 0] }, { make: 14, alpha: 1167, sustained: 2750, burst: 4593, missiles: 15386, shield: 5250, regen: 1108, em: 10050, ir: 4450, cs: 8950, aim: 1001, load: 0.99 }],
    'aegs-gladius': [{ weapons: 3, engines: 1, shields: 6, radar: 2, life: 1, c: [2, 1] }, { make: 16, alpha: 276, sustained: 2313, burst: 4035, missiles: 29792, shield: 7414, regen: 1565, em: 13850, ir: 5850, cs: 9750, aim: 949, load: 0.88 }],
    'drak-cutlass-black': [{ weapons: 5, shields: 3, life: 1, radar: 5, engines: 1 }, { make: 18, alpha: 553, sustained: 4723, burst: 8071, missiles: 96040, shield: 6912, regen: 1778, cs: 13750, aim: 1542 }],
    'aegs-vanguard': [{ weapons: 6, engines: 2, shields: 7, radar: 1, life: 1, c: [3, 0] }, { make: 20, alpha: 4511, sustained: 6811, burst: 9625, missiles: 60172, shield: 20276, regen: 4270, em: 23350, ir: 7850, aim: 1268, load: 0.975 }],
    'aegs-hammerhead-gs': [{ weapons: 10, engines: 1, shields: 10, radar: 3, life: 1, c: [3, 2] }, { make: 30, alpha: 4232, sustained: 28313, burst: 52899, missiles: 229320, shield: 253440, regen: 13042, em: 38550, ir: 9050, cs: 39350, aim: 2425, load: 0.99 }],
  };
  for (const [id, [given, want]] of Object.entries(seen)) {
    const vehicle = vehicles.find((other) => other.id === id);
    const nodes = slots(vehicle, real);
    let cooler = 0;
    const pips = Object.fromEntries(columns(vehicle, nodes).map((column) => [column.id, column.kind === 'cooler' ? (given.c?.[cooler++] ?? 0) : (given[column.kind] ?? 0)]));
    const out = simulate(vehicle, nodes, { pips });
    const missiles = [...every(nodes)].filter(({ part }) => part?.type === 'Missile').reduce((all, { part }) => all + Object.values(part.stats.dmg).reduce((a, b) => a + b, 0), 0);
    const got = { make: out.make, ...out.total, missiles, shield: out.shield.hp, regen: out.shield.regen, em: out.em, ir: out.ir, cs: Math.max(...out.cs), aim: out.aim, load: out.load };
    for (const [key, value] of Object.entries(want)) assert.ok(near(got[key], value, 0.015), `${id} ${key}: ${got[key]} against erkul's ${value}`);
  }
  // Every vehicle's own numbers hold together, dealt by us.
  let hotShips = 0;
  for (const vehicle of vehicles.filter((other) => other.ports)) {
    const out = simulate(vehicle, slots(vehicle, real));
    for (const [key, value] of Object.entries({ em: out.em, ir: out.ir, ...out.total })) assert.ok(Number.isFinite(value), `${vehicle.id} ${key} ${value}`);
    if (out.make && out.spent > out.make) console.log('more pips than power', vehicle.id, out.spent, out.make);
    if (out.load > 1) hotShips += 1;
  }
  console.log(`five ships match erkul; ${hotShips} stock vehicles run hotter than they cool`);
}
console.log('power ok');
