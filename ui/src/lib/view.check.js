// node ui/src/lib/view.check.js
import assert from 'node:assert/strict';
import { orgAfter, updater } from './view.js';

const writes = [];
const view = new Proxy({}, { set: (target, key, value) => (writes.push(key), (target[key] = value), true) });
const update = updater();
update(view, { org: { id: 'o1' }, wing: { board: 1 }, version: 1, update: null });
assert.deepEqual(writes.splice(0), ['org', 'wing', 'version', 'update']);
const before = view.org;
update(view, { org: { id: 'o1' }, wing: { board: 2 }, version: 1, update: null });
assert.deepEqual(writes.splice(0), ['wing']);
assert.equal(view.org, before);
update(view, { org: null, wing: { board: 2 }, version: 1, update: null });
assert.deepEqual([writes, view.org], [['org'], null]);
// Changed here first: an old state doesn't undo it, the next real one or a sure one does.
view.org = { id: 'mine' };
writes.length = 0;
update(view, { org: null });
assert.deepEqual([writes, view.org], [[], { id: 'mine' }]);
update(view, { org: null }, ['org']);
assert.equal(view.org, null);

const org = { wings: [{ id: 'a', name: 'A', color: null }], members: [{ discordId: '1', wingId: 'a' }, { discordId: '2', wingId: null }] };
assert.equal(orgAfter(org, { type: 'assign', discordId: '2', wingId: 'a' }).members[1].wingId, 'a');
assert.deepEqual(orgAfter(org, { type: 'editWing', wingId: 'a', color: '#FF9900' }).wings, [{ id: 'a', name: 'A', color: '#FF9900' }]);
assert.deepEqual(orgAfter(org, { type: 'deleteWing', wingId: 'a' }), { wings: [], members: [{ discordId: '1', wingId: null }, { discordId: '2', wingId: null }] });
assert.equal(orgAfter(org, { type: 'createWing', name: 'B' }).wings.length, 2);
assert.equal(orgAfter(null, { type: 'createWing', name: 'B' }), null);
console.log('view ok');
