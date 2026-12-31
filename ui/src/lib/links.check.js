// node ui/src/lib/links.check.js
import assert from 'node:assert/strict';
import { calling, linkables, mentions, opened, pieces, suggest } from './links.js';

const finder = { items: [
  { text: { name: 'Aegis Gladius' }, kind: 'Ship' },
  { text: { name: 'P4-AR Rifle' }, kind: 'Personal weapon' },
  { text: { name: 'Morozov-SH Helmet' }, kind: 'Helmet' },
  { text: { name: 'FR-66 Shield' }, kind: 'Shield' },
  { text: { name: 'Aegis Gladius' }, kind: 'Livery' },
] };
const links = linkables(finder, [{ id: 'aegs-gladius', text: { name: 'Aegis Gladius' } }]);
assert.equal(links.size, 4);
assert.deepEqual(links.get('aegis gladius'), { name: 'Aegis Gladius', kind: 'Vehicle', key: 'aegis gladius', vehicle: 'aegs-gladius' });

assert.deepEqual(opened('look at [glad'), { at: 8, query: 'glad' });
assert.equal(opened('look at [Aegis Gladius] ok'), null);
assert.equal(opened('nothing'), null);

// Partial, any order; name starts before word starts before the rest.
assert.deepEqual(suggest(links, 'sh').map((link) => link.name), ['FR-66 Shield', 'Morozov-SH Helmet']);
assert.deepEqual(suggest(links, 'helm moro').map((link) => link.name), ['Morozov-SH Helmet']);
assert.deepEqual(suggest(links, 'a'), []);

assert.deepEqual(pieces('bring [aegis gladius] and [nothing]', links), [
  { text: 'bring ' }, { text: 'Aegis Gladius', link: links.get('aegis gladius') }, { text: ' and [nothing]' },
]);
assert.deepEqual(pieces('plain', null), [{ text: 'plain' }]);

const names = ['Kestrel', 'Kestrel Bobby', 'Kestrel_2', 'Žan', '[LGA] Mako'];
const called = (text) => mentions(text, names).map(({ name }) => name);
assert.deepEqual(called('@kestrel bobby and @Kestrel, go'), ['Kestrel Bobby', 'Kestrel']);
assert.deepEqual(called('@Kestrel_2 @kestrels me@kestrel @žan! @[lga] mako'), ['Kestrel_2', 'Žan', '[LGA] Mako']);
assert.deepEqual(calling('hey @ke', names), { at: 4, names: ['Kestrel', 'Kestrel Bobby', 'Kestrel_2'] });
assert.deepEqual(calling('@bob', names).names, ['Kestrel Bobby']);
assert.equal(calling('@Kestrel ', names), null); // complete: Enter sends
assert.equal(calling('@Kestrel go now', names), null);
assert.equal(calling('no', names), null);
assert.deepEqual(pieces('@KESTREL take [aegis gladius]', links, names), [
  { text: '@Kestrel', name: 'Kestrel' }, { text: ' take ' }, { text: 'Aegis Gladius', link: links.get('aegis gladius') },
]);
console.log('links ok');
