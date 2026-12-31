// node ui/src/lib/hud.check.js
import assert from 'node:assert/strict';
import { AMBER, RED, chronoRuns, failing, groupContracts, placeText, shieldFaces, systemIn, trouble } from './hud.js';

// Which system: a gateway is called after where it leads, not after where it is.
for (const [code, system] of [['RR_JP_StantonPyro', 'STANTON'], ['LOC_rs_ext_stan-pyro_jp1', 'STANTON'], ['rs_ext_pyro-stan_jp1', 'PYRO'], ['rr_jp_nyxpyro', 'NYX'], ['RR_HUR_L1', 'STANTON'], ['rs_ext_cru-leo1', 'STANTON'], ['LOC_RR_S3_L1', 'STANTON'], ['RR_P3_LEO', 'PYRO'], ['Orison_LOC', 'STANTON'], ['GrimHEX_OC', 'STANTON'], ['levski_all-001', 'NYX'], ["Location_HT_A_SecurityPost_S_001 (Standish's Security)", 'NYX'], ['MISSION_QT_Quantum_Beacon_9', null], [null, null]]) assert.equal(systemIn(code), system, code);
assert.deepEqual([placeText('Pyro Gateway', 'RR_JP_StantonPyro'), placeText('Pyro Gateway', 'rr_jp_nyxpyro', true), placeText('Pyro Gateway', 'rr_jp_stantonpyro', true), placeText('Stanton', 'StantonSolarSystem'), placeText('Mission beacon', 'mission_qt_1'), placeText(null, 'rr_p3_leo')], ['STANTON · PYRO GATEWAY', 'NYX · PYRO GATEWAY', 'STAN · PYRO GATEWAY', 'STANTON', 'MISSION BEACON', '']);

const faces = (shieldFaces_, extra) => shieldFaces({ shieldFaces: shieldFaces_, shields: null, shieldsOff: false, ...extra });
assert.deepEqual(faces([100, 80, 45, 10]), [100, 80, 45, 10]);
assert.deepEqual(faces([60, 0], { shields: 30 }), [60, 0, undefined, undefined]);
assert.deepEqual(faces([0], { shields: 50 }), [0, 0, 0, 0]);
assert.deepEqual(faces([], { shields: 70 }), [70, 70, 70, 70]);
assert.deepEqual(faces([], { shieldsOff: true }), [0, 0, 0, 0]);
assert.deepEqual(faces([]), [null, null, null, null]);

const ship = (extra) => ({ type: 'Ship', hull: 100, crewHealth: 100, annunciators: [], powerOff: [], shieldsOff: false, ...extra });
assert.deepEqual(failing(ship({ annunciators: [['PWR', 1], ['SHLD', 2], ['HIT', 6], ['MISL', 5]], hydrogen: 80, quantum: null }), 90), []);
assert.deepEqual(failing(ship({ annunciators: [['COOL', 4], ['THR', 5]], quantum: 8, crewHealth: 41, oxygen: 12 }), 245), [['HP', RED, 41], ['O2', RED, 12], ['THR', RED], ['COOL', AMBER], ['QT', AMBER, 8], ['MS', RED, 245]]);
assert.deepEqual(failing(ship({ powerOff: ['PLANT', 'SHLD'], shieldsOff: true, annunciators: [['PWR', 6]] })), [['PWR OFF', AMBER]]);
assert.deepEqual(failing({ type: 'Actor', life: 'Dead', oxygen: 9, hunger: 50, thirst: 18 }), []);
assert.equal(trouble(null), null);
assert.equal(trouble(ship()), null);
assert.equal(trouble(ship({ hull: null, crewHealth: null })), null); // the game sent nothing: not a problem
assert.equal(trouble(ship({ hull: 0 })), 'HULL');
assert.equal(trouble(ship({ crewHealth: 12 })), 'HURT');
assert.equal(trouble(ship({ annunciators: [['WPN', 4], ['HIT', 6]] })), null); // minor, or not a system
assert.equal(trouble(ship({ annunciators: [['WPN', 4], ['THR', 5]] })), 'THR');
assert.equal(trouble({ type: 'Actor', life: 'Incapacitated', health: 5 }), 'DOWN');
assert.equal(trouble({ type: 'Actor', health: 90, oxygen: 10 }), 'O2');
// A wing's contracts: one entry for a shared one, by id or by title, two for two of a kind.
const took = (name, ...missions) => ({ name, missions: missions.map(([id, title, acceptedAt]) => ({ id, title, acceptedAt })) });
const contracts = groupContracts([took('A', ['1', '<EM3>Haul</EM3> [BP]*', 't2'], ['2', 'Bounty']), took('B', ['9', 'Haul', 't1'], ['8', 'Haul']), took('C', ['7', 'haul'], ['8', 'Haul']), { name: 'D' }]);
assert.deepEqual(contracts.map(({ mission, names, acceptedAt }) => [mission.id, names.join(), acceptedAt]), [['1', 'A,B,C', 't1'], ['2', 'A', undefined], ['8', 'B,C', undefined]]);
const timing = (own, org = null, local = false) => chronoRuns({ clockOffset: 0, local, chronoKey: 'w1', chronos: { w1: own, org } }, 100_000);
const chrono = (extra) => ({ mode: 'stopwatch', running: true, anchor: 40_000, base: 0, target: null, ...extra });
assert.equal(timing(chrono()), true);
assert.equal(timing(chrono({ running: false })), false);
assert.equal(timing(null, chrono()), true);
assert.equal(timing(null, chrono(), true), false); // no link: the org's isn't shown
assert.equal(timing(chrono({ mode: 'countdown', target: 90_000 })), true);
assert.equal(timing(chrono({ mode: 'countdown', target: 50_000 })), true); // zero ten seconds ago
assert.equal(timing(chrono({ mode: 'countdown', target: 30_000 })), false);
assert.equal(chronoRuns(null, 0), false);
console.log('hud ok');
