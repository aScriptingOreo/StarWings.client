// node ui/src/lib/fx.check.js: card cues for health (lib/fx.js `change`).
import assert from 'node:assert';
import { change } from './fx.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)); // past the 50 ms copy window
const pilot = (health, extra = {}) => ({ status: 'LINKED', inGame: true, wing: 'w1', mode: 'foot', health, ...extra });

assert.equal(change('a', pilot(100)), null, 'first sight');
await wait(60);
assert.equal(change('a', pilot(99)), null, 'jitter under 2 points');
await wait(60);
assert.equal(change('a', pilot(90)), 'hurt');
await wait(60);
assert.equal(change('a', pilot(80)), null, 'health plates rest 5 s');
await wait(60);
assert.equal(change('a', pilot(95)), null, 'healing rests too');
await wait(60);
assert.equal(change('a', pilot(95, { mode: 'eva' })), 'mode', 'status plates win');
await wait(60);
assert.equal(change('a', pilot(null, { inGame: false })), null, 'leaving the game is not damage');
console.log('health cues ok');
