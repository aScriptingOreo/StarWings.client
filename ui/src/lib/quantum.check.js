// Run: node ui/src/lib/quantum.check.js
import assert from 'node:assert/strict';
import { flown, trip } from './quantum.js';

const drive = { burn: 10, stats: { speed: 200e6, accel1: 10e6, accel2: 30e6, spool: 5 } };
const long = trip(drive, 0.5, 20e9); // 100 s at speed, 10 s lost to the ramps
assert.deepEqual([long.seconds, long.share, long.range], [115, 0.4, 50e9]);
assert.equal(trip(drive, 0.5, 5e8).seconds, 15); // never reaches full speed: 2 × √(5e8 / 20e6)
assert.equal(trip(drive, 0, 5e8).share, null);
assert.equal(trip(null, 1, 1), null);
// The Expedition drive in an Avenger: erkul.games says 6 min 14 s of travel, 4.6 s of spooling and 0.34 of 0.6 SCU for 67.97 Gm.
const expedition = trip({ burn: 5, stats: { speed: 189309100, accel1: 8112136, accel2: 21154770, spool: 4.6 } }, 0.6, 67.97e9);
assert.ok(Math.abs(expedition.seconds - 378.6) < 4 && Math.abs(expedition.share * 0.6 - 0.34) < 0.001 && Math.abs(expedition.range - 120e9) < 1, JSON.stringify(expedition));
const list = ['MISC Prospector', 'RSI Constellation Andromeda', 'RSI Constellation Taurus', 'Aegis Gladius Valiant', 'Aegis Gladius'].map((name) => ({ id: '', text: { name } }));
list.push({ id: 'rsi-constellation-mk5-centaurus', text: { name: 'RSI Constellation Mk V Centaurus' } });
assert.equal(flown(list, 'Constellation Mk5 Centaurus').text.name, 'RSI Constellation Mk V Centaurus');
assert.equal(flown(list, 'Prospector').text.name, 'MISC Prospector');
assert.equal(flown(list, 'Gladius').text.name, 'Aegis Gladius');
assert.equal(flown(list, 'Hammerhead'), null);
assert.equal(flown(list, null), null);
assert.equal(flown(list, false), null);
console.log('quantum ok');
