// The last things you looked up on a page (hud/Starters.svelte shows them while it is empty). This device only.
import { remember, remembered } from './store.svelte.js';

const MOST = 6;
export const recents = (id) => remembered(`recent:${id}`, []);
/** `one`: `{ label, ... }`, whatever the page needs to show it again. */
export function looked(id, one) {
  if (one.label) remember(`recent:${id}`, [one, ...recents(id).filter(({ label }) => label !== one.label)].slice(0, MOST));
}
