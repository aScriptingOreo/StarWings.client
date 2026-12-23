// node ui/src/lib/marks.check.js
import assert from 'node:assert/strict';
import { cycled, KEEP, named, owners, sharing } from './marks.js';

let marks = {};
marks = cycled(marks, 'a');
assert.deepEqual(marks, { a: 'want' });
marks = cycled(marks, 'a');
assert.deepEqual(marks, { a: 'owned' });
assert.deepEqual(cycled({ ...marks, b: 'want' }, 'a'), { b: 'want' });

const shared = { you: '1', members: [{ discordId: '1', name: 'You', blueprints: { a: 'want' } }, { discordId: '2', name: 'Vex', blueprints: { a: 'owned', b: 'want' } }] };
const held = owners(shared, 'blueprints');
assert.deepEqual(held.a.map((one) => one.name), ['You', 'Vex']);
assert(sharing(shared) && !sharing({ you: '3', members: shared.members }) && !sharing(null));
assert(KEEP.trade('want', held.a), 'you want it, Vex owns it');
assert(KEEP.trade('owned', held.b), 'you own it, Vex wants it');
assert(!KEEP.trade('owned', held.a), 'both own it: nothing to trade');
assert(!KEEP.trade(undefined, held.a));
const list = [{ id: 'x', text: { name: 'Skarnov "Raider Camo" Rifle' } }, { id: 'y', text: { name: 'ParaMed <EM4>Refill</EM4>' } }, { id: 'z', text: { name: 'ParaMed Refill' } }];
assert.deepEqual(named(list, ['Skarnov "Raider Camo" Rifle', 'ParaMed  Refill', 'Gone']), { ids: ['x', 'y', 'z'], unknown: ['Gone'] });
console.log('marks ok');
