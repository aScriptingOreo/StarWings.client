// What DISPLAYS shares between its tiles: the game's newest frame, its list of actions, and pressing one.
import { gameActions, gameFrame, mapFile, pressAction, remember, remembered } from './store.svelte.js';
import { KNOWN, menuNames } from './displays.js';

const EVERY = 100; // ms between two looks at the game while the tab shows
let frame = $state.raw(null);
let names = $state.raw(new Map());
// What the game last said it takes: kept, so pages can be made while it's closed.
let actions = $state.raw(remembered('gameActions', null));
let trouble = $state('');

export const game = {
  get frame() {
    return frame;
  },
  get names() {
    return names;
  },
  /** `[{ name, category, holdable }]`: the game's own list, or until it was ever read, the ones we know of. */
  get actions() {
    return actions ?? KNOWN.map((name) => ({ name, category: '', holdable: false }));
  },
  /** The game's own list was read, now or once before. */
  get listed() {
    return Boolean(actions);
  },
  /** Why the last press or list didn't work; '' when it did. */
  get trouble() {
    return trouble;
  },
};

/** For an `$effect` while the tab is on screen. */
export function followGame() {
  let on = true;
  (async () => {
    while (on) {
      frame = await gameFrame().catch(() => null);
      await new Promise((resolve) => setTimeout(resolve, EVERY));
    }
  })();
  mapFile('keybinds').then((file) => file && (names = menuNames(file))).catch((error) => console.error('keybinds', error));
  return () => (on = false);
}

/** Asks the game what it takes. */
export async function readActions() {
  try {
    const list = await gameActions();
    if (!list.length) return;
    actions = list;
    remember('gameActions', list);
    trouble = '';
  } catch (error) {
    trouble = String(error);
  }
}

const SAID = { ok: 'SENT', unknown: 'NOT KNOWN', inactive: 'NOT NOW', early: 'TOO FAST', tapOnly: 'TAP ONLY', blocked: 'BLOCKED', failed: 'FAILED' };
/** Presses one action, `hold` ms long. Only ever from the player's own press (SDK licence §4), never from telemetry. `{ ok, said }`. */
export async function press(action, hold = 0) {
  try {
    const answer = await pressAction(action, hold || null);
    trouble = answer === 'failed' ? 'The game took the press but did nothing.' : '';
    return { ok: answer === 'ok', said: SAID[answer] ?? 'FAILED' };
  } catch (error) {
    trouble = String(error);
    return { ok: false, said: 'NO LINK' };
  }
}
