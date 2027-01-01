// Crafting math for DATABASE > CRAFTING, on the recipe trees in crafting.json, from the server.
// Everything comes from the game's data, so a patch only needs a new pack:
//   - Quantities scale by any `multiplier` on the material or its slots.
//   - A slot's quality is the quantity-weighted mean of the qualities of the materials in it.
//   - Each slot modifier is the game's piecewise range [from, to, kind, start, end] over quality
//     0–1000: value = start + (end - start) * (q - from) / (to - from). "mul" is a multiplier,
//     "add" a whole-number step.
//   - Across slots, multipliers on one property multiply and steps add up.
// ponytail: the cross-slot rule is a guess: the files don't say. 475 of 1634 blueprints in 4.10 split
// a property over two slots (Cycler + Barrel damage ×0.95–1.05 each); multiplying vs adding the
// changes differs by ≤0.5% there. Check one against the in-game preview and flip `combine` if needed.

/** Quality the game assumes when none is given (CraftingGlobalParams.defaultCompositionQuality). */
export const DEFAULT_QUALITY = 500;

/** One modifier's value at quality `q`. Gaps between ranges (…500 | 501…) go to the nearest one. */
export function modifierAt(ranges, q) {
  let range = ranges[0];
  let distance = Infinity;
  for (const candidate of ranges) {
    const away = q < candidate[0] ? candidate[0] - q : q > candidate[1] ? q - candidate[1] : 0;
    if (away < distance) [range, distance] = [candidate, away];
  }
  const [from, to, kind, start, end] = range;
  const t = to === from ? 0 : Math.min(1, Math.max(0, (q - from) / (to - from)));
  const value = start + (end - start) * t;
  return { kind, value: kind === 'add' ? Math.round(value) : value };
}

/**
 * Materials, slot qualities and resulting stat changes for a recipe tree.
 * `qualities[path]` is the quality typed for the material at `path` (default 500);
 * `chosen[path]` the option indexes picked in a slot that uses fewer than it offers.
 * Paths are option indexes joined by '.', e.g. "1.0" = second slot, first material.
 */
export function craft(cost, qualities = {}, chosen = {}) {
  const materials = [];
  const slots = [];
  function visit(node, path, multiplier, slot) {
    if (node.kind) {
      const quantity = node.quantity * (node.multiplier ?? 1) * multiplier;
      const quality = qualities[path] ?? DEFAULT_QUALITY;
      materials.push({ path, slot: slot?.text, slotPath: slot?.path, kind: node.kind, text: node.text, quantity, minQuality: node.minQuality, quality });
      return { quality, weight: quantity };
    }
    const scale = multiplier * (node.multiplier ?? 1);
    const named = node.modifiers.length ? { text: node.text, path } : slot;
    const picked = chosen[path] ?? node.options.map((_, index) => index).slice(0, node.count);
    let sum = 0;
    let weight = 0;
    for (const index of picked) {
      const child = visit(node.options[index], path === '' ? `${index}` : `${path}.${index}`, scale, named);
      sum += child.quality * child.weight;
      weight += child.weight;
    }
    const quality = weight ? sum / weight : DEFAULT_QUALITY;
    if (node.modifiers.length) {
      slots.push({ path, text: node.text, quality, effects: node.modifiers.map((m) => ({ property: m.property, ...modifierAt(m.ranges, quality) })) });
    }
    return { quality, weight };
  }
  visit(cost, '', 1, null);
  const result = {};
  for (const { property, kind, value } of slots.flatMap((slot) => slot.effects)) {
    const key = `${property}|${kind}`;
    result[key] ??= { property, kind, value: kind === 'mul' ? 1 : 0 };
    result[key].value = combine(kind, result[key].value, value);
  }
  return { materials, slots, result: Object.values(result) };
}

function combine(kind, total, value) {
  return kind === 'mul' ? total * value : total + value;
}

/** Several lots of one material in one slot, `[{ quantity, quality }]`: how much, and the quality they average out to by quantity (null when empty). */
export function blended(lots) {
  const quantity = lots.reduce((sum, lot) => sum + lot.quantity, 0);
  return { quantity, quality: quantity ? Math.round(lots.reduce((sum, lot) => sum + lot.quantity * lot.quality, 0) / quantity) : null };
}

/** Every material at one quality: `craft(cost, everywhere(cost, 1000))` is the best case. */
export function everywhere(cost, quality) {
  return Object.fromEntries(craft(cost).materials.map((material) => [material.path, quality]));
}

/** A stat's crafted value: base × multiplier, or base + step. Null without a base. */
export function applied(base, { kind, value }) {
  if (base == null) return null;
  return kind === 'mul' ? base * value : base + value;
}

/** Totals per material across slots: `[{ kind, text, quantity }]`. */
export function totals(materials) {
  const sums = new Map();
  for (const { kind, text, quantity } of materials) {
    const key = `${kind}|${text.name}`;
    sums.set(key, { kind, text, quantity: (sums.get(key)?.quantity ?? 0) + quantity });
  }
  return [...sums.values()];
}

/**
 * What a shopping list takes, by name: `[{ key, kind, text, quantity, quality }]` from `[{ count, materials }]`.
 * Quality is the highest one any item on the list asks for, so one batch serves them all.
 */
export function needs(list) {
  const sums = new Map();
  for (const { count, materials } of list) {
    for (const { kind, text, quantity, quality, minQuality } of materials) {
      const key = `${kind}|${text.name}`;
      const seen = sums.get(key) ?? { key, kind, text, quantity: 0, quality: 0 };
      sums.set(key, { ...seen, quantity: seen.quantity + quantity * count, quality: Math.max(seen.quality, quality ?? 0, minQuality ?? 0) });
    }
  }
  return [...sums.values()].sort((a, b) => a.text.name.localeCompare(b.text.name));
}

/** `0.08 SCU`, or `× 4` for items. */
export const amount = ({ kind, quantity }) => (kind === 'resource' ? `${+quantity.toFixed(3)} SCU` : `× ${+quantity.toFixed(2)}`);
