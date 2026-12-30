// The org board (requests, needs, stock, refinery jobs, map marks), one copy for LOGISTICS and the MAP. The live link says
// when it changed (`View.wing.board`), so it is only read then, when the org changes, and when a page asks.
import { app, orgBoard } from './store.svelte.js';
import { applied } from './board.js';
import { lately } from './marks.js';
import { activeOrg, synced } from './synced.svelte.js';
import { ops } from './ops.svelte.js';

const shared = synced(orgBoard, applied, { you: null, manage: false, entries: [] });

export const board = {
  get data() {
    return shared.data;
  },
  get error() {
    // Servers from before the board answer 404.
    return /page not found/i.test(shared.error) ? "This StarWing server doesn't have the org board yet." : shared.error;
  },
  of: (kind) => board.data.entries.filter((entry) => entry.kind === kind),
  mine: (entry) => entry.authorId === board.data.you,
  refresh: () => shared.send(),
  /** The id is picked here, so what shows at once is the same entry the server keeps. */
  post(...entries) {
    // The server knows its members by id; `target` (a name) is only for showing it until it answers.
    const names = Object.fromEntries(entries.filter((entry) => entry.target).map(({ targetId, target }) => [targetId, target]));
    return shared.send({ type: 'post', names, entries: entries.map(({ target: _, ...entry }) => ({ id: crypto.randomUUID(), ...entry })) });
  },
  /** Your own need or stock, with `change` ({ qty, quality, place, note }) worked in. */
  edit: ({ id, kind, item, qty, quality, place, note }, change) => shared.send({ type: 'edit', id, entry: { kind, item, qty, quality, place, note, ...change } }),
  move: (id, action) => shared.send({ type: 'move', id, action }),
  remove: (id) => shared.send({ type: 'remove', id }),
  /** Requests waiting for your answer: the count on the LOGISTICS tab. */
  get waiting() {
    const { you, entries } = board.data;
    return entries.filter((one) => one.kind === 'request' && one.state === 'open' && one.targetId === you).length;
  },
};

const again = lately(() => (shared.send(), ops.refresh()), 500); // several changes in a row are one read
let seen = null;
/** Keeps the board and the operations current in this window (called in an effect; those run on every new view, so only a change counts). */
export function followBoard() {
  const now = activeOrg() && `${activeOrg()} ${app.view.wing?.board}`;
  if (now === seen) return;
  seen = now;
  if (now) again();
}
