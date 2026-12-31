// The crafting shopping list (DATABASE > CRAFTING, and the MATERIALS overlay widget). Kept in localStorage, which
// both windows share: `storage` fires in the other one, so a tick on the overlay shows in the app.
import { remember, remembered } from './store.svelte.js';
import { needs } from './crafting.js';

/** `[{ id, name, count, materials }]`: materials for one, as they were set up when it was added. */
let list = $state.raw(remembered('craftQueue', []));
let got = $state.raw(remembered('craftGot', {}));
addEventListener('storage', (event) => {
  if (event.key === 'craftQueue') list = remembered('craftQueue', []);
  if (event.key === 'craftGot') got = remembered('craftGot', {});
});
function save(next, ticks = got) {
  remember('craftQueue', (list = next));
  remember('craftGot', (got = ticks));
}

export const queue = {
  get list() {
    return list;
  },
  /** Everything the list takes: `[{ key, kind, text, quantity, quality, got }]`. */
  get needs() {
    return needs(list).map((one) => ({ ...one, got: Boolean(got[one.key]) }));
  },
  /** One more of a blueprint; adding it with other qualities replaces what was aimed for. */
  add(id, name, materials) {
    const count = (list.find((one) => one.id === id)?.count ?? 0) + 1;
    save([...list.filter((one) => one.id !== id), { id, name, count, materials }]);
  },
  set(id, count) {
    save(count > 0 ? list.map((one) => (one.id === id ? { ...one, count } : one)) : list.filter((one) => one.id !== id));
  },
  tick(key) {
    save(list, { ...got, [key]: !got[key] });
  },
  clear() {
    save([], {});
  },
};
