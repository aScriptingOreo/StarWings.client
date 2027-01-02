<script>
  import Finder from './Finder.svelte';
  import Missions from './Missions.svelte';
  import Vehicles from './Vehicles.svelte';
  import Blueprints from './Blueprints.svelte';
  import Crafting from './Crafting.svelte';
  import CargoFit from './CargoFit.svelte';
  import Patch from './Patch.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import { jump } from '../lib/missions.svelte.js';
  import { app, mapFile, remembered, remember } from '../lib/store.svelte.js';
  import { show } from '../lib/move.js';
  import { nav } from '../lib/nav.svelte.js';

  const PAGES = [
    ['finder', 'FINDER'],
    ['missions', 'MISSIONS'],
    ['blueprints', 'BLUEPRINTS'],
    ['crafting', 'CRAFTING'],
    ['vehicles', 'VEHICLES'],
    ['cargofit', 'CARGO FIT'],
  ];
  // What the last patch changed; no tab until the server has two builds to compare.
  let changes = $state.raw(null);
  $effect(() => {
    app.view.dataVersion;
    mapFile('changes')
      .then((file) => (changes = Object.keys(file?.sections ?? {}).length ? file : null))
      .catch(() => (changes = null));
  });
  let pages = $derived(changes ? [...PAGES, ['patch', 'PATCH']] : PAGES);
  // `?tab=missions` and tabs remembered by older versions still open MISSIONS (App.svelte); `?find=` opens FINDER, `?vehicle=` VEHICLES, `?blueprint=` CRAFTING, `?page=` any (previews).
  const asked = new URLSearchParams(location.search);
  let page = $state(asked.has('page') ? asked.get('page') : asked.has('find') ? 'finder' : asked.has('vehicle') ? 'vehicles' : asked.has('blueprint') ? 'crafting' : remembered('databaseTab', 'finder'));
  $effect(() => remember('databaseTab', page));
  let strip = $state(0); // the pinned strip's height: search panels pin right under it
  nav('database', () => page, (next) => (show(), (page = next)));
  $effect(() => {
    if (!jump.page) return;
    page = jump.page;
    jump.page = null;
  });
</script>

<div style:--pin="{strip}px">
  <div class="subtabs pinned" bind:offsetHeight={strip}><Tabs tabs={pages} tab={page} size={13} onselect={(id) => (show(), (page = id))} /></div>
  {#if page === 'missions'}<Missions />{:else if page === 'blueprints'}<Blueprints />{:else if page === 'crafting'}<Crafting />{:else if page === 'vehicles'}<Vehicles />{:else if page === 'cargofit'}<CargoFit />{:else if page === 'patch' && changes}<Patch {changes} />{:else}<Finder />{/if}
</div>

<style>
  .subtabs {
    padding: 2px 0 6px;
  }
</style>
