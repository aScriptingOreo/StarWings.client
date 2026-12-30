// node ui/src/lib/grid.check.js
import assert from 'node:assert/strict';
import { pitch, snap } from './grid.js';

for (const room of [1080, 1440, 1920, 2560, 3440]) {
  const half = room / 2 / pitch(room);
  assert.ok(Math.abs(half - Math.round(half)) < 1e-9, `${room}: the middle is a line`);
  assert.ok(pitch(room) > 22 && pitch(room) < 26);
}
assert.equal(snap(50, 301, 1920), 48); // left half: its left edge
assert.equal(snap(1500, 301, 1920), 1800 - 301); // right half: its right edge
assert.equal(snap(1615, 301, 1920), 1920 - 301); // flush with the screen
assert.equal(snap(800, 301, 1920), 809.5); // about the middle: centred
assert.equal(snap(1500, 301, 1920, true), 1512); // a list: its first edge, wherever it is
globalThis.devicePixelRatio = 2; // 4K at 200%: twice the lines of 1080p
assert.equal(pitch(1920), 12);
console.log('grid ok');
