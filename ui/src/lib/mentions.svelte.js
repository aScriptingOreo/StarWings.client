// New lines in chat and "@Name" in them: a sound, and a notification of Windows while neither StarWing nor the game is in front.
// The main window does both, also while it is hidden; over the game it's a plate on the overlay (lib/alerts.js).
import { app, call, nameOf, pressAction } from './store.svelte.js';
import { mentions } from './links.js';
import { POPUP, SOUND, dressing, hearing, limitsOf, newLines, watcher } from './alerts.js';
import { clock } from './clock.svelte.js';
import { plain } from './markup.js';
import { calledTarget, isCall } from './target.js';
import { commsSource } from './hud.js';
import { chime, locked, tick, warn } from './radio.svelte.js';

/** Everyone who can be called, you included, those linked first. */
export function callable(view) {
  const members = view?.wing?.members ?? [];
  return [...new Set([...members].sort((a, b) => b.connected - a.connected).concat(view?.org?.members ?? []).map((one) => one.displayName).filter(Boolean))];
}
// Without a wing you're in no roster.
export const ownName = (view) => (view?.wing ? (view.wing.members.some((one) => one.memberId === view.ownId) ? nameOf(view.wing, view.ownId) : view.session?.name) : null);

/** Everybody else's chat lines; `calls`, whether one is for you, is only worked out when asked. */
export function chatLines(view) {
  const { wing, ownId } = view ?? {};
  return (wing?.chat ?? [])
    .filter((line) => line.memberId !== ownId && !isCall(line))
    .map(({ memberId, name, text, at }) => ({ id: memberId, name: name ?? wing.members.find((one) => one.memberId === memberId)?.displayName ?? 'Someone', text: plain(text), at, get calls() { return mentions(text, callable(view)).some((one) => one.name === ownName(view)); } }));
}

const QUIET = 5000; // ms between two for ordinary lines, so a conversation doesn't ring all the time
let last = 0;
const spoken = newLines();
/** In App.svelte's `$effect`: one sound and one notification for what came in, whoever calls you first. */
export function followChat() {
  if (!app.view?.wing) return;
  const fresh = spoken(chatLines(app.view));
  const line = fresh.findLast((one) => one.calls) ?? fresh.at(-1);
  if (!line || (!line.calls && Date.now() - last < QUIET)) return;
  last = Date.now();
  const how = limitsOf(app.view.settings)[line.calls ? 'mention' : 'message'];
  if (how & SOUND) (line.calls ? chime : tick)();
  if (how & POPUP) call('notify', { title: line.calls ? `${line.name} calls you` : line.name, body: line.text, away: true });
}

let called = null;
/** In App.svelte's `$effect`: a tone for a new target, your own too: with `autoTarget` you don't press anything. What it is shows on the overlay's widget. */
export function followTarget() {
  if (!app.view) return;
  const call = calledTarget(app.view, commsSource(app.view), clock.now);
  const fresh = call && call.at !== called && clock.now - call.at < QUIET;
  // A link that drops for a moment takes the call with it: the same one coming back is no new target.
  if (call) called = call.at;
  if (fresh && app.view.settings.overlayWidgets?.target?.on) locked();
}

const look = watcher();
const hear = hearing();
const dress = dressing(() => pressAction('toggleEquipHelmet', null));
/** In App.svelte's `$effect`: what your body lacks, heard also while the overlay is off. */
export function followVitals() {
  if (!app.view) return;
  const { settings, local } = app.view;
  const { vitals, helmet } = limitsOf(settings);
  const plates = look({ settings, local: { hud: local.hud } }, clock.now);
  const keys = hear(plates, clock.now);
  if (vitals) keys.forEach(warn);
  if (helmet) dress(plates, keys);
}
