// node ui/src/lib/compass.check.js
import assert from 'node:assert/strict';
import { blur, climb, off, sure } from './compass.js';

assert.deepEqual([off(10, 350), off(350, 10), off(90, 90), off(725, 0)], [20, -20, 0, 5]);

// Good to the metre once typed, then a tenth of the way flown; from a named place never better than its size.
const typed = { place: 'stanton1@1,2', flown: 0 };
assert.deepEqual([blur(typed), blur({ ...typed, flown: 5000 }), blur({ place: 'Lorville', flown: 5000 }), blur({ place: 'Lorville', flown: 90_000 }), blur(null)], [0, 500, 2000, 9000, 2000]);
assert.deepEqual([sure(50, typed), sure(20_000, null), sure(5000, null), sure(20_000, { place: 'Lorville', flown: 90_000 })], [true, true, false, false]);

const flies = (speed, verticalSpeed) => climb({ speed, verticalSpeed });
assert.deepEqual([flies(100, 50), flies(100, -100), flies(100, 0)].map(Math.round), [30, -90, 0]);
assert.equal(Math.round(flies(100, 101)), 90); // both are rounded on their own
assert.deepEqual([flies(5, -5), flies(100, null), climb(undefined)], [null, null, null]);
console.log('compass ok');
