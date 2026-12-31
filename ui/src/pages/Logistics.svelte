<script>
  import Tabs from '../hud/Tabs.svelte';
  import Hauls from './Hauls.svelte';
  import Materials from './Materials.svelte';
  import Refining from './Refining.svelte';
  import Requests from './Requests.svelte';
  import { board } from '../lib/board.svelte.js';
  import { jump } from '../lib/missions.svelte.js';
  import { show } from '../lib/move.js';
  import { nav } from '../lib/nav.svelte.js';
  import { remember, remembered } from '../lib/store.svelte.js';

  // LOGISTICS: what the org has, wants made, refines and hauls. All but the hauls is typed in by members (lib/board.svelte.js).
  board.refresh();
  const PAGES = [['materials', 'MATERIALS'], ['requests', 'REQUESTS'], ['refining', 'REFINERY JOBS'], ['hauls', 'HAULS']];
  const known = (id) => (PAGES.some(([page]) => page === id) ? id : 'materials');
  let page = $state(known(new URLSearchParams(location.search).get('page') ?? remembered('logisticsPage', 'materials')));
  $effect(() => remember('logisticsPage', page));
  const pick = (id) => (show(), (page = known(id)));
  nav('logistics', () => page, pick);
  $effect(() => {
    if (!jump.logistics) return;
    pick(jump.logistics);
    jump.logistics = null;
  });
  let tabs = $derived(PAGES.map(([id, name]) => [id, id === 'requests' && board.waiting ? `${name} (${board.waiting})` : name]));
</script>

<div class="pinned subtabs"><Tabs {tabs} tab={page} size={13} onselect={pick} /></div>
{#if board.error}<p class="error">{board.error}</p>{/if}
{#if page === 'materials'}<Materials />{:else if page === 'requests'}<Requests />{:else if page === 'refining'}<Refining />{:else}<Hauls />{/if}

<style>
  .error {
    margin: 4px;
    color: var(--red);
  }
</style>
