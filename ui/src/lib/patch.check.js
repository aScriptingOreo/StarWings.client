// node ui/src/lib/patch.check.js
import assert from 'node:assert/strict';
import { change, rows, version } from './patch.js';

assert.equal(version('sc-alpha-5.0.0.13468618'), '5.0.0');
assert.deepEqual(change(['dmg.phys', 10, 12.5]), { field: 'dmg phys', from: '10', to: '12.5' });
assert.deepEqual(change(['places', ['Yela', 'Ita'], ['Ita', 'Wala']]), { field: 'places', more: ['Wala'], less: ['Yela'] });
assert.deepEqual(change(['aUEC', null, 5000]), { field: 'aUEC', from: 'none', to: '5,000' });
assert.deepEqual(change(['size', [1, 2], [1, 3]]).to, '1, 3');
const listed = rows({ added: ['A', 'A'], removed: ['B'], changed: [['C', [['hp', 1, 2]]]] });
assert.deepEqual(listed.map((row) => [row.kind, row.name, row.times]), [['CHANGED', 'C', 1], ['NEW', 'A', 2], ['GONE', 'B', 1]]);
console.log('patch ok');
