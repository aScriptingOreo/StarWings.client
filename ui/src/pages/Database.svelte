<script>
  import Finder from './Finder.svelte';
  import Missions from './Missions.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import { jump } from '../lib/missions.svelte.js';
  import { remembered, remember } from '../lib/store.svelte.js';
  import { show } from '../lib/move.js';

  const PAGES = [
    ['finder', 'FINDER'],
    ['missions', 'MISSIONS'],
  ];
  // `?tab=missions` and tabs remembered by older versions still open MISSIONS (App.svelte); `?find=` opens FINDER (previews).
  let page = $state(new URLSearchParams(location.search).has('find') ? 'finder' : remembered('databaseTab', 'finder'));
  $effect(() => remember('databaseTab', page));
  $effect(() => {
    if (!jump.page) return;
    page = jump.page;
    jump.page = null;
  });
</script>

<div class="subtabs"><Tabs tabs={PAGES} tab={page} size={13} onselect={(id) => (show(), (page = id))} /></div>
{#if page === 'missions'}<Missions />{:else}<Finder />{/if}

<style>
  .subtabs {
    margin: 2px 0 6px;
  }
</style>
