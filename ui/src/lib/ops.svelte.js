// The org's operations, one copy for OPS; the same nudge as the board's says when to read them again (`followBoard`).
import { announce } from './mentions.svelte.js';
import { app, call, orgOps, remember, remembered } from './store.svelte.js';
import { clock } from './clock.svelte.js';
import { applied, countdown, due, plain } from './ops.js';
import { synced } from './synced.svelte.js';

const shared = synced(orgOps, applied, { you: null, plans: false, manage: false, wings: [], ops: [] });

export const ops = {
  get data() {
    return shared.data;
  },
  get error() {
    return /page not found/i.test(shared.error) ? "This StarWing server doesn't plan operations yet." : shared.error;
  },
  refresh: () => shared.send(),
  /** A new one (`op.id` missing) or another version; returns its id at once. */
  save(op) {
    const id = op.id ?? crypto.randomUUID();
    shared.send({ type: 'save', id, op: plain(op) });
    return id;
  },
  answer: (id, answer, role = null, note = null) => shared.send({ type: 'answer', id, answer: { answer, role, note } }),
  remove: (id) => shared.send({ type: 'remove', id }),
  mayEdit: (op) => ops.data.manage || (ops.data.plans && op.authorId === ops.data.you),
};

/** In App.svelte's `$effect`: a notification a quarter of an hour before an operation you said you'd come to. */
export function followOps() {
  if (!app.view?.session) return;
  const { you, ops: list } = ops.data;
  const told = remembered('opsTold', []);
  const soon = due(list, you, clock.now, told);
  if (!soon.length) return;
  remember('opsTold', [...told, ...soon.map((op) => `${op.id}@${op.starts}`)].slice(-50));
  announce('op');
  for (const op of soon) call('notify', { title: `${op.title} ${countdown(op.starts, clock.now)}`, body: `${op.kind} operation. The plan is in StarWing, OPS.` });
}
