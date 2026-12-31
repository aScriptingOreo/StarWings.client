import assert from 'node:assert/strict';
import { covered, requestState } from './requests.js';

assert.equal(requestState({ state: 'open', targetId: '1', target: 'Me' }, '1')[1], 'WAITING FOR YOU');
assert.equal(requestState({ state: 'open', targetId: null }, '1')[1], 'OPEN TO ANYONE');
assert.equal(requestState({ state: 'taken', takerId: '2', taker: 'Kestrel' }, '1')[1], 'Kestrel IS ON IT');
assert.equal(requestState({ state: 'done', taker: null }, '1')[1], 'DELIVERED');

const part = (name, quantity, quality) => ({ text: { name }, quantity, quality });
const stock = [{ item: 'gold', qty: 3, quality: 900, author: 'A' }, { item: 'Gold', qty: 5, quality: 300, author: 'B' }, { item: 'Iron', qty: 1, quality: null, author: 'C' }];
const [low, high, iron, tin] = covered([part('Gold', 6, 0), part('Gold', 2, 800), part('Iron', 1, 500), part('Tin', 1, 0)], stock);
assert.deepEqual([high.have, high.short, high.who.map((one) => one.who)], [3, 0, ['A']]);
assert.deepEqual([low.have, low.short], [8, 0]); // five of the plain gold and the one good piece left
assert.deepEqual([iron.short, tin.have, tin.short], [0, 0, 1]);
console.log('requests ok');
