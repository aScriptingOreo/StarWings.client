// node ui/src/lib/pay.check.js
import assert from 'node:assert/strict';
import { counted, hourly } from './pay.js';

const MINUTE = 60_000;
const run = (...looks) => looks.reduce((pay, [minute, balance]) => counted(pay, balance, 1e12 + minute * MINUTE), null);
assert.equal(run([0, 0], [1, null]), null, 'nothing before the game says a balance');
assert.equal(hourly(run([0, 1000], [1, 5000])), null, 'too early');
const steady = [...Array(31).keys()].map((minute) => [minute, 1000 + (minute >= 10 ? 60_000 : 0) - (minute >= 20 ? 10_000 : 0)]);
const pay = run(...steady);
assert.deepEqual([pay.earned, pay.spent, pay.played / MINUTE, hourly(pay)], [60_000, 10_000, 30, 100_000]);
const back = counted(counted(counted(pay, 0, pay.seen + MINUTE), 51_000, pay.seen + 9 * MINUTE), 52_000, pay.seen + 10 * MINUTE);
assert.deepEqual([back.earned, back.spent, back.played / MINUTE], [61_000, 10_000, 31], 'a loading screen costs no time and is no spending');
assert.equal(counted(pay, 900, pay.seen + 200 * MINUTE).spent, 0, 'the next evening counts anew');
console.log('pay ok');
