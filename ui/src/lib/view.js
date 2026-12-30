// The Rust side sends its whole state several times a second. Checked by `node ui/src/lib/view.check.js`.

/**
 * Puts what changed in `next` into `view`, by top-level key. Replacing all of it would tell every effect
 * reading any part of it to run again: pages would reload their files and ask the server without end.
 *
 * What a press changed here at once (`setSettings`, `orgAct` in lib/store.svelte.js) stays while states from before it
 * keep coming: they say nothing new. `sure` names keys to take over all the same, once the Rust side has made up its mind.
 */
export function updater() {
  const last = {};
  return (view, next, sure = []) => {
    for (const [key, value] of Object.entries(next)) {
      const text = JSON.stringify(value);
      if (last[key] === text && !sure.includes(key)) continue;
      last[key] = text;
      view[key] = value;
    }
    return view;
  };
}

/** The org's management view as it will be once the server took `action` (`OrgAction` in core/src/auth.rs). */
export function orgAfter(org, action) {
  if (!org) return org;
  if (action.type === 'assign') return { ...org, members: org.members.map((one) => (one.discordId === action.discordId ? { ...one, wingId: action.wingId } : one)) };
  if (action.type === 'createWing') return { ...org, wings: [...org.wings, { id: `new ${action.name}`, name: action.name, color: null }] };
  const { type, wingId, ...change } = action;
  if (type === 'editWing') return { ...org, wings: org.wings.map((one) => (one.id === wingId ? { ...one, ...change } : one)) };
  if (type === 'deleteWing') return { ...org, wings: org.wings.filter((one) => one.id !== wingId), members: org.members.map((one) => (one.wingId === wingId ? { ...one, wingId: null } : one)) };
  return org;
}

/** Whether the player shares their telemetry, as `Settings::sharing` in app/src/state.rs has it: a passphrase the game took. */
export const sharing = (settings) => Boolean(settings.passphrase) && settings.telemetryProven !== false;
