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

const tank = watcher();
const says = (hydrogen, ms) => texts(tank(view({ hydrogen }), T + ms));
assert.deepEqual([says(60, 0), says(0, 1000), says(0, 2500), says(null, 2900), says(0, 3000), says(0, 4900)].flat(), [], 'powering down is not an empty tank');
assert.deepEqual(says(0, 5000), ['HYDROGEN FUEL 0%'], 'two seconds at nothing is');
assert.deepEqual(watcher()(view({ hydrogen: 12 }), T).length, 1, 'low warns at once');

const at = (ms) => new Date(T + ms).toISOString();
const feed = [
  { memberId: 'kestrel', event: { key: 'down:1', kind: 'down', at: at(59_000) } },
  { memberId: 'kestrel', event: { key: 'down:0', kind: 'down', at: at(-600_000) } },
  { memberId: 'me', event: { key: 'down:1', kind: 'down', at: at(59_000) } },
];
assert.deepEqual(texts(look(view({}, { feed }), T + 60_000, { nameOf: () => 'Kestrel' })), ['KESTREL IS DOWN'], 'fresh, and not your own');
assert.equal(look(view({}, { feed }), T + 61_000).length, 1, 'once');

const spot = watcher();
const word = (text, at, now) => texts(spot(view({}, { local: { spotSaid: { text, at } } }), now));
assert.deepEqual(word('Paste it', T, T), ['PASTE IT']);
assert.deepEqual(word('Position set', T + 5000, T + 5000), ['POSITION SET'], 'replaces the one before');
assert.deepEqual(word('Position set', T + 5000, T + 5000 + SHOWN), [], 'once');
assert.deepEqual(watcher()(view({}, { local: { spotSaid: { text: 'Paste it', at: T } } }), T + 60_000), [], 'old news at start');

const wanted = (title) => (title === 'Ambush' ? ['SonicLite 20%'] : []);
const missions = [{ id: 'm1', title: 'Haul' }, { id: 'm2', title: 'Ambush' }];
assert.deepEqual(texts(look(view({}, { local: { missions } }), T + 90_000, { wanted })), ['CAN DROP SONICLITE 20%']);
assert.deepEqual(watcher()(view({}, { local: { missions } }), T, { wanted }), [], 'already running at start');

const orders = watcher();
const rally = { id: 'o1', kind: 'RALLY', color: 'green', text: '', author: 'Kestrel', at: T, where: 'Lorville' };
const give = (list, now) => texts(orders(view({}), now, { orders: list }));
assert.deepEqual([give(null, T), give([rally], T)].flat(), [], 'already up at start');
const second = { ...rally, id: 'o2', kind: 'HOSTILE', text: '2 Cutlasses', at: T + 1000 };
assert.deepEqual(give([rally, { ...second, where: undefined }], T + 1000), [], 'waits for the map');
assert.deepEqual(give([rally, second], T + 2000), ['[Kestrel] Hostile at Lorville: 2 Cutlasses']);
assert.equal(give([rally, second], T + 2000 + SHOWN).length, 1, 'stays longer than a warning');
assert.deepEqual(give([rally, second], T + 30_000), [], 'once');
assert.deepEqual(give([rally, second, { ...rally, id: 'o3' }], T + 600_000), [], 'too old: the link was down');
assert.deepEqual([give(null, T + 600_000), give([second], T + 600_000)].flat(), [], 'another org');
console.log('alerts ok');
