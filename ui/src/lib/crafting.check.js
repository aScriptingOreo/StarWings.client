// `node ui/src/lib/crafting.check.js`: the crafting math against hand-worked numbers.
import assert from 'node:assert/strict';
import { applied, blended, craft, everywhere, modifierAt, totals, needs } from './crafting.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

// Linear multiplier: recoil 1.4 at 0 → 0.6 at 1000.
near(modifierAt([[0, 1000, 'mul', 1.4, 0.6]], 0).value, 1.4);
near(modifierAt([[0, 1000, 'mul', 1.4, 0.6]], 750).value, 0.8);
// Piecewise steps (power generation): −1 below 400, 0 to 899, +1 from 900; 500/501 gaps snap.
const steps = [[0, 399, 'add', -1, -1], [400, 899, 'add', 0, 0], [900, 1000, 'add', 1, 1]];
assert.equal(modifierAt(steps, 100).value, -1);
assert.equal(modifierAt(steps, 650).value, 0);
assert.equal(modifierAt(steps, 950).value, 1);
near(modifierAt([[0, 500, 'mul', 0.9, 1], [501, 1000, 'mul', 1, 1.1]], 500.5).value, 1);

// A two-slot recipe, the Boneyard rifle's frame and lenses.
const cost = {
  text: { name: 'Aspects' }, count: 2, modifiers: [], options: [
    { text: { name: 'Frame' }, count: 1, modifiers: [{ property: 'recoil', ranges: [[0, 1000, 'mul', 1.4, 0.6]] }],
      options: [{ kind: 'resource', text: { name: 'Corundum' }, quantity: 0.04, minQuality: 0 }] },
    { text: { name: 'Lenses' }, count: 1, multiplier: 2, modifiers: [{ property: 'damage', ranges: [[0, 1000, 'mul', 0.925, 1.075]] }],
      options: [{ kind: 'item', text: { name: 'Dolivine' }, quantity: 1, minQuality: 0 }] },
  ],
};
const out = craft(cost, { '0.0': 1000, '1.0': 0 });
near(out.result.find((r) => r.property === 'recoil').value, 0.6);
near(out.result.find((r) => r.property === 'damage').value, 0.925);
assert.equal(out.materials[1].quantity, 2); // the slot's quantity multiplier
near(craft({ ...cost.options[0], options: [{ ...cost.options[0].options[0], multiplier: 1.15 }] }).materials[0].quantity, 0.046);
assert.equal(craft(cost).slots[0].quality, 500); // default quality

// Pick 1 of 2 materials; slot quality is the weighted mean of what's in it.
const choice = { text: { name: 'Slot' }, count: 2, modifiers: [{ property: 'x', ranges: [[0, 1000, 'mul', 0, 1]] }], options: [
  { kind: 'resource', text: { name: 'A' }, quantity: 1, minQuality: 0 },
  { kind: 'resource', text: { name: 'B' }, quantity: 3, minQuality: 0 },
  { kind: 'resource', text: { name: 'C' }, quantity: 1, minQuality: 0 },
] };
near(craft(choice, { 0: 200, 1: 600 }).slots[0].quality, 500);
near(craft(choice, { 0: 200, 2: 800 }, { '': [0, 2] }).slots[0].quality, 500);
assert.deepEqual(totals([...out.materials, ...out.materials]).map((m) => m.quantity), [0.08, 4]);
// Best case and crafted values.
near(craft(cost, everywhere(cost, 1000)).result.find((r) => r.property === 'damage').value, 1.075);
near(applied(72.99, { kind: 'mul', value: 1.05 }), 76.6395);
assert.equal(applied(20, { kind: 'add', value: -1 }), 19);
assert.equal(applied(undefined, { kind: 'mul', value: 2 }), null);
assert.equal(craft(cost).materials[0].slotPath, '0');
// Shopping list: amounts add up across items, the pickiest quality wins.
const wants = needs([{ count: 2, materials: out.materials }, { count: 1, materials: craft(cost, { '0.0': 300 }).materials }]);
assert.deepEqual(wants.map((one) => [one.text.name, +one.quantity.toFixed(3), one.quality]), [['Corundum', 0.12, 1000], ['Dolivine', 6, 500]]);
// Lots of one material average by quantity: 0.06 at 900 and 0.02 at 500.
assert.equal(blended([{ quantity: 0.06, quality: 900 }, { quantity: 0.02, quality: 500 }]).quality, 800);
near(blended([{ quantity: 0.06, quality: 900 }, { quantity: 0.02, quality: 500 }]).quantity, 0.08);
assert.deepEqual(blended([{ quantity: 0, quality: 900 }]), { quantity: 0, quality: null });
console.log('crafting math ok');
