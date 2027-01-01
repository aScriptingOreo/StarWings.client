// FIRST FLIGHT (pages/FirstFlight.svelte): what a new player has already done. Kept in localStorage.
import { isCall } from './target.js';
import { chatLines } from './mentions.svelte.js';
import { app, remember, remembered } from './store.svelte.js';

/** Step id -> true once done; `hidden` once put away. */
export const flight = $state({ done: remembered('firstFlight', {}) });
export function did(id, yes = true) {
  if (Boolean(flight.done[id]) === yes) return;
  flight.done = { ...flight.done, [id]: yes };
  remember('firstFlight', flight.done);
}
/** In App.svelte's `$effect`: what counts by being used once. `tab`: the one on screen. */
export function followFlight(tab) {
  const view = app.view;
  if (tab === 'org' || tab === 'map') did(tab);
  if (view?.overlayMode === 'interactive') did('overlay');
  if (view?.wing?.chat?.some((line) => line.memberId === view.ownId && !isCall(line))) did('chat');
}
