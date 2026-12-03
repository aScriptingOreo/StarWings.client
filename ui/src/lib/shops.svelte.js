// Where a ship module sells for aUEC, for BUILD's hover cards: FINDER's data (UEX shops through our server),
// loaded once on first need and shared by every picker. Matched by the game's text key, else the name.
import { liveFile } from './store.svelte.js';
import { index } from './finder.js';

export const shops = $state({ byKey: null, byName: null, failed: false });
let asked = false;

export function loadShops() {
  if (asked) return;
  asked = true;
  liveFile('finder')
    .then((data) => {
      if (!data?.items) return void (shops.failed = true);
      const found = index(data);
      const byKey = new Map();
      const byName = new Map();
      for (const item of found.items) {
        if (item.text.key && !byKey.has(item.text.key.toLowerCase())) byKey.set(item.text.key.toLowerCase(), item);
        if (!byName.has(item.name.toLowerCase())) byName.set(item.name.toLowerCase(), item);
      }
      Object.assign(shops, { byKey, byName });
    })
    .catch(() => ((shops.failed = true), (asked = false)));
}

/** The offers that sell `part` (buy price set, cheapest first), [] when none do, null while loading or without data. */
export function buyAt(part) {
  if (!shops.byKey || !part) return null;
  const item = shops.byKey.get(part.text?.key?.toLowerCase() ?? '') ?? shops.byName.get(part.text?.name?.toLowerCase() ?? '');
  return (item?.offers ?? []).filter((offer) => offer.buy);
}
