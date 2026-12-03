// BUILD's shopping list: the modules a build adds, bought in as few stops as possible.
// Checked by `node ui/src/lib/shopping.check.js`.

/**
 * `wanted`: `[{ id, name, count, offers }]` (offers: FINDER's, `{ where, system, place, name, buy }`).
 * Picks stops greedily, the place selling the most of what's left first (cheaper on a tie), then buys each
 * module at the cheapest stop chosen. Returns `{ stops: [{ where, system, place, items: [{ name, count, shop, price }], total }], missing: [name], total }`.
 */
export function plan(wanted) {
  // Per item, the cheapest offer at each place.
  const at = new Map(); // place key -> { where, system, place, sells: Map(itemIndex -> offer) }
  wanted.forEach((item, index) => {
    for (const offer of item.offers ?? []) {
      if (!offer.buy) continue;
      const key = `${offer.where}|${offer.system}`;
      const spot = at.get(key) ?? { where: offer.where, system: offer.system, place: offer.place, sells: new Map() };
      if (!spot.sells.has(index) || offer.buy < spot.sells.get(index).buy) spot.sells.set(index, offer);
      at.set(key, spot);
    }
  });
  const missing = wanted.filter((item, index) => ![...at.values()].some((spot) => spot.sells.has(index))).map((item) => item.name);
  const left = new Set(wanted.map((item, index) => index).filter((index) => [...at.values()].some((spot) => spot.sells.has(index))));
  const chosen = [];
  while (left.size) {
    const cost = (spot) => [...spot.sells].filter(([index]) => left.has(index)).reduce((sum, [index, offer]) => sum + offer.buy * wanted[index].count, 0);
    const covers = (spot) => [...spot.sells.keys()].filter((index) => left.has(index)).length;
    const best = [...at.values()].sort((a, b) => covers(b) - covers(a) || cost(a) - cost(b) || a.where.localeCompare(b.where))[0];
    chosen.push(best);
    for (const index of best.sells.keys()) left.delete(index);
  }
  const stops = chosen.map((spot) => ({ where: spot.where, system: spot.system, place: spot.place, items: [], total: 0 }));
  wanted.forEach((item, index) => {
    const options = chosen.map((spot, at) => [at, spot.sells.get(index)]).filter(([, offer]) => offer);
    if (!options.length) return;
    const [stop, offer] = options.sort((a, b) => a[1].buy - b[1].buy)[0];
    stops[stop].items.push({ name: item.name, count: item.count, shop: offer.name, price: offer.buy * item.count });
    stops[stop].total += offer.buy * item.count;
  });
  const used = stops.filter((stop) => stop.items.length);
  return { stops: used, missing, total: used.reduce((sum, stop) => sum + stop.total, 0) };
}
