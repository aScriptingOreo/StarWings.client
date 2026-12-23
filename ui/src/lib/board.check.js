import assert from 'node:assert/strict';
import { haul, hauls, mark, mines, supply, totals } from './board.js';

const rows = supply(
  [
    { kind: 'need', state: 'open', item: 'Beryl', qty: 10, quality: 600 },
    { kind: 'need', state: 'done', item: 'Beryl', qty: 99 },
    { kind: 'stock', item: 'beryl', qty: 4, quality: 700, author: 'Kilo' },
    { kind: 'stock', item: 'Beryl', qty: 50, quality: 300, author: 'Rook' },
    { kind: 'stock', item: 'Gold', qty: 3 },
    { kind: 'request', state: 'open', item: 'bp_craft_a', qty: 1 },
  ],
  [{ item: 'Beryl', qty: 2, quality: 0, author: 'request' }],
);
assert.deepEqual(rows.map(({ item, need, have, short, quality }) => [item, need, have, short, quality]), [['Beryl', 12, 4, 8, 600], ['Gold', 0, 3, 0, 0]]);
assert.deepEqual(rows[0].stock.map((one) => [one.author, one.fits]), [['Kilo', true], ['Rook', false]]);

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
assert.equal(mark({ note: 'toString x' }).kind, 'MARK');
console.log('board ok');
