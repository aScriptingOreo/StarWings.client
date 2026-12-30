// DATABASE > VEHICLES > BUILD: what a loadout does once its power plant feeds it. Power comes in pips dealt
// to columns; what a column gets decides damage kept up, shields, radar, engines, heat and signatures.
// The rules come from the game's files and were checked against readings of erkul.games' calculator.
// Checked by `node ui/src/lib/power.check.js`.
import { dpsOf, every, totals } from './loadout.js';

const KINDS = ['phys', 'energy', 'dist', 'therm', 'bio', 'stun'];
const sum = (values) => Object.values(values ?? {}).reduce((total, value) => total + value, 0);

/** Which column a module draws from; modules that aren't here take no power. */
const COLUMN = {
  WeaponGun: 'weapons', FlightController: 'engines', Shield: 'shields', QuantumDrive: 'quantum', Radar: 'radar', LifeSupportGenerator: 'life', Cooler: 'cooler',
  TractorBeam: 'tools', TowingBeam: 'tools', WeaponMining: 'tools', SalvageHead: 'tools', EMP: 'emp', QuantumInterdictionGenerator: 'interdict',
};
export const LABELS = { weapons: 'WEAPONS', engines: 'ENGINES', shields: 'SHIELDS', quantum: 'QUANTUM', tools: 'TOOLS', emp: 'EMP', interdict: 'INTERDICTION', radar: 'RADAR', life: 'LIFE SUPPORT', cooler: 'COOLER' };
const ORDER = Object.keys(LABELS);
const NAV_OFF = new Set(['weapons', 'shields', 'emp']); // master mode NAV shuts these down
const GENERATORS = 2; // shield generators a ship powers at most; more only add their health
const SCM_OFF = new Set(['quantum']);

/**
 * The columns pips go into: `{ id, kind, max, min, need, parts, off }`. `min` is the first block (nothing runs on
 * less), `need` what the modules really draw (guns share one pool and round up to whole pips). Coolers have one each.
 */
export function columns(vehicle, nodes, nav = false) {
  const out = new Map();
  for (const { path, part } of every(nodes)) {
    const kind = COLUMN[part?.type];
    if (!kind || !part.power || (kind === 'shields' && out.get(kind)?.parts.length === GENERATORS)) continue;
    const id = kind === 'cooler' ? `cooler:${path}` : kind;
    const column = out.get(id) ?? out.set(id, { id, kind, parts: [], need: 0, min: 1, off: (nav ? NAV_OFF : SCM_OFF).has(kind) }).get(id);
    column.parts.push(part);
    column.need += part.power;
    // All or nothing, or a first block; with several generators each has its own, so the column's is the first one's.
    if (column.parts.length === 1 && kind !== 'weapons') column.min = Math.max(1, Math.round(part.power * (part.minPower ?? 0)));
  }
  const list = [...out.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  for (const column of list) column.max = column.kind === 'weapons' && vehicle?.pool ? vehicle.pool : Math.ceil(column.need - 1e-6);
  return list;
}

/** How much a module makes of `pips` out of its full power: the share, and the penalty for running it low. */
function output(part, pips) {
  if (!part.power || pips <= 0) return 0;
  const factor = (part.ranges ?? []).reduce((now, [from, value]) => (pips >= from ? value : now), part.ranges?.length ? part.ranges[0][1] : 1);
  return Math.min(1, pips / part.power) * factor;
}

/** One column's pips dealt to its modules, the first filled first. */
function dealt(column, pips) {
  let left = pips;
  return column.parts.map((part) => {
    const share = Math.min(part.power, left);
    left -= share;
    return share;
  });
}

const clean = (column, pips) => (column.off || !(pips > 0) ? 0 : Math.min(column.max, Math.max(column.min, Math.round(pips))));

/** Heat made against heat carried off, for these pips. Guns make no heat of their own here, only the plant's share. */
function heat(list, pips) {
  let [demand, supply] = [0, 0];
  for (const column of list) {
    const given = pips[column.id] ?? 0;
    demand += Math.min(given, column.need);
    dealt(column, given).forEach((share, index) => {
      const part = column.parts[index];
      if (part.cooled && column.kind !== 'weapons') demand += share;
      if (column.kind === 'cooler') supply += (part.cool ?? 0) * output(part, share);
    });
  }
  return { demand, supply, load: supply ? demand / supply : demand ? Infinity : 0 };
}

/** Pips the plants make together. Several share the load: each gives its part of its own output, plus its size for every other one. */
export const generated = (plants) => plants.reduce((total, part) => total + Math.round((part.gen ?? 0) / plants.length + (part.size ?? 1) * (plants.length - 1)), 0);

const spent = (pips) => Object.values(pips).reduce((total, value) => total + value, 0);

/** Pips dealt by us: everything that must run first, then guns, shields, engines and radar, with coolers kept ahead of the heat. */
export function auto(list, supply) {
  let pips = Object.fromEntries(list.map((column) => [column.id, 0]));
  const coolers = list.filter((column) => column.kind === 'cooler');
  const raise = (column, must = false) => {
    if (column.off || pips[column.id] >= column.max) return false;
    const next = { ...pips, [column.id]: pips[column.id] ? pips[column.id] + 1 : column.min };
    while (heat(list, next).load > 1) {
      const cooler = coolers.find((other) => next[other.id] < other.max);
      if (!cooler) break;
      next[cooler.id] = next[cooler.id] ? next[cooler.id] + 1 : cooler.min;
    }
    if (spent(next) > supply || (!must && heat(list, next).load > 1)) return false;
    pips = next;
    return true;
  };
  const of = (kind) => list.filter((column) => column.kind === kind);
  for (const kind of ['life', 'engines', 'quantum', 'shields', 'weapons', 'radar']) of(kind).forEach((column) => raise(column, true));
  for (const kind of ['weapons', 'shields', 'engines', 'radar', 'tools', 'interdict', 'emp']) for (const column of of(kind)) while (raise(column)) continue;
  return pips;
}

/** The pips in use: what the player set, as far as the columns still take it, else ours. */
export const settle = (list, supply, own) => (own ? Object.fromEntries(list.map((column) => [column.id, clean(column, own[column.id])])) : auto(list, supply));

/** A column's next setting when its pip number `index` (from 1) is pressed: that many, or off when it was the only block. */
export function press(column, pips, index) {
  const wanted = Math.max(index, column.min);
  return pips === wanted ? (index <= column.min ? 0 : index - 1) : wanted;
}

/** What one gun does with `share` (0 to 1) of the power it wants: alpha, burst, and what it keeps up. */
export function gun(part, share = 1, buff = null, rate = 1) {
  const stats = part.stats ?? {};
  const dps = dpsOf(part);
  const alpha = sum(stats.dmg);
  const burst = sum(dps) * (stats.beam ? 1 : rate);
  const out = { alpha, burst, sustained: burst, kinds: stats.beam ? {} : (stats.dmg ?? {}), dps, rounds: stats.ammo ?? null, fire: null, rest: null };
  const a_second = ((stats.rate ?? 0) / 60) * rate;
  if (stats.cap && stats.regen && a_second) {
    const rounds = Math.floor(stats.cap * (buff?.ammo ?? 1) * share + 1e-9);
    const regen = stats.regen * (buff?.regen ?? 1) * share;
    out.rounds = rounds;
    out.fire = rounds / a_second;
    out.rest = rounds ? (stats.regenDelay ?? 0) + rounds / regen : null;
    out.burst = rounds ? burst : 0;
  } else if (stats.overheat && stats.fix) {
    // Every round heats it by the same step, so a slower rate takes as much longer.
    out.fire = stats.overheat / rate;
    out.rest = stats.fix;
  }
  if (out.fire != null) out.sustained = out.rest ? (out.burst * out.fire) / (out.fire + out.rest) : 0;
  return out;
}

/** Fire rate left to a gun on a gimbal that is free to turn. */
const FREE = 0.85;

/**
 * Everything a fit does with its power. `pips` (column id → pips) null = dealt by us; `nav` = master mode NAV;
 * `free` = gimbals unlocked. Numbers the files don't give stay null.
 */
export function simulate(vehicle, nodes, { pips = null, nav = false, free = false } = {}) {
  const all = [...every(nodes)];
  const parts = all.filter((node) => node.part);
  const of = (type) => parts.filter(({ part }) => part.type === type).map(({ part }) => part);
  const list = columns(vehicle, nodes, nav);
  const plants = of('PowerPlant');
  const make = generated(plants);
  const given = settle(list, make, pips);
  const column = (kind) => list.find((other) => other.kind === kind);
  const filled = (kind) => given[kind] ?? 0;
  const { demand, supply, load } = heat(list, given);
  const used = list.reduce((total, other) => total + Math.min(given[other.id], other.need), 0);

  // Signatures: what runs radiates, times the armour's own factors.
  const armor = of('Armor')[0] ?? null;
  const [emFactor = 1, irFactor = 1, csFactor = 1] = armor?.stats?.sig ?? [];
  let em = make ? plants.reduce((total, part) => total + (part.em ?? 0), 0) * Math.min(1, used / make) : 0;
  let ir = 0;
  for (const other of list) {
    dealt(other, given[other.id]).forEach((share, index) => {
      const part = other.parts[index];
      if (other.kind === 'weapons') em += ((part.em ?? 0) * given.weapons) / other.max;
      else em += (part.em ?? 0) * (other.kind === 'cooler' ? output(part, share) : Math.min(1, share / part.power));
      if (other.kind === 'cooler') ir += (part.ir ?? 0) * output(part, share) * Math.min(1, load);
    });
  }

  // Guns, by who fires them. No power plant in the files = everything runs.
  const buff = vehicle?.buff ?? null;
  const weapons = column('weapons');
  const share = !make || !weapons ? 1 : weapons.off ? 0 : Math.min(1, (filled('weapons') * (buff?.power ?? 1)) / weapons.need);
  const seats = {};
  const guns = [];
  const walk = (list, mount) => {
    for (const node of list) {
      if (node.part?.type === 'WeaponGun') {
        const gimbal = mount?.type === 'Turret' && mount.sub === 'GunTurret' && !mount.stats?.remote && node.crew === 'pilot';
        const fired = gun(node.part, share, buff, free && gimbal ? FREE : 1);
        if (!share) Object.assign(fired, { burst: 0, sustained: 0 });
        guns.push({ ...fired, part: node.part, path: node.path, seat: node.crew });
        const seat = (seats[node.crew] ??= { alpha: 0, burst: 0, sustained: 0, guns: 0 });
        for (const key of ['alpha', 'burst', 'sustained']) seat[key] += fired[key];
        seat.guns += 1;
      }
      walk(node.children, node.part ?? mount);
    }
  };
  walk(nodes, null);
  // Point defence isn't aimed by anyone, so it stays out of the total.
  const total = { alpha: 0, burst: 0, sustained: 0, guns: 0 };
  for (const [seat, values] of Object.entries(seats)) if (seat !== 'pdc') for (const key of Object.keys(total)) total[key] += values[key];

  // Shields: health is the generators', recharge and resistance follow their power.
  const generators = column('shields');
  const rates = !make ? of('Shield').slice(0, GENERATORS).map(() => 1) : generators && !generators.off ? dealt(generators, filled('shields')).map((pip, index) => output(generators.parts[index], pip)) : [];
  const strength = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
  const shields = of('Shield');
  const first = shields[0]?.stats;
  const shield = shields.length
    ? {
        hp: shields.reduce((all, part) => all + (part.stats?.hp ?? 0), 0),
        regen: shields.slice(0, GENERATORS).reduce((all, part) => all + (part.stats?.regen ?? 0), 0) * strength,
        strength,
        on: strength > 0,
        faces: vehicle?.faces ?? null,
        hitDelay: first?.hitDelay ?? null,
        downDelay: first?.downDelay ?? null,
        resist: Object.fromEntries(KINDS.map((kind, index) => [kind, first?.resist?.[index] ? first.resist[index][0] + (first.resist[index][1] - first.resist[index][0]) * strength : 0])),
        absorb: Object.fromEntries(KINDS.map((kind, index) => [kind, first?.absorb?.[index]?.[1] ?? 1])),
      }
    : null;

  const radar = of('Radar')[0]?.stats;
  const seeing = column('radar');
  const aim = radar?.aimMax && (!make || !seeing ? radar.aimMax : filled('radar') ? radar.aimMin + ((radar.aimMax - radar.aimMin) * filled('radar')) / seeing.max : 0);

  // Engines: power beyond the first block feeds boost.
  const flight = of('FlightController')[0]?.stats;
  const engines = column('engines');
  const push = !make || !engines || engines.max <= engines.min ? 1 : Math.max(0, (filled('engines') - engines.min) / (engines.max - engines.min));
  const boost = flight?.capacitor && flight.capRegen ? { full: flight.capacitor / (flight.capRegen * (0.5 + 0.5 * push)) } : null;
  const turn = flight?.turn ?? flight?.spin ?? null;
  const turnBoost = turn && flight.turnBoost ? turn.map((value, axis) => value * (1 + (flight.turnBoost[axis] - 1) * push)) : null;

  return {
    columns: list, pips: given, make, used, spent: spent(given), auto: !pips, nav, load, demand, supply,
    em: em * emFactor, ir: ir * irFactor, cs: vehicle?.cs?.map((value) => value * csFactor) ?? null,
    share, guns, seats, total, shield, aim: aim ?? null, push, boost, turn, turnBoost, armor,
  };
}

/**
 * Whether one shot of `fired` (from `gun`) hurts what's under a target's shield and armour: `{ through, need, pierces }`,
 * the hardest-hitting kind first. Shields let part of ballistic damage through; armour turns away what is too weak.
 */
export function pierce(fired, target, shieldUp = true) {
  const kinds = Object.entries(fired.kinds);
  if (!kinds.length) return null;
  const shield = shieldUp && target.shield?.on ? target.shield : null;
  const each = kinds.map(([kind, damage]) => {
    const through = shield ? damage * (1 - (shield.absorb[kind] ?? 1)) * (1 - (shield.resist[kind] ?? 0)) : damage;
    const need = target.armor?.stats?.deflect?.[kind] ?? 0;
    return { kind, through, need, pierces: through > need };
  });
  return each.sort((a, b) => Number(b.pierces) - Number(a.pierces) || b.through - a.through)[0];
}

/**
 * How long `guns` (from `simulate`) take to kill `target` (a `simulate` of another vehicle, plus its vehicle), every
 * shot on one spot: `{ shield, kill }` in seconds, null = not within `limit`. A shot that doesn't pierce still wears
 * the armour down, and worn armour turns away less.
 */
export function duel(guns, target, vehicle, limit = 600) {
  const STEP = 0.1;
  const armor = target.armor;
  let up = target.shield?.on ? target.shield.hp : 0;
  let plate = armor?.hp ?? 0;
  let hull = vehicle?.vital ?? vehicle?.hull ?? 0;
  if (!hull) return { shield: null, kill: null };
  let broke = up ? null : 0;
  const firing = guns.flatMap(({ kinds, dps, burst, sustained }) => {
    const scale = sum(dps) ? (sustained || 0) / sum(dps) : 0;
    return scale && burst ? Object.entries(dps).map(([kind, value]) => [kind, value * scale, kinds[kind] ?? Infinity]) : [];
  });
  if (!firing.length) return { shield: null, kill: null };
  for (let time = STEP; time <= limit; time += STEP) {
    const worn = armor?.hp ? Math.max(0, plate) / armor.hp : 0;
    let [onShield, onPlate, onHull] = [0, 0, 0];
    for (const [kind, rate, alpha] of firing) {
      const left = up > 0 ? (1 - (target.shield.absorb[kind] ?? 1)) * (1 - target.shield.resist[kind]) : 1;
      if (up > 0) onShield += rate * (target.shield.absorb[kind] ?? 1) * (1 - target.shield.resist[kind]);
      onPlate += rate * left * (armor?.stats?.own?.[kind] ?? 1);
      if (alpha * left > (armor?.stats?.deflect?.[kind] ?? 0) * worn) onHull += rate * left * (armor?.stats?.dmg?.[kind] ?? 1);
    }
    up -= onShield * STEP;
    plate -= onPlate * STEP;
    hull -= onHull * STEP;
    if (broke == null && up <= 0) broke = time;
    if (hull <= 0) return { shield: broke, kill: time };
  }
  return { shield: broke, kill: null };
}

/** `totals` with what the power makes of them: `sim`, and its signatures, power and shield recharge in place of the nominal sums. */
export function summed(vehicle, nodes, options) {
  const sim = simulate(vehicle, nodes, options);
  return { ...totals(vehicle, nodes), sim, em: sim.em, ir: sim.ir, powerMake: sim.make, shieldRegen: sim.shield?.regen ?? 0 };
}
