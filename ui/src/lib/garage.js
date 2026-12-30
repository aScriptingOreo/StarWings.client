// FLEET: what someone owns, how strong it is, and the files other hangar tools read and write.
// Checked by `node ui/src/lib/garage.check.js`.
import { slots, totals } from './loadout.js';
import { plain } from './markup.js';
import { words } from './vehicles.js';

/*
 * Owned vehicles are `id -> 'pledge' | 'auec'` in settings and on the server. A second one of the same kind
 * is an entry of its own, `<id>--2`, then `--3`…: older clients and the server take it for a vehicle they
 * don't know, so nothing breaks there.
 */
const COPY = /--\d+$/;
export const base = (key) => key.replace(COPY, '');

/** How each one of a kind is owned, e.g. `['pledge', 'auec']`. */
export function copies(fleet, id) {
  const out = [];
  for (let key = id; fleet[key]; key = `${id}--${out.length + 1}`) out.push(fleet[key]);
  return out;
}
/** How the next one of a kind was most likely got: another way than the one you have; pledged, when you have none or both. */
export const nextHow = (fleet, id) => (copies(fleet, id).length && !copies(fleet, id).includes('auec') ? 'auec' : 'pledge');
/** The fleet with `hows` as all there is of `id`. */
export function withCopies(fleet, id, hows) {
  const rest = Object.fromEntries(Object.entries(fleet).filter(([key]) => base(key) !== id));
  if (!hows.length) delete rest[id + FLAG];
  hows.forEach((how, at) => (rest[at ? `${id}--${at + 1}` : id] = how));
  return rest;
}
/*
 * The flagship is one more such entry, `<id>--flag`: it reaches the org with the rest, and whoever doesn't know it
 * takes it for another unknown vehicle.
 */
const FLAG = '--flag';
/** The vehicle its owner made their flagship, or null. */
export const flagOf = (fleet) => Object.keys(fleet).find((key) => key.endsWith(FLAG) && fleet[key.slice(0, -FLAG.length)])?.slice(0, -FLAG.length) ?? null;
/** The fleet with `id` as its flagship (null: none). */
export const withFlag = (fleet, id) => ({ ...Object.fromEntries(Object.entries(fleet).filter(([key]) => !key.endsWith(FLAG))), ...(id && { [id + FLAG]: 'pledge' }) });

/** Vehicle id -> how many. */
export function counts(fleet) {
  const out = new Map();
  for (const key of Object.keys(fleet)) if (!key.endsWith(FLAG)) out.set(base(key), (out.get(base(key)) ?? 0) + 1);
  return out;
}

/** Several people's fleets as if one person owned them all, each ship still got the way it was. */
export function pooled(fleets) {
  const hows = new Map();
  for (const fleet of fleets) for (const id of counts(fleet).keys()) hows.set(id, [...(hows.get(id) ?? []), ...copies(fleet, id)]);
  return Object.fromEntries([...hows].flatMap(([id, all]) => all.map((how, at) => [at ? `${id}--${at + 1}` : id, how])));
}
/** What the ships of a fleet got one way (`how`) cost together: pledges in dollars and ships bought in game in aUEC never add up. `unsold`: how many have no price. */
export function valued(fleet, how, priceOf, known) {
  let [total, unsold] = [0, 0];
  for (const id of counts(fleet).keys()) {
    const count = known.has(id) ? copies(fleet, id).filter((one) => one === how).length : 0;
    const price = priceOf(id);
    if (Number.isFinite(price)) total += price * count;
    else unsold += count;
  }
  return { total, unsold };
}

const MAKERS = /^(aegis( dynamics)?|anvil( aerospace)?|aopoa|argo( astronautics)?|banu|c\.?o\.?|cnou|consolidated outland|crusader( industries)?|drake( interplanetary)?|esperia|gatac( manufacture)?|grey's( market)?|greycat( industrial)?|kruger( intergalactic)?|mirai|misc|musashi industrial (&|and) starflight concern|origin( jumpworks)?|rsi|roberts space industries|tumbril( land systems)?|vanduul|xi'an) /i;
/** A ship's name without its maker and generation, so stores' and exports' shorter names fit too. */
export const short = (name) => {
  const text = plain(name).trim();
  return text.replace(MAKERS, '').trim();
};
const SHOW = / (\d{4} )?best in show( edition)?( \d{4})?$/; // paints sold as ships of their own
const bare = (name) => words(short(name)).join(' ').replace(SHOW, '');
const noMark = (name) => name.replace(/ mk (\d+|[iv]+)\b/, '');

/*
 * What stores and hangar tools call ships the game names otherwise (ours, by `bare`). The first is
 * FleetYards' name, which the export writes; ships that differ only in paint count as the ship.
 */
const ALIASES = {
  '600i': ['600i Explorer', '600i Exploration Module'],
  '600i touring': ['600i Touring', '600i Touring Module'],
  'a2 hercules starlifter': ['A2 Hercules', 'Hercules Starlifter A2'],
  'c2 hercules starlifter': ['C2 Hercules', 'Hercules Starlifter C2'],
  'm2 hercules starlifter': ['M2 Hercules', 'Hercules Starlifter M2'],
  'ares star fighter inferno': ['Ares Inferno'],
  'ares star fighter ion': ['Ares Ion'],
  'carrack': ['Carrack', 'Carrack w/C8X', 'Carrack with Pisces Expedition'],
  'carrack expedition': ['Carrack Expedition', 'Carrack Expedition w/C8X', 'Carrack Expedition with Pisces Expedition'],
  'caterpillar': ['Caterpillar', 'Caterpillar Pirate Edition', 'Caterpillar Pirate'],
  'constellation mk iv phoenix': ['Constellation Mk IV Phoenix', 'Constellation Phoenix Emerald', 'Constellation Mk IV Phoenix Emerald'],
  'dragonfly': ['Dragonfly Black'],
  'dragonfly star kitten': ['Dragonfly Starkitten Edition', 'Dragonfly Star Kitten Edition'],
  'e1 spirit': ['E1 Spirit', 'Spirit E1'],
  'f7c m hornet heartseeker mk i': ['F7C-M Super Hornet Heartseeker Mk I', 'F7C-M Super Hornet Heartseeker', 'Hornet F7C-M Heartseeker', 'Hornet F7C-M Heartseeker Mk I'],
  'f7c m hornet heartseeker mk ii': ['F7C-M Super Hornet Heartseeker Mk II'],
  'genesis': ['Genesis', 'Genesis Starliner'],
  '315p': ['315p', '315p Explorer'],
  '325a': ['325a', '325a Fighter'],
  '350r': ['350r', '350r Racer'],
  '85x limited': ['85X'],
  'c8 pisces': ['C8 Pisces', 'Pisces'],
  'c8r pisces rescue': ['C8R Pisces'],
  'mpuv cargo': ['MPUV'],
  'c8x pisces expedition': ['C8X Pisces Expedition', 'Pisces - Expedition'],
  'cutlass black': ['Cutlass Black', 'Cutlass 2949 Best In Show'],
  // Before there was a Mk II, stores didn't say Mk I.
  'f7a hornet mk i': ['F7A Hornet Mk I', 'F7A Hornet', 'F7A Hornet Mk 1'],
  'f7c hornet mk i': ['F7C Hornet Mk I', 'F7C Hornet', 'Hornet F7C', 'Hornet F7C Mk I'],
  'f7c m super hornet mk i': ['F7C-M Super Hornet Mk I', 'F7C-M Super Hornet'],
  'f7c r hornet tracker mk i': ['F7C-R Hornet Tracker Mk I', 'F7C-R Hornet Tracker'],
  'f7c s hornet ghost mk i': ['F7C-S Hornet Ghost Mk I', 'F7C-S Hornet Ghost'],
  'f8c lightning': ['F8C Lightning', 'F8C Lightning Civilian'],
  'm50 interceptor': ['M50'],
  'mustang omega': ['Mustang Omega', 'Mustang Omega : AMD Edition'],
  'nova': ['Nova', 'Nova Tank'],
  'reliant kore': ['Reliant Kore', 'Reliant Kore - Mini Hauler'],
  'reliant mako': ['Reliant Mako', 'Reliant Mako - News Van'],
  'reliant sen': ['Reliant Sen', 'Reliant Sen - Researcher'],
  'reliant tana': ['Reliant Tana', 'Reliant Tana - Skirmisher'],
  'roc ds': ['ROC DS', 'GRIN ROC DS'],
  'scythe': ['Scythe', 'Captured Vanduul Scythe'],
  'x1': ['X1', 'X1 Base'],
  'gladius dunlevy': ['Dunlevy'],
  'gladius pirate': ['Gladius Pirate Edition', 'Pirate Gladius'],
  'hm6 ballista': ['HM6 Ballista', 'Ballista', 'Ballista Dunestalker', 'Ballista Snowblind', 'Anvil Ballista Dunestalker', 'Anvil Ballista Snowblind'],
  'idris m': ['Idris-M', 'Idris-M Frigate'],
  'idris p': ['Idris-P', 'Idris-P Frigate', 'Idris-K Frigate'],
  'mercury star runner': ['Mercury'],
  'mole': ['MOLE', 'Mole Carbon Edition', 'Mole Talus Edition', 'MOLE Carbon', 'MOLE Talus'],
  'mpuv': ['MPUV', 'MPUV Tractor'],
  'mustang alpha': ['Mustang Alpha', 'Mustang Alpha Vindicator'],
  'nautilus solstice edition': ['Nautilus Solstice Edition', 'Nautilus Solstice'],
  'retaliator': ['Retaliator', 'Retaliator Bomber', 'Retaliator Base'],
  'ursa': ['Ursa', 'Ursa Rover'],
  'ursa fortuna': ['Ursa Fortuna', 'Ursa Rover Fortuna'],
  'valkyrie': ['Valkyrie', 'Valkyrie Liberator Edition', 'Valkyrie Liberator'],
};

/** Finds a vehicle's id by the name some tool gives it, or null. */
function finder(list) {
  const byName = new Map();
  const put = (key, id) => byName.set(key, byName.has(key) && byName.get(key) !== id ? null : id); // null: could be either
  list = [...new Map(list.map((one) => [one.text.name, one]).reverse()).values()].reverse(); // same name twice: the first
  for (const { id, text: { name } } of list) put(bare(name), id);
  const exact = new Set(byName.keys());
  for (const { id, text: { name } } of list) if (!exact.has(noMark(bare(name)))) put(noMark(bare(name)), id);
  for (const [ours, names] of Object.entries(ALIASES)) {
    const id = byName.get(ours);
    if (id) for (const name of names) if (!byName.get(bare(name))) byName.set(bare(name), id);
  }
  return (value) => byName.get(bare(value)) ?? byName.get(noMark(bare(value))) ?? null;
}

/**
 * The ships in an export of someone's hangar: `{ ships: [{ id, how }], unknown, owners }`, one entry for each
 * one owned. Known by name: FleetYards (`shipCode` is the game's own), Star Citizen Hangar XPLORer (JSON, CSV)
 * and the SC Hangar Extension; any other JSON or CSV goes too, by every value that is exactly a vehicle's name.
 * Wished-for ships and loaners don't count. `unknown`: named entries that match none (gear, ships not in the
 * game files). `owners`: whose ships they are, where the file says (a FleetYards fleet export holds many).
 */
export function hangarShips(text, list) {
  const find = finder(list);
  const known = new Set(list.map(({ id }) => id));
  const byCode = (code) => (typeof code === 'string' && known.has(code.toLowerCase().replaceAll('_', '-')) ? code.toLowerCase().replaceAll('_', '-') : null);
  const ships = [];
  const unknown = new Set();
  const owners = new Set();
  const walk = (node) => {
    if (typeof node === 'string') {
      const id = find(node);
      if (id) ships.push({ id, how: 'pledge' });
      return;
    }
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.loaner || node.wanted) return;
    // The game's code first, then the ship matrix' name: a tool's own short name can mean another ship.
    const names = [node.matrix, node.name, node.slug?.replaceAll?.('-', ' '), ...Object.values(node)].filter((value) => typeof value === 'string');
    let id = byCode(node.shipCode ?? node.ship_code ?? node.code);
    for (const name of names) id ??= find(name);
    if (id) {
      ships.push({ id, how: /game|auec/i.test(node.boughtVia ?? node.bought_via ?? '') ? 'auec' : 'pledge' });
      if (node.username) owners.add(node.username);
      return;
    }
    const before = ships.length;
    Object.values(node).filter((value) => typeof value === 'object').forEach(walk);
    if (ships.length === before && typeof node.name === 'string') unknown.add(node.name);
  };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    // A row is one ship, however many of its columns name it.
    for (const row of text.split(/[\r\n]+/)) for (const id of new Set(row.split(/["',;\t]+/).map(find).filter(Boolean))) ships.push({ id, how: 'pledge' });
  }
  walk(data);
  return { ships, unknown: [...unknown], owners: [...owners] };
}

/** The fleet with what a file holds: as many of each as it says, unless you have more. `added`: how many are new. */
export function merged(fleet, ships) {
  const found = new Map();
  for (const { id, how } of ships) found.set(id, [...(found.get(id) ?? []), how]);
  let added = 0;
  for (const [id, hows] of found) {
    const mine = copies(fleet, id);
    // What the file says about those you have already doesn't change them.
    const left = [...hows];
    for (const how of mine) left.splice(Math.max(0, left.indexOf(how)), 1);
    if (!left.length) continue;
    added += left.length;
    fleet = withCopies(fleet, id, [...mine, ...left]);
  }
  return { fleet, added };
}

/** Your fleet as the file FleetYards' IMPORT reads (and exports). */
export function fleetYards(fleet, list) {
  const byId = new Map(list.map((one) => [one.id, one]));
  const out = Object.entries(fleet).flatMap(([key, how]) => {
    const vehicle = byId.get(base(key));
    if (!vehicle) return [];
    const maker = plain(vehicle.text.name).match(MAKERS)?.[1] ?? '';
    const name = ALIASES[bare(vehicle.text.name)]?.[0] ?? short(vehicle.text.name);
    return {
      name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), shipCode: vehicle.id.startsWith('matrix-') ? null : vehicle.id.replaceAll('-', '_'),
      manufacturerName: maker, wanted: false, boughtVia: how === 'auec' ? 'ingame' : 'pledge_store',
      flagship: key === flagOf(fleet), public: false, nameVisible: false, saleNotify: false, groups: [], modules: [], upgrades: [],
    };
  });
  return JSON.stringify(out, null, 2);
}

/** What a fleet can do: `[name, words in a vehicle's role, colour]`. A vehicle can count for several; the first is its class, which colours it. */
export const JOBS = [
  ['FIGHTERS', /fighter|interceptor/i, '#ff4a3d'],
  ['BOMBERS', /bomber/i, '#ff3d9a'],
  ['GUNSHIPS', /gun ?ship|interdiction|anti-?air/i, '#ff8a1f'],
  ['CAPITALS', /frigate|destroyer|corvette|cruiser|minelayer|(?<!snub )carrier/i, '#ffd21f'],
  ['TROOPS', /dropship|boarding/i, '#c77dff'],
  ['ARMOR', /tank|anti-vehicle/i, '#c2a36b'],
  ['CARGO', /freight|^transport$/i, '#4da3ff'],
  ['MINING', /mining|refinery/i, '#c6ff3d'],
  ['SALVAGE', /salvage/i, '#2fd18a'],
  ['MEDICAL', /medical/i, '#f2f6ff'],
  ['REFUEL', /refuel/i, '#00c8b4'],
  ['REPAIR', /repair/i, '#7c86ff'],
  ['EXPLORATION', /pathfinder|expedition/i, '#3fe0ff'],
  ['PASSENGERS', /passenger|touring/i, '#ffb3d1'],
  ['RACING', /racing/i, '#39ff14'],
];
export const jobsOf = (vehicle) => JOBS.filter(([, words]) => words.test(plain(vehicle.role?.name ?? ''))).map(([name]) => name);
/** The colour of a vehicle's class; grey for the few of none. */
export const colorOf = (vehicle) => JOBS.find(([name]) => name === jobsOf(vehicle)[0])?.[2] ?? '#a39a8c';

const YARDSTICK = 'aegs-gladius';
/**
 * What each vehicle brings, stock or as built (`builds`: id -> picks): id -> `{ dps, hp, hull, shield, scm, cargo, crew, power }`.
 * `power` counts in stock Gladiuses: the root of firepower times durability, so twice the guns on twice the hull
 * is worth two. It knows nothing of speed, range or the pilot. Null for ships without numbers in the game files.
 */
export function strengths(list, parts, builds = {}) {
  const raw = (vehicle, picks) => {
    if (!vehicle?.ports) return null;
    const sum = totals(vehicle, slots(vehicle, parts, picks));
    const [dps, hp] = [sum.pilotDps + sum.crewDps, (sum.hull ?? 0) + sum.shieldHp];
    return { dps, hp, hull: sum.hull ?? 0, shield: sum.shieldHp, scm: sum.flight?.scm ?? null, cargo: sum.cargo, crew: vehicle.crew ?? 1, power: Math.sqrt(dps * hp) };
  };
  const one = raw(list.find(({ id }) => id === YARDSTICK))?.power || 1;
  const known = new Map();
  return (id) => {
    if (!known.has(id)) {
      const found = raw(list.find((vehicle) => vehicle.id === id), builds[id]);
      known.set(id, found && { ...found, power: found.power / one });
    }
    return known.get(id);
  };
}

/** A fleet added up: `{ ships, unknown, dps, hp, cargo, crew, power, jobs: name -> how many }`. */
export function summed(fleet, byId, strengthOf) {
  const out = { ships: 0, unknown: 0, dps: 0, hp: 0, cargo: 0, crew: 0, power: 0, jobs: {} };
  for (const [id, count] of counts(fleet)) {
    const vehicle = byId.get(id);
    if (!vehicle) continue; // from a newer or older game build
    out.ships += count;
    for (const job of jobsOf(vehicle)) out.jobs[job] = (out.jobs[job] ?? 0) + count;
    const one = strengthOf(id);
    if (!one) out.unknown += count;
    else for (const key of ['dps', 'hp', 'cargo', 'crew', 'power']) out[key] += one[key] * count;
  }
  return out;
}
