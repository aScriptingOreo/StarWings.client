// node ui/src/lib/recap.check.js
import assert from 'node:assert/strict';
import { folded, since, spent, summed } from './recap.js';

const tally = (started, extra = {}) => ({ started, ended: null, accepted: 0, completed: [], failed: 0, kills: [], losses: [], downs: 0, jumps: 0, spent: 0, sold: 0, blueprints: [], ...extra });
const now = new Date(2026, 11, 22, 20, 0);
const at = (day, hour) => new Date(2026, 11, day, hour).toISOString();
const running = tally(at(22, 19), { kills: ['Arrow'], accepted: 2 });
const past = [tally(at(22, 1), { ended: at(22, 3), kills: ['Arrow', 'Gladius'] }), tally(at(15, 12), { ended: at(15, 13) })];
const sum = summed([running, ...past], +now);
assert.deepEqual([sum.sessions, sum.minutes, sum.accepted], [3, 240, 2]);
assert.deepEqual(folded(sum.kills), [['Arrow', 2], ['Gladius', 1]]);
assert.equal(since(past, 1, now).length, 1);
assert.equal(since(past, 7, now).length, 1, 'the 16th is the seventh day back');
assert.equal(since(past, 8, now).length, 2);
assert.equal(summed([]).minutes, 0);
assert.equal(spent(135), '2 h 15 min');
console.log('recap ok');
