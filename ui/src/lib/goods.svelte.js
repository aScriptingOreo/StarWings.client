// Recipes and materials (crafting.json, mining.json), loaded once per data build for everything in LOGISTICS and its windows.
import { app, gameData } from './store.svelte.js';
import { catalogue } from './materials.js';

const EMPTY = { crafting: null, mining: null, recipes: new Map(), materials: new Map() };
let held = $state.raw(EMPTY);
let loaded;

/** `{ crafting, mining, recipes: id -> blueprint, materials }`, empty until they arrive. */
export function goods() {
  const version = app.view?.dataVersion;
  if (version !== loaded) {
    loaded = version;
    Promise.all([gameData('crafting'), gameData('mining').catch(() => null)])
      .then(([crafting, mining]) => (held = { crafting, mining, recipes: new Map((crafting?.blueprints ?? []).map((one) => [one.id, one])), materials: catalogue(crafting, mining) }))
      .catch((error) => console.error('game_data', error));
  }
  return held;
}
