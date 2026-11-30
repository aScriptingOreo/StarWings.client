// missions.json (scripts/datapack.py), shared by MISSIONS and the contract lines in intel.
import { app, gameData } from './store.svelte.js';
import { plain } from './markup.js';

let pack = $state(null);
let loaded = null;

/** The pack, loaded once per sync that wrote files (`View.dataVersion`); null until it arrives. */
export function missionPack() {
  const version = app.view?.dataVersion;
  if (version !== loaded) {
    loaded = version;
    gameData('missions')
      .then((data) => (pack = data && index(data)))
      .catch((error) => console.error('game_data', error));
  }
  return pack;
}

/**
 * Titles compared without markup, StarStrings' `[100 Rep] [BP]*` notes, case or extra spaces,
 * so a Game.log title matches with or without StarStrings in the game.
 */
const normal = (text) =>
  plain(text)
    .replace(/\[[^\]]*\]\*?/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

function index(data) {
  const exact = new Map();
  const patterns = [];
  for (const mission of data.missions) {
    const title = normal(mission.text.name);
    if (!title.includes('‹')) {
      if (!exact.has(title)) exact.set(title, []);
      exact.get(title).push(mission);
      continue;
    }
    // `~mission(Location|name)` (‹Location› after plain) stands for whatever the game put there.
    const source = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/‹[^›]*›/g, '.+?');
    patterns.push([new RegExp(`^${source}$`), mission]);
  }
  return { ...data, exact, patterns };
}

/** Pack missions whose title matches a contract title from the game (several share one title). */
export function missionsFor(data, title) {
  const wanted = normal(title);
  return data.exact.get(wanted) ?? patterns(data, wanted);
}
const patterns = (data, wanted) => data.patterns.filter(([pattern]) => pattern.test(wanted)).map(([, mission]) => mission);

/** A mission's drops, blueprints first: `{ bp, id, name, share, chance }` or `{ name, amount }`. */
export function dropsOf(data, mission) {
  const blueprints = [];
  const items = [];
  for (const drop of mission.drops) {
    if (drop.pool) {
      for (const [id, share] of data.pools[drop.pool] ?? []) {
        blueprints.push({ bp: true, id, name: data.blueprints[id]?.name ?? id, share, chance: drop.chance });
      }
    } else {
      items.push({ name: drop.item.name, amount: drop.amount });
    }
  }
  return [...blueprints, ...items];
}

/** `0.17` → `17%`, small shares with one decimal. */
export const percent = (share) => `${share < 0.1 ? +(share * 100).toFixed(1) : Math.round(share * 100)}%`;

/** A jump to the MISSIONS tab with one mission picked, e.g. from a contract line (App.svelte takes `tab`, Missions `mission`). */
export const jump = $state({ tab: null, mission: null });
export function openMission(mission) {
  jump.mission = mission;
  jump.tab = 'missions';
}
