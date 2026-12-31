import { cubicOut } from 'svelte/easing';

/**
 * One-shot NERV-style cues for things that change: a pilot linking up, dropping, entering the
 * game or changing wing, and new log lines. Brief, then gone, so they never sit on top of data.
 */

// What each pilot card last showed. Cards remount when they move (regrouped, other wing),
// so the memory lives here rather than in the component.
const last = new Map();

/**
 * What changed for this pilot since a card last showed them:
 * 'lost' | 'moved' | 'ingame' | 'mode' (on foot / EVA / seated, lib/hud.js `mode`) | 'online'
 * | 'down' | 'up' (`life`, what the game calls it: Downed, Dead) | 'hurt' | 'healed' (`health`, 0–100) | null (first sight, or nothing worth a cue).
 * `wing` is compared only when both sides know it (the org view does, other views don't).
 */
export function change(id, now) {
  const before = last.get(id);
  const at = performance.now();
  // A pilot may be drawn twice in a window: the same state asked again within a moment is the same change, so
  // every copy gets the cue.
  // ponytail: time window, not a per-flush token; fine while copies render in one frame.
  const same = before && ['status', 'inGame', 'wing', 'mode', 'health', 'life'].every((k) => before[k] === now[k]);
  if (same && at - before.at < 50) return before.cue;
  let cue = before ? cueFor(before, now) : null;
  // Health is measured from the last value that got a plate (or first sight), so a slow drain
  // still shows; health plates then rest HEALTH_REST, so a firefight doesn't bury the card in plates.
  let { ref = now.health, rest = 0 } = before ?? {};
  if (cue) ref = now.health; // a status plate already covers whatever happened to health
  else if (now.inGame && ref != null && now.health != null && Math.abs(now.health - ref) >= HEALTH_STEP) {
    const kind = now.health < ref ? 'hurt' : 'healed';
    if (at >= rest) {
      cue = kind;
      rest = at + HEALTH_REST;
    }
    ref = now.health;
  }
  if (!now.inGame || now.health == null) ref = now.health;
  last.set(id, { ...now, cue, at, ref, rest });
  return cue;
}
/** Whether this pilot was linked when last shown. */
export const shownLinked = (id) => (last.get(id)?.status ?? 'OFFLINE') !== 'OFFLINE';
const HEALTH_STEP = 2; // points: rounding jitter stays quiet
const HEALTH_REST = 5000; // ms between two health plates (DAMAGED or HEALED)

function cueFor(before, { status, inGame, wing, mode, life }) {
  if (status === 'OFFLINE' && before.status !== 'OFFLINE') return 'lost';
  if (wing !== undefined && before.wing !== undefined && wing !== before.wing) return 'moved';
  if (inGame && !before.inGame) return 'ingame';
  if (inGame && life !== before.life) return life ? 'down' : 'up'; // before mode: dying also ends the seat
  if (inGame && mode !== before.mode) return 'mode';
  if (status !== 'OFFLINE' && before.status === 'OFFLINE') return 'online';
  return null;
}

/** Kanji for a mode-change plate, whose label and color are the card's own state. */
export const MODE_KANJI = { foot: '徒歩', eva: '船外', ship: '搭乗' };

/** Status plates (app.css `.plate`): label, kanji, color. */
export const PLATES = {
  online: ['ONLINE', '接続', 'var(--green)'],
  ingame: ['IN GAME', '出撃', 'var(--cyan)'],
  lost: ['OFFLINE', '切断', 'var(--red)'],
  left: ['LEFT WING', '転属', 'var(--orange)'],
  hurt: ['DAMAGED', '被弾', 'var(--red)'],
  healed: ['HEALED', '回復', 'var(--green)'],
  down: ['DOWN', '戦闘不能', 'var(--red)'], // says Downed or Dead itself (hud/Cue.svelte)
  up: ['BACK UP', '復帰', 'var(--green)'],
  // Mission cards revealing (pages/Missions.svelte).
  contract: ['CONTRACT', '契約', 'var(--orange)'],
  blueprint: ['BLUEPRINT', '設計図', 'var(--amber)'],
  // TOOLS cards
  signal: ['SIGNAL', '信号', 'var(--cyan)'],
  deposit: ['DEPOSIT', '鉱床', 'var(--amber)'],
  ore: ['ORE', '鉱石', 'var(--green)'],
  process: ['PROCESS', '精製', 'var(--orange)'],
  route: ['ROUTE', '航路', 'var(--green)'],
  good: ['COMMODITY', '商品', 'var(--amber)'],
  listing: ['LISTING', '出品', 'var(--cyan)'],
};

let stripes = 0;

/**
 * Fills a plate (app.css `.plate`): a sheet of diagonal stripes (inline SVG pattern, no
 * gradients) drifting sideways behind a boxed label. Also a Svelte action: `use:dress={[text, small]}`.
 */
export function dress(node, [text, small]) {
  const id = `plate-stripes-${++stripes}`;
  node.innerHTML = `<div class="sheet"><svg class="stripes" aria-hidden="true"><defs><pattern id="${id}" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="10" fill="currentColor" /></pattern></defs><rect width="100%" height="100%" fill="url(#${id})" /></svg><div class="box"><b></b><small></small></div></div>`;
  node.querySelector('b').textContent = text;
  node.querySelector('small').textContent = small;
}

/**
 * A plate built by hand (lib/move.js), for a card Svelte is removing or folding: `kind` picks
 * the CSS, `[text, small, color]` what it says.
 */
export function plate(kind, [text, small, color] = PLATES[kind]) {
  const node = document.createElement('div');
  node.className = `plate ${kind}`;
  node.dataset.plate = '';
  node.style.setProperty('--c', color);
  dress(node, [text, small]);
  return node;
}

/** Events older than this are replays (the server resends recent ones on connect), not news. */
const FRESH_MS = 30_000;
export const fresh = (event) => Date.now() - Date.parse(event.at) < FRESH_MS;

/**
 * Intro for a new log line: opens its row and wipes it in left to right like a teletype under
 * a solid tint that fades out (`severe`: red, held longer). As an outro it runs backwards:
 * the row wipes out right to left and closes. `open: false` leaves the height alone (a folding
 * wing moves it); `caret` puts a "_" on the leading edge (text lines carrying `data-typed`,
 * drawn by app.css; no tint). Solid fills only, no gradients, no flicker.
 */
export function logIn(
  node,
  { severe = false, rgb = severe ? '255, 48, 48' : '255, 196, 0', delay = 0, duration = severe ? 1100 : 700, open = true, caret = false, tint = !caret } = {},
) {
  const height = node.offsetHeight;
  // Text types across what it holds, not the empty width beside it (Status rows are full width).
  const range = document.createRange();
  range.selectNodeContents(node);
  const width = caret ? range.getBoundingClientRect().right - node.getBoundingClientRect().left : node.offsetWidth;
  return {
    delay,
    duration,
    css: (t) => {
      const opened = open ? cubicOut(Math.min(1, t / 0.25)) : 1;
      const typed = cubicOut(Math.min(1, t / 0.55));
      // Text lines get the caret instead of a tint (a tinted full-width row reads as a box).
      const fill = tint ? (severe ? 0.35 : 0.22) * (1 - t) : 0;
      const clip = typed < 1 ? `calc(100% - ${typed * width}px)` : '0px';
      const cursor = caret ? `--caret: ${typed < 1 ? "'_'" : 'none'}; --caret-x: ${Math.max(0, typed * width - 8)}px; ` : '';
      return `${open ? `overflow: hidden; height: ${opened * height}px; ` : ''}${cursor}clip-path: inset(0 ${clip} 0 0); background-color: rgba(${rgb}, ${fill});`;
    },
  };
}
