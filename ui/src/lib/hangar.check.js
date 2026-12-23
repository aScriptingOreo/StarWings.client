// Run: node ui/src/lib/hangar.check.js
import assert from 'node:assert/strict';
import { best, CYCLE, phase } from './hangar.js';

const min = 60_000;
assert.deepEqual(phase(0, 0), { phase: 'open', left: 60 * min, lights: 5, next: CYCLE });
assert.deepEqual(phase(0, 59 * min), { phase: 'open', left: min, lights: 1, next: CYCLE });
assert.deepEqual(phase(0, 62 * min), { phase: 'reset', left: 3 * min, lights: 0, next: CYCLE });
assert.deepEqual(phase(0, 65 * min), { phase: 'charge', left: 120 * min, lights: 0, next: CYCLE });
assert.deepEqual(phase(0, 184 * min), { phase: 'charge', left: min, lights: 4, next: CYCLE });
assert.deepEqual(phase(0, CYCLE * 3 + min), phase(CYCLE * 3, CYCLE * 3 + min)); // any opening will do
assert.equal(phase(CYCLE, 0).phase, 'open'); // a mark in the future counts back
assert.equal(best([{ opened: 5, build: 'a' }, { opened: 9, build: 'b' }, null], 'a').opened, 5);
assert.equal(best([{ opened: 5, build: 'a' }], 'b'), null);
console.log('hangar ok');
