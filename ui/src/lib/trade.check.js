// node ui/src/lib/trade.check.js [trade.json, as `trade` in uex.js makes it]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexed, legs, load, named, packed, priced, runs, travel, unpacked } from './trade.js';

const place = (id, x) => [id, { id, at: [x, 0, 0] }];
const map = { byId: new Map([place('a', 0), place('b', 10e9), place('p', 5e9), place('n', 1e9),
  place('jumppoint_stanton_pyro', 20e9), place('jumppoint_pyro_stanton', 0), place('jumppoint_pyro_nyx', 8e9), place('jumppoint_nyx_pyro', 0)]) };
const file = {
  taken: 1,
  shops: [['A', 'Alpha', 'Stanton', 'a', 'a', 32], ['B', 'Beta', 'Stanton', 'b', '', 32], ['P', 'Pi', 'Pyro', 'p', '', 8], ['N', 'Nu', 'Nyx', 'n', '', 32], ['X', 'Lost', 'Pyro', null, '', 32], ['A2', 'Alpha', 'Stanton', 'a', '', 32]],
  goods: [
    // [shop, buy, sell, stock, demand, left, full, least, most, hour]
    { name: 'Gold', code: 'G', kind: 'Metal', past: [], offers: [[0, 100, 0, 50, 0, 4, 0, 1, 32, 1], [1, 0, 150, 0, 0, 0, 1, 1, 32, 1], [2, 0, 300, 0, 20, 0, 1, 1, 32, 1], [5, 0, 900, 0, 0, 0, 1, 1, 32, 1]] },
    { name: 'Waste', code: 'W', kind: 'Waste', past: [], offers: [[1, 10, 0, 0, 0, 7, 0, 8, 32, 1], [0, 0, 20, 0, 0, 0, 1, 8, 32, 1]] },
    { name: 'Slam', code: 'S', kind: 'Drug', illegal: true, past: [], offers: [[0, 1, 0, 99, 0, 7, 0, 1, 32, 1], [1, 0, 1000, 0, 0, 0, 1, 1, 32, 1]] },
    { name: 'Gone', code: 'X', kind: 'Gas', past: [], offers: [[0, 1, 0, 0, 0, 1, 0, 1, 32, 1], [1, 0, 1000, 0, 0, 0, 1, 1, 32, 1], [2, 0, 900, 0, 0, 0, 7, 1, 32, 1]] },
  ],
};
const data = indexed(file);
const [A, B, P, N, X] = data.shops;

// Ways: straight in a system, by the jump points between them, unknown without a map place.
assert.deepEqual(legs(map, A, B), [10e9]);
assert.deepEqual(legs(map, A, P), [20e9, 5e9]);
assert.deepEqual(legs(map, A, N), [20e9, 8e9, 1e9]);
assert.equal(legs(map, A, X), null);

// A load is as big as hold, money, stock and demand allow, and says which one it was.
const [gold, waste] = data.goods;
const at = (good, from, to, options) => load(good.sells.find((o) => o.shop === from), good.buys.find((o) => o.shop === to), options);
assert.deepEqual(at(gold, A, B, { hold: 40 }), { scu: 40, cost: 4000, profit: 2000, roi: 0.5, each: 50, capped: null });
assert.equal(at(gold, A, B, { hold: 96 }).capped, 'stock');
assert.deepEqual([at(gold, A, P, { hold: 96 }).scu, at(gold, A, P, { hold: 96 }).capped], [20, 'demand']);
assert.deepEqual([at(gold, A, B, { hold: 96, budget: 1050 }).scu, at(gold, A, B, { hold: 96, budget: 1050 }).capped], [10, 'money']);
assert.equal(at(gold, A, P, { hold: 96, fill: true }).scu, 96);
assert.equal(at(waste, B, A, { hold: 6 }), null, 'smallest box is 8');

// Runs: no contraband, nothing sold out, no run within one place; the other way's load comes along.
const ship = { quantum: { burn: 10, stats: { speed: 2e8, accel1: 1e7, accel2: 1e7, spool: 5 } }, qtFuel: 100 };
const best = runs(data, map, ship, { hold: 40, stop: 5, sort: 'profit' });
assert.deepEqual(best.map((run) => run.id), ['Gold|A|P', 'Gold|A|B', 'Waste|B|A']);
assert.equal(best[1].back.id, 'Waste|B|A');
assert.ok(best[1].minutes > 10 && best[1].minutes < 13 && best[0].minutes > best[1].minutes + 3);
assert.deepEqual(runs(data, map, ship, { hold: 40, stop: 5, sort: 'hour' }).map((run) => run.id)[0], 'Gold|A|P');
assert.equal(runs(data, map, ship, { hold: 40, loop: true, sort: 'profit' }).find((run) => run.id === 'Gold|A|B').total, 2400);
assert.deepEqual(runs(data, map, ship, { hold: 40, loop: true, sort: 'profit' }).map((run) => run.id), ['Gold|A|P', 'Gold|A|B'], 'there and back is listed once');
assert.deepEqual(runs(data, map, null, { hold: 40, fresh: 3, now: 86_400_000 * 5 }), [], 'reported too long ago');
assert.equal(travel({ byId: new Map([place('a', 0), place('b', 0)]) }, ship, A, B).flying, 3);
assert.deepEqual(runs(data, map, null, { hold: 40, system: 'Stanton', sort: 'hour' }).map((run) => [run.id, run.hour]), [['Gold|A|B', null], ['Waste|B|A', null]]);
assert.equal(runs(data, map, null, { hold: 40, illegal: true })[0].id, 'Slam|A|B');
assert.ok(runs(data, map, null, { hold: 40, fill: true }).some((run) => run.id === 'Gone|A|B'));
assert.deepEqual(runs(data, map, null, { hold: 40, good: 'Waste' }).map((run) => run.id), ['Waste|B|A']);
assert.deepEqual(runs(data, map, null, { hold: 40, from: B.spot }).map((run) => run.id), ['Waste|B|A']);
assert.deepEqual(runs(data, map, null, { hold: 40, auto: true }), []);

// Kept routes: by name, priced again; what someone else wrote is checked.
const route = named(best[1], true);
assert.deepEqual(unpacked(packed(route)), [['Gold', 'A', 'B'], ['Waste', 'B', 'A']]);
assert.equal(priced(data, map, ship, route, { hold: 40, stop: 5 }).profit, 2400);
assert.deepEqual(priced(data, map, ship, [['Gone Bad', 'A', 'B']], { hold: 40 }).loads[0].run, null);
for (const bad of ['', 'null', '[]', '[["a","b"]]', '[["a","b",3]]', '{"a":1}', JSON.stringify([['a', 'b', 'c'.repeat(101)]])]) assert.equal(unpacked(bad), null, bad);

if (process.argv[2]) {
  const real = indexed(JSON.parse(readFileSync(process.argv[2])));
  const start = performance.now();
  const top = runs(real, null, null, { hold: 96, sort: 'profit' });
  assert.ok(top.length > 50 && top.every((run) => run.profit > 0 && run.scu <= 96));
  console.log(`${real.goods.length} goods, best with 96 SCU: ${top[0].id} for ${top[0].profit} aUEC (${Math.round(performance.now() - start)} ms)`);
  const longest = Math.max(...real.goods.map((good) => good.name.length)) + 2 * Math.max(...real.shops.map((shop) => shop.name.length));
  assert.ok(2 * (longest + 12) < 400, 'a route there and back fits the board');
}
console.log('trade ok');
