// HUD rules shared by every component: colors, modes, grouping.
import { normal, plain } from './markup.js';

export const ORANGE = '#ff9900';
export const AMBER = '#ffc400';
export const GREEN = '#39ff14';
export const CYAN = '#00e6ff';
export const RED = '#ff3030';
export const WHITE = '#e8e8e8';
export const GREY = '#6e6e6e';
const SHIELD_BLUE = [40, 120, 255];
const DARK_RED = '#960000';

const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const mix = (from, to, t) => {
  t = Math.min(1, Math.max(0, t));
  const [a, b] = [Array.isArray(from) ? from : rgb(from), Array.isArray(to) ? to : rgb(to)];
  return `rgb(${a.map((channel, i) => Math.round(channel + (b[i] - channel) * t)).join(',')})`;
};

/** Every percentage on the HUD: full is green; less starts blue and shades through amber to red. */
export function level(percent) {
  if (percent >= 99.5) return GREEN;
  return percent >= 50 ? mix(AMBER, SHIELD_BLUE, (percent - 50) / 49.5) : mix(RED, AMBER, percent / 50);
}

/** Shields follow `level`, except gone reads dark red. */
export const shieldColor = (percent) => (percent < 0.5 ? DARK_RED : level(percent));

/**
 * Percent on the front, back, left and right. Ships have four faces, two (front and back: the sides are
 * `undefined`) or one all around. `null`: the game sends nothing.
 */
export function shieldFaces({ shieldFaces: faces, shields, shieldsOff }) {
  if (faces.length >= 4) return faces.slice(0, 4);
  if (faces.length >= 2) return [faces[0], faces[1], undefined, undefined];
  return Array(4).fill(faces[0] ?? (shieldsOff ? 0 : (shields ?? null)));
}

/** The star system a place's code (`presence.placeCode`, `qtCode`) belongs to, or null: most say it, the rest by what is only there. */
export function systemIn(code) {
  const lower = (code ?? '').toLowerCase();
  // A gateway names both ends, its own system first: `rr_jp_stantonpyro` stands in Stanton and is called Pyro Gateway.
  const named = /stanton|stan-|pyro|nyx/.exec(lower)?.[0];
  if (named) return named.startsWith('stan') ? 'STANTON' : named.toUpperCase();
  if (/(?:^|_)(?:hur|cru|arc|mic|s\d)[-_]l|^(?:loc_|ooc_)?(?:area\d|grimhex|lorville|orison|newbabbage|new_babbage|crusader|hurston|arccorp|microtech|securitypostkareah|covalexshippinghub)/.test(lower)) return 'STANTON';
  if (/rr_p\d/.test(lower)) return 'PYRO';
  return /^(?:location|cluster)_ht_|delamar|glaciem|levski|keeger|^tsg_/.test(lower) ? 'NYX' : null;
}
/** A place as wingmates read it, its system first: `STANTON · PYRO GATEWAY`. `short`: `STAN`, where there's little room. */
export function placeText(name, code, short = false) {
  const text = plain(name ?? '').toUpperCase();
  const system = text && systemIn(code);
  return !system || text === system || text === `${system} SYSTEM` ? text : `${short ? system.slice(0, 4) : system} · ${text}`;
}

const SYSTEMS = ['PWR', 'WPN', 'THR', 'SHLD', 'COOL', 'QDRV', 'RADR'];
/**
 * What is going wrong for a pilot, worst first, as `[label, color, reading]` (percent or ms, if it has one);
 * nothing while all is well. Left out: what the overlay row always shows (being down, shields, hull, food and water in a ship, vitals on foot).
 */
export function failing(hud, ping = null) {
  const out = [];
  const low = (label, value, limit, color) => value != null && value <= limit && out.push([label, color, Math.round(value)]);
  if (hud.type === 'Ship') {
    low('HP', hud.crewHealth, 50, RED);
    low('O2', hud.oxygen, 20, RED);
    const off = hud.powerOff.includes('PLANT');
    if (off) out.push(['PWR OFF', AMBER]);
    else if (hud.shieldsOff) out.push(['SHLD OFF', AMBER]);
    // Powered down, every system warns: that says nothing more.
    const systems = off ? [] : hud.annunciators.filter(([name, state]) => SYSTEMS.includes(name) && state >= 3);
    out.push(...systems.sort((a, b) => b[1] - a[1]).map(([name, state]) => [name, state >= 5 ? RED : AMBER]));
    low('H2', hud.hydrogen, 20, AMBER);
    low('QT', hud.quantum, 20, AMBER);
  }
  if (ping != null && pingColor(ping) === RED) out.push(['MS', RED, ping]);
  return out;
}

export const WING_COLORS = ['#FF9900', '#FFC400', '#39FF14', '#00E6FF', '#2878FF', '#B45CFF', '#FF3030', '#E8E8E8'];

export const ROLE_COLORS = { admin: RED, ops: GREEN, commander: AMBER, member: GREY };
export const ROLE_LABELS = { admin: 'ADMIN', ops: 'OPS', commander: 'WING COMMANDER', member: 'MEMBER' };
export const ROLE_SHORT = { admin: 'ADM', ops: 'OPS', commander: 'CMD' };
export const seesOrg = (role) => role === 'admin' || role === 'ops';

/** on-foot | eva | ship | offline */
export function mode(hud) {
  if (!hud) return 'offline';
  if (hud.type === 'Ship' || hud.seated) return 'ship';
  return hud.activity === 'EVA' ? 'eva' : 'foot';
}

export const MODE_COLORS = { foot: AMBER, eva: CYAN, ship: GREEN, offline: GREY };

/** State label and accent color for a card or row. */
export function state(hud, status) {
  if (hud?.life) return [hud.life.toUpperCase(), RED];
  const label = !hud ? status : hud.type === 'Ship' ? (hud.role ?? 'Seated') : hud.activity;
  return [label.toUpperCase(), MODE_COLORS[mode(hud)]];
}

/** The person's own health: the strip under their badge. */
export const health = (hud) => (hud?.type === 'Ship' ? hud.crewHealth : hud?.health) ?? null;

/** Why this pilot needs a hand, in a word, or null: what makes one line out of a hundred stand out. */
export function trouble(hud) {
  if (!hud) return null;
  if (hud.life) return 'DOWN'; // which way it says itself, in `state`
  const low = (value, limit) => value != null && value <= limit;
  if (hud.type === 'Ship' && low(hud.hull, 30)) return 'HULL';
  if (low(health(hud), 30)) return 'HURT';
  if (hud.type !== 'Ship') return low(hud.oxygen, 20) ? 'O2' : null;
  return hud.annunciators.find(([name, state]) => SYSTEMS.includes(name) && state >= 5)?.[0] ?? null;
}

/** `pub_use1b_13165946_110` → `USE1B-110`, enough to tell shards apart. */
export function shortShard(shard) {
  const parts = shard.split('_');
  return parts.length === 4 ? `${parts[1].toUpperCase()}-${parts[3]}` : shard.toUpperCase();
}

/** Label and color per Game.log event kind. */
export function eventStyle(kind) {
  return (
    {
      down: ['DOWN', RED],
      ship_lost: ['LOST', RED],
      disconnect: ['DC', RED],
      rescue: ['RESCUE', AMBER],
      crime: ['CRIME', AMBER],
      ship_kill: ['KILL', GREEN],
      qt_arrived: ['QT', CYAN],
    }[kind] ?? ['CONTRACT', ORANGE]
  );
}

/** Who destroyed the wing's ships, most recent first: [{ who, count, last }] from feed entries. */
export function hostiles(feed) {
  const byName = new Map();
  for (const { event } of feed) {
    if (event.kind !== 'ship_lost' || !event.who) continue;
    const entry = byName.get(event.who) ?? { who: event.who, count: 0, last: event.at };
    entry.count += 1;
    if (event.at > entry.last) entry.last = event.at;
    byName.set(event.who, entry);
  }
  return [...byName.values()].sort((a, b) => (a.last < b.last ? 1 : -1));
}

/**
 * Contracts and who's on them, from [{ name, missions }]: a shared one is one entry. The game's id says so,
 * else its title (someone with two of one title has two entries).
 */
export function groupContracts(people) {
  const grouped = [];
  for (const person of people) {
    const missions = person.missions ?? [];
    const byId = (mission) => grouped.find((entry) => entry.mission.id === mission.id);
    for (const mission of [...missions.filter(byId), ...missions.filter((one) => !byId(one))]) {
      const title = normal(mission.title);
      const seen = byId(mission) ?? grouped.find((entry) => entry.title === title && entry.latest !== person);
      if (!seen) {
        grouped.push({ mission, title, names: [person.name], acceptedAt: mission.acceptedAt, latest: person });
        continue;
      }
      seen.names.push(person.name);
      seen.latest = person;
      // Shared contracts: whoever took it first (ISO strings sort by time).
      if (mission.acceptedAt && !(seen.acceptedAt <= mission.acceptedAt)) seen.acceptedAt = mission.acceptedAt;
    }
  }
  return grouped;
}

/** Local "hh:mm" of an ISO string or epoch ms, null when it isn't a time. */
export function hhmm(at) {
  const date = new Date(at ?? NaN);
  return isNaN(date) ? null : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

/** Shard ping: under 100 ms plays smooth, past 200 ms hits register late. */
export const pingColor = (ms) => (ms < 100 ? GREEN : ms < 200 ? AMBER : RED);

/** Time on a server since `since` (ISO): `47M`, `2H 05M`; null when unknown. A clock running behind counts as just joined. */
export function onServer(since, now) {
  const minutes = Math.floor(Math.max(0, now - Date.parse(since ?? '')) / 60_000);
  if (Number.isNaN(minutes)) return null;
  return minutes < 60 ? `${minutes}M` : `${Math.floor(minutes / 60)}H ${String(minutes % 60).padStart(2, '0')}M`;
}

export const fixed = (value, digits = 0) => (value == null ? '--' : value.toFixed(digits));

/** Server time now, in ms, from the wing link's clock exchange. */
export const serverNow = (wing) => Date.now() + (wing?.clockOffset ?? 0);

/** What a chrono shows at server time `now`: elapsed ms, or ms left for a countdown. */
export function chronoMs(chrono, now) {
  if (!chrono) return 0;
  const elapsed = chrono.base + (chrono.running ? now - chrono.anchor : 0);
  return chrono.mode === 'countdown' ? Math.max(0, (chrono.target ?? 0) - elapsed) : elapsed;
}

/** Whether your chrono or the org's is counting right now; a countdown still does for a moment after it hit zero. */
export function chronoRuns(source, now) {
  const at = now + (source?.clockOffset ?? 0);
  return [source?.local ? null : source?.chronos?.org, source?.chronos?.[source?.chronoKey]].some(
    (one) => Boolean(one?.running) && (one.mode !== 'countdown' || one.base + at - one.anchor < (one.target ?? 0) + 15_000),
  );
}

/** 04:05.37, or 1:04:05.37 past an hour. Hundredths, like a NERV activity clock. */
export function clockText(ms) {
  const hundredths = Math.floor(ms / 10) % 100;
  const seconds = Math.floor(ms / 1000);
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  const pad = (value) => String(value).padStart(2, '0');
  return `${h ? `${h}:` : ''}${pad(m)}:${pad(s)}.${pad(hundredths)}`;
}

/**
 * Where chat and the chrono come from: the wing link when it relays them, else a local
 * stand-in (`local: true`) built from `view.solo`, where they still work but only you see
 * them. `chronoKey` is the chrono of yours: your wing's id, or "local".
 */
export function commsSource(view) {
  const wing = view?.wing;
  if (wing?.comms && wing.connection === 'connected') return { ...wing, local: false, chronos: { ...wing.chronos, local: view.solo?.chrono ?? null }, chronoKey: view.activeOrg?.wingId ?? 'local' };
  return {
    comms: true, local: true, clockOffset: 0, members: [], orgView: false, ready: {},
    chronos: { local: view?.solo?.chrono ?? null }, chat: view?.solo?.chat ?? [], chronoKey: 'local',
  };
}

/** A chrono worth showing: running, paused partway, or an armed countdown. */
export const chronoSet = (chrono) => Boolean(chrono && (chrono.running || chrono.base > 0 || chrono.mode === 'countdown'));

/**
 * A countdown length in ms: "90" = 90 s, "1:30" = m:ss, "1:20:35" = h:mm:ss. NaN unless it is
 * 1 s to 24 h (the server's MAX_COUNTDOWN_MS).
 */
export function durationMs(text) {
  if (!/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(text.trim())) return NaN;
  const ms = Math.round(text.trim().split(':').reduce((total, part) => total * 60 + Number(part), 0) * 1000);
  return ms >= 1000 && ms <= 86_400_000 ? ms : NaN;
}

/**
 * Chat's chrono commands: "/c 90 [org]" arms a countdown (seconds, m:ss or h:mm:ss), "/c go|stop|reset|clear [org]".
 * Returns { action, ms, scope } or { error }, or null when the text isn't a /c command.
 */
/** Who may call a wing ready check: commanders and up. */
export const callsReady = (role) => seesOrg(role) || role === 'commander';

/**
 * A chat line that answers the ready check: "/ready" ("/r") or "/hold" ("/h"), or a whole line
 * of just "r", "rdy", "ready" or "hold" (`said`: sent as chat too). `null` for anything else.
 */
export function readyCommand(text) {
  const line = text.trim().toLowerCase();
  const slash = { '/ready': true, '/r': true, '/hold': false, '/h': false }[line];
  if (slash !== undefined) return { ready: slash, said: false };
  const word = { r: true, rdy: true, ready: true, hold: false }[line];
  return word === undefined ? null : { ready: word, said: true };
}

export function chronoCommand(text) {
  const match = /^\/c(?:\s+(.*))?$/i.exec(text.trim());
  if (!match) return null;
  const words = (match[1] ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const scope = words.at(-1) === 'org' ? (words.pop(), 'org') : null;
  const [word, ...rest] = words;
  const actions = { go: 'start', start: 'start', stop: 'stop', pause: 'stop', reset: 'reset', clear: 'clear' };
  if (word in actions && !rest.length) return { action: actions[word], ms: null, scope };
  const ms = durationMs(word ?? '');
  if (!rest.length && ms) return { action: 'set', ms, scope };
  return { error: '/c 90 · /c 1:30 org · /c 1:20:35 · /c go · /c stop · /c reset · /c clear' };
}
