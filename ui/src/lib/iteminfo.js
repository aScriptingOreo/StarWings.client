// An item's window in FINDER (pages/ItemInfo.svelte): its numbers from items.json and parts.json, and the
// facts and prose in the game's own description. Checked by `node ui/src/lib/iteminfo.check.js`.
import { applied } from './crafting.js';
import { shown, versus } from './loadout.js';

/** The game's description: its `Label: value` lines, and the prose under them. */
export function described(text) {
  const facts = [];
  const prose = [];
  for (const line of (text ?? '').split('\n').map((part) => part.trim())) {
    const fact = /^([A-Z][^:!?]{1,34}): *(\S.{0,90})$/.exec(line);
    if (fact && !prose.length) facts.push([fact[1], fact[2]]);
    else if (line) prose.push(line);
  }
  return { facts, prose };
}

const whole = (value) => Math.round(value).toLocaleString('en-US');
/** Cargo volume from µSCU: `10,500 µSCU`, `1.2 SCU`. */
export const volume = (micro) => (micro >= 1e6 ? shown(micro / 1e6, 'SCU') : `${whole(micro)} µSCU`);
const KINDS = { phys: 'physical', energy: 'energy', dist: 'distortion', therm: 'thermal', bio: 'biochemical', stun: 'stun' };
const percent = (share) => `${Math.round(share * 100)}%`;

// The player's `BodyHealthConfig` (5.0) and what each armor class stops; full health isn't in the files.
const HEALTH = 100;
const BODY = [['Head', 1.5, 4], ['Torso', 1, 2], ['Limb', 0.8, 1.5]]; // part, damage × in armor, × without any
const ARMORS = [['No armor', 0], ['Light', 0.2], ['Medium', 0.3], ['Heavy', 0.4]];
const DEADLY = ['phys', 'energy', 'therm', 'bio'];
/** Shots a personal weapon needs per armor class and body part: `{ parts, rows: [name, [{ shots, seconds }]] }`, or null. Every pellet hits, no falloff. */
export function kills(gun) {
  const hit = DEADLY.reduce((sum, kind) => sum + (gun?.dmg?.[kind] ?? 0), 0);
  if (!hit || gun.radius) return null;
  const cell = (damage) => {
    const shots = Math.ceil(HEALTH / damage - 1e-9);
    return { shots, seconds: gun.rate ? ((shots - 1) * 60) / gun.rate : null };
  };
  return { parts: BODY.map(([part]) => part), rows: ARMORS.map(([armor, stops]) => [armor, BODY.map(([, worn, bare]) => cell(hit * (stops ? worn * (1 - stops) : bare)))]) };
}

/** A personal weapon as crafted: its numbers with the stat changes from `craft(…).result` worked in. */
export function forged(gun, result) {
  const change = (property) => result.find((stat) => stat.property === property) ?? { kind: 'mul', value: 1 };
  const damage = change('gpp_weapon_damage');
  return {
    ...gun,
    dmg: Object.fromEntries(Object.entries(gun.dmg ?? {}).map(([kind, value]) => [kind, applied(value, damage)])),
    rate: gun.rate && applied(gun.rate, change('gpp_weapon_firerate')),
  };
}

/** Everything the files say in numbers: `[label, value]`, what matters most for its kind first. `part` is its parts.json entry, for ship modules. */
export function numbers(entry, part = null) {
  const rows = [];
  const add = (label, value) => value != null && value !== '' && rows.push([label, value]);
  const module = part ?? (entry.gun && { type: 'WeaponGun', stats: entry.gun });
  if (module) for (const { label, then, unit } of versus(null, module)) add(label, shown(then, unit));
  const damage = Object.entries((module ?? {}).stats?.dmg ?? {}).filter(([kind]) => KINDS[kind]);
  if (damage.length && module.type !== 'Armor') add('Damage type', damage.map(([kind, value]) => (damage.length > 1 ? `${KINDS[kind]} ${shown(value)}` : KINDS[kind])).join(', '));
  add('Blast radius', module?.stats?.radius && shown(module.stats.radius, 'm'));
  add('Pellets', entry.gun?.pellets);
  add('Fire modes', entry.gun?.modes?.join(', '));
  if (entry.resist) {
    // One number when it stops every kind alike.
    const shares = new Map();
    for (const [kind, share] of Object.entries(entry.resist)) shares.set(share, [...(shares.get(share) ?? []), KINDS[kind]]);
    for (const [share, kinds] of shares) add(shares.size === 1 ? 'Damage stopped' : `Stops ${kinds.join(', ')}`, percent(share));
  }
  add('Temperature', entry.temp && `${entry.temp[0]} to ${entry.temp[1]} °C`);
  add('Radiation', entry.rad && `${whole(entry.rad[0])} mRem, loses ${shown(entry.rad[1])}/s`);
  add('Holds', entry.holds && volume(entry.holds));
  add('Room for', entry.slots && Object.entries(entry.slots).map(([kind, count]) => `${count} ${kind.toLowerCase().replace(/s$/, count === 1 ? '' : 's')}`).join(', '));
  if (!part) add('HP', entry.hp && whole(entry.hp));
  if (!part) add('Mass', entry.mass && shown(entry.mass, 'kg'));
  add('Takes up', entry.volume && volume(entry.volume));
  return rows;
}
