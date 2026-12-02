// node ui/src/lib/vehicles.check.js
import assert from 'node:assert/strict';
import { fleetOf, matches, owners, sharing } from './vehicles.js';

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
console.log('vehicles ok');
