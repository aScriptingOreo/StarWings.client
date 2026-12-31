import { cubicIn, cubicOut } from 'svelte/easing';
import { logIn, plate, PLATES, shownLinked } from './fx.js';
import { app } from './store.svelte.js';

/**
 * How pilot cards come and go in the org view, all in the chat line's print style (fx.js `logIn`):
 * - A pilot changing place re-prints there: the old card un-prints right to left and closes its
 *   row, the new one opens its row and types in. Nothing leaves the layout, so every animation
 *   stays inside its own wing. Changing section (another wing, unassigned) tints it orange;
 *   reshuffles inside a wing get the plain amber tint.
 * - A pilot dropping offline out of a list gets a red OFFLINE plate, then un-prints and closes
 *   its row. Coming online is the card's own plate (Card.svelte).
 * - A wing (or its LINKED / OFFLINE list) folding open (`fold` + `unfold` on the body): the
 *   body travels open; in turn, each card wipes in showing a status plate on top of it, which
 *   holds and then wipes away to show the card, and each text line types in with a "_" caret.
 *   Folding shut runs that backwards, then the body closes.
 * - A page coming on screen (`show`: startup, a tab switch) prints in the same way, top to
 *   bottom: Section bodies travel open, cards plate in, text lines type. The page going away
 *   vanishes at once (global outros would otherwise keep it on screen, ghosting).
 * Other cards that only appear or vanish don't animate.
 * Use `in:arrive|global={{ key }} out:leave|global={{ key }}` with the same key on both ends
 * (global: cards often move because the shard grouping around them was rebuilt), and
 * `in:typed|global out:typed|global` on text lines that should type with a wing.
 */
const ORANGE = '255, 153, 0';
const RED = '255, 48, 48';
const STEP = 60; // between the first rows of a pass
const QUICK = 16; // between rows past the first few, so a long list doesn't trickle, yet never two at once
const FIRST = 8; // rows that get the full STEP
const TRAVEL = 300; // a wing's body opening or closing
const UNPRINT = 450; // a text line printing out as its wing folds shut
const HOLD = 700; // the OFFLINE plate before its card un-prints
const WIPE = 300; // a folding card wiping in or out, under its plate
const SHOW = 450; // the plate holding, so it can be read
const SWAP = 350; // the plate wiping away to show the card, or over it
const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';
const EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';

/** For lists that shouldn't animate. */
export const still = () => ({ duration: 0 });

// Cards folded away (closed <details>, which Chrome hides with content-visibility, so they
// still report boxes) have nowhere to move from or to: they don't pair up.
// `show`: a page comes on screen, its rows print in in turn and outros are instant.
// `fold`: a wing folds open or shut, its rows print in or out in turn.
let mode = null;
let rows = 0; // rows of the current pass so far
// When the latest row started (performance.now): every row starts after the one before it, strictly
// in document order (top to bottom, left to right in a grid), also across passes that continue a
// list (`more`), so a batch never prints in ahead of the rows above it.
let last = -Infinity;
let end = 0; // when the slowest of them is done
const slots = new Map(); // key → delay: copies of one thing move together
function enter(next, keep = false) {
  mode = next;
  if (!keep) last = -Infinity;
  rows = end = 0;
  slots.clear();
  setTimeout(() => (mode = null));
}
/** Whether this pass animates a transition going `in` (true) or `out` (false). */
const animates = (intro) => mode === 'fold' || (mode === 'show' && intro);
const track = (ms) => ((end = Math.max(end, ms)), ms);
// Pilot keys are member ids; offline means no live row, or not connected (as in Org.svelte).
const offline = (key) => !app.view?.wing?.members.find((row) => row.memberId === key)?.connected;
const hidden = (node) => !node.checkVisibility();

/** Call right before a page comes on screen (startup, a tab switch): it prints in, the old one vanishes. */
export const show = () => enter('show');
/** Call right before more rows join a list already on screen (waterfall): they print in after the rows above. */
export const more = () => enter('show', true);
/** Call right before folding a wing (or its LINKED / OFFLINE list) open or shut. */
export const fold = () => enter('fold');
/** Whether a fold or a tab switch is rendering right now (cards it mounts skip their change cues). */
export const quiet = () => mode !== null;

/**
 * One row of a pass, after the rows above it: a card's plate, a typed text line (`caret`), or a
 * plain wipe (`plain`, no tint: overlay widgets). Rows sharing a `key` share their delay.
 */
function row(node, { intro, caret = false, plain = false, key = null }) {
  let delay = key == null ? undefined : slots.get(key);
  if (delay === undefined) {
    const now = performance.now();
    last = Math.max(now, last + (rows++ < FIRST ? STEP : QUICK));
    delay = last - now;
    if (key != null) slots.set(key, delay);
  }
  if (node.closest('main')) pending.set(node, performance.now() + delay);
  if (!caret && !plain && node.dataset.plateKind) return { duration: track((intro ? plateIn : plateOut)(node, delay)) };
  const options = logIn(node, { open: false, caret, tint: !caret && !plain, delay, duration: intro ? 700 : UNPRINT });
  track(delay + options.duration);
  return options;
}

/*
 * Catch-up: someone scrolling far down a long list mustn't wait for rows they've already
 * scrolled past. Rows in the main window are remembered with when they start (`pending`, in
 * document order). Once the page scrolls past one still printing, every row above the view
 * finishes at once, and the rest, in view or below, are pulled forward to run QUICK apart from
 * now, still strictly in order. Everything here runs on Web Animations (Svelte's transitions too:
 * their delay is a placeholder animation), so pulling forward is moving `currentTime` on.
 */
const pending = new Map(); // node → when its row starts (performance.now)
const running = (animation) => animation.playState === 'running';
let catching = false;

/** Ends a row's animations now, again on the next frames for the ones a finished delay starts. */
function finish(node, frames = 8) {
  const live = node.getAnimations({ subtree: true }).filter(running);
  for (const animation of live) {
    try {
      animation.finish();
    } catch {
      animation.cancel(); // endless ones can't finish
    }
  }
  if (live.length && frames) requestAnimationFrame(() => finish(node, frames - 1));
}

function catchUp() {
  catching = false;
  for (const [node] of pending) if (!node.isConnected || !node.getAnimations({ subtree: true }).some(running)) pending.delete(node);
  const past = (node) => node.getBoundingClientRect().bottom <= node.closest('main').getBoundingClientRect().top;
  if (![...pending.keys()].some(past)) return;
  const now = performance.now();
  let at = -Infinity;
  for (const [node, start] of pending) {
    if (past(node)) {
      pending.delete(node);
      finish(node);
      continue;
    }
    const next = Math.min(start, Math.max(now, at + QUICK));
    if (next < start) for (const animation of node.getAnimations({ subtree: true }).filter(running)) animation.currentTime += start - next;
    pending.set(node, (at = next));
  }
  last = at; // rows joining later follow the pulled-in ones
}

if (typeof document !== 'undefined') {
  // Scroll doesn't bubble: capture catches `main` (and any other scroller).
  document.addEventListener(
    'scroll',
    () => {
      if (!pending.size || catching) return;
      catching = true;
      requestAnimationFrame(catchUp);
    },
    { capture: true, passive: true },
  );
}

// Fold plates run on the Web Animations API (id `fold`), outside Svelte's transition, so a
// fold reversed mid-way has to stop them itself (`reset`).
function play(node, keyframes, options) {
  const animation = node.animate(keyframes, { fill: 'both', ...options });
  animation.id = 'fold';
  return animation;
}

/** Stops fold plates and drop plates on a node that changed course mid-way. */
function reset(node) {
  for (const animation of node.getAnimations({ subtree: true })) if (animation.id === 'fold') animation.cancel();
  for (const old of node.querySelectorAll('[data-plate]')) old.remove();
}

/** The card's status plate, on top of it (it never moves, it only wipes). */
function statusPlate(node, kind = node.dataset.plateKind) {
  const label = plate(kind);
  label.classList.add('fold');
  (node.querySelector('.card') ?? node).append(label);
  return label;
}

/** Folding open: the card wipes in showing its plate, which holds, then wipes away to show the card. */
function plateIn(node, delay) {
  const label = statusPlate(node);
  play(node, { clipPath: ['inset(0 100% 0 0)', 'inset(0 0 0 0)'] }, { delay, duration: WIPE, easing: EASE_OUT, fill: 'backwards' });
  play(label.firstChild, { clipPath: ['inset(0 0 0 0)', 'inset(0 0 0 100%)'] }, { delay: delay + WIPE + SHOW, duration: SWAP, easing: EASE }).finished.then(
    () => label.remove(),
    () => {},
  );
  return delay + WIPE + SHOW + SWAP;
}

/** Folding shut, backwards: the plate wipes over the card, holds, then the card wipes out under it. */
function plateOut(node, delay, kind) {
  const label = statusPlate(node, kind);
  play(label.firstChild, { clipPath: ['inset(0 0 0 100%)', 'inset(0 0 0 0)'] }, { delay, duration: SWAP, easing: EASE_OUT });
  play(node, { clipPath: ['inset(0 0 0 0)', 'inset(0 100% 0 0)'] }, { delay: delay + SWAP + SHOW, duration: WIPE, easing: EASE, fill: 'forwards' });
  return delay + SWAP + SHOW + WIPE;
}

/** Text lines (`caret` "_") that type in and out with their wing. */
export function typed(node, _params, { direction }) {
  const intro = direction === 'in';
  return animates(intro) && !hidden(node) ? row(node, { intro, caret: true }) : still();
}

/** Anything else that prints in when its page comes on screen (`key`: shared by its copies). */
export function shown(node, { key = null } = {}) {
  if (mode !== 'show' || hidden(node)) return still();
  reset(node);
  return row(node, { intro: true, plain: !node.dataset.plateKind, key });
}

/** Section body: travels open while its rows type in; folds shut once they've typed out. */
export function unfold(node, _params, { direction }) {
  if (!animates(direction === 'in')) return still();
  const height = node.offsetHeight;
  return () => ({
    delay: direction === 'out' ? end : 0,
    duration: TRAVEL,
    easing: direction === 'out' ? cubicIn : cubicOut,
    css: (t) => `overflow: hidden; height: ${t * height}px;`,
  });
}

const leaving = new Map();
const arriving = new Map();

/** Same pairing as svelte/transition's crossfade: each side finds the other when it starts. */
function pair(own, other, intro) {
  return (node, { key, caret = false }) => {
    // Changing course mid-way (Svelte reverses an outro, or a fold flips): start clean.
    reset(node);
    if (intro && other.get(key) === node) other.delete(key);
    if (hidden(node) || (mode && !animates(intro))) return still();
    if (mode) return row(node, { intro, caret, key });
    own.set(key, node);
    return () => {
      const counterpart = other.get(key);
      if (counterpart) {
        other.delete(key);
        return print(counterpart, node, intro);
      }
      own.delete(key);
      // Someone who was offline all along only changes place: assigned to a wing, whose list leaves them out.
      return !intro && offline(key) && shownLinked(key) ? drop(node) : still();
    };
  };
}

/** Prints like a chat line: the old spot wipes out, the new one wipes in (orange tint across sections). */
function print(from, node, intro) {
  const moved = from.closest('.section') !== node.closest('.section');
  return logIn(node, intro && moved ? { severe: true, rgb: ORANGE } : {});
}

/** A card gone offline: red plate over it, then it un-prints and closes its row. */
function drop(node) {
  const card = node.querySelector('.card');
  const cover = plate('drop', PLATES.lost);
  if (!card) {
    // A line has no box of its own: the plate would cover the whole page.
    node.style.position = 'relative';
    cover.classList.add('line');
  }
  (card ?? node).append(cover);
  return logIn(node, { delay: HOLD, rgb: RED });
}

/** Out transition for a block holding moving cards: stays (header and all) until they've gone. */
export function held(node) {
  if (hidden(node) || mode) return still();
  return () => ({
    duration: [...node.querySelectorAll('[data-key]')].some((card) => offline(card.dataset.key) && shownLinked(card.dataset.key)) ? HOLD + 700 : 700,
  });
}

/**
 * Overlay cards: a card arriving wipes in under its plate, which wipes away (`appear`, which
 * skips the widget mounting, except at startup);
 * one leaving gets its plate back (OFFLINE, ONLINE when still linked, LEFT WING when that's all) and wipes out.
 */
export function appear(node, { key, born }) {
  // Global, so it also runs when the widget mounts: only at startup.
  if (performance.now() - born < 100) return mode === 'show' ? shown(node, { key }) : still();
  reset(node);
  return { duration: plateIn(node, 0) };
}
export function vanish(node, { key }) {
  if (mode) return still();
  reset(node);
  const { wing, activeOrg } = app.view ?? {};
  const row = wing?.members.find((one) => one.memberId === key);
  const left = wing && (!row || (row.wingId && row.wingId !== activeOrg?.wingId));
  return { duration: plateOut(node, 0, key === 'you' ? 'online' : left ? 'left' : row?.connected ? 'online' : 'lost') };
}

export const leave = pair(leaving, arriving, false);
export const arrive = pair(arriving, leaving, true);
