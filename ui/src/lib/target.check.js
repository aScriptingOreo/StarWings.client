// node ui/src/lib/target.check.js
import assert from 'node:assert/strict';
import { calledTarget, isCall, mayCall, painterOf } from './target.js';

const T = 1_000_000;
const view = { ownId: 'me', activeOrg: { wingId: 'w1', role: 'member' } };
const members = [{ memberId: 'kestrel', displayName: 'Kestrel', role: 'commander' }, { memberId: 'lynx', displayName: 'Lynx', role: 'member' }, { memberId: 'corvus', displayName: 'Corvus', role: 'admin' }];
const line = (memberId, text, at = T, more = {}) => ({ channel: 'wing', memberId, wingId: 'w1', text, at, ...more });
const on = (chat, now = T, more = {}) => calledTarget(view, { local: false, clockOffset: 0, members, chat, ...more }, now)?.name ?? null;

assert.equal(on([line('kestrel', 'Target: DM-3348-UD')]), 'DM-3348-UD');
assert.equal(on([line('kestrel', 'Target: A'), line('kestrel', 'on it'), line('corvus', 'Target: B')]), 'B', 'the last call counts');
assert.equal(on([line('kestrel', 'Target: A'), line('kestrel', 'Target: clear')]), null);
assert.equal(on([line('kestrel', 'Target: A'), line('lynx', 'Target: B')]), 'A', 'a member calls nothing');
assert.equal(on([line('me', 'Target: B')]), null, 'nor do you as one');
assert.equal(on([line('corvus', 'Target: A', T, { wingId: 'w2' })]), null, "another wing's");
assert.equal(on([line('kestrel', 'Target: A', T, { channel: 'org' })]), null);
assert.equal(on([line('kestrel', 'Target: A')], T + 299_000), 'A');
assert.equal(on([line('kestrel', 'Target: A')], T + 301_000), null, 'over by itself');
assert.equal(on([{ channel: 'local', memberId: 'me', text: 'Target: A', at: T }], T, { local: true, members: [] }), 'A', 'alone you call for yourself');

// A painter calls instead of the commanders, whatever their role, for as long as they are there.
const painted = (lynx, chat) => {
  const people = members.map((one) => ({ ...one, wingId: 'w1', connected: true, ...(one.memberId === 'lynx' && lynx) }));
  const seen = { ...view, wing: { wings: [{ id: 'w1', painter: 'lynx' }], members: people } };
  return [painterOf(seen, 'w1')?.memberId ?? null, calledTarget(seen, { local: false, clockOffset: 0, members: people, chat }, T)?.name ?? null, mayCall({ ...seen, ownId: 'lynx' }, {}), mayCall({ ...seen, activeOrg: { wingId: 'w1', role: 'admin' } }, {})];
};
const both = [line('lynx', 'Target: A'), line('kestrel', 'Target: B')];
assert.deepEqual(painted({}, both), ['lynx', 'A', true, false]);
assert.deepEqual(painted({ connected: false }, both), [null, 'B', false, true], 'offline, commanders call again');
assert.deepEqual(painted({ wingId: 'w2' }, both), [null, 'B', false, true], 'in another wing by now');
assert.ok(!isCall({ channel: 'wing', text: 'my Target: x' }));
console.log('target ok');
