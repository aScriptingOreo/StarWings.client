import assert from 'node:assert/strict';
import { again, agenda, applied, countdown, day, due, fromLocal, over, seats, toLocal } from './ops.js';

const now = new Date(2026, 11, 30, 20, 0).getTime();
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const op = (id, starts, extra) => ({ id, title: id, kind: 'COMBAT', starts, minutes: 60, place: null, brief: null, state: 'planned', roles: [], steps: [], answers: [], ...extra });

assert.deepEqual([at(30, 23), at(31, 1), at(29, 1), at(33, 1)].map((when) => day(when, now)), ['TODAY', 'TOMORROW', 'YESTERDAY', 'SAT 2 JAN']);
const list = [op('late', at(31, 21)), op('live', at(30, 19), { state: 'live' }), op('soon', at(30, 21)), op('old', at(29, 10)), op('off', at(31, 9), { state: 'cancelled' })];
const { days, past } = agenda(list, now);
assert.deepEqual(days.map((one) => [one.day, one.ops.map(({ id }) => id).join()]), [['NOW', 'live'], ['TODAY', 'soon'], ['TOMORROW', 'late']]);
assert.deepEqual(past.map(({ id }) => id), ['off', 'old']);
assert.equal(over(op('x', at(30, 19)), now), false); // started, nobody pressed anything yet
assert.deepEqual([countdown(at(30, 20, 45), now), countdown(at(32, 23), now), countdown(at(30, 19, 50), now)], ['in 45m', 'in 2d 3h', 'started 10m ago']);

const crew = op('c', at(30, 21), {
  roles: [{ name: 'Medic', slots: 1 }, { name: 'Gunner', slots: 2 }],
  answers: [{ id: '1', answer: 'going', role: 'Medic' }, { id: '2', answer: 'maybe', role: 'Gunner' }, { id: '3', answer: 'going', role: null }, { id: '4', answer: 'out', role: null }],
});
const { roles, free, maybe, going } = seats(crew);
assert.deepEqual(roles.map(({ name, left }) => [name, left]), [['Medic', 0], ['Gunner', 1]]);
assert.deepEqual([free.length, maybe.length, going.length], [1, 1, 2]);

assert.deepEqual(due([{ ...crew, starts: at(30, 20, 10) }], '1', now, []).length, 1);
assert.deepEqual(due([{ ...crew, starts: at(30, 20, 10) }], '4', now, []).length, 0); // said no
assert.deepEqual(due([{ ...crew, starts: at(30, 20, 10) }], '1', now, [`c@${at(30, 20, 10)}`]).length, 0);
assert.deepEqual(due([crew], '1', now, []).length, 0); // an hour away

const next = again(op('w', at(10, 21), { state: 'done', steps: [{ text: 'a', wingId: null, done: true }] }), now);
assert.equal(new Date(next.starts).getDate(), 31);
assert.deepEqual([next.state, next.steps[0].done, 'id' in next, 'answers' in next], ['planned', false, false, false]);
assert.equal(fromLocal(toLocal(now)), now);
assert.equal(fromLocal(''), null);

let data = { you: '1', ops: [crew] };
data = applied(data, { type: 'answer', id: 'c', answer: { answer: 'maybe', role: null } }, 'Me');
assert.deepEqual(data.ops[0].answers.at(-1), { id: '1', name: 'Me', answer: 'maybe', role: null, note: null });
data = applied(data, { type: 'answer', id: 'c', answer: { answer: null } }, 'Me');
assert.equal(data.ops[0].answers.some((one) => one.id === '1'), false);
data = applied(data, { type: 'save', id: 'c', op: { ...crew, title: 'New', roles: [] } }, 'Me');
assert.deepEqual([data.ops[0].title, data.ops[0].answers[0].role], ['New', null]);
data = applied(data, { type: 'save', id: 'd', op: op('d', now) }, 'Me');
assert.deepEqual([data.ops[1].author, data.ops[1].authorId], ['Me', '1']);
assert.deepEqual(applied(data, { type: 'remove', id: 'c' }, 'Me').ops.map(({ id }) => id), ['d']);
console.log('ops ok');
