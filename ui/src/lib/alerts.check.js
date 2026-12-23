// node ui/src/lib/alerts.check.js
import assert from 'node:assert/strict';
import { watcher, SHOWN } from './alerts.js';

const T = Date.parse('2026-12-22T20:00:00Z');
const view = (hud, extra = {}) => ({ settings: { alerts: { quantum: 0 } }, ownId: 'me', local: { hud, missions: [], ...extra.local }, wing: { feed: extra.feed ?? [] } });
const texts = (list) => list.map((one) => one.text);

const look = watcher();
assert.deepEqual(look(view({ oxygen: 80, quantum: 1 }), T), [], 'fine, and quantum is off');
assert.deepEqual(texts(look(view({ oxygen: 24.4 }), T + 1000)), ['OXYGEN 24%']);
assert.equal(look(view({ oxygen: 20 }), T + 2000).length, 1, 'warns once while it stays low');
assert.deepEqual(look(view({ oxygen: 27 }), T + 1000 + SHOWN), [], 'gone after a while');
assert.deepEqual(look(view({ oxygen: 24 }), T + 20_000), [], 'hovering at the limit stays quiet');
look(view({ oxygen: 60 }), T + 21_000);
assert.equal(look(view({ oxygen: 10 }), T + 22_000).length, 1, 'recovered, then low again');

const at = (ms) => new Date(T + ms).toISOString();
const feed = [
  { memberId: 'kilo', event: { key: 'down:1', kind: 'down', at: at(59_000) } },
  { memberId: 'kilo', event: { key: 'down:0', kind: 'down', at: at(-600_000) } },
  { memberId: 'me', event: { key: 'down:1', kind: 'down', at: at(59_000) } },
];
assert.deepEqual(texts(look(view({}, { feed }), T + 60_000, { nameOf: () => 'Kilo' })), ['KILO IS DOWN'], 'fresh, and not your own');
assert.equal(look(view({}, { feed }), T + 61_000).length, 1, 'once');

const wanted = (title) => (title === 'Ambush' ? ['SonicLite 20%'] : []);
const missions = [{ id: 'm1', title: 'Haul' }, { id: 'm2', title: 'Ambush' }];
assert.deepEqual(texts(look(view({}, { local: { missions } }), T + 90_000, { wanted })), ['CAN DROP SONICLITE 20%']);
assert.deepEqual(watcher()(view({}, { local: { missions } }), T, { wanted }), [], 'already running at start');
console.log('alerts ok');
