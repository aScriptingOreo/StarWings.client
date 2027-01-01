// node ui/src/lib/layouts.check.js
import assert from 'node:assert/strict';
import { layoutsOf, patched, setKey } from './layouts.js';

const view = (hud, overlaySets = {}) => ({ local: { hud }, settings: { overlayWidgets: { wing: { on: true, x: 0 }, chat: { on: true, x: 0 } }, overlaySets } });
const sets = { Gladius: { wing: { on: false, x: 1 } } };
const ship = { type: 'Ship', model: 'Gladius' };

assert.equal(setKey(view(null)), null);
assert.equal(setKey(view({ type: 'Actor' })), 'ON FOOT');
assert.equal(setKey(view({ type: 'Actor', seated: true })), null);
assert.equal(layoutsOf(view(ship, sets)).wing.x, 1);
assert.equal(layoutsOf(view(ship, sets)).chat.x, 0);
assert.equal(layoutsOf(view({ type: 'Actor' }, sets)).wing.x, 0);
assert.deepEqual(patched(view(ship, sets), 'chat', { x: 0.5 }), { overlaySets: { Gladius: { wing: { on: false, x: 1 }, chat: { on: true, x: 0.5 } } } });
assert.deepEqual(patched(view(null, sets), 'wing', { x: 0.5 }).overlayWidgets.wing, { on: true, x: 0.5 });
console.log('layouts ok');
