// Run: node ui/src/lib/finder.check.js
import assert from 'node:assert/strict';
import { cratesOf, index, lootOf, search, suggestions } from './finder.js';

const data = index({
  taken: 0,
  loot: { places: [['kareah', { key: '', name: 'Kareah' }, 'stanton', 'station'], ['stanton1', { key: '', name: 'Hurston' }, 'stanton', 'planet'], ['kareah2', { key: '', name: 'Kareah' }, 'stanton', 'station']], sources: [[[1, 9, 2]], [[0, 4, 4], [1, 3, 1], [2, 4, 3]]], crates: ['box', 'rack'], held: [[[1, 9]], [[0, 3], [1, 0.1]]] },
  shops: [
    ['Cubby Blast', 'Area 18', 'Stanton', 'stanton3_area18'],
    ['Grand Barter', 'Levski', 'Nyx', null],
  ],
  items: [
    { text: { key: '', name: '<EM1>Arclight</EM1> Pistol' }, kind: 'Personal weapon', maker: { key: '', name: 'Klaus & Werner' }, offers: [[0, 900, 0, 0, 1], [1, 800, 0, 0, 2]] },
    { text: { key: '', name: 'Gold' }, kind: 'Commodity', offers: [[0, 0, 5, 0, 1], [1, 0, 7, 0, 1]] },
    { text: { key: '', name: 'Arclight Trophy' }, kind: 'Miscellaneous', loot: [[0, 0.1], [1, 0.5]] },
  ],
});
const names = (found) => found.map((item) => item.name);
assert.deepEqual(data.items[0].offers.map((offer) => offer.buy), [800, 900]); // cheapest first
assert.deepEqual(data.items[1].offers.map((offer) => offer.sell), [7, 5]); // nothing to buy: best paying first
assert.deepEqual(names(search(data, 'arclight', [])), ['Arclight Pistol', 'Arclight Trophy']);
assert.deepEqual(names(search(data, 'klaus pistol', [])), ['Arclight Pistol']);
assert.deepEqual(names(search(data, 'arclight', [], 'shop')), ['Arclight Pistol']);
assert.deepEqual(names(search(data, 'arclight', [], 'loot')), ['Arclight Trophy']);
assert.deepEqual(lootOf(data, data.items[2]).map((spot) => [spot.where, spot.spots, spot.odds, spot.count]), [['Kareah', 4, 2, 2], ['Hurston', 9, 0.7, 1]]);
assert.deepEqual(lootOf(data, data.items[2], [{ kind: 'PLACE', value: 'Hurston' }]).map((spot) => spot.where), ['Hurston']);
assert.deepEqual(cratesOf(data, data.items[2]), ['box', 'rack']); // 3 × 0.5 beats 9 × 0.1 + 0.05
assert.deepEqual(cratesOf(data, data.items[1]), []);
assert.deepEqual(names(search(data, '', [{ kind: 'PLACE', value: 'Kareah' }])), ['Arclight Trophy']);
assert.deepEqual(names(search(data, 'Arclight  trophy', [])), ['Arclight Trophy']);
assert.equal(names(search(data, 'arclight trophy', []))[0], 'Arclight Trophy');
const levski = search(data, '', [{ kind: 'PLACE', value: 'Levski' }]);
assert.deepEqual(levski.map((item) => item.offers.length), [1, 1]);
assert.equal(search(data, '', [{ kind: 'SYSTEM', value: 'Pyro' }]).length, 0);
assert.ok(suggestions(data).some((entry) => entry.kind === 'MAKER' && entry.value === 'Klaus & Werner'));
console.log('finder ok');
