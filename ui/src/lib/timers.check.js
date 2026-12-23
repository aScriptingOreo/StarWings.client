// Run: node ui/src/lib/timers.check.js
import assert from 'node:assert/strict';
import { remaining, span } from './timers.js';
import { watcher } from './alerts.js';

const min = 60_000;
assert.equal(span('90'), 90 * min);
assert.equal(span('1h 20m'), 80 * min);
assert.equal(span('2d3h'), 51 * 60 * min);
assert.equal(span('1.5 hours'), 90 * min);
assert.equal(span('1:20:00'), 80 * min);
for (const none of ['', '0', 'soon', '20m later']) assert.equal(span(none), null, none);
assert.equal(remaining(65 * min + 9000, 0), '1:05:09');
assert.equal(remaining(51 * 60 * min, 0), '2d 3h');
assert.equal(remaining(5, 5), 'DONE');
// Done timers warn once, and only fresh ones.
const look = watcher();
const view = { local: {}, settings: {} };
const timers = [{ id: 'a', name: 'Refinery', ends: 1000 }, { id: 'b', name: 'Old', ends: -60_000 }];
assert.deepEqual(look(view, 500, { timers }), []);
assert.deepEqual(look(view, 1500, { timers }).map((plate) => plate.text), ['REFINERY DONE']);
assert.deepEqual(look(view, 20_000, { timers }), []);
console.log('timers ok');
