// Windows and right-click menus any page can open; App.svelte draws them.
import { app } from './store.svelte.js';
import { openBlueprint } from './missions.svelte.js';
import { queue } from './queue.svelte.js';
import { craft } from './crafting.js';
import { plain } from './markup.js';

/** `request`: `{ item, parts }` while the request window is open; `menu`: `{ x, y, title, items }` (hud/Menu.svelte). */
export const dialogs = $state({ request: null, menu: null });

/** Ask the org to craft a blueprint, in the qualities given (`parts`: recipe path -> quality). */
export function askFor(item = '', parts = null) {
  dialogs.request = { item, parts };
}

export function rightClick(event, title, items) {
  event.preventDefault();
  dialogs.menu = { x: event.clientX, y: event.clientY, title, items };
}
/** What a right-click on a blueprint offers, anywhere. */
export function blueprintMenu(event, blueprint, parts = null) {
  const name = plain(blueprint.text.name);
  rightClick(event, name, [
    { text: 'OPEN IN CRAFTING', run: () => openBlueprint(blueprint.id, parts) },
    ...(app.view?.session && app.view.activeOrg ? [{ text: 'REQUEST FROM THE ORG…', color: 'var(--green)', run: () => askFor(blueprint.id, parts) }] : []),
    { text: 'ADD TO SHOPPING LIST', run: () => queue.add(blueprint.id, blueprint.text.name, craft(blueprint.cost, parts ?? {}).materials) },
  ]);
}
