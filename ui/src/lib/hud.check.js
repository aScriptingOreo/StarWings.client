// node ui/src/lib/hud.check.js
import assert from 'node:assert/strict';
import { AMBER, RED, faults, shieldFaces } from './hud.js';

const faces = (shieldFaces_, extra) => shieldFaces({ shieldFaces: shieldFaces_, shields: null, shieldsOff: false, ...extra });
assert.deepEqual(faces([100, 80, 45, 10]), [100, 80, 45, 10]);
assert.deepEqual(faces([60, 0], { shields: 30 }), [60, 0, undefined, undefined]);
assert.deepEqual(faces([0], { shields: 50 }), [0, 0, 0, 0]);
assert.deepEqual(faces([], { shields: 70 }), [70, 70, 70, 70]);
assert.deepEqual(faces([], { shieldsOff: true }), [0, 0, 0, 0]);
assert.deepEqual(faces([]), [null, null, null, null]);

assert.equal(faults({ annunciators: [['PWR', 1], ['SHLD', 2], ['HIT', 6], ['MISL', 5]] }), null);
assert.deepEqual(faults({ annunciators: [['WPN', 4]] }), { text: 'WPN', color: AMBER });
assert.deepEqual(faults({ annunciators: [['THR', 5], ['COOL', 4]] }), { text: 'THR COOL', color: RED });
console.log('hud ok');
