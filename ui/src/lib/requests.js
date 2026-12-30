// Craft requests (LOGISTICS > REQUESTS): how each stands, and what the org has for one. Checked by `node ui/src/lib/requests.check.js`.
import { plain } from './markup.js';

/** `[color, words]` for a request, as `you` sees it. */
export function requestState(one, you) {
  if (one.state === 'open') return ['var(--amber)', one.targetId === you ? 'WAITING FOR YOU' : one.target ? `WAITING FOR ${one.target}` : 'OPEN TO ANYONE'];
  if (one.state === 'taken') return ['var(--cyan)', one.takerId === you ? 'YOU ARE ON IT' : `${one.taker ?? 'SOMEONE'} IS ON IT`];
  if (one.state === 'declined') return ['var(--red)', 'DECLINED'];
  return ['var(--green)', `DELIVERED${one.taker ? ` BY ${one.taker}` : ''}`];
}

/**
 * What the org holds for a recipe's `parts` (`asked` in lib/materials.js): each with `have` (good enough for it),
 * `short` and `who` (`[{ who, qty, quality, place }]`, best first). Slots taking the same material share what there is:
 * the pickiest is served first.
 */
export function covered(parts, stock) {
  const left = stock.map((lot) => ({ ...lot, left: lot.qty }));
  const good = (part) => left.filter((lot) => lot.item.toLowerCase() === plain(part.text.name).toLowerCase() && (lot.quality == null || lot.quality >= part.quality));
  const short = new Map();
  for (const part of [...parts].sort((a, b) => b.quality - a.quality)) {
    let missing = part.quantity;
    // The worst that will do goes first; unknown quality last.
    for (const lot of good(part).sort((a, b) => (a.quality ?? 1001) - (b.quality ?? 1001))) {
      const taken = Math.min(lot.left, missing);
      lot.left -= taken;
      missing -= taken;
    }
    short.set(part, +missing.toFixed(6));
  }
  return parts.map((part) => {
    const lots = good(part).sort((a, b) => (b.quality ?? -1) - (a.quality ?? -1) || b.qty - a.qty);
    return { ...part, have: lots.reduce((sum, lot) => sum + lot.qty, 0), short: short.get(part), who: lots.map(({ author, authorId, qty, quality, place }) => ({ who: author, id: authorId, qty, quality, place })) };
  });
}
