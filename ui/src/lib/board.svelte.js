// The org board (requests, needs, stock, refinery jobs, map marks), one copy for OPS and the MAP. The live link says
// when it changed (`View.wing.board`), so it is only read then, when the org changes, and when a page asks.
import { app, orgBoard } from './store.svelte.js';
import { lately } from './marks.js';

const EMPTY = { you: null, manage: false, entries: [] };
const activeOrg = () => (app.view?.session && app.view.activeOrg?.orgId) || null;
let held = $state.raw({ org: null, data: null, error: '' });

/** Read the board, after `change` when given; false when the server refused it (`board.error` says why). */
async function read(change = null) {
  const org = activeOrg();
  if (!org) return false;
  try {
    const data = await orgBoard(change);
    if (activeOrg() === org) held = { org, data, error: '' };
    return Boolean(data);
  } catch (error) {
    if (activeOrg() === org) held = { org, data: held.org === org ? held.data : null, error: String(error) };
    return false;
  }
}
const mine = () => (held.org === activeOrg() ? held : { data: null, error: '' });

export const board = {
  get data() {
    return mine().data ?? EMPTY;
  },
  get error() {
    // Servers from before the board answer 404.
    return /page not found/i.test(mine().error) ? "This StarWing server doesn't have the org board yet." : mine().error;
  },
  of: (kind) => board.data.entries.filter((entry) => entry.kind === kind),
  refresh: () => read(),
  post: (...entries) => read({ type: 'post', entries }),
  move: (id, action) => read({ type: 'move', id, action }),
  remove: (id) => read({ type: 'remove', id }),
  /** Requests waiting for your answer, and yours that were answered: the count on the OPS tab. */
  get waiting() {
    const { you, entries } = board.data;
    return entries.filter((one) => one.kind === 'request' && one.state === 'open' && one.targetId === you).length;
  },
};

const again = lately(() => read(), 500); // several changes in a row are one read
let seen = null;
/** Keeps the board current in this window (called in an effect; those run on every new view, so only a change counts). */
export function followBoard() {
  const now = activeOrg() && `${activeOrg()} ${app.view.wing?.board}`;
  if (now === seen) return;
  seen = now;
  if (now) again();
}
