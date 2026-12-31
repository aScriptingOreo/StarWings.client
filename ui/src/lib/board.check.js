import assert from 'node:assert/strict';
import { applied, haul, hauls, elsewhere, mark, mines, supply, totals } from './board.js';

const rows = supply(
  [
    { kind: 'need', state: 'open', item: 'Beryl', qty: 10, quality: 600 },
    { kind: 'need', state: 'done', item: 'Beryl', qty: 99 },
    { kind: 'stock', item: 'beryl', qty: 4, quality: 700, author: 'Kestrel' },
    { kind: 'stock', item: 'Beryl', qty: 50, quality: 300, author: 'Rook' },
    { kind: 'stock', item: 'Gold', qty: 3 },
    { kind: 'request', state: 'open', item: 'bp_craft_a', qty: 1 },
  ],
  [{ item: 'Beryl', qty: 2, quality: 0, author: 'request' }],
);
assert.deepEqual(rows.map(({ item, need, have, short, quality, best, holders }) => [item, need, have, short, quality, best, holders]), [['Beryl', 12, 54, 6, 600, 700, 2], ['Gold', 0, 3, 0, 0, null, 1]]);
assert.deepEqual(rows[0].stock.map((one) => [one.author, one.fits]), [['Kestrel', true], ['Rook', false]]);

assert.deepEqual(totals([{ item: 'A', qty: 1 }, { item: 'B', qty: 5 }, { item: 'A', qty: 2 }], 'item'), [['B', 5], ['A', 3]]);
assert.ok(mines('MISC Prospector') && mines('ARGO MOLE') && !mines('Rocket Pod') && !mines(null));

assert.deepEqual(haul({ title: 'Junior | <EM3>DIRECT</EM3> Small Haul | Port Tressler > Everus Harbor <EM4>[BP]*', objective: null }), { from: 'Port Tressler', to: 'Everus Harbor', cargo: null, done: null, total: null });
assert.deepEqual(haul({ title: 'x', objective: 'Deliver 2/8 SCU of Waste to Seraphim Station.' }), { from: null, to: 'Seraphim Station', cargo: 'Waste', done: 2, total: 8 });
assert.deepEqual(haul({ title: 'x', objective: 'Deliver Waste to Seraphim Station: 2/8 SCU' }), { from: null, to: 'Seraphim Station', cargo: 'Waste', done: 2, total: 8 });
assert.equal(haul({ title: 'Junior | Small Haul | to Area18 [200 Rep]', objective: null }).to, 'Area18');
assert.equal(haul({ title: 'Criminal Clear Out', objective: 'Eliminate hostiles' }), null);

const run = (memberId, to) => ({ memberId, missions: [{ id: memberId + to, title: `Haul | A > ${to}` }] });
const all = hauls([run('1', 'X'), run('2', 'Y'), run('3', 'Y'), { memberId: '4', missions: [{ id: 'q', title: 'Cargo run' }] }, { memberId: '5', missions: null }]);
assert.deepEqual(all.map(({ to, carriers }) => [to, carriers]), [['Y', 2], ['X', 1], [null, 1]]);

assert.deepEqual(mark({ note: 'HOSTILE 2 Cutlasses' }), { kind: 'HOSTILE', text: '2 Cutlasses', color: 'var(--red)' });
assert.equal(mark({ note: null }).kind, 'MARK');
assert.deepEqual(mark({ kind: 'note', note: 'RALLY point is bugged' }), { kind: 'NOTE', text: 'RALLY point is bugged', color: 'var(--white)' });
assert.deepEqual([['a', 'a'], ['a', 'b'], ['a', null], [null, 'b']].map(([place, shard]) => elsewhere({ kind: 'note', place }, shard)), [false, true, true, false]);
assert.equal(elsewhere({ kind: 'marker', place: null }, 'a'), false);
assert.equal(mark({ note: 'toString x' }).kind, 'MARK');

// What the server will make of a change, before it answers.
const lot = (id, authorId, extra) => ({ id, authorId, kind: 'stock', item: 'Gold', qty: 5, quality: 300, ...extra });
let data = { you: '1', manage: false, entries: [lot('a', '1'), lot('b', '2'), { id: 'n', authorId: '1', kind: 'need', item: 'Gold', qty: 9 }, { id: 'r', authorId: '2', kind: 'request', item: 'x', state: 'open', targetId: '1' }] };
const ids = () => data.entries.map((one) => one.id).join('');
data = applied(data, { type: 'post', entries: [{ id: 'c', kind: 'stock', item: 'gold', qty: 1, quality: 900 }, { id: 'm', kind: 'need', item: 'GOLD', qty: 2 }] }, 'Me');
assert.equal(ids(), 'abrcm'); // another lot next to the first, the need instead of the old one
assert.deepEqual([data.entries[3].author, data.entries[3].state], ['Me', 'open']);
data = applied(data, { type: 'edit', id: 'a', entry: { kind: 'stock', item: 'Gold', qty: 2 } }, 'Me');
assert.deepEqual([data.entries[0].qty, data.entries[0].quality], [2, null]);
data = applied(data, { type: 'move', id: 'r', action: 'take' }, 'Me');
assert.deepEqual([data.entries[2].state, data.entries[2].taker], ['taken', 'Me']);
data = applied(data, { type: 'move', id: 'r', action: 'drop' }, 'Me');
assert.deepEqual([data.entries[2].state, data.entries[2].taker], ['declined', null]);
data = applied(data, { type: 'remove', id: 'a' }, 'Me');
assert.equal(ids(), 'brcm');
console.log('board ok');
