// Where you're being led (MAP's NAVIGATE, drawn by the overlay's compass), and marking where you stand as a note.
// Both are kept in localStorage, which both windows share: `storage` fires in the other one.
import { app, call, logShards, remember, remembered } from './store.svelte.js';
import { board } from './board.svelte.js';
import { notes } from './notes.svelte.js';
import { mark } from './board.js';
import { groundMap, hasBody, needBody } from './ground.svelte.js';
import { bodyOf, called, locate, ordered, resolve, stand } from './map.js';
import { plain } from './markup.js';
import { hotkeyText } from './radio.js';
import { closest, guide, told } from './route.js';
import { over, systemAt } from './spot.js';

const STALE = 600_000; // ms a `/showlocation` in open space, or a mark waiting for one, stays good
const JUST = 120_000; // one typed just before pressing MARK counts too

let target = $state.raw(remembered('goal', null)); // { id, name }
let waiting = $state.raw(remembered('marking', null)); // { text, at, everywhere, share }
let latest = $state.raw(null); // { code, at }: your last `/showlocation`, with its height
addEventListener('storage', ({ key }) => {
  if (key === 'goal') target = remembered('goal', null);
  if (key === 'marking') waiting = remembered('marking', null);
});

export const goal = {
  get target() {
    return target;
  },
  /** `id`: a place's, or a spot's (`locate` in lib/map.js). */
  set: (id, name) => remember('goal', (target = { id, name })),
  stop: () => remember('goal', (target = null)),
};

/**
 * Answers a rally (a board `entry`, the newest one without): it becomes your goal, which your wing sees, and the jump that
 * ends closest to it is said. Returns what to tell the player.
 */
export async function answerRally(entry = board.of('marker').filter((one) => mark(one).kind === 'RALLY').sort((a, b) => b.at - a.at)[0]) {
  const now = () => groundMap(app.view.dataVersion);
  // The overlay may not have read the map yet, nor where things are on that body.
  for (let tries = 0; entry && !now() && tries < 50; tries++) await new Promise((done) => setTimeout(done, 100));
  let place = entry && now() && locate(now(), entry.item);
  if (!place) return entry ? "That rally's place isn't on the map" : 'No rally to answer';
  const body = bodyOf(now(), place);
  if (body) needBody(body.id);
  for (let tries = 0; body && !hasBody(body.id) && tries < 50; tries++) await new Promise((done) => setTimeout(done, 100));
  place = locate(now(), entry.item);
  goal.set(entry.item, plain(called(now(), entry.item)));
  const jump = closest(now(), place);
  const [how, more] = jump ? told({ step: 'jump', to: jump.place, left: jump.left }) : ['', ''];
  return `Rally at ${plain(ordered(now(), entry.item))}${how ? `: ${how}` : ''}${more ? `, ${more}` : ''}`;
}

/** Tells your wingmates where you're headed, or that you no longer are (an effect of the main window, App.svelte). */
export const shareGoal = () => void call('set_goal', { goal: target && { id: target.id, name: target.name } });

export const marking = {
  get waiting() {
    return waiting;
  },
  start: (text, everywhere = false) => remember('marking', (waiting = { text: text.trim() || 'Marked position', at: Date.now(), everywhere, share: Boolean(notes.sharing && app.view.activeOrg) })),
  stop: () => remember('marking', (waiting = null)),
};
export const spotted = (code, at) => (latest = { code, at });

/** Posts the note once its `/showlocation` is in (called in an effect by App.svelte). Its spot is what the player typed, its server what their own Game.log says: nothing from telemetry is stored. */
export function followMarks() {
  if (!waiting || !latest) return;
  const { text, at, everywhere, share } = waiting;
  if (Date.now() - at > STALE) return marking.stop();
  if (latest.at < at - JUST) return;
  const { code } = latest;
  marking.stop();
  latest = null;
  (async () => {
    const server = everywhere ? null : ((await logShards()).find((stay) => !stay.left)?.shard ?? null);
    const kept = await notes.add({ item: code, note: text, place: server, share });
    call('say_spot', { text: kept ? `Marked for ${share ? app.view.activeOrg?.name : 'you'}: ${text}` : `Not marked: ${board.error || 'the server refused it'}` });
  })();
}

let jumped = 0;
/** Where you are for finding the way: `stand`, or in open space, where nothing keeps count of your way, your last `/showlocation` since you jumped. */
export function whereabouts(map, { hud, presence, spot }) {
  if (hud?.jump) jumped = Date.now();
  const me = stand(map, hud, presence);
  const fresh = spot && spot.at > jumped && Date.now() - spot.at < STALE;
  const system = fresh && systemAt(map, me ?? resolve(map, presence.placeCode), presence.placeCode, spot.point);
  if (!system || over(map, system, spot.point)) return me;
  return { id: 'you~', kind: 'poi', system, parent: null, pos: spot.point, at: spot.point, text: { name: 'Open space' } };
}

/**
 * The way to your goal: `{ id, name, place, ...guide, what, more }`, `how` with how to say where you are when that's
 * needed; null without a goal or a map. `live`: only from what the game says now, not from an old `/showlocation`.
 */
export function led(map, local, live = false) {
  const place = map && target && locate(map, target.id);
  if (!place) return null;
  const way = guide(map, live ? stand(map, local.hud, local.presence) : whereabouts(map, local), place, local.hud?.altitude ?? null);
  const [what, more] = told(way);
  const { exactSpot, hotkeys } = app.view.settings;
  const how = hotkeys.locate ? `press ${hotkeyText(hotkeys.locate)}, paste in chat, Enter` : exactSpot ? 'type /showlocation in chat' : 'switch EXACT POSITION on in the MAP tab';
  return { ...target, place, ...way, what, more, how: way.ask ? `To pin your position: ${how}` : '' };
}
export const nameOf = (map, id) => plain(called(map, id) ?? '');
