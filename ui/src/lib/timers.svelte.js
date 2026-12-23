// Your countdowns, kept in localStorage, which both windows share: `storage` fires in the other one.
import { remember, remembered } from './store.svelte.js';

/** `[{ id, name, ends }]`, first to end first. */
let list = $state.raw(remembered('timers', []));
addEventListener('storage', (event) => event.key === 'timers' && (list = remembered('timers', [])));
const save = (next) => remember('timers', (list = next.sort((a, b) => a.ends - b.ends)));

export const timers = {
  get list() {
    return list;
  },
  add: (name, ms) => save([...list, { id: crypto.randomUUID(), name, ends: Date.now() + ms }]),
  drop: (id) => save(list.filter((timer) => timer.id !== id)),
};
