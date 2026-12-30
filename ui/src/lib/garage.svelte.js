import { untrack } from 'svelte';
import { app, liveFile, mapFile, orgFleet, remember, remembered, setSettings, told } from './store.svelte.js';
import { index } from './finder.js';
import { dollarsFor, fleetOf, shopsFor } from './vehicles.js';
import { sharing } from './marks.js';

// Several presses of + make one message to the server, with the fleet as it ends up.
let sending;

/**
 * What VEHICLES and FLEET both work on. Call it while a component starts: every ship and ground vehicle
 * (`list`, vehicles.json), every ship module (`parts`, right after), where each sells in game (`shops`, from
 * FINDER's data), your owned marks (`fleet`, in settings) and what the org's members shared (`shared`).
 */
export function garage() {
  let list = $state.raw(null);
  let parts = $state.raw(null);
  let lows = $state.raw(null);
  let loading = $state(true);
  let version = $derived(app.view.dataVersion);
  $effect(() => {
    const now = version;
    loading = true;
    mapFile('vehicles')
      .then((file) => {
        if (now !== version) return;
        list = file?.vehicles ?? null;
        lows = file?.lows ?? null;
        // Packs from before loadouts name no parts file: nothing to wait for.
        if (file?.parts) mapFile(...file.parts).then((pack) => now === version && (parts = pack?.parts ?? null));
        else if (file) parts = {};
      })
      .catch((error) => console.error('vehicles', error))
      .finally(() => now === version && (loading = false));
  });

  let finder = $state.raw(null);
  $effect(() => {
    liveFile('finder')
      .then((data) => data?.shops && (finder = index(data)))
      .catch((error) => console.error('finder', error));
  });
  let shops = $derived(shopsFor(finder, list));
  let dollars = $derived(dollarsFor(finder, list));

  let fleet = $derived(fleetOf(app.view?.settings));
  // Read when the page opens, after each share, and when the live link says something of the org's changed (the board's
  // nudge); members of this org only.
  let org = $derived(app.view?.session && app.view?.activeOrg ? app.view.activeOrg : null);
  // Its id alone: `org` is a new object with every view, several a second.
  let orgId = $derived(org?.orgId);
  let shared = $state.raw(null);
  let shareError = $state('');
  let asked = 0; // answers may overtake each other: only the last one counts
  const share = (next) => {
    const mine = ++asked;
    return orgFleet(next)
      .then((answer) => {
        if (mine !== asked) return;
        // The same again would lay the hall out anew.
        if (JSON.stringify(answer) !== JSON.stringify(shared)) shared = answer;
        shareError = '';
      })
      .catch((error) => mine === asked && (shareError = told(error)));
  };
  let nudged = $derived(app.view?.wing?.board);
  let read = null;
  $effect(() => {
    void nudged;
    if (orgId !== read) shared = null;
    read = orgId;
    if (orgId) untrack(() => share(null));
  });
  let sharingNow = $derived(sharing(shared));

  return {
    get list() { return list; },
    get parts() { return parts; },
    /** `[name, SHA-256]` of the file with a rough copy of every ship. */
    get lows() { return lows; },
    get loading() { return loading; },
    get finder() { return finder; },
    get shops() { return shops; },
    get dollars() { return dollars; },
    get fleet() { return fleet; },
    get org() { return org; },
    get shared() { return shared; },
    get shareError() { return shareError; },
    get sharing() { return sharingNow; },
    /** Your owned marks, replaced; the org's fleet follows, unless you unticked sharing. */
    set(next) {
      setSettings({ fleet: next });
      clearTimeout(sending);
      if (orgId && (sharingNow || remembered('fleetShare', true))) sending = setTimeout(() => share(next), 800);
    },
    share(on) {
      clearTimeout(sending);
      remember('fleetShare', on);
      return share(on ? fleet : {});
    },
  };
}
