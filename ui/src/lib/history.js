// Back and forward over everything you pick in the main window: a list of snapshots, one per
// interaction, each holding the value (as JSON) of every tracked thing seen so far.

export function history(cap = 100) {
  let entries = [{}];
  let at = 0;
  let current = {};
  return {
    /** A page came up with this value: no step, the step you are on just learns it. */
    seed(key, json) {
      current[key] = entries[at][key] = json;
    },
    /** A tracked value changed; false when it is what we already have. `commit` makes it a step. */
    change(key, json) {
      if (current[key] === json) return false;
      current[key] = json;
      return true;
    },
    commit() {
      if (Object.entries(current).every(([key, json]) => entries[at][key] === json)) return;
      entries = [...entries.slice(Math.max(0, at + 2 - cap), at + 1), { ...current }];
      at = entries.length - 1;
    },
    /** One step back (-1) or forward (1): the snapshot now current, or null at either end. */
    go(by) {
      if (!entries[at + by]) return null;
      at += by;
      current = { ...current, ...entries[at] };
      return current;
    },
    value: (key) => current[key],
    get back() {
      return at > 0;
    },
    get forward() {
      return at < entries.length - 1;
    },
  };
}
