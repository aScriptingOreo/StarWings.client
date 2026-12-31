// node ui/src/lib/target.check.js
import assert from 'node:assert/strict';
import { calledTarget, isCall } from './target.js';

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
assert.ok(!isCall({ channel: 'wing', text: 'my Target: x' }));
console.log('target ok');
