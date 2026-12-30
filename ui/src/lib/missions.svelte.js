// missions.json (from the server), shared by MISSIONS and the contract lines in intel.
import { app, gameData, keep, remember, remembered } from './store.svelte.js';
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

/**
 * A jump to another tab: App.svelte takes `tab`, Database `page`, Missions `mission` (from a contract
 * line) or `chip` (from FINDER), StarMap `place`.
 */
export const jump = $state({ tab: null, page: null, mission: null, chip: null, place: null, request: null });
function openMissions() {
  jump.page = 'missions';
  jump.tab = 'database';
}
export function openMission(mission) {
  jump.mission = mission;
  openMissions();
}
/** The missions that drop something: a MISSIONS search chip (`{ kind: 'BP' | 'ITEM', value, name }`). */
export function openDrop(chip) {
  jump.chip = chip;
  openMissions();
}
/** A place on the map, by its map id. */
export function openPlace(id) {
  jump.place = id;
  jump.tab = 'map';
}
/** Ask the org for a craft: OPS with this blueprint filled in. */
export function openRequest(blueprint) {
  jump.request = blueprint;
  jump.tab = 'ops';
}
/** A recipe in TOOLS > CRAFTING, which open on what they remember. */
export function openBlueprint(id) {
  remember('toolsTab', 'craft');
  remember('craftBlueprint', id);
  jump.tab = 'tools';
}

/** A vehicle in DATABASE > VEHICLES, by its id. */
export const openVehicle = (id) => openLink({ vehicle: id });

/** An ore in TOOLS > BREAK ROCK, by its id. */
export function openBreak(ore) {
  remember('toolsTab', 'break');
  if (ore) keep('toolsOre', ore);
  jump.tab = 'tools';
}

/** A chat link (lib/links.js): a vehicle opens in VEHICLES, anything else as an ITEM chip in FINDER. Both read what's remembered when they open. */
export function openLink(link) {
  if (link.vehicle) {
    remember('vehicle', link.vehicle);
    remember('vehicleSlides', { ...remembered('vehicleSlides', {}), list: true });
  } else remember('finderChips', [{ kind: 'ITEM', value: link.name }]);
  jump.page = link.vehicle ? 'vehicles' : 'finder';
  jump.tab = 'database';
}
