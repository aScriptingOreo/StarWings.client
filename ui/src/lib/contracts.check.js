// node ui/src/lib/contracts.check.js
import assert from 'node:assert/strict';
import { ladder, merged, open, spanText } from './contracts.js';

const cfp = [{ faction: { name: 'CFP' }, amount: 5 }];
const one = { id: 'a', text: { name: 'Ambush' }, rep: cfp, rank: ['low', 'mid'], minutes: 30 };
const cards = merged([one, { ...one, id: 'b', minutes: 41.4 }, { ...one, id: 'c', variant: 'Region B' }, { ...one, id: 'd', minutes: undefined }]);
assert.deepEqual(cards.map((card) => [card.id, card.times, card.span]), [['a', 3, [30, 41.4]], ['c', 1, [30, 30]]]);
assert.equal(spanText(cards[0].span), '30–41 min');
assert.equal(spanText([30, 30.3]), '30 min');

const data = { standings: { low: { text: { name: 'Applicant' }, rep: 0 }, mid: { text: { name: 'Trusted' }, rep: 500 }, top: { text: { name: 'Elite' }, rep: 9000 } } };
assert.deepEqual(ladder(data, [one, { rep: [], rank: ['top'] }], 'CFP').map((rank) => rank.name), ['Applicant', 'Trusted']);
assert(open(data, one, 0) && open(data, one, 500) && !open(data, one, 9000));
assert(!open(data, { rank: ['mid', 'top'] }, 0), 'too low');
assert(open(data, {}, 0), 'no rank asked');
console.log('contracts ok');
