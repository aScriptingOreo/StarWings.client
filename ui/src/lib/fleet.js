// Ship spawns in missions.json (`waves`, pools in `fleets`, names in `ships`): how many enemies a
// mission sends, which ships, and how likely a given ship is. A wave's slots each pick one option,
// `[share, how many, pool]`; a pool is `[[ship, share]]`. Which ships fit an option, and that each
// fitting one is equally likely, are guesses (`Fleets` in server/data/datapack.py).

/** Ships one wave sends, on average. */
export const count = (wave) => wave.slots.reduce((sum, slot) => sum + slot.reduce((part, [share, many]) => part + share * many, 0), 0);

/** Enemy ships a mission sends in all, on average; null when it spawns none. */
export function enemies(mission) {
  const waves = (mission.waves ?? []).filter((wave) => wave.role === 'enemy');
  return waves.length ? waves.reduce((sum, wave) => sum + count(wave), 0) : null;
}

/** Chance that at least one `ship` spawns, in any role (a target, an ally, a hulk to salvage). */
export function chance(data, mission, ship) {
  let none = 1;
  for (const wave of mission.waves ?? []) {
    for (const slot of wave.slots) {
      let hit = 0;
      for (const [share, many, pool] of slot) {
        const one = data.fleets[pool]?.find(([id]) => id === ship)?.[1] ?? 0;
        hit += share * (1 - (1 - one) ** many);
      }
      none *= 1 - hit;
    }
  }
  return 1 - none;
}

/** A wave's likeliest ships, `[name, expected count]`, most first. */
export function shipsOf(data, wave, limit = 8) {
  const out = new Map();
  for (const slot of wave.slots) {
    for (const [share, many, pool] of slot) {
      for (const [id, one] of data.fleets[pool] ?? []) out.set(id, (out.get(id) ?? 0) + share * many * one);
    }
  }
  return [...out].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id, n]) => [data.ships[id]?.name ?? id, n]);
}

/** `EscortReinforcementsWave01_BP` → `Escort Reinforcements Wave 1`. */
export const label = (name) =>
  name
    .replace(/_?BP\d*$/, '')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/(\D)0*(\d+)$/, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * A mission's waves for display: groups of one role and name merged (escort missions list the way
 * there and the way back under the same names), `{ name, role, n, ships }`, in order of first showing.
 */
export function groupsOf(data, mission) {
  const out = new Map();
  for (const wave of mission.waves ?? []) {
    const name = label(wave.name);
    const key = `${wave.role}:${name.toLowerCase()}`;
    const group = out.get(key) ?? out.set(key, { name, role: wave.role, n: 0, waves: [] }).get(key);
    group.n += count(wave);
    group.waves.push(wave);
  }
  return [...out.values()].map(({ waves, ...group }) => ({ ...group, ships: shipsOf(data, { slots: waves.flatMap((wave) => wave.slots) }) }));
}
