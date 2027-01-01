// node ui/src/lib/alerts.check.js
import assert from 'node:assert/strict';
import { dressing, hearing, suffocation, towards, watcher, SHOWN } from './alerts.js';
import { index } from './map.js';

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
assert.deepEqual([says(60, 0), says(0, 1000), says(0, 60_000)].flat(), [], 'a tank at 0 never warns');
assert.deepEqual(says(12, 61_000), ['HYDROGEN FUEL 12%']);
assert.deepEqual([says(0, 80_000), says(12, 81_000)].flat(), [], 'nor does coming back from 0 warn again');
assert.deepEqual(watcher()(view({ hydrogen: 12 }), T).length, 1, 'low warns at once');

// No air around you: only blood oxygen that falls fast means no helmet, and it lasts until that recovers.
const run = (...steps) => { const choking = suffocation(); return steps.map(([second, oxygen, breathable = false, life = null]) => choking({ oxygen, breathable, life }, T + second * 1000)); };
assert.deepEqual(run([0, 100], [1, 100], [60, 99], [120, 97], [180, 94]), [false, false, false, false, false], 'sealed in, slowly down');
assert.deepEqual(run([0, 100], [1, 98], [2, 95], [3, 60], [20, 60], [21, 63], [22, 64]), [false, false, true, true, true, false, false], 'until it rises');
assert.deepEqual(run([0, 100, true], [1, 90, true], [2, 80], [3, 70], [4, 60, true]), [false, false, false, true, false], 'not where you can breathe');
assert.deepEqual(run([0, 100], [1, 90], [2, 80, false, 'Dead'], [3, null]), [false, true, false, false], 'over when you are');
const lungs = watcher();
const ears = hearing();
const breath = (oxygen, second, more) => { const plates = lungs(view({ oxygen, breathable: false, ...more }), T + second * 1000); return [texts(plates), ears(plates, T + second * 1000)]; };
assert.deepEqual(breath(100, 0), [[], []]);
assert.deepEqual(breath(90, 1), [['NO AIR: HELMET ON'], ['air']]);
assert.deepEqual(breath(20, 3), [['NO AIR: HELMET ON'], []], 'one alarm, not a low one on top');
assert.deepEqual(breath(10, 6), [['NO AIR: HELMET ON'], ['air']], 'again while it lasts');
assert.deepEqual(breath(30, 7, { hunger: 10, thirst: 5 }), [['WATER 5%', 'FOOD 10%'], ['hunger', 'thirst']]);
assert.deepEqual(breath(30, 8, { hunger: 10, thirst: 5 })[1], [], 'heard once');
assert.deepEqual(watcher()({ ...view({ hunger: 1 }), settings: { alerts: { hunger: 0 } } }, T), [], 'off is off');

// The helmet: again at the next siren until the game takes it, then not until the next time there is no air.
let answers = ['blocked', Error('no game'), 'ok', 'ok'];
let pressed = 0;
const dress = dressing(async () => { const how = answers[pressed++]; if (how instanceof Error) throw how; return how; });
const siren = [{ key: 'air' }];
const presses = async (plates, heard) => { dress(plates, heard); await new Promise(setImmediate); return pressed; };
assert.equal(await presses([], []), 0);
assert.equal(await presses(siren, ['air']), 1);
assert.equal(await presses(siren, []), 1, 'only with the siren');
assert.equal(await presses(siren, ['air']), 2);
assert.equal(await presses(siren, ['air']), 3);
assert.equal(await presses(siren, ['air']), 3, 'it is on');
assert.equal(await presses([], []), 3);
assert.equal(await presses(siren, ['air']), 4, 'the next time');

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
// What a wingmate's jump means to you.
const place = (id, more = {}) => ({ id, system: 'stanton', kind: 'station', parent: null, pos: [0, 0, 0], text: { name: id }, ...more });
const map = index([
  place('star', { kind: 'star', radius: 7e8 }),
  place('hurston', { kind: 'planet', radius: 1e6, parent: 'star' }),
  place('lorville', { parent: 'hurston', kind: 'city' }),
  place('port', { parent: 'hurston' }),
  place('crusader', { kind: 'planet', radius: 1e6, parent: 'star' }),
  place('jumppoint_pyro_stanton', { system: 'pyro', kind: 'jump' }),
  place('gateway', { system: 'pyro', parent: 'jumppoint_pyro_stanton' }),
  place('jumppoint_pyro_nyx', { system: 'pyro', kind: 'jump' }),
]);
const way = (to, from = 'lorville') => towards(map, map.byId.get(from), map.byId.get(to));
assert.deepEqual(['lorville', 'port', 'hurston', 'crusader', 'gateway', 'jumppoint_pyro_stanton', 'jumppoint_pyro_nyx', 'nowhere'].map((to) => way(to)),
  ['YOUR LOCATION', 'HURSTON, NEAR YOU', 'HURSTON, NEAR YOU', null, 'YOUR SYSTEM', 'YOUR SYSTEM', null, null]);
assert.equal(way('port', 'nowhere'), null, 'your own place unknown');

const wing = watcher();
const you = { system: 'stanton', shard: 'A' };
const mate = (name, more) => ({ id: name, name, system: 'pyro', shard: 'A', ...more });
const see = (mates, ms, extra = {}) => texts(wing(view({}, extra), T + ms, { mates, you }));
assert.deepEqual(see([mate('Kestrel'), mate('Lynx', { system: 'stanton' })], 0), [], 'where they are at start is no news');
assert.deepEqual(see([mate('Kestrel', { way: 'YOUR SYSTEM', eta: 100 }), mate('Lynx')], 1000), ['KESTREL QT TO YOUR SYSTEM · 2 MIN']);
assert.deepEqual(see([mate('Kestrel', { way: 'YOUR SYSTEM', eta: 90 }), mate('Lynx')], 1000 + SHOWN), [], 'once a jump');
assert.deepEqual(see([mate('Kestrel', { way: 'YOUR SYSTEM', eta: 30 }), mate('Lynx', { way: 'YOUR SYSTEM', eta: 42 })], 20_000), ['KESTREL, LYNX QT TO YOUR SYSTEM · 40 S'], 'together one plate');
assert.deepEqual(see([mate('Kestrel', { system: null }), mate('Lynx')], 40_000), [], 'place unknown for a moment');
assert.deepEqual(see([mate('Kestrel', { system: 'stanton' }), mate('Lynx')], 41_000), ['KESTREL IS IN YOUR SYSTEM']);
assert.deepEqual(see([mate('Kestrel', { system: 'stanton', shard: 'B' })], 60_000), [], 'leaving yours is no news');
assert.deepEqual(see([mate('Kestrel', { system: 'stanton' })], 61_000), ['KESTREL JOINED YOUR SERVER']);
const moved = watcher();
moved(view({}), T, { mates: [mate('Kestrel')], you });
assert.deepEqual(moved(view({}), T + 1000, { mates: [mate('Kestrel')], you: { system: 'pyro', shard: 'A' } }), [], 'you came to them');
const quiet = { ...view({}), settings: { alerts: { mates: 0 } } };
assert.deepEqual(watcher()(quiet, T, { mates: [mate('Kestrel', { way: 'YOUR SYSTEM' })], you }), [], 'switched off');
// Chat: what is there at the start is old, a call always shows, the rest only while no chat widget does.
const talk = (alerts, chatOn) => {
  const heard = watcher();
  const look = (chat, ms) => texts(heard({ ...view({}), settings: { alerts, overlayWidgets: { chat: { on: chatOn } } } }, T + ms, { chat }));
  const lines = [{ id: 'k', name: 'Kestrel', text: 'old', at: 1 }];
  assert.deepEqual(look(lines, 0), []);
  return look([...lines, { id: 'k', name: 'Kestrel', text: 'hi', at: 2 }, { id: 'l', name: 'Lynx', text: '@Vesper here', at: 3, calls: true }], 1000);
};
assert.deepEqual(talk({}, false), ['Lynx: @Vesper here', 'Kestrel: hi']);
assert.deepEqual(talk({}, true), ['Lynx: @Vesper here']);
assert.deepEqual(talk({ mention: 2, message: 0 }, false), [], 'sound alone');
console.log('alerts ok');
