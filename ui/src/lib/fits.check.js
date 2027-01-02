import assert from 'node:assert/strict';
import { search, unpacked } from './fits.js';

const chart = unpacked({
  build: '5.0',
  vehicles: [['Nova', 'vehicle'], ['C8 Pisces', 'snub'], ['Cutlass / Variants', 'ship'], ['Cutlass Black', 'ship'], ['Nomad', 'ship']],
  ships: [['Polaris', 'YYYYM', {}, ''], ['C2 and M2 Hercules', 'YYNNN', {}, ''], ['Carrack', 'NYNNN', {}, ''], ['Carrack Expedition', 'NYNNN', {}, ''], ['Nomad', 'NMNN?', {}, ''], ['Cutlass Black', 'NNNNN', {}, ''], ['Cutlass Red', 'NNNNN', {}, ''], ['C8 Pisces', 'NNNNN', {}, '']],
});
const names = (query, picked) => {
  const { ships, vehicles, missed } = search(chart, query, picked);
  return [ships.map((one) => one.name).join(), vehicles.length === chart.vehicles.length ? '*' : vehicles.map((one) => one.name).join(), missed.join()];
};
assert.equal(names('')[0].split(',').length, 8);
assert.deepEqual(names('Nova, C2'), ['C2 and M2 Hercules', 'Nova', '']);
assert.deepEqual(names('nova'), ['Polaris,C2 and M2 Hercules', 'Nova', '']);
assert.deepEqual(names('pisces carrack'), ['Carrack', 'C8 Pisces', '']);
assert.deepEqual(names('carrack nova'), ['Carrack', 'Nova', '']); // whatever the answer
assert.deepEqual(names('carrack'), ['Carrack', '*', '']);
assert.deepEqual(names('expedition nova'), ['Carrack Expedition', 'Nova', '']);
assert.deepEqual(names('nomad'), ['Polaris,Nomad', '*', '']); // its own row and who takes it
assert.deepEqual(names('cutlass black'), ['Polaris,Cutlass Black', '*', '']);
assert.deepEqual(names('cutlass nomad'), ['Nomad,Cutlass Black,Cutlass Red', 'Cutlass / Variants,Cutlass Black,Nomad', '']);
assert.deepEqual(names('starlifter zzz'), ['C2 and M2 Hercules', '*', 'zzz']);
assert.equal(names('', ['Nova', 'Cutlass Black'])[0], 'Polaris');
console.log('fits ok');
