// `node ui/src/lib/displays.check.js`
import assert from 'node:assert/strict';
import { FIELDS, KNOWN, STARTERS, actionName, everyAction, fits, free, lamp, lampSays, move, pageFor, pagesOf, put, readout, regrid, starter, tileFor } from './displays.js';

const settings = { coupled: { enabled: true, active: false }, esp: { enabled: false, active: false }, g_safe: { enabled: true, active: true } };
const frame = {
  vehicle: { state: { name: 'Gladius', health: 0.2, lights: true, doors: { open: 2, lock: 2 }, shields: { level: 0.5, faces: [1, 0.25] }, power: { engines: true, weapons: false }, flight: { state: { gear: 2, vtol: 0 }, settings, instruments: { speed: 1234.4, radar_altitude: 3.4e38, g_meter: { current: -0.01, max: 4 }, vertical_speed: null } }, quantum: { state: 4, eta_seconds: 61.2, remaining_distance_m: 2.5e9 } } },
  weapons: { settings: {}, weapons: [{ ready: true }, { ready: false }], countermeasures: [{ kind: 1, amount: 4 }, { kind: 1, amount: 3 }] },
  actor: { vitals: { health: { current: 30, max: 60 }, oxygen: { current: 0, max: 0 } }, state: { crime_stat: 0, location: { hierarchy: [{ display_name: 'Stanton' }, { display_name: 'Lorville' }] } } },
  game: { state: 3 },
};
const text = (id, max) => readout(frame, id, max).text;

// Every readout can say "nothing", and none trips over a missing part.
for (const id of Object.values(FIELDS).flatMap(Object.keys)) for (const none of [null, {}, { vehicle: { state: {} }, weapons: { weapons: [], countermeasures: [] }, actor: { state: {} }, game: {} }]) assert.equal(readout(none, id).tone, 'none', id);
assert.deepEqual(readout(frame, 'speed'), { text: '1,234', unit: 'M/S', share: 1, tone: '' });
assert.equal(readout(frame, 'speed', 2468.8).share, 0.5);
assert.deepEqual(readout(frame, 'hull'), { text: '20', unit: '%', share: 0.2, tone: 'red' });
assert.equal(readout(frame, 'health').tone, 'amber');
assert.equal(text('oxygen'), '--');
assert.equal(text('g'), '0.0');
assert.equal(text('radarAltitude'), '--');
assert.deepEqual([text('shieldFront'), text('shieldBack'), text('shieldLeft')], ['100', '25', '--']);
assert.deepEqual([text('decoys'), text('noise'), text('gunsReady')], ['7', '--', '1 / 2']);
assert.deepEqual([text('eta'), text('left'), text('quantum')], ['1:02', '2.5 GM', 'TRAVELING']);
assert.deepEqual([text('place'), text('system'), text('crime'), text('esp'), text('gSafe')], ['Lorville', 'Stanton', '0', '--', 'ON']);

// Lamps: decoupling lights when it's not coupled; gear on its way; a ship without E.S.P.
assert.deepEqual(['v_ifcs_vector_decoupling_toggle', 'v_toggle_landing_system', 'v_ifcs_toggle_esp', 'v_lights', 'v_toggle_all_doors', 'v_toggle_all_doorlocks', 'v_power_toggle', 'v_vtol_toggle', 'v_eject'].map((action) => lamp(frame, action)), ['on', 'moving', 'missing', 'on', 'off', 'on', 'off', null, null]);
assert.ok(KNOWN.every((action) => lamp(null, action) === null && lamp({}, action) === null));
assert.deepEqual(['v_toggle_landing_system', 'v_toggle_all_doors', 'v_lights', 'v_ifcs_toggle_esp', 'v_eject'].map((action) => lampSays(frame, action)), ['DEPLOYING', 'CLOSED', 'ON', 'NOT FITTED', '']);
assert.equal(actionName('v_lights', new Map()), 'LIGHTS');
assert.equal(actionName('v_atc_request', new Map([['v_atc_request', 'Request Landing (Tap)']])), 'REQUEST LANDING');
assert.equal(actionName('v_brand_new', null), 'BRAND NEW');

// Every page to start from is whole: nothing overlaps or hangs over, and it survives a trip through the settings file.
for (const id of Object.keys(STARTERS)) {
  const page = starter(id);
  assert.ok(page.tiles.every((tile) => fits(page, tile)), id);
  assert.deepEqual(pagesOf(JSON.parse(JSON.stringify([page]))), [page], id);
}

const tile = (id, x, y, w = 1, h = 1) => ({ id, kind: 'value', field: 'speed', style: 'text', label: '', max: null, x, y, w, h });
const page = { id: 'p', name: 'P', cols: 4, rows: 2, tiles: [tile('a', 0, 0), tile('b', 1, 0), tile('c', 2, 0, 2, 2)] };
const spots = ({ tiles }) => tiles.map(({ x, y }) => `${x}${y}`).join(' ');
assert.equal(spots(move(page, 'a', 0, 1)), '01 10 20');
assert.equal(spots(move(page, 'a', 1, 0)), '10 00 20'); // changes places
assert.equal(move(page, 'a', 2, 0), page); // no room, another size
assert.equal(spots(move(page, 'c', 9, 9)), '00 10 20'); // stays on the page
assert.equal(put(page, tile('a', 0, 0, 2, 1)), page);
assert.deepEqual(free(page), [{ x: 0, y: 1 }, { x: 1, y: 1 }]);
assert.equal(regrid(page, 3, 2), null);
assert.equal(regrid(page, 99, 2).cols, 16);
assert.deepEqual([tileFor(page, { widget: 'chat' }, { x: 0, y: 1 })].map(({ w, h }) => [w, h]), [[2, 1]]);

// A settings file can say anything.
assert.deepEqual(pagesOf(null), []);
assert.deepEqual(pagesOf([null, 3, { id: '../x' }]), []);
const odd = pagesOf([{ id: 'ok', cols: 1e9, rows: 'x', name: 5, tiles: [null, { id: 'a', kind: 'action', action: 'v_x; drop' }, { id: 'b', kind: 'action', action: 'v_x', hold: 1e9 }, { id: 'c', kind: 'value', field: 'speed', x: 0, y: 0 }, { id: 'd', kind: 'value', field: 'nope', x: 1 }] }]);
assert.deepEqual([odd[0].cols, odd[0].rows, odd[0].name, odd[0].tiles.map(({ id, hold }) => [id, hold])], [16, 4, 'PAGE', [['b', 10_000]]]);
const many = everyAction('spaceship_radar', Array.from({ length: 30 }, (_, index) => ({ name: `v_${index}` })));
assert.deepEqual(many.map(({ name, tiles }) => [name, tiles.length]), [['SPACESHIP RADAR 1', 24], ['SPACESHIP RADAR 2', 6]]);
assert.deepEqual(pagesOf(many), many);

// Pages that come up by themselves: the most exact one that fits.
const all = ['FLIGHT', 'COMBAT', 'LANDING', 'MINING', 'ON FOOT', 'POWER'].map((name) => ({ id: name.toLowerCase().replace(' ', ''), name }));
const seen = (state, vehicle) => ({ actor: { state: { locomotion: 3, ...state } }, vehicle: vehicle && { state: vehicle } });
const flying = { type: 1, master_mode: { mode: 2 }, flight: { state: { gear: 1, landed: false } } };
const down = { ...flying, flight: { state: { gear: 3, landed: false } } };
assert.equal(pageFor(all, {}, null), null);
assert.equal(pageFor(all, {}, {}), null);
assert.equal(pageFor(all, {}, seen({ locomotion: 1 })), 'onfoot');
assert.equal(pageFor(all, {}, seen({ locomotion: 3, operator_mode: 2 }, flying)), 'flight');
assert.equal(pageFor(all, {}, seen({ locomotion: 3, operator_mode: 3 }, flying)), 'combat');
assert.equal(pageFor(all, {}, seen({ locomotion: 3, operator_mode: 3 }, down)), 'landing');
assert.equal(pageFor(all, {}, seen({ locomotion: 3, operator_mode: 7 }, down), { id: 'grin-roc', role: { name: 'Light Mining' } }), 'mining');
assert.equal(pageFor(all, {}, seen({ locomotion: 3 })), null); // a passenger
const [gladius, prospector] = [{ id: 'aegs-gladius', role: { name: 'Light Fighter' } }, { id: 'misc-prospector', role: { name: 'Light Mining' } }];
const rules = { power: { modes: [], ships: ['aegs-gladius'] }, onfoot: { modes: [], ships: [] }, mining: { modes: ['mining', 'gone'], kinds: ['NONE'], ships: ['misc-prospector'] } };
assert.equal(pageFor(all, rules, seen({ operator_mode: 2 }, flying), gladius), 'power');
assert.equal(pageFor(all, rules, seen({ operator_mode: 2 }, flying), prospector), 'flight');
assert.equal(pageFor(all, rules, seen({ operator_mode: 3 }, flying), gladius), 'combat');
assert.equal(pageFor(all, rules, seen({ operator_mode: 7 }, flying), prospector), 'mining');
assert.equal(pageFor(all, rules, seen({ operator_mode: 7 }, flying), gladius), 'power');
assert.equal(pageFor(all, rules, seen({ locomotion: 1 })), null);
// By kind of ship: a fighter's own page, also in combat, until the gear is down; a miner's before it mines.
const kinds = [...all, { id: 'fighter', name: 'FIGHTER' }];
const turned = (mode, vehicle, ship) => pageFor(kinds, {}, seen({ locomotion: 3, operator_mode: mode }, vehicle), ship);
assert.deepEqual([turned(2, flying, gladius), turned(3, flying, gladius), turned(2, down, gladius), turned(2, flying, prospector), turned(7, down, prospector), turned(3, flying, prospector), turned(2, flying, null)], ['fighter', 'fighter', 'landing', 'mining', 'mining', 'combat', 'flight']);
assert.equal(pageFor(kinds, { power: { modes: [], kinds: [], ships: ['aegs-gladius'] } }, seen({ operator_mode: 2 }, flying), gladius), 'power');
// Climbing in or out the game says mining for a moment, also in ships that can't.
const armed = { ...prospector, ports: [{ n: 'hardpoint_mining_arm' }] };
assert.equal(turned(7, flying, { ...gladius, ports: [{ n: 'hardpoint_gun' }] }), 'fighter');
assert.equal(turned(7, flying, armed), 'mining');
assert.equal(pageFor(all, {}, seen({ locomotion: 1, operator_mode: 7 }, flying)), 'onfoot');
assert.equal(pageFor(all, {}, seen({ operator_mode: 7 })), null);
console.log('displays ok');
