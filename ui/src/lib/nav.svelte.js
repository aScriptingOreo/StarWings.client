// What the ◀ ▶ buttons walk (lib/history.js). A component calls `nav` for each thing you can pick
// in it; going back sets it again, on mounted pages and on the ones the step brings back.
import { history } from './history.js';

const SETTLE = 300; // changes closer than this are one interaction (a click and what follows it, a drag)
const trail = history();
const mounted = new Map(); // key -> set
let timer;
let travelling = 0;

export const steps = $state({ back: false, forward: false });
function refresh() {
  steps.back = trail.back;
  steps.forward = trail.forward;
}
function commit() {
  clearTimeout(timer);
  timer = null;
  trail.commit();
  refresh();
}

/** Track `get()` (JSON; `undefined` while not ready) under `key`; `set` puts an old value back. */
export function nav(key, get, set) {
  // Mounted by a step back or forward: come up as it was then.
  if (travelling && trail.value(key) !== undefined) set(JSON.parse(trail.value(key)));
  let seen = false;
  $effect(() => {
    mounted.set(key, set);
    return () => mounted.delete(key);
  });
  $effect(() => {
    const json = JSON.stringify(get());
    if (json === undefined) return;
    if (!seen) {
      seen = true;
      trail.seed(key, json);
    } else if (trail.change(key, json)) {
      clearTimeout(timer);
      timer = setTimeout(commit, SETTLE);
    }
  });
}

export function go(by) {
  if (timer) commit();
  const before = new Map([...mounted.keys()].map((key) => [key, trail.value(key)]));
  const now = trail.go(by);
  if (!now) return;
  clearTimeout(travelling);
  travelling = setTimeout(() => (travelling = 0), SETTLE);
  for (const [key, set] of mounted) if (now[key] !== before.get(key)) set(JSON.parse(now[key]));
  refresh();
}
