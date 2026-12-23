// Run: node ui/src/lib/quantum.check.js
import assert from 'node:assert/strict';
import { flown, trip } from './quantum.js';

const drive = { speed: 200e6, accel1: 10e6, accel2: 30e6, spool: 5, fuel: 0.01 };
const long = trip(drive, 0.5, 20e9); // 100 s at speed, 10 s lost to the ramps
assert.deepEqual([long.seconds, long.share, long.range], [115, 0.4, 50e9]);
assert.equal(trip(drive, 0.5, 5e8).seconds, 15); // never reaches full speed: 2 × √(5e8 / 20e6)
assert.equal(trip(drive, 0, 5e8).share, null);
assert.equal(trip(null, 1, 1), null);
const list = ['MISC Prospector', 'RSI Constellation Andromeda', 'RSI Constellation Taurus', 'Aegis Gladius Valiant', 'Aegis Gladius'].map((name) => ({ id: '', text: { name } }));
list.push({ id: 'rsi-constellation-mk5-centaurus', text: { name: 'RSI Constellation Mk V Centaurus' } });
assert.equal(flown(list, 'Constellation Mk5 Centaurus').text.name, 'RSI Constellation Mk V Centaurus');
assert.equal(flown(list, 'Prospector').text.name, 'MISC Prospector');
assert.equal(flown(list, 'Gladius').text.name, 'Aegis Gladius');
assert.equal(flown(list, 'Hammerhead'), null);
assert.equal(flown(list, null), null);
console.log('quantum ok');
