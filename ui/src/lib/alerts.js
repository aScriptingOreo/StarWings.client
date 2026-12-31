// Overlay alerts: which plates the readings call for, and when each one shows (overlay/AlertsWidget.svelte).
import { bodyOf, chain } from './map.js';
import { plain } from './markup.js';

/** Gauges with a limit in percent (`settings.alerts`, 0 = off): key -> [label, color, reading]. */
export const GAUGES = {
  health: ['HEALTH', 'var(--red)', (hud) => hud.health ?? hud.crewHealth],
  oxygen: ['OXYGEN', 'var(--red)', (hud) => hud.oxygen],
  hunger: ['FOOD', 'var(--amber)', (hud) => hud.hunger],
  thirst: ['WATER', 'var(--amber)', (hud) => hud.thirst],
  hydrogen: ['HYDROGEN FUEL', 'var(--amber)', (hud) => hud.hydrogen],
  quantum: ['QUANTUM FUEL', 'var(--amber)', (hud) => hud.quantum],
  hull: ['HULL', 'var(--red)', (hud) => hud.hull],
};
export const DEFAULTS = { health: 30, oxygen: 25, hunger: 20, thirst: 20, air: 1, hydrogen: 20, quantum: 20, hull: 30, down: 1, hostile: 1, mates: 1, blueprint: 1, order: 1, mention: 3, message: 1, vitals: 1, helmet: 0 };
/** Plates you also hear (off with `limits.vitals` at 0). `air` sounds again every `NAG` ms for as long as it lasts. */
export const HEARD = ['air', 'oxygen', 'hunger', 'thirst'];
const NAG = 5000;
/** What a chat line does (`mention`: one that calls you, `message`: any other), added up. */
export const [POPUP, SOUND] = [1, 2];
export const limitsOf = (settings) => ({ ...DEFAULTS, ...settings?.alerts });

/** Which chat lines are new since the last look; those there at the first look are not. */
export function newLines() {
  let newest = null;
  return (lines) => {
    const fresh = newest === null ? [] : lines.filter((line) => line.at > newest);
    newest = Math.max(newest ?? 0, ...lines.map((line) => line.at));
    return fresh;
  };
}

/**
 * Suffocating: `(hud, now) => boolean`. The game never says whether a helmet is on, only that there is no air around you and
 * how much oxygen is in your blood. Sealed in, that stays up; so there is no helmet (or no air left in it) when it falls fast.
 */
export function suffocation() {
  const [FALL, WITHIN, RISE] = [4, 5000, 2]; // points of oxygen, ms
  let past = []; // [when, oxygen]
  let lowest = null; // while it lasts
  return ({ breathable, oxygen, life }, now) => {
    if (breathable !== false || oxygen == null || life) [past, lowest] = [[], null];
    else if (lowest !== null) {
      lowest = Math.min(lowest, oxygen);
      if (oxygen >= lowest + RISE) [past, lowest] = [[], null];
    } else {
      past = [...past.filter(([at]) => now - at <= WITHIN), [now, oxygen]];
      if (Math.max(...past.map(([, value]) => value)) - oxygen >= FALL) lowest = oxygen;
    }
    return lowest !== null;
  };
}

/** What is to be heard of the plates `look` returned: `(plates, now) => [key]`, the worst first. */
export function hearing() {
  const last = new Map(); // key -> the plate last heard
  return (plates, now) => HEARD.filter((key) => {
    const plate = plates.find((one) => one.key === key);
    if (!plate) return last.delete(key), false;
    if (last.has(key) && (key === 'air' ? now - last.get(key) < NAG : plate.at === last.get(key))) return false;
    last.set(key, key === 'air' ? now : plate.at);
    return true;
  });
}

/**
 * Puts the helmet on (`limits.helmet`): `(plates, heard)` with what `look` and `hearing` returned. `press` toggles it in the game and
 * answers "ok" once it did. Taken once, it isn't pressed again while the alarm lasts, or it would take the helmet back off.
 */
export function dressing(press) {
  let done = false;
  return (plates, heard) => {
    if (!plates.some(({ key }) => key === 'air')) done = false;
    else if (!done && heard.includes('air')) {
      done = true;
      press().then((how) => (done = how === 'ok'), () => (done = false));
    }
  };
}

/** How long a plate stays up. */
export const SHOWN = 8000;
/** A gauge has to climb this far over its limit before it can warn again, so one hovering there doesn't nag. */
const REARM = 5;
/** An empty tank warns once it has read 0 this long: a ship powering up or down shows 0 for a moment. */
const EMPTY = 2000;
/** Older wing events (a reconnect replays them) are history, not alerts. */
const FRESH = 30_000;
/** An order says where to go, so it stays up longer. One this old is history: it came in while the link was down. */
const ORDER_SHOWN = 20_000;
const ORDER_FRESH = 300_000;

/**
 * What a jump to `to` means to someone at `you`: 'YOUR LOCATION', 'YOUR SYSTEM' (to the jump point that leads there),
 * '<BODY>, NEAR YOU' (the planet or moon you're over), or null when it doesn't concern them.
 */
export function towards(map, you, to) {
  if (!you || !to) return null;
  if (to.id === you.id) return 'YOUR LOCATION';
  if (chain(map, to).some(({ id }) => id === `jumppoint_${to.system}_${you.system}`)) return 'YOUR SYSTEM';
  const body = bodyOf(map, to);
  return body && body.id === bodyOf(map, you)?.id ? `${plain(body.text.name).toUpperCase()}, NEAR YOU` : null;
}
const together = (names) => (names.length > 3 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ')).toUpperCase();
/** ` · 2 MIN`, ` · 40 S`: rough, because the plate stands still while they fly. */
const within = (seconds) => (seconds == null ? '' : ` · ${seconds < 90 ? `${Math.max(10, Math.round(seconds / 10) * 10)} S` : `${Math.round(seconds / 60)} MIN`}`);

/**
 * Remembers what has already warned. `look(view, now, { nameOf, wanted, timers, orders, mates, you, chat })` returns the plates to show now,
 * newest first: `[{ key, text, color, at, tag, stamp }]`. `wanted(title)` names a contract's drops you want.
 * `orders`: the org's map marks, `[{ id, kind, color, text, author, at, where }]`, null until they are read; `where` is
 * the place's name, undefined while the map loads.
 * `mates`: the wing in game, `[{ id, name, way, eta, system, shard }]`, `way` from `towards` while they jump; `you`: your own `{ system, shard }`.
 * `chat`: everybody else's lines, `[{ id, name, text, at, calls }]`, `calls` when it is for you.
 */
export function watcher() {
  const low = new Set();
  const choking = suffocation();
  const empty = new Map(); // tank -> since when it reads 0
  const seen = new Set();
  let shown = [];
  let contracts = null;
  let known = null; // orders already there or shown
  const spoken = newLines();
  const met = new Map(); // wingmate -> their last way, system and server
  const raise = (now, key, text, color, more) => (shown = [{ key, text, color, at: now, ...more }, ...shown.filter((one) => one.key !== key)]);

  return function look(view, now, { nameOf = () => null, wanted = () => [], timers = [], orders = null, mates = [], you = {}, chat = [] } = {}) {
    const limits = limitsOf(view.settings);
    const hud = view.local.hud ?? {};
    const airless = choking(hud, now) && Boolean(limits.air);
    if (airless) raise(now, 'air', 'NO AIR: HELMET ON', 'var(--red)', { loud: true });
    else shown = shown.filter(({ key }) => key !== 'air');
    for (const [key, [label, color, read]] of Object.entries(GAUGES)) {
      const value = read(hud);
      if (value !== 0 || !['hydrogen', 'quantum'].includes(key)) empty.delete(key);
      else if (!empty.has(key)) empty.set(key, now);
      if (now - empty.get(key) < EMPTY) continue;
      if (value == null || !limits[key] || value >= limits[key] + REARM) low.delete(key);
      else if (value < limits[key] && !low.has(key)) {
        low.add(key);
        if (key === 'oxygen' && airless) continue; // said already, and louder
        raise(now, key, `${label} ${Math.round(value)}%`, color);
      }
    }
    for (const { memberId, event } of view.wing?.feed ?? []) {
      const id = memberId + event.key;
      if (seen.has(id)) continue;
      seen.add(id);
      if (now - Date.parse(event.at) > FRESH || memberId === view.ownId) continue;
      const who = (nameOf(memberId) ?? 'A wingmate').toUpperCase();
      if (event.kind === 'down' && limits.down) raise(now, id, `${who} IS DOWN`, 'var(--red)');
      if (event.kind === 'ship_lost' && event.who && limits.hostile) raise(now, id, `${who} LOST A SHIP TO ${event.who.toUpperCase()}`, 'var(--red)');
    }
    for (const { id, name, text, at, calls } of spoken(chat)) {
      // The chat widget shows the rest already, if it's up.
      const chatting = view.settings?.overlayWidgets?.chat;
      if (calls ? limits.mention & POPUP : limits.message & POPUP && !(chatting?.on && !chatting.onUpdate)) raise(now, `chat${id}${at}`, `${name}: ${text}`, calls ? 'var(--amber)' : 'var(--cyan)', { tag: calls ? 'CALLS YOU' : 'CHAT' });
    }
    for (const { id, name, way = null, system, shard } of mates) {
      const before = met.get(id);
      met.set(id, { way, system: system ?? before?.system, shard: shard ?? before?.shard });
      if (!limits.mates) continue;
      // Everyone on the same way is one plate, and it comes back when another joins them.
      if (way && way !== before?.way) {
        const crowd = mates.filter((mate) => mate.way === way);
        raise(now, `way${way}`, `${together(crowd.map((mate) => mate.name))} QT TO ${way}${within(Math.max(...crowd.map((mate) => mate.eta ?? 0)) || null)}`, 'var(--cyan)', { tag: 'INBOUND' });
      }
      // Only their own move counts: when you're the one who arrives, everybody there would be news.
      if (shard && before?.shard && shard !== before.shard && shard === you.shard) raise(now, `met${id}`, `${name.toUpperCase()} JOINED YOUR SERVER`, 'var(--green)', { tag: 'WING' });
      else if (system && before?.system && system !== before.system && system === you.system) raise(now, `met${id}`, `${name.toUpperCase()} IS IN YOUR SYSTEM`, 'var(--green)', { tag: 'WING' });
    }
    // The position hotkey: each word replaces the one before.
    const said = view.local.spotSaid;
    if (said && !seen.has(`spot${said.at}`)) {
      seen.add(`spot${said.at}`);
      if (now - said.at < FRESH) raise(now, 'spot', said.text.toUpperCase(), 'var(--cyan)');
    }
    for (const { id, name, ends } of timers) {
      if (now < ends || now - ends > FRESH || seen.has(id)) continue;
      seen.add(id);
      raise(now, id, `${name.toUpperCase()} DONE`, 'var(--green)');
    }
    // Orders already up when the overlay starts (or the org changes) are no news; your own show too: that's how you know it went out.
    if (!orders) known = null;
    known ??= orders && new Set(orders.map(({ id }) => id));
    for (const { id, kind, color, text, author, at, where } of orders ?? []) {
      if (known.has(id) || where === undefined) continue;
      known.add(id);
      if (!limits.order || now - at > ORDER_FRESH) continue;
      const what = `${kind[0]}${kind.slice(1).toLowerCase()}`;
      raise(now, id, `[${author}] ${what}${where ? ` at ${where}` : ''}${text ? `: ${text}` : ''}`, color, { tag: kind, stamp: at, stay: ORDER_SHOWN });
    }
    // Contracts already running when the overlay starts are no news.
    const running = view.local.missions ?? [];
    for (const { id, title } of contracts && limits.blueprint ? running : []) {
      if (contracts.has(id)) continue;
      const drops = wanted(title);
      if (drops.length) raise(now, `bp${id}`, `CAN DROP ${drops.join(', ').toUpperCase()}`, 'var(--cyan)');
    }
    contracts = new Set(running.map((mission) => mission.id));
    return (shown = shown.filter((one) => now - one.at < (one.stay ?? SHOWN)));
  };
}
