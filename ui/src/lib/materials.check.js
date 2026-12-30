import assert from 'node:assert/strict';
import { asked, atLeast, catalogue, known, qualitiesOf, requested, uses } from './materials.js';

const leaf = (name, quantity, minQuality = 1, kind = 'resource') => ({ kind, text: { name }, quantity, minQuality });
const slot = (name, property, ...options) => ({ text: { name }, count: 1, modifiers: property ? [{ property, ranges: [[0, 1000, 'mul', 0.9, 1.1]] }] : [], options });
const recipe = (id, ...options) => ({ id, text: { name: id }, category: 'Guns', cost: { text: { name: '' }, count: options.length, modifiers: [], options } });
const crafting = { blueprints: [recipe('A', slot('Frame', 'hp', leaf('Gold', 2, 500)), slot('Barrel', 'dmg', leaf('Gold', 1))), recipe('B', slot('Frame', null, leaf('Hadanite', 3, 0, 'item')))] };
const roll = { roll: [0, 1000, 500, 150], bands: [[0, 300], [400, 600], [800, 900]] };
const mining = { elements: [{ text: { name: 'Gold (Ore)' }, refined: { name: 'Gold' }, quality: roll }, { text: { name: 'Inert' } }] };

const all = catalogue(crafting, mining);
assert.deepEqual([...all.keys()], ['gold', 'hadanite']);
const gold = known(all, ' GOLD ');
assert.deepEqual([gold.name, gold.unit, gold.recipes, gold.asks, gold.steps], ['Gold', ' SCU', 1, 500, [300, 600, 900]]);
assert.deepEqual([known(all, 'Hadanite').unit, known(all, 'Hadanite').odds], ['×', null]);
assert.ok(Math.abs(atLeast(gold.odds.stanton, 0) - 1) < 1e-6);
assert.ok(atLeast(gold.odds.stanton, 900) < 0.05);

assert.deepEqual(uses(crafting, 'gold').map(({ id, quantity, minQuality, stats }) => [id, quantity, minQuality, stats]), [['A', 3, 500, ['hp', 'dmg']]]);
const [a] = crafting.blueprints;
assert.deepEqual(asked(a, { qty: 2 }).map((one) => [one.quantity, one.quality]), [[4, 500], [2, 0]]);
assert.deepEqual(asked(a, { quality: 700 }).map((one) => one.quality), [700, 700]);
assert.deepEqual(asked(a, { quality: 700, parts: { '0.0': 100, '1.0': 900 } }).map((one) => one.quality), [500, 900]);
assert.deepEqual(qualitiesOf({ quality: 700 }, a), { '0.0': 700, '1.0': 700 });
assert.deepEqual(qualitiesOf({ quality: null, parts: null }, a), {});
const recipes = new Map(crafting.blueprints.map((one) => [one.id, one]));
const lines = requested([{ id: '1', item: 'A', qty: 2, state: 'open', quality: 700 }, { id: '2', item: 'A', qty: 9, state: 'done' }, { id: '3', item: 'gone', state: 'open' }], recipes);
assert.deepEqual(lines.map(({ item, qty, quality }) => [item, qty, quality]), [['Gold', 6, 700]]);
console.log('materials ok');
