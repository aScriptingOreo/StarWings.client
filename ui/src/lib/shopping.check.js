// node ui/src/lib/shopping.check.js
import assert from 'node:assert/strict';
import { plan } from './shopping.js';

const offer = (where, buy, name = 'Shop') => ({ where, system: 'Stanton', place: where.toLowerCase(), name, buy });
const wanted = [
  { id: 'gun', name: 'Gun', count: 2, offers: [offer('Area18', 100), offer('Lorville', 90)] },
  { id: 'cooler', name: 'Cooler', count: 1, offers: [offer('Area18', 50), offer('Grim HEX', 40)] },
  { id: 'shield', name: 'Shield', count: 1, offers: [offer('Area18', 70)] },
  { id: 'qd', name: 'Drive', count: 1, offers: [offer('Lorville', 300)] },
  { id: 'stock', name: 'Stock thing', count: 1, offers: [] },
];
const result = plan(wanted);
// Two stops cover everything: Area18 (3 items) then Lorville (the drive). The gun is cheaper at Lorville, which is a stop anyway.
assert.deepEqual(result.stops.map((stop) => [stop.where, stop.items.map((item) => item.name)]), [['Area18', ['Cooler', 'Shield']], ['Lorville', ['Gun', 'Drive']]]);
assert.equal(result.stops[1].items[0].price, 180);
assert.deepEqual(result.missing, ['Stock thing']);
assert.equal(result.total, 50 + 70 + 180 + 300);
assert.deepEqual(plan([]), { stops: [], missing: [], total: 0 });
console.log('shopping ok');
