// Rocks: what lies on a body (MAP), where an ore is (FIND ORE), and whether your ship breaks one
// (BREAK ROCK). Data: mining.json, see server/data/datapack.py and rocks.py; packs from before those
// say less, so every newer field may be missing. Checked by `node ui/src/lib/mining.check.js`.

import { DEFAULT_QUALITY, modifierAt } from './crafting.js';

export const MODES = { SpaceShip_Mineables: 'SHIP', GroundVehicle_Mineables: 'ROC', FPS_Mineables: 'HAND' };
const ORDER = Object.values(MODES);

/** Chance that at least one of a rock's parts holds the ore called `name`. */
const holds = (mining, deposit, name) =>
  1 - deposit.parts.filter((part) => mining.byElement.get(part.element)?.text.name === name).reduce((none, part) => none * (1 - part.probability), 1);

/**
 * mining.json with its lists by id. With crafting.json, lasers that can be made get `craft`: the blueprint's
 * id and the materials whose quality changes their power, `[{ text, ranges }]`.
 */
export function indexed(mining, crafting = null) {
  if (!mining) return null;
  const blueprints = new Map((crafting?.blueprints ?? []).map((blueprint) => [blueprint.text?.key, blueprint]));
  mining = {
    ...mining,
    lasers: mining.lasers?.map((laser) => {
      const blueprint = blueprints.get(laser.text.key);
      const slots = (blueprint?.cost.options ?? []).flatMap((slot) => (slot.modifiers ?? []).filter((one) => one.property === 'gpp_weapon_damage').map(({ ranges }) => ({ text: slot.options[0].text, ranges })));
      return slots.length ? { ...laser, craft: { id: blueprint.id, slots } } : laser;
    }),
  };
  const by = (list) => new Map((list ?? []).map((item) => [item.id, item]));
  return { ...mining, byElement: by(mining.elements), byDeposit: by(mining.deposits), byGear: by([...(mining.lasers ?? []), ...(mining.modules ?? []), ...(mining.gadgets ?? [])]) };
}

/** Asteroid fields' rocks are named so (one Pyro field lists a surface rock among them). */
const inSpace = (location) => location.groups.some((group) => group.deposits.some(({ composition }) => composition.includes('asteroid')));

/**
 * Where an ore is: places on the ground, then those in `space`, each best first. `chances` = the chance
 * that a rock there carries it, by mode, `best` the highest. `rich` (0-1) also counts how thick the rocks
 * lie (`probability`), against the best place of the same mode and kind: the files use another scale for
 * each, so nothing else compares. It's null in packs that don't say; those go by chance alone.
 */
export function placesOf(mining, name) {
  const known = mining.locations.every((location) => location.groups.every((group) => group.probability != null));
  const tops = {};
  return mining.locations
    .map((location) => {
      const space = inSpace(location);
      const chances = {};
      const weights = {};
      for (const group of location.groups) {
        const mode = MODES[group.name] ?? group.name;
        const chance = group.deposits.reduce((sum, { composition, share }) => sum + share * (mining.byDeposit.has(composition) ? holds(mining, mining.byDeposit.get(composition), name) : 0), 0);
        if (!(chance > 0)) continue;
        const key = `${space} ${mode}`;
        chances[mode] = Math.max(chances[mode] ?? 0, chance);
        weights[key] = Math.max(weights[key] ?? 0, chance * group.probability);
        tops[key] = Math.max(tops[key] ?? 0, weights[key]);
      }
      return { id: location.id, at: location.at, system: location.system, name: location.text.name, space, chances, weights, best: Math.max(0, ...Object.values(chances)) };
    })
    .filter((place) => place.best > 0)
    .map(({ weights, ...place }) => ({ ...place, rich: known ? Math.max(...Object.entries(weights).map(([key, weight]) => weight / (tops[key] || 1))) : null }))
    .sort((a, b) => a.space - b.space || b.rich - a.rich || b.best - a.best);
}

/**
 * What can be mined at a map place: per field there (a body, the belts around it) its modes, each with
 * its rocks, commonest first: `{ id, name, share, resistance, instability, not: [biomes], ores }`, an ore being
 * `{ name, grades: [{ min, max (percent of the rock), chance, least, most, odds }] }`.
 */
export function rocksAt(mining, place) {
  return mining.locations
    .filter((location) => location.at === place)
    .map((location) => ({
      id: location.id,
      name: location.text.name,
      modes: location.groups
        .map((group) => ({
          mode: MODES[group.name] ?? group.name,
          rocks: group.deposits.flatMap(({ composition, share }) => {
            const deposit = mining.byDeposit.get(composition);
            if (!deposit) return [];
            const not = (location.barren ?? []).filter((biome) => biome.none.includes(composition)).map((biome) => biome.name);
            return [{ id: composition, name: deposit.text.name, share, not, ...toughness(mining, deposit), ores: oresOf(mining, deposit, location.system) }];
          }),
        }))
        .sort((a, b) => ORDER.indexOf(a.mode) - ORDER.indexOf(b.mode)),
    }));
}

/**
 * A rock's resistance and instability at worst: those of its hardest ore. The game mixes them by what
 * the rock holds and the files don't say how, so the scan in game reads lower.
 */
function toughness(mining, deposit) {
  const ores = deposit.parts.map((part) => mining.byElement.get(part.element)).filter(Boolean);
  return { resistance: Math.max(0, ...ores.map((ore) => ore.resistance ?? 0)), instability: Math.max(0, ...ores.map((ore) => ore.instability ?? 0)) };
}

function oresOf(mining, deposit, system) {
  const ores = new Map();
  for (const part of deposit.parts) {
    const element = mining.byElement.get(part.element);
    if (!element) continue;
    const name = element.text.name;
    if (!ores.has(name)) ores.set(name, { name, grades: [] });
    ores.get(name).grades.push({ min: part.min, max: part.max, chance: part.probability, ...grade(element.quality, system, part.quality ?? 1) });
  }
  return [...ores.values()];
}

/** Standard normal distribution function (Abramowitz and Stegun 7.1.26, off by 1e-7 at most). */
function normal(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z < 0 ? (1 - erf) / 2 : (1 + erf) / 2;
}

/**
 * The quality one part of a rock comes in: least and most, and the chance of each value the game snaps
 * it to. Read from the files, not checked in game: the roll is a normal distribution cut (not clamped)
 * to its limits, and a part's factor applies before the snapping.
 */
export function grade(quality, system, factor = 1) {
  if (!quality?.roll) return { least: null, most: null, odds: [] };
  const [least, most, mean, spread] = (system === 'pyro' && quality.pyro) || quality.roll;
  const under = (value) => normal((Math.min(most, Math.max(least, value)) - mean) / spread);
  const whole = under(most) - under(least);
  const odds = (quality.bands ?? [])
    .map(([start, value], index, all) => ({ value, chance: (under((all[index + 1]?.[0] ?? Infinity) / factor) - under(start / factor)) / whole }))
    .filter((band) => band.chance > 0.0005);
  return { least: Math.round(least * factor), most: Math.round(most * factor), odds };
}

// --- Breaking a rock.
// A rock loses 0.2 power per kg (`decayPerMass` of the game's ship mining parameters) and takes in the
// laser's power less its resistance: it only charges up when power × (1 − resistance) > 0.2 × mass.
// Players' calculators use the same rule. Lasers, modules and the gadget each multiply the rock's
// resistance; heads add up.
const LOSS = 0.2;
/** Under this much spare power a rock charges too slowly to count on (players' rule of thumb). */
export const SPARE = 1.15;

// A crafted laser goes by its id and its materials' qualities, `mining_laser_…@900,850`, so it's a piece of
// gear of its own wherever ids are counted.
/** A laser, module or gadget by id; a crafted laser comes with the power its `qualities` give it. */
export function gearOf(mining, id) {
  const item = mining.byGear.get(id);
  if (item || !id) return item;
  const [base, marks] = id.split('@');
  const laser = mining.byGear.get(base);
  if (!laser || !marks) return undefined;
  const qualities = marks.split(',').map(Number);
  const power = (laser.craft?.slots ?? []).reduce((sum, slot, index) => sum * modifierAt(slot.ranges, qualities[index] ?? DEFAULT_QUALITY).value, laser.power);
  const name = `Q${[...new Set(qualities)].join('/')}`;
  return { ...laser, id, power, qualities, text: { ...laser.text, name: laser.text.name.replace(/( Mining Laser)?$/, ` ${name}$1`) } };
}

/** The id of a laser made at these qualities (one for all of them, or one per material that counts). */
export function craftedId(laser, qualities) {
  const base = laser.id.split('@')[0];
  return laser.craft ? `${base}@${laser.craft.slots.map((_, index) => (Array.isArray(qualities) ? qualities[index] : qualities)).join()}` : base;
}
export const baseOf = (id) => id.split('@')[0];

/** A ship as it's sold: `{ ship, heads: [{ laser, modules, off? }], gadget, own }`, `off` = not shooting at the rock. */
export function stockRig(mining, ship) {
  const rig = mining.rigs.find((one) => one.id === ship) ?? mining.rigs[0];
  return { ship: rig.id, heads: rig.heads.map((head) => ({ laser: head.stock, modules: [] })), gadget: '', own: [] };
}

/** A remembered rig, without what this build no longer has or no longer fits. */
export function usableRig(mining, rig) {
  const ship = mining.rigs.find((one) => one.id === rig?.ship);
  if (!ship) return null;
  const known = (id) => Boolean(gearOf(mining, id));
  return {
    ship: ship.id,
    heads: ship.heads.map((head, index) => {
      const laser = head.fits.includes(baseOf(rig.heads?.[index]?.laser ?? '')) && known(rig.heads[index].laser) ? rig.heads[index].laser : head.stock;
      return { laser, modules: (rig.heads?.[index]?.modules ?? []).slice(0, gearOf(mining, laser).slots).map((id) => (known(id) ? id : '')), ...(rig.heads?.[index]?.off && { off: true }) };
    }),
    gadget: known(rig.gadget) ? rig.gadget : '',
    own: (rig.own ?? []).filter(known),
  };
}

/** The heaviest rock (kg) one laser with these modules breaks. */
function lifts(laser, modules, gadget, resistance) {
  let power = laser.power;
  let resist = resistance * (laser.resist ?? 1) * (gadget?.resist ?? 1);
  for (const module of modules) {
    power *= module.power ?? 1;
    resist *= module.resist ?? 1;
  }
  return Math.max(0, (power * (1 - resist)) / LOSS);
}

/** A laser, module or gadget the way a picker and its hover card read modules (lib/loadout.js). */
export function asPart(item) {
  const laser = item.slots != null;
  return {
    text: item.text,
    type: laser ? 'WeaponMining' : 'MiningModifier',
    size: item.size,
    stats: { ...(laser ? { beam: { energy: item.power }, beamRange: item.range, slots: item.slots } : { power: item.power, life: item.seconds }), resistance: item.resist, instability: item.unstable, window: item.window },
  };
}

/** The lasers shooting at the rock. */
export const firing = (rig) => rig.heads.filter((head) => !head.off);

/** The heaviest rock (kg) a rig's lasers that are on break at this resistance (0-1), with or without its timed modules running. */
export function reach(mining, rig, resistance, timed = true) {
  const gear = (id) => gearOf(mining, id);
  return firing(rig).reduce((sum, head) => sum + lifts(gear(head.laser), head.modules.map(gear).filter((module) => module && (timed || !module.seconds)), gear(rig.gadget), resistance), 0);
}

/** Every pick of `count` from a list, repeats allowed, order aside. */
function* picks(list, count, from = 0) {
  if (!count) return void (yield []);
  for (let index = from; index < list.length; index++) for (const rest of picks(list, count - 1, index)) yield [list[index], ...rest];
}

/** How often each item is in a list. */
const tally = (list) => list.reduce((seen, item) => seen.set(item, (seen.get(item) ?? 0) + 1), new Map());

/**
 * The strongest fit of `count` of a ship's lasers for a resistance, out of a `pool` of gear (id -> how many;
 * null for as much as you like of everything sold, or made at `quality`). Which ones doesn't matter: a ship's lasers all take the same gear (mining.check.js).
 */
export function best(mining, ship, resistance, pool = null, count = undefined, quality = null) {
  const has = (item, times = 1) => !pool || (pool.get(item.id) ?? 0) >= times;
  // Only what changes power or resistance matters here. An empty slot is a choice too.
  const modules = [null, ...mining.modules.filter((module) => has(module) && ((module.power ?? 1) > 1 || (module.resist ?? 1) < 1))];
  const heads = mining.rigs.find((rig) => rig.id === ship).heads.slice(0, count);
  let top = null;
  for (const gadget of [null, ...mining.gadgets.filter((item) => has(item) && (item.resist ?? 1) < 1)]) {
    const known = new Map(); // a MOLE's heads all choose from the same list
    const options = heads.map((head) => {
      const key = head.fits.join();
      if (!known.has(key)) {
        const list = [];
        const lasers = pool
          ? [...pool.keys()].filter((id) => head.fits.includes(baseOf(id))).map((id) => gearOf(mining, id))
          : head.fits.map((id) => mining.byGear.get(id)).map((laser) => (laser && quality ? gearOf(mining, craftedId(laser, quality)) : laser));
        for (const laser of lasers.filter((item) => item && has(item)))
          for (const set of picks(modules, laser.slots)) {
            const fitted = set.filter(Boolean);
            if ([...tally(fitted)].every(([module, times]) => has(module, times))) list.push({ mass: lifts(laser, fitted, gadget, resistance), laser: laser.id, modules: fitted.map((module) => module.id) });
          }
        known.set(key, list.sort((a, b) => b.mass - a.mass));
      }
      return known.get(key);
    });
    const left = pool && new Map(pool);
    const take = (option, times) => [option.laser, ...option.modules].forEach((id) => left?.set(id, left.get(id) - times));
    // Strongest first, head by head out of one pool, giving up a branch once even its best can't beat the top.
    const search = (index, from, mass, chosen) => {
      if (index === heads.length) {
        if (!top || mass > top.mass) top = { mass, rig: { ship, heads: chosen.map(({ laser, modules }) => ({ laser, modules })), gadget: gadget?.id ?? '', own: [] } };
        return;
      }
      const list = options[index];
      for (let at = list === options[index - 1] ? from : 0; at < list.length; at++) {
        const hope = options.slice(index).reduce((sum, other) => sum + (other === list ? list[at] : other[0])?.mass, mass);
        if (top && hope <= top.mass) return;
        take(list[at], 1);
        if (!left || [list[at].laser, ...list[at].modules].every((id) => left.get(id) >= 0)) search(index + 1, at, mass + list[at].mass, [...chosen, list[at]]);
        take(list[at], -1);
      }
    };
    search(0, 0, 0, []);
  }
  return top;
}

const fittedOn = (rig) => [rig.gadget, ...rig.heads.flatMap((head) => [head.laser, ...head.modules])].filter(Boolean);

/** What a rig fits plus what else you own (`own` names an item once per piece): id -> how many. */
export const owned = (rig) => tally([...rig.own, ...fittedOn(rig)]);

/** `rig` with the lasers that are on refitted to `next`: what came off is spare, what went on no longer is. */
export function refit(mining, rig, next) {
  const pool = owned(rig);
  const take = (id) => (pool.get(id) > 0 ? (pool.set(id, pool.get(id) - 1), true) : false);
  fittedOn(next).forEach(take);
  const fresh = structuredClone(next.heads);
  // The others keep what those didn't take; there's a laser left for each.
  const heads = rig.heads.map((head, index) => {
    if (!head.off) return fresh.shift();
    const laser = [head.laser, ...[...pool.keys()].filter((id) => mining.rigs.find((one) => one.id === rig.ship).heads[index].fits.includes(baseOf(id)))].find(take) ?? head.laser;
    return { laser, modules: head.modules.slice(0, gearOf(mining, laser).slots).filter((id) => id && take(id)), off: true };
  });
  return { ...structuredClone(next), heads, own: [...pool].flatMap(([id, times]) => Array(Math.max(0, times)).fill(id)) };
}

/**
 * Whether a rig breaks a rock of `mass` kg (null = not scanned yet: only how heavy it may be).
 * `state`: `yes`, `tight` (under `SPARE`), `timed` (only while timed modules run), `crew` (with `more` of its lasers on too, by index), `swap` (with other gear you
 * own, `fix`), `buy` (with gear you don't own, `fix`), `craft` (with lasers made at `quality` or better, `fix`), `no` (with
 * nothing this ship can carry).
 */
export function verdict(mining, rig, resistance, mass = null) {
  const steady = reach(mining, rig, resistance, false);
  const fitted = Math.max(steady, reach(mining, rig, resistance));
  const mine = best(mining, rig.ship, resistance, owned(rig), firing(rig).length);
  const any = best(mining, rig.ship, resistance, null, firing(rig).length);
  const made = (quality) => best(mining, rig.ship, resistance, null, firing(rig).length, quality);
  const alone = (head) => reach(mining, { ...rig, heads: [{ ...head, off: false }] }, resistance);
  const limits = { steady, fitted, all: rig.heads.reduce((sum, head) => sum + alone(head), 0), owned: Math.max(fitted, mine?.mass ?? 0), any: any.mass, crafted: Math.max(any.mass, made(1000).mass) };
  if (!(mass > 0)) return { state: null, limits, fix: null };
  if (steady >= mass) return { state: steady >= mass * SPARE ? 'yes' : 'tight', limits, fix: null };
  if (fitted >= mass) return { state: 'timed', limits, fix: null };
  if (limits.all >= mass) {
    // As few more as it takes, strongest first.
    const idle = rig.heads.map((head, index) => ({ index, mass: head.off ? alone(head) : 0 })).filter((head) => head.mass).sort((a, b) => b.mass - a.mass);
    let sum = fitted;
    const more = idle.filter((head) => sum < mass && (sum += head.mass)).map((head) => head.index).sort();
    return { state: 'crew', limits, fix: null, more };
  }
  if (limits.owned >= mass) return { state: 'swap', limits, fix: mine.rig };
  if (any.mass >= mass) return { state: 'buy', limits, fix: any.rig };
  if (limits.crafted >= mass) {
    let quality = 1000;
    for (let step = 250; step >= 10; step = Math.floor(step / 20) * 10) while (made(quality - step).mass >= mass) quality -= step;
    return { state: 'craft', limits, fix: made(quality).rig, quality };
  }
  return { state: 'no', limits, fix: null };
}

/** The resistance (0-1) to reckon with for an ore before a scan: the worst of the ship rocks named after it, else holding it. */
export function worst(mining, name) {
  const ship = mining.deposits.filter((deposit) => deposit.modes.includes('ship'));
  const nameOf = (part) => mining.byElement.get(part?.element)?.text.name;
  const main = ship.filter((deposit) => nameOf(deposit.parts[0]) === name);
  const rocks = main.length ? main : ship.filter((deposit) => deposit.parts.some((part) => nameOf(part) === name));
  return rocks.length ? Math.max(...rocks.map((deposit) => toughness(mining, deposit).resistance)) : null;
}

export const kg = (value) => `${(Math.floor(value / 10) * 10).toLocaleString('en-US')} kg`;
const SAYS = {
  yes: ['CAN BREAK', 'var(--green)'],
  tight: ['CAN BREAK, BARELY', 'var(--amber)'],
  timed: ['CAN BREAK WITH MODULES RUNNING', 'var(--amber)'],
  crew: ['CAN BREAK WITH MORE LASERS', 'var(--amber)'],
  swap: ['CAN BREAK WITH YOUR OTHER GEAR', 'var(--amber)'],
  buy: ['CANNOT BREAK', 'var(--red)'],
  craft: ['CANNOT BREAK', 'var(--red)'],
  no: ['CANNOT BREAK', 'var(--red)'],
};
/** A `verdict` as `[words, colour]`; `typed`: the resistance is off a scan. */
export const says = ({ state, limits }, typed) => SAYS[state] ?? [limits.fitted > 0 ? `BREAKS UP TO ${kg(limits.fitted)}` : typed ? 'NO POWER GETS THROUGH' : 'NEEDS A SCAN', limits.fitted > 0 ? 'var(--orange)' : typed ? 'var(--red)' : 'var(--amber)'];

/** A fit in words: `3 × Helix II, each with 2 × Surge` per kind of head, then the gadget. */
export function describe(mining, rig) {
  const name = (id) => (gearOf(mining, id)?.text.name ?? id).replace(/ (Mining Laser|Module)$/, '');
  const count = (list) => [...tally(list)].map(([item, times]) => (times > 1 ? `${times} × ${item}` : item));
  const heads = [...tally(rig.heads.map((head) => [name(head.laser), count(head.modules.filter(Boolean).map(name).sort()).join(' + ')].join('|')))].map(([head, times]) => {
    const [laser, modules] = head.split('|');
    return `${times > 1 ? `${times} × ` : ''}${laser}${modules ? `${times > 1 ? ', each' : ''} with ${modules}` : ''}`;
  });
  return [...heads, ...(rig.gadget ? [`${name(rig.gadget)} on the rock`] : [])].join('; ');
}
