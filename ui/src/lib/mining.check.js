// node ui/src/lib/mining.check.js [mining.json]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { versus } from './loadout.js';
import { asPart, best, craftedId, describe, firing, gearOf, grade, indexed, owned, placesOf, reach, refit, rocksAt, stockRig, usableRig, verdict, worst } from './mining.js';

const near = (a, b, off = 1e-6) => assert.ok(Math.abs(a - b) <= off, `${a} is not ${b}`);
const text = (name) => ({ key: '', name });
const gold = { roll: [501, 1000, 500, 163], pyro: [501, 1000, 500, 173], bands: [[0, 264], [400, 553], [600, 644], [700, 786], [800, 864], [900, 916], [950, 959], [999, 1000]] };
const data = indexed({
  elements: [{ id: 'au', text: text('Gold'), resistance: 0.5, instability: 550, quality: gold }, { id: 'fe', text: text('Iron'), resistance: -0.4, instability: 50 }],
  deposits: [
    { id: 'gold', text: text('Gold'), modes: ['ship'], parts: [{ element: 'au', min: 5, max: 11, probability: 1, quality: 1 }, { element: 'au', min: 28, max: 78, probability: 1, quality: 0.49 }] },
    { id: 'iron', text: text('Iron'), modes: ['ship'], parts: [{ element: 'fe', min: 9, max: 15, probability: 1 }, { element: 'au', min: 1, max: 2, probability: 0.5 }] },
  ],
  locations: [
    { id: 'moon', at: 'moon', system: 'pyro', text: text('Moon'), barren: [{ name: 'Acidic', none: ['iron'] }], groups: [{ name: 'SpaceShip_Mineables', deposits: [{ composition: 'iron', share: 0.6 }, { composition: 'gold', share: 0.4 }] }] },
    { id: 'lagrange_a', text: text('L'), groups: [{ name: 'SpaceShip_Mineables', deposits: [{ composition: 'gold', share: 1 }] }] },
  ],
  lasers: [
    { id: 'hofstede', text: text('Hofstede-S2 Mining Laser'), power: 4060, resist: 0.7, slots: 2, size: 2 },
    { id: 'arbor', text: text('Arbor MH2 Mining Laser'), power: 2900, resist: 1.25, slots: 2, size: 2 },
  ],
  modules: [{ id: 'surge', text: text('Surge Module'), power: 1.5, resist: 0.85, seconds: 15 }, { id: 'rieger', text: text('Rieger Module'), power: 1.25 }],
  gadgets: [{ id: 'sabir', text: text('Sabir'), resist: 0.5 }],
  rigs: [{ id: 'mole', text: text('MOLE'), heads: [1, 2, 3].map(() => ({ stock: 'arbor', fits: ['arbor', 'hofstede'] })) }],
});

// Where an ore is.
assert.deepEqual(placesOf(data, 'Gold').map((place) => [place.id, place.best]), [['lagrange_a', 1], ['moon', 0.7]]);
// Thick beats likely, but only among the same kind of place and mode.
const lying = (id, probability, share, rock = 'gold', name = 'SpaceShip_Mineables') => ({ id, text: text(id), groups: [{ name, probability, deposits: [{ composition: rock, share }] }] });
const spread = (...locations) => placesOf(indexed({ elements: data.elements, deposits: [...data.deposits, { ...data.deposits[0], id: 'goldasteroid' }], locations }), 'Gold').map(({ id, space, rich }) => [id, space, rich]);
assert.deepEqual(spread(lying('thin', 0.1, 0.5, 'goldasteroid'), lying('thick', 0.4, 0.25, 'goldasteroid'), lying('moon', 4, 0.25), lying('planet', 8, 0.25), lying('cave', 25, 0.1, 'gold', 'FPS_Mineables')), [
  ['planet', false, 1], ['cave', false, 1], ['moon', false, 0.5], ['thick', true, 1], ['thin', true, 0.5],
]);
assert.deepEqual(spread(lying('thin', undefined, 0.2), lying('thick', 9, 0.1)), [['thin', false, null], ['thick', false, null]]); // older packs: by chance
const [field] = rocksAt(data, 'moon');
assert.deepEqual(field.modes[0].rocks.map((rock) => [rock.name, rock.not, rock.resistance]), [['Iron', ['Acidic'], 0.5], ['Gold', [], 0.5]]);
assert.equal(field.modes[0].rocks[1].ores[0].grades.length, 2);

// Quality: bands add up to one, the poor part stays under half, Pyro rolls better.
const rich = grade(gold, 'stanton');
near(rich.odds.reduce((sum, band) => sum + band.chance, 0), 1, 0.005);
assert.deepEqual([rich.least, rich.most, rich.odds[0].value], [501, 1000, 553]);
near(rich.odds[0].chance, 0.4604 / 1, 0.01); // P(500 < x < 600) of a half normal of 163, cut at 1000
assert.deepEqual([grade(gold, 'stanton', 0.49).most, grade(gold, 'stanton', 0.49).odds.map((band) => band.value)], [490, [264, 553]]);
const high = (system) => grade(gold, system).odds.filter((band) => band.value >= 864).reduce((sum, band) => sum + band.chance, 0);
assert.ok(high('pyro') > high('stanton'));
assert.deepEqual(grade(undefined, 'stanton').odds, []);

// Breaking: the worked example players' calculators show (three Hofstede S2, two Surge each, 15% resistance).
const example = { ship: 'mole', heads: [1, 2, 3].map(() => ({ laser: 'hofstede', modules: ['surge', 'surge'] })), gadget: '', own: [] };
near(reach(data, example, 0.15), 126630, 10);
near(reach(data, example, 0, false), 3 * 4060 * 5);
const stock = stockRig(data, 'mole');
near(reach(data, stock, 0.5), 3 * 2900 * 5 * (1 - 0.625));
const ask = (rig, mass, resistance = 0.5) => verdict(data, rig, resistance, mass).state;
assert.equal(ask(stock, 5000), 'yes');
assert.equal(ask(stock, 16000), 'tight');
assert.equal(ask(stock, 20000), 'buy');
// Gear counts per piece: one Hofstede goes into one head, not all three.
assert.equal(ask({ ...stock, own: ['hofstede', 'sabir'] }, 40000), 'buy');
assert.equal(ask({ ...stock, own: ['hofstede', 'hofstede', 'hofstede', 'sabir'] }, 40000), 'swap');
const mixed = best(data, 'mole', 0.5, owned({ ...stock, own: ['hofstede', 'surge', 'sabir'] }));
assert.equal(describe(data, mixed.rig), 'Hofstede-S2 with Surge; 2 × Arbor MH2; Sabir on the rock');
// A rock takes one gadget, however many you own.
const sabirs = (count) => best(data, 'mole', 0.5, owned({ ...stock, own: Array(count).fill('sabir') })).mass;
near(sabirs(3), sabirs(1));
near(sabirs(1), 3 * 2900 * 5 * (1 - 0.5 * 1.25 * 0.5));
const refitted = refit(data, { ...stock, own: ['hofstede', 'surge', 'surge'] }, { ...mixed.rig, gadget: '' });
assert.deepEqual(refitted.own.sort(), ['arbor', 'surge']);
assert.equal(ask(example, 60000), 'timed');
assert.equal(ask(stock, 1e6), 'no');
// Only lasers that are on count, each with its own fit.
const off = (head) => ({ ...head, off: true });
const [arbor] = stock.heads;
const [strong] = example.heads;
const solo = { ...stock, heads: [arbor, off(arbor), off(arbor)] };
near(reach(data, solo, 0.5), reach(data, stock, 0.5) / 3);
assert.deepEqual([ask(solo, 5000), ask(solo, 10000), verdict(data, solo, 0.5, 10000).more], ['tight', 'crew', [1]]);
assert.deepEqual(verdict(data, { ...stock, heads: [arbor, off(arbor), off(strong)] }, 0.5, 20000).more, [2]); // the strongest idle one
assert.deepEqual(verdict(data, solo, 0.5, 16000).more, [1, 2]);
near(verdict(data, solo, 0.5).limits.all, reach(data, stock, 0.5));
assert.equal(ask({ ...solo, own: ['hofstede', 'sabir'] }, 30000), 'buy');
// Refitting the one that's on, wherever it sits, leaves the others with what it didn't take.
const next = { ship: 'mole', heads: [{ laser: 'hofstede', modules: ['surge'] }], gadget: '' };
const shifted = refit(data, { ...stock, heads: [off({ laser: 'hofstede', modules: ['surge'] }), arbor, off(arbor)] }, next);
assert.deepEqual(shifted.heads.map((head) => [head.laser, ...head.modules, head.off ?? false].join()), ['arbor,true', 'hofstede,surge,false', 'arbor,true']);
assert.deepEqual(shifted.own, []);
assert.equal(usableRig(data, shifted).heads[0].off, true);
assert.equal(verdict(data, stock, 0.5).state, null);
assert.equal(describe(data, best(data, 'mole', 0.5).rig), '3 × Hofstede-S2, each with 2 × Surge; Sabir on the rock');
assert.equal(worst(data, 'Gold'), 0.5);
assert.equal(worst(data, 'Nothing'), null);

// OPTIMIZE: the refitted rig breaks what `best` promised.
for (const rig of [stock, solo, { ...solo, own: ['hofstede', 'surge', 'sabir'] }]) for (const pool of [null, owned(rig)]) {
  const top = best(data, 'mole', 0.5, pool, firing(rig).length);
  near(reach(data, refit(data, rig, top.rig), 0.5), top.mass);
}

// Crafted lasers: quality scales their power, each is a piece of its own.
const slot = (name) => ({ text: text(name), modifiers: [{ property: 'gpp_weapon_damage', ranges: [[0, 1000, 'mul', 0.8, 1.2]] }], options: [{ kind: 'resource', text: text(name) }] });
const recipe = { blueprints: [{ id: 'bp_hofstede', text: { key: 'hof', name: 'Hofstede-S2 Mining Laser' }, cost: { options: [{ text: text('Frame'), modifiers: [], options: [] }, slot('Sadaryx'), slot('Copper')] } }] };
const made = indexed({ ...data, lasers: data.lasers.map((laser) => (laser.id === 'hofstede' ? { ...laser, text: { ...laser.text, key: 'hof' } } : { ...laser, text: { ...laser.text, key: 'arb' } })) }, recipe);
const top = craftedId(made.byGear.get('hofstede'), 1000);
assert.equal(top, 'hofstede@1000,1000');
near(gearOf(made, top).power, 4060 * 1.44);
near(gearOf(made, 'hofstede@500,500').power, 4060);
near(gearOf(made, 'hofstede@1000,0').power, 4060 * 0.96);
assert.equal(gearOf(made, 'hofstede@900,850').text.name, 'Hofstede-S2 Q900/850 Mining Laser');
assert.equal(craftedId(made.byGear.get('arbor'), 1000), 'arbor'); // no recipe, nothing to craft
assert.equal(gearOf(made, 'gone@900'), undefined);
const mine = { ...stock, own: [top, 'hofstede'] };
const mineTop = best(made, 'mole', 0.5, owned(mine));
assert.equal(describe(made, mineTop.rig), 'Hofstede-S2 Q1000; Hofstede-S2; Arbor MH2');
near(reach(made, refit(made, mine, mineTop.rig), 0.5), mineTop.mass);
assert.deepEqual(refit(made, mine, mineTop.rig).own, ['arbor', 'arbor']);
assert.deepEqual(usableRig(made, { ship: 'mole', heads: [{ laser: top }, { laser: 'gone@5' }], own: [top] }).heads.map((head) => head.laser), [top, 'arbor', 'arbor']);
const { limits } = verdict(made, stock, 0.5);
const heavy = verdict(made, stock, 0.5, (limits.any + limits.crafted) / 2);
assert.equal(heavy.state, 'craft');
const needed = (quality) => best(made, 'mole', 0.5, null, 3, quality).mass;
assert.ok(needed(heavy.quality) >= (limits.any + limits.crafted) / 2 && needed(heavy.quality - 10) < (limits.any + limits.crafted) / 2, heavy.quality);
assert.equal(verdict(made, stock, 0.5, limits.crafted + 1).state, 'no');

// Hover cards: gear side by side, by what it changes.
const against = (now, then) => Object.fromEntries(versus(now && asPart(data.byGear.get(now)), asPart(data.byGear.get(then))).map((row) => [row.label, [row.now, row.then].map((value) => value && Math.round(value * 10) / 10)]));
assert.deepEqual(against('arbor', 'hofstede'), { Power: [2900, 4060], 'Module slots': [2, 2], Resistance: [25, -30] });
assert.deepEqual(against(null, 'surge'), { Power: [null, 50], Resistance: [null, -15], Lasts: [null, 15] });

// A remembered rig loses what's gone.
assert.deepEqual(usableRig(data, { ship: 'mole', heads: [{ laser: 'old', modules: ['surge'] }], gadget: 'gone', own: ['surge', 'gone'] }), {
  ship: 'mole', heads: [{ laser: 'arbor', modules: ['surge'] }, { laser: 'arbor', modules: [] }, { laser: 'arbor', modules: [] }], gadget: '', own: ['surge'],
});
assert.equal(usableRig(data, { ship: 'sold' }), null);

if (process.argv[2]) {
  const real = indexed(JSON.parse(readFileSync(process.argv[2])));
  const started = performance.now();
  for (const rig of real.rigs) {
    assert.equal(new Set(rig.heads.map((head) => head.fits.join())).size, 1, rig.id);
    const top = best(real, rig.id, 0.95);
    console.log(rig.text.name.padEnd(28), 'stock', Math.round(reach(real, stockRig(real, rig.id), 0.95)), 'best', Math.round(top.mass), describe(real, top.rig));
  }
  console.log(Math.round(performance.now() - started), 'ms');
  // Owning a few of everything is the slowest question.
  const all = [...real.lasers, ...real.modules, ...real.gadgets].map((item) => item.id);
  for (const times of [1, 2, 3]) for (const resistance of [0, 0.5, 0.95]) {
    const from = performance.now();
    const top = best(real, 'argo-mole', resistance, new Map(all.map((id) => [id, times])));
    const took = performance.now() - from;
    console.log(`${times} of each at ${resistance}:`, Math.round(top.mass), describe(real, top.rig), `${Math.round(took)} ms`);
    assert.ok(took < 1000, `best took ${Math.round(took)} ms`);
  }
  for (const { modes } of rocksAt(real, 'stanton1')) for (const { mode, rocks } of modes) console.log(mode, rocks.map((rock) => `${rock.name} ${Math.round(rock.share * 100)}% r${rock.resistance} not ${rock.not}`).join('; '));
  for (const ore of ['Gold (Ore)', 'Quantainium (Raw)']) for (const space of [false, true])
    console.log(ore, space ? 'SPACE' : 'GROUND', placesOf(real, ore).filter((place) => place.space === space).map((place) => `${place.name} ${Math.round(place.best * 100)}% x${place.rich.toFixed(2)}`).join(', '));
  // Every place is one kind: what floats has ship rocks only, a body has all three.
  for (const place of real.locations) assert.equal(place.groups.length === 1, place.groups[0].deposits.some(({ composition }) => composition.includes('asteroid')), place.id);
  console.log(JSON.stringify(rocksAt(real, 'stanton3b')[0].modes[0].rocks[0], null, 0).slice(0, 900));
}
console.log('mining ok');
