// node ui/src/lib/vehicles.check.js
import assert from 'node:assert/strict';
import { fleetOf, matches, owners, sharing, shopsFor } from './vehicles.js';

assert.deepEqual(fleetOf({ fleet: { a: 'pledge', b: 'auec', c: 'stolen' } }), { a: 'pledge', b: 'auec' });
assert.deepEqual(fleetOf(undefined), {});
const gladius = { text: { name: 'Aegis Gladius' }, career: { name: 'Combat' }, role: { name: 'Light Fighter' } };
assert.ok(matches(gladius, 'aegis fighter'));
assert.ok(matches(gladius, ''));
assert.ok(!matches(gladius, 'cargo'));
const shared = { you: '1', members: [{ discordId: '1', name: 'Me', vehicles: { a: 'auec' } }, { discordId: '2', name: 'Rook', vehicles: { a: 'pledge', b: 'pledge' } }] };
assert.deepEqual(owners(shared), { a: [{ name: 'Me', how: 'auec', you: true }, { name: 'Rook', how: 'pledge', you: false }], b: [{ name: 'Rook', how: 'pledge', you: false }] });
assert.ok(sharing(shared));
assert.ok(!sharing({ you: '3', members: shared.members }));
assert.deepEqual(owners(null), {});
const offer = (buy, rent = 0) => ({ buy, rent });
const finder = { items: [
  { text: { name: 'Aegis Gladius' }, kind: 'Ship', offers: [offer(0, 0), offer(1000)] },
  { text: { name: 'Origin 600i Explorer' }, kind: 'Ship', offers: [offer(5000)] },
  { text: { name: 'Drake Dragonfly Black' }, kind: 'Ship', offers: [offer(70)] },
  { text: { name: 'Drake Dragonfly Yellowjacket' }, kind: 'Ship', offers: [offer(80)] },
  { text: { name: 'Aegis Gladius' }, kind: 'Weapon', offers: [offer(1)] },
] };
const list = [['a', 'Aegis Gladius'], ['b', 'Origin 600i'], ['c', 'Origin 600i Touring'], ['d', 'Drake Dragonfly']].map(([id, name]) => ({ id, text: { name } }));
// Exact name wins; a lone word-subset match counts; two candidates (Dragonfly) count as none.
assert.deepEqual(shopsFor(finder, list), { a: [offer(1000)], b: [offer(5000)] });
console.log('vehicles ok');
