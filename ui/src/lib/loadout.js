// DATABASE > VEHICLES: a vehicle's loadout as a tree of ports, which modules fit where, and what the
// whole fit adds up to. Data: vehicles.json (`ports`) and parts.json, see server/data/loadouts.py.
// Checked by `node ui/src/lib/loadout.check.js`.
import { gun } from './power.js'; // used inside functions only, so the two files may import each other

/** Which page a port's modules belong on, by the port's first type. */
export const GROUPS = [
  ['WEAPONS', ['WeaponGun', 'Turret', 'TurretBase', 'UtilityTurret', 'WeaponMount', 'EMP', 'QuantumInterdictionGenerator']],
  ['MISSILES', ['MissileLauncher', 'BombLauncher', 'GroundVehicleMissileLauncher', 'Missile', 'Bomb']],
  ['SYSTEMS', ['PowerPlant', 'Cooler', 'Shield', 'QuantumDrive', 'JumpDrive', 'Radar', 'FlightController', 'LifeSupportGenerator', 'Scanner']],
  ['TOOLS', ['WeaponMining', 'MiningModifier', 'TractorBeam', 'TowingBeam', 'SalvageHead', 'SalvageModifier', 'ToolArm']],
  ['CARGO & FUEL', ['CargoGrid', 'Module', 'FuelTank', 'QuantumFuelTank', 'ExternalFuelTank', 'FuelIntake']],
  ['HULL', ['Armor', 'WeaponDefensive', 'MainThruster', 'ManneuverThruster']],
];
const GROUP = Object.fromEntries(GROUPS.flatMap(([name, types]) => types.map((type) => [type, name])));
export const groupOf = (port) => GROUP[port.t?.[0]?.[0]] ?? 'HULL';

// Turrets whose guns someone else fires, sitting in them or from a remote seat; point defence fires on its own.
// Everything else is the pilot's, ball turrets too, and all of it on a ship with one seat.
const CREW = new Set(['MannedTurret', 'TopTurret', 'BottomTurret', 'MissileTurret']);
const seatOf = (part) =>
  part?.sub === 'PDCTurret' ? 'pdc' : part?.stats?.remote && part.sub !== 'BallTurret' ? 'remote' : CREW.has(part?.sub) || part?.type === 'TurretBase' ? 'crew' : null;
const G = 9.81;

const sum = (values) => Object.values(values ?? {}).reduce((total, value) => total + value, 0);

/** Damage per second of one weapon, by damage kind (beams: their own per-second damage). */
export function dpsOf(part) {
  const stats = part?.stats ?? {};
  if (stats.beam) return stats.beam;
  if (!stats.rate) return {};
  return Object.fromEntries(Object.entries(stats.dmg ?? {}).map(([kind, value]) => [kind, (value * stats.rate) / 60]));
}

/** Whether a module may go in a port: type and subtype, size, and the tags both sides ask for. */
export function fits(part, port, vehicle) {
  if (!part || !port) return false;
  const size = part.size ?? 1;
  if (size < (port.min ?? 0) || size > (port.max ?? port.min ?? 99)) return false;
  const typed = (port.t ?? []).some(([type, subs]) => part.type === type && (!subs.length || !part.sub || subs.includes(part.sub)));
  if (!typed) return false;
  const own = new Set(part.tags ?? []);
  if ((port.req ?? []).some((tag) => !own.has(tag))) return false;
  const offered = new Set([...(vehicle?.tags ?? []), ...(port.tags ?? [])]);
  return (part.req ?? []).every((tag) => offered.has(tag));
}

/** The modules a player may pick for a port: named ones that fit, plus the default whatever it is. */
export function choices(parts, port, vehicle) {
  const out = Object.entries(parts).filter(([id, part]) => id === port.d || (part.text?.key && fits(part, port, vehicle)));
  return out.sort(([, a], [, b]) => (b.size ?? 0) - (a.size ?? 0) || a.text.name.localeCompare(b.text.name));
}

/**
 * The port tree with what sits in each port: `{ path, port, id, part, depth, crew, children }`,
 * `crew` = who fires its guns: 'pilot', 'crew' (in the turret), 'remote' (a remote seat) or 'pdc' (nobody).
 * `picks` maps a path (`port/child/…`) to a part id ('' = empty); the rest keep their defaults. A
 * vehicle's `c` (defaults of the default part's own ports) only holds while that part stays.
 */
export function slots(vehicle, parts, picks = {}) {
  const alone = vehicle?.crew === 1;
  const build = (port, path, depth, seat) => {
    const id = path in picks ? picks[path] : (port.d ?? '');
    const part = parts[id] ?? null;
    const turret = seatOf(part);
    const crew = seat !== 'pilot' ? seat : turret && (!alone || turret === 'pdc') ? turret : 'pilot';
    const own = id === port.d ? (port.c ?? {}) : {};
    const children = (part?.ports ?? []).map((sub) =>
      build({ ...sub, d: own[sub.n]?.d ?? sub.d, c: own[sub.n]?.c ?? sub.c }, `${path}/${sub.n}`, depth + 1, crew),
    );
    return { path, port, id, part, depth, crew, children };
  };
  return (vehicle?.ports ?? []).map((port) => build(port, port.n, 0, 'pilot'));
}

/** Every node of a tree, depth first. */
export function* every(nodes) {
  for (const node of nodes) {
    yield node;
    yield* every(node.children);
  }
}

/** What a fit adds up to. Numbers the game doesn't give stay null. */
export function totals(vehicle, nodes) {
  const out = {
    dps: {}, crewDps: 0, alpha: 0, guns: 0, missiles: 0, missileDmg: 0, shieldHp: 0, shieldRegen: 0, shields: 0,
    powerMake: 0, powerUse: 0, coolMake: 0, coolUse: 0, em: 0, ir: 0, cargo: 0, fuel: 0, qtFuel: 0,
    hull: vehicle?.hull ?? null, mass: vehicle?.mass ?? null, armor: null, flight: null, quantum: null, radar: null,
  };
  for (const { part, crew } of every(nodes)) {
    if (!part) continue;
    const stats = part.stats ?? {};
    if (part.type === 'WeaponGun' && crew !== 'pdc') {
      const dps = dpsOf(part);
      if (crew !== 'pilot') out.crewDps += sum(dps);
      else {
        for (const [kind, value] of Object.entries(dps)) out.dps[kind] = (out.dps[kind] ?? 0) + value;
        out.alpha += sum(stats.dmg);
        out.guns += 1;
      }
    }
    if (part.type === 'Missile' || part.type === 'Bomb') ((out.missiles += 1), (out.missileDmg += sum(stats.dmg)));
    if (part.type === 'Shield') ((out.shieldHp += stats.hp ?? 0), (out.shieldRegen += stats.regen ?? 0), (out.shields += 1));
    if (part.type === 'CargoGrid') out.cargo += stats.scu ?? 0;
    if (part.type === 'FuelTank' || part.type === 'ExternalFuelTank') out.fuel += stats.cap ?? 0;
    if (part.type === 'QuantumFuelTank') out.qtFuel += stats.cap ?? 0;
    if (part.type === 'Armor') out.armor = part;
    if (part.type === 'FlightController') out.flight = stats;
    if (part.type === 'QuantumDrive') out.quantum = part;
    if (part.type === 'Radar') out.radar = part;
    out.powerMake += part.gen ?? 0;
    if (part.type !== 'PowerPlant') out.powerUse += part.power ?? 0;
    out.coolMake += part.cool ?? 0;
    out.coolUse += part.coolant ?? 0;
    out.em += part.em ?? 0;
    out.ir += part.ir ?? 0;
  }
  // Grids that hang inside a ship (Constellation, Nomad) aren't on its ports: `cargo` is all it carries.
  out.cargo = Math.max(out.cargo, vehicle?.cargo ?? 0);
  const [emMul = 1, irMul = 1] = out.armor?.stats?.sig ?? [];
  out.em *= emMul;
  out.ir *= irMul;
  out.pilotDps = sum(out.dps);
  const f = out.flight;
  // Time to full SCM speed per axis (x strafe, y forward, z up), as G.
  out.accel = f?.rise && f.scm ? { forward: f.scm / f.rise[1] / G, back: f.scm / f.fall[1] / G, strafe: f.scm / f.rise[0] / G, up: f.scm / f.rise[2] / G } : null;
  return out;
}

/** One short line saying what a module does, for pickers and rows. */
export function brief(part) {
  if (!part) return '';
  const s = part.stats ?? {};
  const n = (value, digits = 0) => (value == null ? '–' : Number(value).toLocaleString('en-US', { maximumFractionDigits: digits }));
  switch (part.type) {
    case 'WeaponGun':
      return `${n(sum(dpsOf(part)))} DPS · ${n(sum(s.dmg), 1)} alpha · ${n(s.range)} m`;
    case 'Missile':
    case 'Bomb':
      return `${n(sum(s.dmg))} dmg · ${s.track ?? 'dumb'}${s.speed ? ` · ${n(s.speed)} m/s` : ''}`;
    case 'Shield':
      return `${n(s.hp)} HP · ${n(s.regen)}/s`;
    case 'PowerPlant':
      return `${n(part.gen)} power`;
    case 'Cooler':
      return `${n(part.cool)} cooling`;
    case 'QuantumDrive':
      return `${n((s.speed ?? 0) / 1e6, 1)} Mm/s · ${n(s.spool, 1)} s spool`;
    case 'Radar':
      return `aim ${n(s.aimMin)}–${n(s.aimMax)} m`;
    case 'CargoGrid':
      return `${n(s.scu)} SCU`;
    case 'WeaponMining':
    case 'MiningModifier':
      return SPECS[part.type].flatMap(([label, value, unit]) => (value(part, s) == null || label === 'Range' ? [] : `${label.toLowerCase()} ${shown(value(part, s), unit)}`)).slice(0, 2).join(' · ');
    case 'FuelTank':
    case 'QuantumFuelTank':
    case 'ExternalFuelTank':
      return `${n(s.cap, 2)} SCU`;
    case 'FlightController':
      return `SCM ${n(s.scm)} · boost ${n(s.boost)} m/s`;
    case 'MainThruster':
    case 'ManneuverThruster':
      return `${n((s.thrust ?? 0) / 1000)} kN`;
    case 'Armor':
      return `${n(part.hp)} HP`;
    case 'WeaponDefensive':
      return s.ammo ? `${n(s.ammo)} charges` : '';
    default:
      return part.hp ? `${n(part.hp)} HP` : '';
  }
}

/**
 * Rows the COMPARE slide (and BUILD's summary) show: [label, value(totals, vehicle), unit, better]
 * (`better` 'high' or 'low' marks the best column; null = no best).
 */
export const ROWS = [
  ['SIZE', null, null, null, 'section'],
  ['Length', (t, v) => v.size?.[1], 'm', null],
  ['Mass', (t) => t.mass && t.mass / 1000, 't', null],
  ['Crew', (t, v) => v.crew, '', null],
  ['Cargo', (t) => t.cargo, 'SCU', 'high'],
  ['DURABILITY', null, null, null, 'section'],
  ['Hull HP', (t) => t.hull, '', 'high'],
  ['Vital hull HP', (t, v) => v.vital, '', 'high'],
  ['Armor HP', (t) => t.armor?.hp, '', 'high'],
  ['Shield HP', (t) => t.shieldHp, '', 'high'],
  ['Shield regen', (t) => t.shieldRegen, '/s', 'high'],
  ['Physical taken', (t) => t.armor?.stats?.dmg?.phys && t.armor.stats.dmg.phys * 100, '%', 'low'],
  ['Energy taken', (t) => t.armor?.stats?.dmg?.energy && t.armor.stats.dmg.energy * 100, '%', 'low'],
  ['FIREPOWER', null, null, null, 'section'],
  ['Pilot DPS', (t) => t.pilotDps, '', 'high'],
  ['Pilot sustained', (t) => t.sim && (t.sim.seats.pilot?.sustained ?? 0), '', 'high'],
  ['Pilot alpha', (t) => t.alpha, '', 'high'],
  ['Turret DPS', (t) => t.crewDps, '', 'high'],
  ['Turret sustained', (t) => t.sim && (t.sim.seats.crew?.sustained ?? 0) + (t.sim.seats.remote?.sustained ?? 0), '', 'high'],
  ['Missiles', (t) => t.missiles, '', 'high'],
  ['Missile damage', (t) => t.missileDmg, '', 'high'],
  ['FLIGHT', null, null, null, 'section'],
  ['SCM speed', (t) => t.flight?.scm, 'm/s', 'high'],
  ['Boost speed', (t) => t.flight?.boost, 'm/s', 'high'],
  ['NAV speed', (t) => t.flight?.max, 'm/s', 'high'],
  ['Pitch', (t) => (t.flight?.turn ?? t.flight?.spin)?.[0], '°/s', 'high'],
  ['Yaw', (t) => (t.flight?.turn ?? t.flight?.spin)?.[2], '°/s', 'high'],
  ['Roll', (t) => (t.flight?.turn ?? t.flight?.spin)?.[1], '°/s', 'high'],
  ['Accel. forward', (t) => t.accel?.forward, 'G', 'high'],
  ['Accel. strafe', (t) => t.accel?.strafe, 'G', 'high'],
  ['Accel. up', (t) => t.accel?.up, 'G', 'high'],
  ['Accel. back', (t) => t.accel?.back, 'G', 'high'],
  ['TRAVEL', null, null, null, 'section'],
  ['Quantum speed', (t) => t.quantum?.stats?.speed && t.quantum.stats.speed / 1e6, 'Mm/s', 'high'],
  ['Quantum spool', (t) => t.quantum?.stats?.spool, 's', 'low'],
  ['Quantum fuel', (t) => t.qtFuel, 'SCU', 'high'],
  ['Hydrogen fuel', (t) => t.fuel, 'SCU', 'high'],
  ['SYSTEMS', null, null, null, 'section'],
  ['Power output', (t) => t.powerMake, 'pips', 'high'],
  ['Heat load', (t) => t.sim?.load && t.sim.load * 100, '%', 'low'],
  ['EM signature', (t) => t.em, '', 'low'],
  ['IR signature', (t) => t.ir, '', 'low'],
  ['Cross-section', (t) => t.sim?.cs && Math.max(...t.sim.cs), '', 'low'],
  ['Radar aim assist', (t) => t.sim?.aim ?? t.radar?.stats?.aimMax, 'm', 'high'],
];

/** A number as rows show it: no more digits than it's worth. The unit `±%` puts a plus on gains. */
export function shown(value, unit = '') {
  if (value == null || Number.isNaN(value)) return '–';
  const digits = Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 2;
  const signed = unit === '±%';
  return `${signed && value > 0 ? '+' : ''}${Number(value).toLocaleString('en-US', { maximumFractionDigits: digits })}${unit ? ` ${signed ? '%' : unit}` : ''}`;
}

/** Index of the best value in a row, or -1 (no best, a tie of all, or fewer than two values). */
export function best(values, better) {
  const known = values.map((value, index) => [value, index]).filter(([value]) => value != null && !Number.isNaN(value));
  if (!better || known.length < 2) return -1;
  const top = known.reduce((a, b) => ((better === 'high' ? b[0] > a[0] : b[0] < a[0]) ? b : a));
  return known.every(([value]) => value === top[0]) ? -1 : top[1];
}

const total = (value) => (typeof value === 'number' ? value : value ? sum(value) : null);

/** A factor (0.85) as the change it makes, in percent (-15). */
const change = (factor) => (factor ? (factor - 1) * 100 : null);
/** What mining gear does to the rock. */
const MINING = [['Resistance', (p, s) => change(s.resistance), '±%', 'low', 0], ['Instability', (p, s) => change(s.instability), '±%', 'low', 0], ['Window', (p, s) => change(s.window), '±%', 'high', 0]];

/** What each kind of module is judged by, before the common rows: [label, value(part, stats), unit, better, what none means]. */
const SPECS = {
  WeaponGun: [['DPS', (p) => sum(dpsOf(p)) || null, '', 'high'], ['Sustained', (p) => gun(p).sustained || null, '', 'high'], ['Alpha', (p, s) => total(s.dmg), '', 'high'], ['Fire rate', (p, s) => s.rate, '/min', 'high'], ['Penetration', (p, s) => s.pen, 'm', 'high'],
    ['Range', (p, s) => s.range, 'm', 'high'], ['Projectile speed', (p, s) => s.speed, 'm/s', 'high'], ['Ammo', (p, s) => s.ammo, '', 'high'],
    ['Overheats after', (p, s) => s.overheat, 's', 'high'], ['Hot for', (p, s) => s.fix, 's', 'low'], ['Capacitor', (p, s) => s.cap, 'shots', 'high'], ['Recharge', (p, s) => s.regen, 'shots/s', 'high']],
  Shield: [['Shield HP', (p, s) => s.hp, '', 'high'], ['Regen', (p, s) => s.regen, '/s', 'high'], ['Down delay', (p, s) => s.downDelay, 's', 'low'], ['Hit delay', (p, s) => s.hitDelay, 's', 'low'],
    ['Physical resisted', (p, s) => s.resist?.[0]?.[1] && s.resist[0][1] * 100, '%', 'high'], ['Energy resisted', (p, s) => s.resist?.[1]?.[1] && s.resist[1][1] * 100, '%', 'high']],
  PowerPlant: [['Power output', (p) => p.gen, '', 'high']],
  Cooler: [['Cooling', (p) => p.cool, '', 'high']],
  QuantumDrive: [['Speed', (p, s) => s.speed && s.speed / 1e6, 'Mm/s', 'high'], ['Spool', (p, s) => s.spool, 's', 'low'], ['Cooldown', (p, s) => s.cooldown, 's', 'low'], ['Fuel use', (p) => p.burn, 'mSCU/Gm', 'low']],
  Missile: [['Damage', (p, s) => total(s.dmg), '', 'high'], ['Speed', (p, s) => s.speed, 'm/s', 'high'], ['Lock time', (p, s) => s.lock, 's', 'low'], ['Lock range', (p, s) => s.lockMax, 'm', 'high']],
  Turret: [['Turn rate', (p, s) => s.turnSpeed, '°/s', 'high']],
  TurretBase: [['Turn rate', (p, s) => s.turnSpeed, '°/s', 'high']],
  Radar: [['Aim assist', (p, s) => s.aimMax, 'm', 'high']],
  FlightController: [['SCM', (p, s) => s.scm, 'm/s', 'high'], ['Boost', (p, s) => s.boost, 'm/s', 'high'], ['NAV', (p, s) => s.max, 'm/s', 'high'],
    ['Pitch', (p, s) => (s.turn ?? s.spin)?.[0], '°/s', 'high'], ['Yaw', (p, s) => (s.turn ?? s.spin)?.[2], '°/s', 'high'], ['Roll', (p, s) => (s.turn ?? s.spin)?.[1], '°/s', 'high']],
  Armor: [['Physical taken', (p, s) => s.dmg?.phys && s.dmg.phys * 100, '%', 'low'], ['Energy taken', (p, s) => s.dmg?.energy && s.dmg.energy * 100, '%', 'low'],
    ['Turns away, physical', (p, s) => s.deflect?.phys, 'dmg', 'high'], ['Turns away, energy', (p, s) => s.deflect?.energy, 'dmg', 'high'],
    ['EM ×', (p, s) => s.sig?.[0], '', 'low'], ['IR ×', (p, s) => s.sig?.[1], '', 'low']],
  WeaponMining: [['Power', (p, s) => total(s.beam), '', 'high'], ['Range', (p, s) => s.beamRange, 'm', 'high'], ...MINING, ['Module slots', (p, s) => s.slots ?? p.ports?.length, '', 'high']],
  MiningModifier: [['Power', (p, s) => change(s.power), '±%', 'high', 0], ...MINING, ['Lasts', (p, s) => s.life, 's', 'high']],
  CargoGrid: [['Cargo', (p, s) => s.scu, 'SCU', 'high']],
  FuelTank: [['Capacity', (p, s) => s.cap, 'SCU', 'high']],
  ExternalFuelTank: [['Capacity', (p, s) => s.cap, 'SCU', 'high']],
  QuantumFuelTank: [['Capacity', (p, s) => s.cap, 'SCU', 'high']],
  Bomb: [['Damage', (p, s) => total(s.dmg), '', 'high']],
  MainThruster: [['Thrust', (p, s) => s.thrust && s.thrust / 1000, 'kN', 'high']],
  ManneuverThruster: [['Thrust', (p, s) => s.thrust && s.thrust / 1000, 'kN', 'high']],
  WeaponDefensive: [['Charges', (p, s) => s.ammo, '', 'high']],
};
const COMMON = [['Hull HP', (p) => p.hp, '', 'high'], ['Power draw', (p) => p.power, '', 'low'], ['EM', (p) => p.em, '', 'low'], ['IR', (p) => p.ir, '', 'low'], ['Mass', (p) => p.mass, 'kg', 'low']];

// A gun has too many numbers for a card; these say the most.
const GUN = ['DPS', 'Sustained', 'Alpha', 'Range'];
/** A module's main numbers for BUILD's cards, one line of them: `[label, text]`. */
export function facts(part) {
  if (!part) return [];
  const own = (SPECS[part.type] ?? []).filter(([label]) => part.type !== 'WeaponGun' || GUN.includes(label));
  return [...own, ...COMMON.filter(([label]) => label === 'Power draw' || label === 'Hull HP').reverse()]
    .map(([label, value, unit]) => [label, value(part, part.stats ?? {}), unit])
    .filter(([, value]) => value != null)
    .slice(0, part.type === 'WeaponGun' ? 4 : 3)
    .map(([label, value, unit]) => [label, shown(value, unit)]);
}

/**
 * Two modules side by side for a picker's hover card: `[{ label, now, then, unit, better }]` with `then` the
 * hovered one, `now` the fitted one; rows neither has are left out.
 */
export function versus(now, then) {
  const rows = [...(SPECS[then?.type ?? now?.type] ?? []), ...COMMON];
  const read = (part, value) => (part ? (value(part, part.stats ?? {}) ?? null) : null);
  return rows
    .map(([label, value, unit, better, none = null]) => {
      const [a, b] = [read(now, value), read(then, value)];
      return a == null && b == null ? null : { label, now: a ?? (now && none), then: b ?? (then && none), unit, better };
    })
    .filter(Boolean);
}
