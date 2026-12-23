// FINDER's search (pages/Finder.svelte) over finder.json (from the server). Checked by `node ui/src/lib/finder.check.js`.
import { plain } from './markup.js';

/** An item's offer as an object. `place` is the map's id for it, null when the map lacks it. */
const unpack = (shops) => ([shop, buy, sell, rent, day]) => {
  const [name, where, system, place] = shops[shop];
  return { shop, name, where, system, place, buy, sell, rent, date: new Date(day * 86400_000) };
};

/** The PLACE and SYSTEM chips' places in the loot data: which of them count. */
const wanted = (data, chips) => {
  const where = chips.filter((chip) => OFFER[chip.kind]);
  return data.lootPlaces.map((spot) => where.every((chip) => OFFER[chip.kind](spot, chip.value)));
};

/**
 * Where an item lies around, best odds first (odds only compare places with each other), same-named places
 * as one row (`count`), whole bodies (caves, unmarked sites) last. An item can have hundreds of places:
 * ask only for what's shown.
 */
export function lootOf(data, item, chips = []) {
  const counts = wanted(data, chips);
  const at = new Map();
  for (const [source, share] of item.loot ?? []) {
    for (const [place, spots, weight] of data.loot.sources[source]) {
      if (!counts[place]) continue;
      const spot = at.get(place) ?? { spots: 0, odds: 0 };
      // One spot can hold several kinds of crate, so the kind with the most spots counts.
      at.set(place, { spots: Math.max(spot.spots, spots), odds: spot.odds + weight * share });
    }
  }
  const rows = new Map();
  for (const [index, spot] of [...at].sort((a, b) => b[1].odds - a[1].odds)) {
    const place = data.lootPlaces[index];
    const key = `${place.where}|${place.system}`;
    const row = rows.get(key);
    if (row) row.count++;
    else rows.set(key, { ...place, ...spot, count: 1 });
  }
  return [...rows.values()].sort((a, b) => a.body - b.body || b.odds - a.odds);
}

/** The crates an item turns up in, likeliest first (ids for crates.json). [] when it only lies loose, or the data is older. */
export function cratesOf(data, item) {
  const odds = new Map();
  for (const [source, share] of item.loot ?? []) {
    for (const [crate, weight] of data.loot.held?.[source] ?? []) odds.set(crate, (odds.get(crate) ?? 0) + weight * share);
  }
  return [...odds].sort((a, b) => b[1] - a[1]).map(([crate]) => data.loot.crates[crate]);
}

/** finder.json with offers unpacked, best first: cheapest to buy, then to rent, then best paying. */
export function index(data) {
  // UEX and the map spell some places differently (Checkmate Station): one name, the map's.
  const named = new Map((data.loot?.places ?? []).map(([place, text]) => [place, plain(text.name)]));
  data = { ...data, shops: data.shops.map(([name, where, system, place]) => [name, named.get(place) ?? where, system, place]) };
  const open = unpack(data.shops);
  const last = (price) => price || Infinity;
  const order = (a, b) => (last(a.buy) === last(b.buy) ? (last(a.rent) === last(b.rent) ? b.sell - a.sell : last(a.rent) - last(b.rent)) : last(a.buy) - last(b.buy));
  const items = data.items.map((item, id) => {
    const name = plain(item.text.name);
    return { ...item, id, name, offers: (item.offers ?? []).map(open).sort(order), words: [name, item.kind, plain(item.maker?.name ?? '')].join(' ').toLowerCase() };
  });
  const lootPlaces = (data.loot?.places ?? []).map(([place, text, system, kind]) => ({
    place,
    where: plain(text.name),
    system: system[0].toUpperCase() + system.slice(1),
    body: ['planet', 'moon', 'star'].includes(kind),
  }));
  return { ...data, items, lootPlaces };
}

/** What a chip of each kind asks of an item, and (PLACE, SYSTEM) which offers and loot count. */
const ITEM = {
  ITEM: (item, value) => item.name === value,
  TYPE: (item, value) => item.kind === value,
  MAKER: (item, value) => plain(item.maker?.name ?? '') === value,
};
const OFFER = {
  PLACE: (offer, value) => offer.where === value,
  SYSTEM: (offer, value) => offer.system === value,
};

/** Items matching every typed word and chip, with the offers and loot the chips leave; exact names first, then those found somewhere. `show`: 'shop' or 'loot' only. */
export function search(data, query, chips, show = '') {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const about = chips.filter((chip) => ITEM[chip.kind]);
  const where = chips.filter((chip) => OFFER[chip.kind]);
  // Sources with a spot at a place the chips leave.
  const counts = wanted(data, chips);
  const near = data.loot?.sources.map((spots) => spots.some(([place]) => counts[place])) ?? [];
  const out = [];
  for (const item of data.items) {
    if (!words.every((word) => item.words.includes(word)) || !about.every((chip) => ITEM[chip.kind](item, chip.value))) continue;
    const here = (spot) => where.every((chip) => OFFER[chip.kind](spot, chip.value));
    const offers = show === 'loot' ? [] : item.offers.filter(here);
    const loot = show !== 'shop' && (item.loot ?? []).some(([source]) => near[source]);
    if ((where.length || show) && !offers.length && !loot) continue;
    out.push({ ...item, offers, looted: loot });
  }
  const exact = words.join(' ');
  const rank = (item) => (item.name.toLowerCase() === exact ? 0 : item.offers.length || item.looted ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b));
}

/** Everything the search box can offer: items, then types, makers, systems and places, each once. */
export function suggestions(data) {
  const list = new Map();
  const add = (kind, value, terms) => value && !list.has(`${kind}:${value}`) && list.set(`${kind}:${value}`, { id: `${kind}:${value}`, kind, value, name: value, terms });
  for (const item of data.items) add('ITEM', item.name, [item.kind]);
  for (const item of data.items) {
    add('TYPE', item.kind);
    add('MAKER', plain(item.maker?.name ?? ''));
  }
  for (const [, where, system] of data.shops) {
    add('SYSTEM', system);
    add('PLACE', where, [system]);
  }
  for (const [, text, system] of data.loot?.places ?? []) add('PLACE', plain(text.name), [system]);
  return [...list.values()];
}
