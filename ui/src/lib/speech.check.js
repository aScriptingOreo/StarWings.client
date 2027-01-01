// node ui/src/lib/speech.check.js
import assert from 'node:assert/strict';
import { plan, spelled, words } from './speech.js';

assert.deepEqual(words('Hull 87 percent, E.S.P.'), ['hull', 'eighty', 'seven', 'percent', null, 'esp']);
assert.deepEqual(words('100 0 13.'), ['one', 'hundred', 'zero', 'thirteen']);
assert.deepEqual(plan('Route set.', { style: 'words', clips: ['route', 'set'] }), ['route', 'set']);
assert.equal(plan('Route to Lorville', { style: 'words', clips: ['route', 'to'] }), null);
assert.deepEqual(plan('Route set.', { style: 'lines', clips: ['route set'] }), ['route set']);
assert.equal(spelled('VT-0417-LA'), 'victor tango zero four one seven lima alpha');
assert.equal(spelled('Some Pilot'), null);
assert.deepEqual(plan('Route set.', { style: 'words', clips: ['route', 'set', 'route set'] }), ['route set']);
console.log('speech ok');
