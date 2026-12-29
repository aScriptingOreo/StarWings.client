// node ui/src/lib/compass.check.js
import assert from 'node:assert/strict';
import { lay, near, ticks } from './compass.js';

assert.equal(near(2, 359), 362);
assert.equal(near(359, 361), 359);
assert.equal(near(359, 2), -1);
assert.equal(near(10, 725), 730);

assert.deepEqual(ticks(0).filter(({ at }) => Math.abs(at) <= 45).map(({ text }) => text), ['NW', '330', '345', 'N', '15', '30', 'NE']);
assert.equal(ticks(720).find(({ at }) => at === 720).text, 'N');

const mark = (id, angle, wide = 60) => ({ id, angle, wide });
const { on, left, right } = lay([mark('a', 350), mark('b', 352), mark('c', 90), mark('d', 200), mark('e', 353), mark('f', 351)], 0, 450);
assert.deepEqual(on.map(({ id, at, row }) => [id, at, row]), [['a', -10, 0], ['b', -8, 1], ['e', -7, 2], ['f', -9, null]]);
assert.deepEqual([left.map(({ id }) => id), right.map(({ id }) => id)], [['d'], ['c']]);
console.log('compass ok');
