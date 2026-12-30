// Ships' 3D models, unpacked once and shared by FLEET, VEHICLES and the MAP's icons.
import { unpack } from './site.js';
import { mapFile } from './store.svelte.js';

// shortcut: kept until the app closes, about 1 MB a ship; drop the longest unused if someone looks at hundreds.
const models = new Map(); // SHA-256 → { mesh, low, size }, or the promise of it

/** The vehicle's model if it's in memory already, else null. */
export const readyModel = (vehicle) => (models.get(vehicle.model?.[1])?.mesh ? models.get(vehicle.model[1]) : null);

/** The vehicle's model: `mesh` for `drawable`, `low` corner and `size` in metres. Null when it has none or it can't be had now: ask again later. */
export function shipModel(vehicle) {
  if (!vehicle.model) return Promise.resolve(null);
  const [name, hash] = vehicle.model;
  if (!models.has(hash)) {
    const load = mapFile(name, hash).then(async (file) => file?.mesh && { mesh: await unpack(file.mesh), low: file.mesh.low, size: file.mesh.size });
    models.set(hash, load.then((model) => (model ? models.set(hash, model) : models.delete(hash), model || null), (error) => (models.delete(hash), Promise.reject(error))));
  }
  return Promise.resolve(models.get(hash));
}

let rough = null; // { hash, ships }
/** Every ship's rough copy, packed: id → shape. */
export async function roughShips([name, hash]) {
  if (rough?.hash !== hash) {
    const file = await mapFile(name, hash);
    if (!file?.ships) return {};
    rough = { hash, ships: file.ships };
  }
  return rough.ships;
}
