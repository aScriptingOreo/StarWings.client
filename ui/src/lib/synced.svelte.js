// One copy of something the org shares (its board, its operations). What you press shows at once: the change is worked
// into the list here (`applied`) while it is on its way, and taken back out if the server says no.
import { app, nameOf } from './store.svelte.js';

export const activeOrg = () => (app.view?.session && app.view.activeOrg?.orgId) || null;

/** `ask(change)` sends a change and returns everything anew; `applied(data, change, me)` is its result, foretold. */
export function synced(ask, applied, empty) {
  let held = $state.raw({ org: null, data: null, error: '' });
  let pending = $state.raw([]); // [{ org, change }], in the order they were made
  let line = Promise.resolve();
  const base = $derived((held.org === activeOrg() && held.data) || empty);
  const data = $derived.by(() => {
    const me = app.view?.wing ? nameOf(app.view.wing, app.view.ownId) : (app.view?.session?.name ?? '');
    return pending.filter((one) => one.org === activeOrg()).reduce((all, { change }) => applied(all, change, me), base);
  });

  /** Read it, after `change` when given: true once the server took it. One at a time, so two quick edits land in order. */
  function send(change = null) {
    const org = activeOrg();
    if (!org) return Promise.resolve(false);
    const mine = { org, change };
    if (change) pending = [...pending, mine];
    const done = line.then(async () => {
      try {
        const data = await ask(change);
        if (activeOrg() !== org) return false;
        held = data ? { org, data, error: '' } : { ...held, error: change ? 'No link to the server right now.' : held.error };
        return Boolean(data);
      } catch (error) {
        if (activeOrg() === org) held = { org, data: held.org === org ? held.data : null, error: String(error) };
        return false;
      } finally {
        if (change) pending = pending.filter((one) => one !== mine);
      }
    });
    line = done;
    return done;
  }
  return {
    get data() {
      return data;
    },
    get error() {
      return held.org === activeOrg() ? held.error : '';
    },
    send,
  };
}
