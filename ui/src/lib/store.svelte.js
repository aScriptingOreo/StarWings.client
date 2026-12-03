// The Rust side owns all state and pushes a snapshot (`View` in app/src/state.rs)
// whenever it changes. Opened in a plain browser (`npm run vite`), it shows mock data.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export const inTauri = '__TAURI_INTERNALS__' in window;

export const app = $state({ view: null });

if (inTauri) {
  listen('state', (event) => {
    app.view = event.payload;
  });
  invoke('get_state').then((view) => {
    app.view ??= view;
  });
} else if (import.meta.env.DEV) {
  import('./mock.js').then(({ mock }) => {
    app.view = mock();
  });
  // Poke the mock from the console, e.g. app.view.wing.members[1].connected = false.
  window.app = app;
}

/** Runs a Rust command; in the browser preview it only logs. */
export function call(command, args = {}) {
  if (!inTauri) {
    console.info('[preview]', command, args);
    return Promise.resolve();
  }
  return invoke(command, args).catch((error) => console.error(command, error));
}

/** This build's version, e.g. `0.1.3` (`0.1.3 dev` for local builds); `preview` in the browser. */
export const appVersion = () => (inTauri ? invoke('app_version') : Promise.resolve('preview'));

export function setSettings(patch) {
  const settings = { ...app.view.settings, ...patch };
  if (!inTauri) app.view.settings = settings;
  return call('set_settings', { settings });
}

/** Browser preview: a file of the data pack built next door (vite.config.js). Release builds carry no data. */
async function sample(file) {
  if (!import.meta.env.DEV) return null;
  const response = await fetch(`/samples/${file}.json`);
  return response.ok ? response.json() : null;
}

/** A TOOLS data file (`mining`) or null before the first sync; the preview uses a small sample. */
export async function gameData(file) {
  if (inTauri) return (await call('game_data', { file })) ?? null;
  if (!import.meta.env.DEV) return null;
  // Missions: the local pack when one is built (enemy ships and ranks need real data), else the mock.
  if (file === 'missions') {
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
  if (inTauri) return (await call('map_file', { file, hash })) ?? null;
  return sample(file);
}

/**
 * The active org's shared fleet, `{ you, members: [{ discordId, name, vehicles }] }`, after sharing yours
 * when `share` is given (vehicle id -> how; `{}` withdraws). Null without an org. The preview fakes two members.
 */
export async function orgFleet(share = null) {
  if (inTauri) return (await call('org_fleet', { share })) ?? null;
  if (!import.meta.env.DEV) return null;
  const others = [
    { discordId: '2', name: 'Rook', vehicles: { 'aegs-gladius': 'pledge', 'drak-cutlass-black': 'auec', 'aegs-reclaimer': 'pledge' } },
    { discordId: '3', name: 'Vex', vehicles: { 'drak-cutlass-black': 'pledge', 'anvl-carrack': 'pledge' } },
  ];
  const mine = share ?? fakeShare;
  fakeShare = mine;
  return { you: '1', members: [...(Object.keys(mine).length ? [{ discordId: '1', name: 'You', vehicles: mine }] : []), ...others] };
}
let fakeShare = {};

/**
 * The active org's build library, `{ publish, builds: [{ id, vehicle, name, code, author, authorId, at }] }`,
 * after publishing `publish` (`{ vehicle, name, code }`) or taking down `remove` (a build id), ops and up.
 * Null without an org. The preview keeps them in memory.
 */
export async function orgBuilds({ publish = null, remove = null } = {}) {
  // invoke, not call: a refused publish (role, full library) must reach the page.
  if (inTauri) return (await invoke('org_builds', { publish, remove })) ?? null;
  if (!import.meta.env.DEV) return null;
  if (publish) fakeBuilds.push({ ...publish, id: crypto.randomUUID(), author: 'You', authorId: '1', at: new Date().toISOString() });
  if (remove) fakeBuilds = fakeBuilds.filter((build) => build.id !== remove);
  return { publish: app.view?.activeOrg?.role === 'admin' || app.view?.activeOrg?.role === 'ops', builds: [...fakeBuilds] };
}
let fakeBuilds = [];

/** A file the server updates on its own schedule (`finder`): the current one, or the saved copy when offline. */
export async function liveFile(file) {
  if (inTauri) return (await call('live_file', { file })) ?? null;
  return sample(file);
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
}

/** Display name for a feed entry: a member, or you when the roster doesn't list them. */
export function nameOf(wing, memberId) {
  return wing?.members.find((member) => member.memberId === memberId)?.displayName ?? 'YOU';
}
