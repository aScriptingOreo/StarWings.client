// Commodity prices (TOOLS > TRADE) and players' listings (TOOLS > MARKET), asked of UEX's public API by this window
// itself: no key, nothing about you is sent, at most 120 requests a minute per address. UEX says how long each answer
// stays good (prices 30 min, shops 12 h) and the web view keeps them that long, so opening a page again costs nothing.
const API = 'https://api.uexcorp.space/2.0/';
const DAY = 86_400;

// Someone else's data: text is capped, numbers must be numbers.
const str = (value) => (typeof value === 'string' ? value.trim().slice(0, 200) : '');
const num = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : 0);
// What a player typed: one line, no control characters, capped.
const line = (value, most) => (typeof value === 'string' ? value.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, most) : '');

/** One of UEX's tables; when it can't be reached or is down, the last answer the web view kept. */
async function table(name, query = '') {
  const ask = (cache) => fetch(`${API}${name}${query}`, { cache, signal: AbortSignal.timeout(30_000) });
  let response = await ask('default').catch(() => null);
  if (!response?.ok) response = await ask('force-cache');
  const body = response.ok ? await response.json() : null;
  if (body?.status !== 'ok' || !Array.isArray(body.data)) throw new Error(`UEX ${name}: HTTP ${response.status}`);
  return body.data;
}

const FLAGS = [['is_auto_load', 'a'], ['has_loading_dock', 'd'], ['has_freight_elevator', 'e'], ['is_nqa', 'n'], ['is_player_owned', 'p']];

/**
 * What `indexed` in trade.js reads. `shops`: [name, place, system, map id, what it has (`FLAGS`), biggest box in SCU, UEX's id].
 * An offer: [shop, you pay, you get, SCU in stock, SCU wanted (0 = not reported), stock level, fill level (1 empty to 7 full,
 * 0 unknown), smallest box, biggest box, hour reported]. Map ids come from finder.json's `shops`, which has every one of these.
 */
export function trade({ terminals, commodities, prices }, finder) {
  const mapIds = new Map((finder?.shops ?? []).map(([name, , system, mapId]) => [`${system}|${name}`, mapId]));
  const live = new Map(terminals.filter((row) => row.is_available_live && str(row.name)).map((row) => [row.id, row]));
  const known = new Map(commodities.filter((row) => row.is_visible && str(row.name)).map((row) => [row.id, row]));
  const priced = prices.filter((row) => live.has(row.id_terminal) && known.has(row.id_commodity) && (num(row.price_buy) || num(row.price_sell)));
  const order = [...new Set(priced.map((row) => row.id_terminal))];
  const at = new Map(order.map((id, index) => [id, index]));
  const offers = new Map();
  for (const row of priced) {
    const boxes = str(row.container_sizes).split(',').map(Number).filter((size) => size > 0);
    if (!offers.has(row.id_commodity)) offers.set(row.id_commodity, []);
    offers.get(row.id_commodity).push([at.get(row.id_terminal), num(row.price_buy), num(row.price_sell), num(row.scu_buy), num(row.scu_sell), num(row.status_buy), num(row.status_sell),
      boxes.length ? Math.min(...boxes) : 0, boxes.length ? Math.max(...boxes) : 0, Math.floor(num(row.date_modified) / 3600)]);
  }
  return {
    taken: priced.reduce((latest, row) => Math.max(latest, num(row.date_modified)), 0),
    shops: order.map((id) => {
      const row = live.get(id);
      const place = ['city_name', 'space_station_name', 'outpost_name', 'displayname', 'orbit_name'].map((key) => str(row[key])).find(Boolean) ?? '';
      const [name, system] = [str(row.name), str(row.star_system_name)];
      return [name, place.replace(/\s*\(.*?\)/g, ''), system, mapIds.get(`${system}|${name}`) ?? null, FLAGS.map(([field, letter]) => (row[field] ? letter : '')).join(''), num(row.max_container_size), id];
    }),
    goods: [...offers].map(([id, list]) => {
      const row = known.get(id);
      return { id, name: str(row.name), code: str(row.code), kind: str(row.kind), illegal: Boolean(row.is_illegal), volatile: Boolean(row.is_volatile_qt || row.is_volatile_time), offers: list };
    }).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** What players offer each other, newest first, without what is sold out or over. */
export function market({ listings, terminals, categories }, now = Date.now() / 1000) {
  const systems = new Map(terminals.map((row) => [row.id_star_system, str(row.star_system_name)]));
  const kinds = new Map(categories.map((row) => [row.id, str(row.name)]));
  const list = listings
    .filter((row) => !row.is_sold_out && !(num(row.date_expiration) && num(row.date_expiration) < now) && line(row.title, 120) && /^[\w-]{1,200}$/.test(str(row.slug)))
    .map((row) => ({
      title: line(row.title, 120), about: line(row.description, 600).replaceAll('**', '').slice(0, 300), wants: row.operation === 'buy', how: line(row.operation, 12),
      kind: kinds.get(row.id_category) ?? (line(row.type, 20) || 'Other'),
      price: num(Number(row.price)), unit: line(row.unit, 12), stock: num(row.in_stock), quality: num(Number(row.quality)), from: line(row.source, 24).replaceAll('_', ' '),
      system: systems.get(row.id_star_system) ?? '', place: line(row.location, 80), seller: line(row.user_username, 40), added: num(row.date_added), ends: num(row.date_expiration), slug: str(row.slug),
    }))
    .sort((a, b) => b.added - a.added);
  // UEX has a slug once; a second one would break the page's list.
  return { listings: [...new Map(list.map((one) => [one.slug, one])).values()] };
}

/** Each day's best price over some shops, [[day, cheapest to buy, best to sell]], a shop's price holding until its next report. `shops`: each one's reports. */
export function past(shops, today = Math.floor(Date.now() / 1000 / DAY)) {
  const reports = shops.map((rows) => rows.map((row) => [Math.floor(num(row.date_added) / DAY), num(row.price_buy), num(row.price_sell), num(row.date_added)]).filter(([day]) => day).sort((a, b) => a[3] - b[3]));
  const first = Math.max(today - 29, Math.min(today + 1, ...reports.flatMap((rows) => rows.slice(0, 1).map(([day]) => day))));
  const out = [];
  for (let day = first; day <= today; day++) {
    const then = reports.map((rows) => rows.findLast(([when]) => when <= day)).filter(Boolean);
    const [buys, sells] = [1, 2].map((field) => then.map((row) => row[field]).filter(Boolean));
    out.push([day, buys.length ? Math.min(...buys) : 0, sells.length ? Math.max(...sells) : 0]);
  }
  return out;
}

export async function loadTrade(finder) {
  const [terminals, commodities, prices] = await Promise.all([table('terminals'), table('commodities'), table('commodities_prices_all')]);
  return trade({ terminals, commodities, prices }, await finder);
}

export async function loadMarket() {
  const [listings, terminals, categories] = await Promise.all([table('marketplace_listings'), table('terminals'), table('categories')]);
  return market({ listings, terminals, categories });
}

/** Price history of a commodity at today's five best shops each way: UEX has it per shop, and some goods have 76. */
export async function loadPast(good) {
  const shops = new Set([...good.sells.slice(0, 5), ...good.buys.slice(0, 5)].map((offer) => offer.shop.id));
  return past(await Promise.all([...shops].map((id) => table('commodities_prices_history', `?id_terminal=${id}&id_commodity=${good.id}`))));
}
