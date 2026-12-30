// The way to the Rust side: Tauri's own in the app's windows, HTTP from a browser on another device of the player's
// network (SETTINGS > Remote access, app/src/remote.rs), which first types the code shown there.
import { invoke as tauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export const inTauri = '__TAURI_INTERNALS__' in window;
export const remote = !inTauri && !import.meta.env.DEV;

/** Remote only: `opening`, `code` (this device isn't let in yet), `live`, or `lost` (StarWing or the network is gone; it keeps trying). */
export const link = $state({ at: 'opening' });

const post = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Runs a Rust command; throws what it refuses with. */
export async function invoke(command, args = {}) {
  if (!remote) return tauri(command, args);
  const response = await post(`/call/${command}`, args);
  if (response.status === 401) link.at = 'code';
  if (response.ok) return response.json();
  throw response.status === 422 ? await response.json() : 'No answer from your PC.';
}

let receive;
/** `take(view)`: every new snapshot. */
export function follow(take) {
  receive = take;
  if (remote) stream();
  else listen('state', (event) => take(event.payload));
}
function stream() {
  const events = new EventSource('/events');
  events.onmessage = ({ data }) => {
    link.at = 'live';
    receive(JSON.parse(data));
  };
  // The browser tries again on its own unless it was refused: then the code is wanted, or StarWing is starting up.
  events.onerror = async () => {
    if (link.at === 'live') link.at = 'lost';
    if (events.readyState !== EventSource.CLOSED) return;
    await invoke('app_version').catch(() => {});
    if (link.at !== 'code') setTimeout(stream, 3000);
  };
}

/** Lets this device in; answers with what to say when it didn't. */
export async function enter(code) {
  const { ok, status } = await post('/enter', { code }).catch(() => ({ status: 0 }));
  if (!ok) return { 403: 'Wrong code.', 429: 'Too many tries. Wait a minute.' }[status] ?? 'No answer from your PC.';
  link.at = 'opening';
  stream();
  return '';
}
