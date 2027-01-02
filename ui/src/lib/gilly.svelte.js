// The run GILLY HELPER keeps book of (lib/gilly.js), on this device. The pilot's balance is only looked at on their own
// PC and only while a run is on; what leaves it is what the pilot sends to the wing's chat (`share`).
import { untrack } from 'svelte';
import { begun, counted, earned, resumed, seen, told, without } from './gilly.js';
import { app, call, gameFrame, remember, remembered } from './store.svelte.js';

const KEY = 'gilly';
let run = $state.raw(remembered(KEY, null));
// The main window keeps the book, one with OPS in it reads along and may change it too.
addEventListener('storage', ({ key }) => key === KEY && (run = remembered(KEY, null)));
const keep = (next) => next !== run && ((run = next), remember(KEY, next));
const change = (part) => keep({ ...run, ...part });
const member = (id, part) => change({ crew: { ...run.crew, [id]: { ...run.crew[id], ...part } } });

export const gilly = {
  get run() {
    return run;
  },
  /** `crew`: id -> `{ name, on }`. */
  start(pilot, crew) {
    const next = begun(pilot, Object.fromEntries(Object.entries(crew).map(([id, { name }]) => [id, name])), Date.now());
    for (const id in crew) next.crew[id].on = crew[id].on;
    keep(next);
  },
  stop: () => change({ stopped: Date.now() }),
  resume: () => keep(resumed(run, Date.now())),
  forget: () => keep(null),
  /** In or out of the run from now on; what was completed before stays as it was. */
  toggle: (id) => member(id, { on: !run.crew[id].on }),
  add: (id, name) => member(id, { paid: 0, part: 1, ...run.crew[id], name, on: true }),
  /** Added by mistake: out of everything, also what was completed before. */
  remove: (id) => keep(without(run, id)),
  /** In or out of completed missions, all of them without `ids`. */
  count: (id, on, ids) => keep(counted(run, id, on, ids)),
  /** Another pilot: their balance is another one. */
  fly: (pilot) => change({ pilot, last: null, spare: null, crew: { ...run.crew, [pilot]: { ...run.crew[pilot], on: true } } }),
  /** What they were handed so far. */
  paid: (id, sum) => member(id, { paid: sum }),
  part: (id, part) => member(id, { part }),
  equal: () => change({ crew: Object.fromEntries(Object.entries(run.crew).map(([id, one]) => [id, { ...one, part: 1 }])) }),
  pay: (id, sum) => change({ missions: { ...run.missions, [id]: { ...run.missions[id], pay: sum } } }),
  async share() {
    for (const text of told(run)) await call('comms', { command: { type: 'chat', channel: 'wing', text } });
  },
};

/** In App.svelte's `$effect`, in the main window only. */
export function followGilly() {
  const { wing, local } = app.view ?? {};
  if (!wing || !run || run.stopped) return;
  const look = { members: wing.members, feed: wing.feed, endings: local.tally?.endings };
  untrack(() => keep(seen(run, look, Date.now())));
}

// Apart from the effect, or every snapshot would start its timer over.
let mine = $derived(Boolean(run && !run.stopped && run.pilot === app.view?.ownId && !app.view.local.elsewhere));
/** In App.svelte's `$effect`, in the main window only: the balance, while you are the pilot and play on this PC. */
export function followGillyPay() {
  if (!mine) return;
  const timer = setInterval(async () => {
    const frame = await gameFrame().catch(() => null);
    if (run && !run.stopped && run.pilot === app.view?.ownId) keep(earned(run, Number(frame?.actor?.state?.uec_balance ?? 0), Date.now()));
  }, 2000);
  return () => clearInterval(timer);
}
