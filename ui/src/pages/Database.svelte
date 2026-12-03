<script>
  import Finder from './Finder.svelte';
  import Missions from './Missions.svelte';
  import Vehicles from './Vehicles.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import { jump } from '../lib/missions.svelte.js';
  import { remembered, remember } from '../lib/store.svelte.js';
  import { show } from '../lib/move.js';

  const PAGES = [
    ['finder', 'FINDER'],
    ['missions', 'MISSIONS'],
    ['vehicles', 'VEHICLES'],
  ];
  // `?tab=missions` and tabs remembered by older versions still open MISSIONS (App.svelte); `?find=` opens FINDER, `?vehicle=` VEHICLES (previews).
  const asked = new URLSearchParams(location.search);
  let page = $state(asked.has('find') ? 'finder' : asked.has('vehicle') ? 'vehicles' : remembered('databaseTab', 'finder'));
  $effect(() => remember('databaseTab', page));
  let strip = $state(0); // the pinned strip's height: search panels pin right under it
  $effect(() => {
    if (!jump.page) return;
    page = jump.page;
    jump.page = null;
  });
</script>

<div style:--pin="{strip}px">
  <div class="subtabs pinned" bind:offsetHeight={strip}><Tabs tabs={PAGES} tab={page} size={13} onselect={(id) => (show(), (page = id))} /></div>
  {#if page === 'missions'}<Missions />{:else if page === 'vehicles'}<Vehicles />{:else}<Finder />{/if}
</div>

<style>
  .subtabs {
    padding: 2px 0 6px;
  }
</style>
