// node ui/src/lib/fx.check.js: card cues for health (lib/fx.js `change`).
import assert from 'node:assert';
import { change, shownLinked } from './fx.js';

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

assert.ok(!shownLinked('c'), 'never shown');
change('c', pilot(100));
assert.ok(shownLinked('c'));
await wait(60);
assert.equal(change('c', pilot(null, { status: 'OFFLINE', inGame: false })), 'lost');
assert.ok(!shownLinked('c'), 'offline already: moving them is no drop');

assert.equal(change('b', pilot(60, { life: null })), null);
await wait(60);
assert.equal(change('b', pilot(0, { life: 'Downed', mode: 'eva' })), 'down', 'going down beats damage and mode');
await wait(60);
assert.equal(change('b', pilot(0, { life: 'Dead', mode: 'eva' })), 'down', 'downed, then dead');
await wait(60);
assert.equal(change('b', pilot(100, { life: null, mode: 'eva' })), 'up');
await wait(60);
assert.equal(change('b', pilot(90, { life: null, mode: 'eva' })), 'hurt');
console.log('health cues ok');
