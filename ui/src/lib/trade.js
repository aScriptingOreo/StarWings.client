// Commodity trading (TOOLS > TRADE): trade.json (server/src/trade.ts, prices players reported to UEX) made readable,
// and the runs worth flying with a hold, a budget and a ship. Checked by `node ui/src/lib/trade.check.js [trade.json]`.
import { distance } from './map.js';
import { trip } from './quantum.js';

/** `trade` in uex.js with its rows as objects: `goods` with `sells` (shops you buy from) and `buys` (shops you sell to), best first. */
export function indexed(file) {
  const shops = file.shops.map(([name, place, system, mapId, flags, box, id]) => ({
    id, name, place, system, mapId, box, auto: flags.includes('a'), dock: flags.includes('d'), lift: flags.includes('e'), quiet: flags.includes('n'), owned: flags.includes('p'),
    spot: `${system}|${mapId ?? place}`, // several counters of one place are one stop
  }));
  const goods = file.goods.map((good) => {
    const offers = good.offers.map(([shop, buy, sell, stock, demand, left, full, least, most, hour]) => ({
      shop: shops[shop], buy, sell, stock, demand, left, full, least, most, at: hour * 3_600_000,
    }));
    return {
      ...good, offers,
      sells: offers.filter((offer) => offer.buy).sort((a, b) => a.buy - b.buy),
      buys: offers.filter((offer) => offer.sell).sort((a, b) => b.sell - a.sell),
    };
  });
  return { shops, goods, byName: new Map(goods.map((good) => [good.name, good])), taken: file.taken * 1000 };
}

/** The game's words for a stock or fill level, 1 to 7. */
export const LEVELS = ['', 'empty', 'very low', 'low', 'medium', 'high', 'very high', 'full'];

/** How long ago a price was reported. */
export function ago(at, now = Date.now()) {
  const hours = Math.max(0, Math.round((now - at) / 3_600_000));
  return hours < 1 ? 'just now' : hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

/** The same system pair either way round: `jumppoint_stanton_pyro` is in Stanton's file, `jumppoint_pyro_stanton` in Pyro's. */
const gate = (map, from, to) => map.byId.get(`jumppoint_${from}_${to}`) ?? map.byId.get(`rr_jp_${from}${to}`);

/** The straight quantum jumps from one shop to another, in metres, one per system crossed; null where the map can't say. */
export function legs(map, from, to) {
  if (from.spot === to.spot) return [];
  const [a, b] = [from, to].map((shop) => map?.byId.get(shop.mapId));
  if (!a || !b) return null;
  const [start, end] = [from.system.toLowerCase(), to.system.toLowerCase()];
  // Breadth first through the jump points the map has.
  let paths = [[start]];
  const seen = new Set([start]);
  while (paths.length && !paths.some((path) => path.at(-1) === end)) {
    paths = paths.flatMap((path) => ['stanton', 'pyro', 'nyx'].filter((next) => !seen.has(next) && gate(map, path.at(-1), next) && gate(map, next, path.at(-1))).map((next) => (seen.add(next), [...path, next])));
  }
  const path = paths.find((one) => one.at(-1) === end);
  if (!path) return null;
  return path.map((system, at) => distance(at ? gate(map, system, path[at - 1]).at : a.at, at < path.length - 1 ? gate(map, system, path[at + 1]).at : b.at));
}

/** What our times add to the jumps, in minutes: a jump point crossed, a hop on one planet or moon (the map's distance is 0
 * there); `stop` (landing and loading) is the player's own. */
export const CROSSING = 3;

/**
 * One load from `sell` (an offer you buy from) to `buy`: `{ scu, cost, profit, roi, each, capped }`, or null when
 * there is nothing to earn or load. `capped`: what kept the hold from filling: 'money', 'stock' or 'demand'.
 */
export function load(sell, buy, { hold, budget = 0, fill = false }) {
  const each = buy.sell - sell.buy;
  if (each <= 0) return null;
  const limits = [['money', budget ? Math.floor(budget / sell.buy) : Infinity], ...(fill ? [] : [['stock', sell.stock || Infinity], ['demand', buy.demand || Infinity]])];
  let [capped, scu] = [null, hold];
  for (const [name, most] of limits) if (most < scu) [capped, scu] = [name, most];
  // Boxes come no smaller than `least`.
  const box = Math.max(sell.least, buy.least, 1);
  if (scu < box) return null;
  return { scu, cost: scu * sell.buy, profit: scu * each, roi: each / sell.buy, each, capped };
}

/** Whether a shop is one you'd land at. */
const wanted = (shop, { system = '', auto = false, docks = false, box = 0 }) =>
  (!system || shop.system === system) && (!auto || shop.auto) && (!docks || shop.dock) && (!box || shop.box >= box);

/**
 * The best runs, `most` of them. `options`: `hold` (SCU), `budget` (aUEC, 0 = any), `good` (name), `from` and `to` (a
 * shop's `spot`), `system` (stay in it), `auto`, `docks`, `illegal`, `fill` (ignore stock and demand), `fresh` (days since both prices were reported, 0 = any), `loop` (rank there
 * and back again), `stop` (minutes per stop), `sort` ('hour', 'profit', 'roi', 'each'). `ship` = `{ quantum, qtFuel }`
 * (loadout totals), without it no times. Each run: `{ id, good, sell, buy, ...load, metres, back }`
 * plus `total`, `minutes` and `hour` for all of it: with `loop` also the way back, empty when nothing pays.
 */
export function runs(data, map, ship, options, most = 200) {
  const best = new Map(); // "spot>spot" -> its best load
  const all = [];
  const oldest = options.fresh ? (options.now ?? Date.now()) - options.fresh * 86_400_000 : 0;
  for (const good of data.goods) {
    if (good.illegal && !options.illegal) continue;
    for (const sell of good.sells) {
      if (sell.left === 1 && !options.fill) continue; // out of stock
      if (sell.at < oldest || !wanted(sell.shop, options)) continue;
      for (const buy of good.buys) {
        if (buy.sell <= sell.buy) break; // sorted: the rest pay less
        if (buy.at < oldest || buy.shop.spot === sell.shop.spot || (buy.full === 7 && !options.fill) || !wanted(buy.shop, options)) continue;
        const one = load(sell, buy, options);
        if (!one) continue;
        const run = { id: `${good.name}|${sell.shop.name}|${buy.shop.name}`, good, sell, buy, ...one };
        const pair = `${sell.shop.spot}>${buy.shop.spot}`;
        if (!(best.get(pair)?.profit >= run.profit)) best.set(pair, run);
        all.push(run);
      }
    }
  }
  const ways = new Map(); // legs and minutes, the same both ways
  const way = (from, to) => {
    const key = [from.spot, to.spot].sort().join('>');
    if (!ways.has(key)) ways.set(key, travel(map, ship, from, to));
    return ways.get(key);
  };
  const stop = options.stop ?? 0;
  const out = all
    .filter(({ good, sell, buy }) => (!options.good || good.name === options.good) && (!options.from || sell.shop.spot === options.from) && (!options.to || buy.shop.spot === options.to))
    .map((run) => {
      const { metres, flying } = way(run.sell.shop, run.buy.shop);
      const back = best.get(`${run.buy.shop.spot}>${run.sell.shop.spot}`) ?? null;
      const minutes = flying == null ? null : flying + stop * 2;
      const loop = options.loop ? { profit: run.profit + (back?.profit ?? 0), minutes: minutes && minutes * 2 } : { profit: run.profit, minutes };
      return { ...run, back, metres, minutes: loop.minutes, hour: loop.minutes ? (loop.profit / loop.minutes) * 60 : null, total: loop.profit };
    });
  const by = { hour: (run) => run.hour ?? -1, profit: (run) => run.total, roi: (run) => run.roi, each: (run) => run.each }[options.sort] ?? ((run) => run.total);
  // There and back is one trip, whichever end it starts from.
  const seen = new Set();
  const once = (run) => {
    const key = options.loop && run.back ? [run.id, run.back.id].sort().join() : run.id;
    return !seen.has(key) && seen.add(key);
  };
  return out.sort((a, b) => by(b) - by(a) || b.total - a.total || (a.id < b.id ? -1 : 1)).filter(once).slice(0, most);
}

/** The way between two shops: `{ metres, flying }` (minutes with this ship), null where the map or the ship can't say. */
export function travel(map, ship, from, to) {
  const jumps = legs(map, from, to);
  if (!jumps) return { metres: null, flying: null };
  const metres = jumps.reduce((sum, one) => sum + one, 0);
  if (!ship?.quantum) return { metres, flying: null };
  const seconds = jumps.reduce((sum, one) => sum + (trip(ship.quantum, ship.qtFuel, one)?.seconds ?? 0), 0);
  return { metres, flying: metres ? seconds / 60 + CROSSING * Math.max(0, jumps.length - 1) : CROSSING };
}

// A kept or shared route: its loads by the shops' and goods' names, so it outlives the day's prices.
const NAME = 100;
/** A run (and its way back) as the names it's kept by: `[[good, from, to], …]`. */
export const named = (run, loop) => [run, loop && run.back].filter(Boolean).map(({ good, sell, buy }) => [good.name, sell.shop.name, buy.shop.name]);
export const packed = (route) => JSON.stringify(route);
/** What an org mate shared, or null when it isn't a route: anyone could have written it. */
export function unpacked(text) {
  try {
    const route = JSON.parse(text);
    const fine = Array.isArray(route) && route.length > 0 && route.length <= 6 && route.every((one) => Array.isArray(one) && one.length === 3 && one.every((name) => typeof name === 'string' && name && name.length <= NAME));
    return fine ? route : null;
  } catch {
    return null;
  }
}

/** A kept route at today's prices: `loads` (null where a shop or good no longer trades it), what they earn together, and how long they take. */
export function priced(data, map, ship, route, options) {
  const loads = route.map(([name, from, to]) => {
    const good = data.byName.get(name);
    const sell = good?.sells.find((offer) => offer.shop.name === from);
    const buy = good?.buys.find((offer) => offer.shop.name === to);
    const one = sell && buy && load(sell, buy, options);
    return { name, from, to, good, sell, buy, run: one || null, ...(sell && buy ? travel(map, ship, sell.shop, buy.shop) : { metres: null, flying: null }) };
  });
  const profit = loads.reduce((sum, one) => sum + (one.run?.profit ?? 0), 0);
  const minutes = loads.some((one) => one.flying == null) ? null : loads.reduce((sum, one) => sum + one.flying + (options.stop ?? 0) * 2, 0);
  return { loads, profit, minutes, hour: minutes ? (profit / minutes) * 60 : null };
}
