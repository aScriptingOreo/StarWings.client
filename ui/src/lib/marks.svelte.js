// Blueprint marks: what you own and want (settings.blueprints), and what your org shared (server, members only).
import { app, gameData, orgBlueprints, remember, remembered, setSettings, told } from './store.svelte.js';
import { cycled, lately, named, owners, sharing } from './marks.js';

export const marks = () => app.view?.settings?.blueprints ?? {};
const activeOrg = () => (app.view?.session && app.view.activeOrg?.orgId) || null;

let org = $state.raw({ id: null, shared: null, error: '' });
/** What the org shared: `{ held: id -> [{ name, how, you }], sharing, error }`; read once per org, and after each share. */
export function orgMarks() {
  const id = activeOrg();
  const mine = org.id === id ? org : { shared: null, error: '' };
  return { held: owners(mine.shared, 'blueprints'), sharing: sharing(mine.shared), error: mine.error };
}
/** Fetch the org's marks, replacing yours first when `share` is given (`{}` takes them back). */
export async function syncMarks(share = null) {
  const id = activeOrg();
  if (!id) return;
  try {
    const shared = await orgBlueprints(share);
    if (activeOrg() === id) org = { id, shared, error: '' };
  } catch (error) {
    if (activeOrg() === id) org = { id, shared: org.id === id ? org.shared : null, error: told(error) };
  }
}

// Marking down a list sends it once, after the last click: the server allows 60 changes a minute.
const send = lately(async () => {
  if (org.id !== activeOrg()) await syncMarks(); // whether you share isn't known yet
  if (orgMarks().sharing) syncMarks({ ...marks() });
}, 1500);

/** Mark blueprints owned by the names the game gave them in Game.log: `{ marked, unknown }`. */
export async function own(names) {
  const { ids, unknown } = named((await gameData('crafting'))?.blueprints ?? [], names);
  const fresh = ids.filter((id) => marks()[id] !== 'owned');
  if (fresh.length) {
    setSettings({ blueprints: { ...marks(), ...Object.fromEntries(fresh.map((id) => [id, 'owned'])) } });
    send();
  }
  return { marked: fresh.length, unknown };
}

/** The main window marks each blueprint the game hands you, once: clearing the mark sticks. */
export function followLog() {
  const tally = app.view?.local.tally;
  if (!tally?.blueprints.length || !app.view.dataBuild) return;
  const seen = remembered('blueprintsSeen', {});
  const done = seen.started === tally.started ? seen.count : 0;
  if (tally.blueprints.length <= done) return;
  remember('blueprintsSeen', { started: tally.started, count: tally.blueprints.length });
  own(tally.blueprints.slice(done)).catch((error) => console.error('blueprint marks', error));
}

/** Next mark for a blueprint: none → want → owned → none. */
export function cycle(id) {
  setSettings({ blueprints: cycled(marks(), id) });
  send();
}
