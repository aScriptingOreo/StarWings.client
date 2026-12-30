// "@Name" in chat: a sound for whoever is meant. The main window plays it, also while it is hidden.
import { app, nameOf } from './store.svelte.js';
import { mentions } from './links.js';
import { chime } from './radio.svelte.js';

/** Everyone who can be called, you included, those linked first. */
export function callable(view) {
  const members = view?.wing?.members ?? [];
  return [...new Set([...members].sort((a, b) => b.connected - a.connected).concat(view?.org?.members ?? []).map((one) => one.displayName).filter(Boolean))];
}
export const ownName = (view) => (view?.wing ? nameOf(view.wing, view.ownId) : null);

let newest = null;
/** In App.svelte's `$effect`: one sound for new lines that call you. */
export function followMentions() {
  const { wing, ownId } = app.view ?? {};
  if (!wing) return;
  const fresh = newest === null ? [] : wing.chat.filter((line) => line.at > newest && line.memberId !== ownId);
  newest = Math.max(newest ?? 0, ...wing.chat.map((line) => line.at));
  if (!fresh.length) return;
  const names = callable(app.view);
  if (fresh.some((line) => mentions(line.text, names).some((one) => one.name === ownName(app.view)))) chime();
}
