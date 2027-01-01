// The Rust side owns all state and pushes a snapshot (`View` in app/src/state.rs)
// whenever it changes. Opened in a plain browser (`npm run vite`), it shows mock data.
import { rebound } from './radio.js';
import { orgAfter, updater } from './view.js';
import { applied as boardAfter } from './board.js';
import { applied as opsAfter } from './ops.js';
import { lately } from './marks.js';
import { follow, inTauri, invoke, remote } from './remote.svelte.js';

export { inTauri, remote };
/** There is a Rust side: this is one of the app's windows, or another device's browser. */
const backed = inTauri || remote;

export const app = $state({ view: null });

const update = updater();
let orgSent = false;
if (backed) {
  const receive = (view) => {
    app.view ??= {};
    // An org change of ours came through or was refused: from here on the org is what the Rust side says.
    const settled = orgSent && !view.orgLoading;
    if (settled) orgSent = false;
    update(app.view, view, settled ? ['org'] : []);
  };
  follow(receive);
  // The windows can be up before the Rust side has its state: ask until it does.
  const first = () =>
    invoke('get_state')
      .then((view) => app.view ?? receive(view))
      .catch(() => setTimeout(first, 50));
  if (inTauri) first(); // other devices get it first thing
} else if (import.meta.env.DEV) {
  import('./mock.js').then(({ mock }) => {
    app.view = mock();
  });
  // Poke the mock from the console, e.g. app.view.wing.members[1].connected = false.
  window.app = app;
}

/** Runs a Rust command; in the browser preview it only logs. */
export function call(command, args = {}) {
  if (!backed) {
    console.info('[preview]', command, args);
    return Promise.resolve();
  }
  return invoke(command, args).catch((error) => console.error(command, error));
}

/** Takes `/showlocation` lines into account from now on, or no longer. */
export const setExactSpot = (on) => setSettings({ exactSpot: on });

/** This build's version, e.g. `0.1.3` (`0.1.3 dev` for local builds); `preview` in the browser. */
export const appVersion = () => (backed ? invoke('app_version') : Promise.resolve('preview'));

/** Shows at once; the Rust side has the last word a moment later. */
export function setSettings(patch) {
  const settings = { ...app.view.settings, ...patch };
  app.view.settings = settings;
  return call('set_settings', { settings }).then(settle);
}
const settle = lately(() => backed && invoke('get_state').then((view) => update(app.view, view, ['settings'])), 400);

/** A change to the org's wings and who flies in them (`OrgAction` in core/src/auth.rs), shown at once. */
export function orgAct(action) {
  app.view.org = orgAfter(app.view.org, action);
  return call('org_action', { action }).then(() => (orgSent = true));
}

/** Binds a hotkey (`Hotkeys` in app/src/state.rs), or with `id` one radio frequency's talk key. */
export const setHotkey = (key, value, id = null) => setSettings({ hotkeys: rebound(app.view.settings.hotkeys, key, value, id) });

/** Browser preview: a file of the data pack built next door (vite.config.js). Release builds carry no data. */
async function sample(file) {
  if (!import.meta.env.DEV) return null;
  const response = await fetch(`/samples/${file}.json`);
  return response.ok ? response.json() : null;
}

/** A TOOLS data file (`mining`) or null before the first sync; the preview uses a small sample. */
export async function gameData(file) {
  if (backed) return (await call('game_data', { file })) ?? null;
  if (!import.meta.env.DEV) return null;
  // The local pack when one is built (enemy ships, ranks, lasers and their recipes need real data), else the mock.
  if (file === 'missions' || file === 'mining' || file === 'crafting') {
    const built = await sample(file);
    if (built) return built;
  }
  const samples = {
    mining: () => import('./mock-mining.json'),
    crafting: () => import('./mock-crafting.json'),
    missions: () => import('./mock-missions.json'),
  };
  return (await samples[file]?.())?.default ?? null;
}

/** A map file (`map`, `system-stanton`, …), fetched on first use and kept; `hash` is what the file naming it says. */
export async function mapFile(file, hash = null) {
  if (backed) return (await call('map_file', { file, hash })) ?? null;
  return sample(file);
}

/**
 * The active org's shared fleet, `{ you, members: [{ discordId, name, vehicles }] }`, after sharing yours
 * when `share` is given (vehicle id -> how; `{}` withdraws). Null without an org. The preview fakes two members.
 */
export async function orgFleet(share = null) {
  if (backed) return (await call('org_fleet', { share })) ?? null;
  if (!import.meta.env.DEV) return null;
  const others = [
    { discordId: '2', name: 'Rook', vehicles: { 'aegs-gladius': 'pledge', 'drak-cutlass-black': 'auec', 'aegs-reclaimer': 'pledge', 'aegs-gladius--2': 'pledge' } },
    { discordId: '3', name: 'Vex', vehicles: { 'drak-cutlass-black': 'pledge', 'anvl-carrack': 'pledge' } },
  ];
  // `?crowd` (or `?crowd=50`, over a thousand ships): a dozen more, some 18 ships each, and two in three of them whales, with half a dozen of the biggest on top.
  const crowd = new URLSearchParams(location.search).get('crowd');
  if (crowd !== null) {
    const every = (await sample('vehicles')).vehicles;
    const capitals = every.filter(({ size }) => size && Math.max(...size) >= 150);
    for (let at = 0; at < (Number(crowd) || 12); at++) {
      const own = [...every.filter((_, i) => i % 17 === (at * 2) % 17), ...(at % 3 ? capitals.filter((_, i) => (i * 7 + at * 5) % 18 < 6) : [])];
      others.push({ discordId: `c${at}`, name: `Pilot ${at + 1}`, vehicles: Object.fromEntries(own.map(({ id }, i) => [id, i % 3 ? 'pledge' : 'auec'])) });
    }
  }
  const mine = share ?? fakeShare;
  fakeShare = mine;
  return { you: '1', members: [...(Object.keys(mine).length ? [{ discordId: '1', name: 'You', vehicles: mine }] : []), ...others] };
}
let fakeShare = {};

/** Saves your fleet as a file (`fleetYards` in lib/garage.js) and answers with where it went. */
export async function saveFleet(text) {
  if (inTauri) return invoke('save_fleet', { text });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = 'starwing-fleet.json';
  link.click();
  return link.download;
}

/** The same for blueprints: `{ you, members: [{ discordId, name, blueprints }] }`, id -> "owned" | "want". */
export async function orgBlueprints(share = null) {
  if (backed) return (await invoke('org_blueprints', { share })) ?? null;
  if (!import.meta.env.DEV) return null;
  if (share) fakeMarks = share;
  const others = [
    { discordId: '2', name: 'Rook', blueprints: { bp_craft_kbar_ballisticcannon_s2: 'owned', bp_craft_gmni_rifle_ballistic_01: 'want' } },
    { discordId: '3', name: 'Vex', blueprints: { bp_craft_gmni_rifle_ballistic_01: 'owned' } },
  ];
  return { you: '1', members: [...(Object.keys(fakeMarks).length ? [{ discordId: '1', name: 'You', blueprints: fakeMarks }] : []), ...others] };
}
let fakeMarks = {};

/**
 * The active org's build library, `{ publish, builds: [{ id, vehicle, name, code, author, authorId, at }] }`,
 * after publishing `publish` (`{ vehicle, name, code }`) or taking down `remove` (a build id), ops and up.
 * Null without an org. The preview keeps them in memory.
 */
export async function orgBuilds({ publish = null, remove = null } = {}) {
  // invoke, not call: a refused publish (role, full library) must reach the page.
  if (backed) return (await invoke('org_builds', { publish, remove })) ?? null;
  if (!import.meta.env.DEV) return null;
  if (publish) fakeBuilds.push({ ...publish, id: crypto.randomUUID(), author: 'You', authorId: '1', at: new Date().toISOString() });
  if (remove) fakeBuilds = fakeBuilds.filter((build) => build.id !== remove);
  return { publish: app.view?.activeOrg?.role === 'admin' || app.view?.activeOrg?.role === 'ops', builds: [...fakeBuilds] };
}
let fakeBuilds = [];

/**
 * The active org's board, `{ you, manage, entries }` (server/src/board.ts), after one `change`:
 * `{ type: 'post', entries }`, `{ type: 'edit', id, entry }`, `{ type: 'move', id, action }` or `{ type: 'remove', id }`. Null without an org.
 */
export async function orgBoard(change = null) {
  if (backed) return (await invoke('org_board', { change })) ?? null;
  if (!import.meta.env.DEV) return null;
  const blank = { qty: 1, quality: null, place: null, note: null, ends: null, parts: null, targetId: null, target: null, takerId: null, taker: null, state: 'open' };
  if (!fakeBoard) {
    const from = (author, entry, at = 0) => ({ ...blank, id: crypto.randomUUID(), authorId: author === 'Kestrel' ? '2' : '3', author, at: Date.now() - at * 60_000, ...entry });
    fakeBoard = [
      from('Kestrel', { kind: 'request', item: 'bp_craft_gmni_rifle_ballistic_01', targetId: '1', target: 'Vesper', quality: 600, note: 'need it for Friday' }, 40),
      from('Lynx', { kind: 'request', item: 'bp_craft_kbar_ballisticcannon_s2', qty: 2, state: 'taken', takerId: '2', taker: 'Kestrel' }, 200),
      from('Kestrel', { kind: 'need', item: 'Aslarite', qty: 24, quality: 600 }),
      from('Lynx', { kind: 'stock', item: 'Aslarite', qty: 9, quality: 720, place: 'Area18' }),
      { ...from('Kestrel', { kind: 'stock', item: 'Aslarite', qty: 6, quality: 852, place: 'Everus Harbor' }), authorId: '1', author: 'Vesper' },
      { ...from('Kestrel', { kind: 'stock', item: 'Iron', qty: 30, quality: 346 }), authorId: '1', author: 'Vesper' },
      from('Kestrel', { kind: 'stock', item: 'Iron', qty: 12, quality: 971, place: 'CRU-L1' }),
      from('Kestrel', { kind: 'stock', item: 'Aslarite', qty: 40, quality: 310 }),
      from('Lynx', { kind: 'stock', item: 'Tungsten', qty: 12 }),
      from('Lynx', { kind: 'job', item: 'Quantanium', qty: 32, place: 'ARC-L1', ends: Date.now() + 5_000_000 }),
      from('Kestrel', { kind: 'job', item: 'Beryl', qty: 64, place: 'CRU-L1', ends: Date.now() - 100_000 }),
      from('Kestrel', { kind: 'route', item: 'Gold', qty: 96, place: '[["Gold","HDMS-Norgaard","TDD - Trade and Development Division - Area 18"]]' }, 90),
      from('Kestrel', { kind: 'marker', item: 'stanton1_lorville', note: 'HOSTILE 2 Cutlasses at the gate' }, 6),
      from('Lynx', { kind: 'marker', item: 'stanton1@12.5,-30', note: 'RALLY' }, 2),
      from('Kestrel', { kind: 'note', item: 'stanton1_lorville', place: 'pub_use1b_13165946_110', note: 'Gate 3 is stuck shut, land at Teasa' }, 3000),
      from('Lynx', { kind: 'note', item: 'stanton1@14,-34', place: 'pub_euw1b_13165946_052', note: 'Wrecked Caterpillar, still full of Titanium' }, 900),
      { ...from('Kestrel', { kind: 'note', item: 'stanton1@4,-22', note: 'Good spot for Hadanite by foot' }, 20_000), authorId: '1', author: 'Vesper' },
    ];
  }
  if (change) fakeBoard = boardAfter({ you: '1', manage: true, entries: fakeBoard }, change, 'Vesper').entries;
  return { you: '1', manage: true, entries: fakeBoard };
}
let fakeBoard = null;

/**
 * The active org's operations, `{ you, plans, manage, wings, ops }` (server/src/operations.ts), after one `change`:
 * `{ type: 'save', id, op }`, `{ type: 'answer', id, answer }` or `{ type: 'remove', id }`. Null without an org.
 */
export async function orgOps(change = null) {
  if (backed) return (await invoke('org_ops', { change })) ?? null;
  if (!import.meta.env.DEV) return null;
  const hour = 3_600_000;
  const said = (id, name, answer, role = null, note = null) => ({ id, name, answer, role, note });
  fakeOps ??= {
    you: '1', plans: true, manage: true, wings: [{ id: 'w1', name: 'Lancers', color: '#B45CFF' }, { id: 'w2', name: 'Night Owls', color: null }],
    ops: [
      { id: 'op1', authorId: '1', author: 'Vesper', title: 'Onyx facility run', kind: 'COMBAT', starts: Date.now() + 2.2 * hour, minutes: 120, place: 'Everus Harbor', state: 'planned',
        brief: 'Meet at the hangars, load two Cutlasses.\nBring medpens and a P4. Nobody goes in alone.',
        roles: [{ name: 'Assault', slots: 4 }, { name: 'Medic', slots: 1 }, { name: 'Pilot', slots: 2 }],
        steps: [{ text: 'Form up at Everus Harbor', wingId: null, done: true }, { text: 'Clear the landing pads', wingId: 'w2', done: false }, { text: 'Hold the lab until the data is out', wingId: 'w1', done: false }],
        answers: [said('2', 'Kestrel', 'going', 'Pilot'), said('3', 'Lynx', 'going', 'Medic', '10 minutes late'), said('4', 'Halcyon', 'maybe')] },
      { id: 'op2', authorId: '2', author: 'Kestrel', title: 'Aslarite for the rifles', kind: 'MINING', starts: Date.now() + 26 * hour, minutes: 180, place: 'ARC-L1', state: 'planned', brief: 'We are 15 SCU short.', roles: [{ name: 'Prospector', slots: 4 }], steps: [], answers: [said('1', 'Vesper', 'going', 'Prospector')] },
      { id: 'op3', authorId: '2', author: 'Kestrel', title: 'Bunker training', kind: 'TRAINING', starts: Date.now() - 30 * hour, minutes: 60, place: null, state: 'done', brief: null, roles: [], steps: [], answers: [said('3', 'Lynx', 'going')] },
    ],
  };
  if (change) fakeOps = opsAfter(fakeOps, change, 'Vesper');
  return fakeOps;
}
let fakeOps = null;

/** A file the server updates on its own schedule (`finder`): the current one, or the saved copy when offline. */
export async function liveFile(file) {
  if (backed) return (await call('live_file', { file })) ?? null;
  return sample(file);
}

/** The game's own file of the player's rebinds (`actionmaps.xml`), or null when there's none on this PC. */
export async function ownKeybinds() {
  if (backed) return (await call('own_keybinds')) ?? null;
  return import.meta.env.DEV ? fakeBinds : null;
}
let fakeBinds = import.meta.env.DEV
  ? '<ActionMaps>\n <ActionProfiles version="1" profileName="default">\n  <actionmap name="seat_general">\n   <action name="v_toggle_all_doors">\n    <rebind input="kb1_lalt+pgdn"/>\n   </action>\n  </actionmap>\n </ActionProfiles>\n</ActionMaps>\n'
  : null;

/** Saves `edited` over `seen`: true = in the game's file, false = the game runs, so as `profile` to load there. Throws. */
export async function saveKeybinds(seen, edited, profile) {
  if (backed) return invoke('save_keybinds', { seen, edited, profile });
  fakeBinds = edited;
  return true;
}

/** Past game sessions from the old logs the game keeps: tallies (`gamelog::Tally`), newest first. */
export async function logHistory() {
  if (backed) return (await call('log_history')) ?? [];
  const day = (days, extra) => ({ ...app.view.local.tally, started: new Date(Date.now() - days * 86_400_000).toISOString(), ended: new Date(Date.now() - days * 86_400_000 + 5_400_000).toISOString(), ...extra });
  return [day(1, { blueprints: ['Agni', 'Nothing We Know'] }), day(3, { kills: ['Aegis Gladius'] })];
}

/** Servers you were on, newest first: `[{ shard, joined, left }]`, `left` null while you're on it (`shards` in core/src/gamelog.rs). */
export async function logShards() {
  if (backed) return (await call('log_shards')) ?? [];
  const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const { shard, shardSince } = app.view.local.presence;
  const past = Array.from({ length: 20 }, (_, index) => ({ shard: index % 3 ? shard : 'pub_euw1b_13165946_052', joined: at(300 + index * 400), left: at(300 + index * 400 - 25 - index * 13) }));
  return [{ shard, joined: shardSince, left: null }, ...past];
}

/** Where items were left, last moved first: `[{ item, name, place, count, at }]` (`stash` in core/src/gamelog.rs). */
export async function logStash() {
  if (backed) return (await call('log_stash')) ?? [];
  const row = (name, place, count, days) => ({ item: name, name, place, count, at: new Date(Date.now() - days * 86_400_000).toISOString() });
  return [row('P4-AR Rifle', 'Orison', 2, 0.1), row('Morozov-SH Helmet', 'Orison', 1, 0.1), row('MedPen (Hemozal)', 'Seraphim Station', 6, 3), row('Arrowhead Sniper Rifle', 'Levski', 1, 12)];
}

/** Puts `text` on the clipboard. */
export async function copyText(text) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  // Browsers keep the clipboard from pages without https, as other devices get them.
  const box = Object.assign(document.createElement('textarea'), { value: text });
  document.body.append(box);
  box.select();
  document.execCommand('copy');
  box.remove();
}

/** All the game says right now (core/proto/panel.proto), or null without it. */
export const gameFrame = () => (backed ? invoke('game_frame') : import.meta.env.DEV ? import('./mock.js').then(({ fakeFrame }) => fakeFrame()) : Promise.resolve(null));
/** What the game lets us press, `[{ name, category, holdable }]`. Throws why it can't be had. */
export const gameActions = () => (backed ? invoke('game_actions') : import.meta.env.DEV ? import('./mock.js').then(({ fakeActions }) => fakeActions) : Promise.resolve([]));
/** Presses one, `hold` ms long (null = a tap), and answers with how it went (core/src/actions.rs). Throws without the game. */
export const pressAction = (name, hold) => (backed ? invoke('press_action', { name, hold }) : import.meta.env.DEV ? import('./mock.js').then(({ fakePress }) => fakePress(name)) : Promise.resolve('failed'));

/** The tab this window is for, when it is one's own (`popOut`), or one page of DISPLAYS (`displays_<id>`); null in the main window. */
export const popped = /^#tab=(\w+)$/.exec(location.hash)?.[1] ?? null;
/** Opens a tab in a window of its own, for another screen. The app remembers which and where. */
export function popOut(tab) {
  if (inTauri) call('pop_out', { tab });
  else window.open(`${location.pathname}${location.search}#tab=${tab}`, `tab-${tab}`, 'popup,width=900,height=640');
}

export function openUrl(url) {
  if (inTauri) call('open_url', { url });
  else window.open(url, '_blank');
}

/**
 * UI-only state (current tab, column widths) that should survive a page reload, such as
 * Vite's full reload in `npm run dev`. Gone when the app quits.
 */
export function recall(key, fallback) {
  const saved = sessionStorage.getItem(key);
  return saved == null ? fallback : JSON.parse(saved);
}

export function keep(key, value) {
  sessionStorage.setItem(key, JSON.stringify(value));
}

/** Like `recall`/`keep`, but kept across app restarts (localStorage): what's folded, column widths. */
export function remembered(key, fallback) {
  const saved = localStorage.getItem(key);
  return saved == null ? fallback : JSON.parse(saved);
}

export function remember(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
  mirror();
}

let mirroring;
/** Copies all of localStorage to `local.json` next to the settings, so a native app can read players' data. */
export function mirror() {
  if (!inTauri || location.hash === '#overlay') return;
  clearTimeout(mirroring);
  mirroring = setTimeout(() => {
    const local = {};
    for (const [key, value] of Object.entries(localStorage)) {
      try {
        local[key] = JSON.parse(value);
      } catch {
        // Not JSON: leave this one out.
      }
    }
    call('save_local', { local });
  }, 250);
}
mirror();
addEventListener('storage', mirror); // written by the overlay window

/** A feed entry as `hud/Feed.svelte` shows it: everyone who reported it, first one first. */
export const feedLine = (wing, { memberId, also = [], event }) => ({ names: [memberId, ...also].map((id) => nameOf(wing, id)), event });

/** Display name for a feed entry: a member, or you when the roster doesn't list them. */
export function nameOf(wing, memberId) {
  return wing?.members.find((member) => member.memberId === memberId)?.displayName ?? 'YOU';
}

/** The active org's wing frequencies, `{ manage, wing, wings: [{ id, name, code }] }`, after `change` (`{ wingId, code }`). */
export async function orgRadio(change = null) {
  if (backed) return (await invoke('org_radio', { change })) ?? null;
  if (!import.meta.env.DEV || !new URLSearchParams(location.search).has('wings')) return null;
  fakeRadio ??= [{ id: 'w1', name: 'Lancers', code: 'LNCR4417' }, { id: 'w2', name: 'Night Owls', code: null }];
  if (change) fakeRadio = fakeRadio.map((wing) => (wing.id === change.wingId ? { ...wing, code: change.code } : wing));
  return { manage: true, wing: 'w1', wings: fakeRadio };
}
let fakeRadio = null;

/** Everyone's measured planet turns, after handing over our own; null when the server can't say (or is an older one). */
export const shareDays = (own) => (backed ? invoke('share_days', { own }).catch(() => null) : Promise.resolve(null));

/** A refusal to show: an older server only knows the address isn't there. */
export const told = (error) => (/page not found/i.test(String(error)) ? "This StarWing server can't share this yet." : String(error));
