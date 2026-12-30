// Crafting materials: units, the qualities each comes in and what asks for them, from crafting.json and mining.json.
// Checked by `node ui/src/lib/materials.check.js`.
import { plain } from './markup.js';
import { craft } from './crafting.js';
import { grade } from './mining.js';

const key = (name) => name.trim().toLowerCase();
const leaves = (node) => (node.options ? node.options.flatMap(leaves) : [node]);

/**
 * Every material by lower-case name: `{ name, unit, kind, recipes, asks, steps, odds }`. `recipes`: how many blueprints
 * take it, `asks` the highest quality one of them needs. Mined ones come in fixed `steps` (the game snaps each piece to
 * one), `odds` says how often, `{ stanton, pyro }`, both `[{ value, chance }]` (`pyro` null where it's the same).
 */
export function catalogue(crafting, mining) {
  const out = new Map();
  const add = (name, kind) => {
    if (!out.has(key(name))) out.set(key(name), { name, unit: kind === 'resource' ? ' SCU' : '×', kind, recipes: 0, asks: 0, steps: [], odds: null });
    return out.get(key(name));
  };
  for (const { cost } of crafting?.blueprints ?? []) {
    const seen = new Set();
    for (const { kind, text, minQuality } of leaves(cost)) {
      const one = add(plain(text.name), kind);
      one.asks = Math.max(one.asks, minQuality > 1 ? minQuality : 0);
      if (!seen.has(one)) one.recipes++;
      seen.add(one);
    }
  }
  for (const element of mining?.elements ?? []) {
    const name = plain((element.refined ?? element.text)?.name ?? '');
    if (!name || !element.quality?.bands) continue;
    const one = add(name, 'resource');
    if (one.odds) continue;
    one.odds = { stanton: grade(element.quality, 'stanton').odds, pyro: element.quality.pyro ? grade(element.quality, 'pyro').odds : null };
    one.steps = [...new Set([...one.odds.stanton, ...(one.odds.pyro ?? [])].map((step) => step.value))].sort((a, b) => a - b);
  }
  return out;
}
export const known = (materials, name) => materials.get(key(name));

/** The share of finds at `quality` or better. */
export const atLeast = (odds, quality) => odds.reduce((sum, step) => sum + (step.value >= quality ? step.chance : 0), 0);

/** Blueprints that take a material, those asking the most quality first: `[{ id, name, category, quantity, minQuality, stats }]`. */
export function uses(crafting, name) {
  const out = [];
  for (const { id, text, category, cost } of crafting?.blueprints ?? []) {
    const { materials, slots } = craft(cost);
    const parts = materials.filter((one) => key(plain(one.text.name)) === key(name));
    if (!parts.length) continue;
    const stats = [...new Set(parts.flatMap((part) => slots.find((slot) => slot.path === part.slotPath)?.effects.map((effect) => effect.property) ?? []))];
    out.push({ id, name: plain(text.name), category, quantity: parts.reduce((sum, one) => sum + one.quantity, 0), minQuality: Math.max(...parts.map((one) => one.minQuality ?? 0)), stats });
  }
  return out.sort((a, b) => b.minQuality - a.minQuality || a.name.localeCompare(b.name));
}

/**
 * What a request takes, one line per slot of the recipe: `[{ path, slot, text, kind, quantity, quality }]`. `quality` is
 * what it was asked in (`parts` by recipe path, else `quality` for all), never under what the recipe itself needs.
 */
export function asked(recipe, { qty = 1, quality = null, parts = null } = {}) {
  return craft(recipe.cost).materials.map((one) => ({ ...one, quantity: one.quantity * qty, quality: Math.max(one.minQuality > 1 ? one.minQuality : 0, parts?.[one.path] ?? quality ?? 0) }));
}
/** The recipe's qualities for CRAFTING's math: what was asked, else what the game assumes. */
export const qualitiesOf = ({ quality, parts }, recipe) => parts ?? (quality == null ? {} : Object.fromEntries(craft(recipe.cost).materials.map(({ path }) => [path, quality])));

/** What the open requests take, for `supply` in lib/board.js: a line per material and quality. */
export function requested(requests, recipes) {
  const out = new Map();
  for (const one of requests) {
    const recipe = recipes.get(one.item);
    if (!recipe || (one.state !== 'open' && one.state !== 'taken')) continue;
    for (const { text, quantity, quality } of asked(recipe, one)) {
      const item = plain(text.name);
      const id = `r:${one.id}:${item}:${quality}`;
      const seen = out.get(id);
      out.set(id, { id, item, qty: (seen?.qty ?? 0) + quantity, quality: quality || null, author: one.author, authorId: one.authorId, request: one, auto: true });
    }
  }
  return [...out.values()];
}
