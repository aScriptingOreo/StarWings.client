// node ui/src/lib/uex.check.js [--live]: with --live also asks UEX itself.
import assert from 'node:assert/strict';
import { indexed } from './trade.js';
import { loadMarket, loadPast, loadTrade, market, past, trade } from './uex.js';

const price = { id_commodity: 6, price_buy: 0, price_sell: 0, scu_buy: 0, scu_sell: 0, status_buy: 0, status_sell: 0, container_sizes: '1,2,4', date_modified: 7200 };
const terminals = [
  { id: 2, name: 'Mine', is_available_live: 1, outpost_name: 'Hole (Old)', star_system_name: 'Nyx', id_star_system: 55, is_nqa: 1, max_container_size: 16 },
  { id: 1, name: 'Shop', is_available_live: 1, city_name: 'Levski', star_system_name: 'Nyx', id_star_system: 55, is_auto_load: 1, has_freight_elevator: 1, max_container_size: 32 },
  { id: 3, name: 'Closed', is_available_live: 0, star_system_name: 'Nyx', id_star_system: 55 },
];
const commodities = [{ id: 7, name: 'Slam', code: 'SLAM', kind: 'Drug', is_visible: 1, is_illegal: 1 }, { id: 6, name: 'Gold', code: 'GOLD', kind: 'Metal', is_visible: 1 }];
const prices = [
  { ...price, id_terminal: 1, id_commodity: 7, price_sell: 9, container_sizes: '' },
  { ...price, id_terminal: 1, price_sell: 7.5, scu_sell: 90, status_sell: 1, date_modified: 9000 },
  { ...price, id_terminal: 2, price_buy: 5, scu_buy: 40, status_buy: 3 },
  { ...price, id_terminal: 3, price_sell: 99 }, // closed
  { ...price, id_terminal: 1 }, // no price
  { ...price, id_terminal: 1, id_commodity: 8, price_sell: 1 }, // unknown good
];
const file = trade({ terminals, commodities, prices }, { shops: [['Shop', 'Levski', 'Nyx', 'nyx_levski']] });
assert.deepEqual(file, {
  taken: 9000,
  shops: [['Shop', 'Levski', 'Nyx', 'nyx_levski', 'ae', 32, 1], ['Mine', 'Hole', 'Nyx', null, 'n', 16, 2]],
  goods: [
    { id: 6, name: 'Gold', code: 'GOLD', kind: 'Metal', illegal: false, volatile: false, offers: [[0, 0, 7.5, 0, 90, 0, 1, 1, 4, 2], [1, 5, 0, 40, 0, 3, 0, 1, 4, 2]] },
    { id: 7, name: 'Slam', code: 'SLAM', kind: 'Drug', illegal: true, volatile: false, offers: [[0, 0, 9, 0, 0, 0, 0, 0, 0, 2]] },
  ],
});
assert.equal(indexed(file).byName.get('Gold').sells[0].shop.id, 2);
assert.equal(trade({ terminals, commodities, prices }, null).shops[0][3], null, 'without finder.json, just no map ids');

const listing = { title: 'Rifle', description: 'two\nlines\u202e', operation: 'sell', id_category: 2, price: '2000', unit: 'unit', in_stock: 6, quality: null,
  source: 'purchased_in_game', id_star_system: 55, location: 'Levski', user_username: 'someone', date_added: 50, date_expiration: 900, slug: 'rifle-aG' };
const { listings } = market({ terminals, categories: [{ id: 2, name: 'Guns' }], listings: [listing, listing, { ...listing, is_sold_out: 1 }, { ...listing, date_expiration: 10 }, { ...listing, slug: '../evil' },
  { ...listing, title: ' \u0000 ' }, { ...listing, slug: 'newer', date_added: 60, operation: 'buy', id_category: 99, type: 'item' }] }, 100);
assert.deepEqual(listings.map(({ slug, wants, kind }) => [slug, wants, kind]), [['newer', true, 'item'], ['rifle-aG', false, 'Guns']]);
assert.deepEqual(listings[1], { title: 'Rifle', about: 'two lines', wants: false, how: 'sell', kind: 'Guns', price: 2000, unit: 'unit', stock: 6, quality: 0,
  from: 'purchased in game', system: 'Nyx', place: 'Levski', seller: 'someone', added: 50, ends: 900, slug: 'rifle-aG' });

// A price holds until the shop's next report; rows come in any order; 30 days at most.
const said = (day, buy, sell) => ({ date_added: day * 86_400 + 5, price_buy: buy, price_sell: sell });
assert.deepEqual(past([[said(102, 8, 0), said(100, 10, 0)], [said(101, 9, 0)], [said(101, 0, 20)]], 103), [[100, 10, 0], [101, 9, 20], [102, 8, 20], [103, 8, 20]]);
assert.deepEqual(past([[said(1, 5, 0)]], 100).length, 30);
assert.deepEqual([past([]), past([[]])], [[], []]);

if (process.argv.includes('--live')) {
  const real = indexed(await loadTrade(null));
  const days = await loadPast(real.byName.get('Gold'));
  const { listings: offers } = await loadMarket();
  assert.ok(real.goods.length > 80 && real.shops.length > 80 && days.length > 1 && days.at(-1)[2] > 0 && offers.length > 50);
  console.log(`${real.goods.length} goods in ${real.shops.length} shops, ${days.length} days of gold, ${offers.length} listings`);
}
console.log('uex ok');
