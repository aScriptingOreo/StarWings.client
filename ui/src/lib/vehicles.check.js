// node ui/src/lib/vehicles.check.js
import assert from 'node:assert/strict';
import { fleetOf, hangarShips, matches, shopsFor } from './vehicles.js';

assert.deepEqual(fleetOf({ fleet: { a: 'pledge', b: 'auec', c: 'stolen' } }), { a: 'pledge', b: 'auec' });
assert.deepEqual(fleetOf(undefined), {});
const gladius = { text: { name: 'Aegis Gladius' }, career: { name: 'Combat' }, role: { name: 'Light Fighter' } };
assert.ok(matches(gladius, 'aegis fighter'));
assert.ok(matches(gladius, ''));
assert.ok(!matches(gladius, 'cargo'));
const shared = { you: '1', members: [{ discordId: '1', name: 'Me', vehicles: { a: 'auec' } }, { discordId: '2', name: 'Rook', vehicles: { a: 'pledge', b: 'pledge' } }] };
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
// RSI hangar exports: any JSON or CSV that names ships.
const game = [['a', 'Anvil Arrow'], ['n', 'C.O. Nomad'], ['c4', 'RSI Constellation Mk IV Andromeda'], ['h1', 'Anvil F7C Hornet Mk I'], ['h2', 'Anvil F7C Hornet Mk II'], ['k', 'Drake Cutter']].map(([id, name]) => ({ id, text: { name } }));
const json = [{ name: 'Arrow', manufacturer: 'Anvil Aerospace' }, { name: 'Consolidated Outland Nomad' }, { name: 'Constellation Andromeda' }, { name: 'Upgrade - Arrow to Cutter' }, { name: 'Cutter', loaner: true }, { name: 'F7C Hornet' }];
assert.deepEqual(hangarShips(JSON.stringify(json), game), { ids: ['a', 'n', 'c4'], unknown: ['Upgrade - Arrow to Cutter', 'F7C Hornet'] });
assert.deepEqual(hangarShips('Name,Insurance\n"Drake Cutter",LTI\nF7C Hornet Mk II;6 months', game).ids, ['k', 'h2']);
assert.deepEqual(hangarShips('', game), { ids: [], unknown: [] });
console.log('vehicles ok');
