// Overlay layouts of their own per ship and on foot (`settings.overlaySets`), over the usual one (`overlayWidgets`).

/** Which own layout counts now: a ship's name, "ON FOOT", or null when the game doesn't say. */
export function setKey(view) {
  const hud = view?.local?.hud;
  if (hud?.type === 'Ship') return hud.model ?? null;
  // In a seat without vehicle data it could be any ship.
  return hud?.type === 'Actor' && !hud.seated ? 'ON FOOT' : null;
}

const ownSet = (view) => view?.settings?.overlaySets?.[setKey(view)];

/** The layout per widget id as the overlay shows it now. */
export const layoutsOf = (view) => ({ ...view?.settings?.overlayWidgets, ...ownSet(view) });

/** The settings change that patches widget `id` in the layout showing now. */
export function patched(view, id, patch) {
  const layout = { ...layoutsOf(view)[id], ...patch };
  const { overlayWidgets, overlaySets } = view.settings;
  return ownSet(view)
    ? { overlaySets: { ...overlaySets, [setKey(view)]: { ...ownSet(view), [id]: layout } } }
    : { overlayWidgets: { ...overlayWidgets, [id]: layout } };
}
