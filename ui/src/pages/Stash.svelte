<script>
  import Rich from '../hud/Rich.svelte';
  import Section from '../hud/Section.svelte';
  import { plain } from '../lib/markup.js';
  import { app, logStash } from '../lib/store.svelte.js';

  /** Which station your gear went into, from the inventory moves in your own Game.logs. Read when opened; nothing leaves the PC. */
  let open = $state(false);
  let rows = $state.raw(null);
  let query = $state('');
  function toggle() {
    open = !open;
    if (open) logStash().then((list) => (rows = list));
  }
  let words = $derived(query.toLowerCase().split(/\s+/).filter(Boolean));
  const label = (row) => row.name ?? row.item.replaceAll('_', ' ');
  let places = $derived(Map.groupBy((rows ?? []).filter((row) => words.every((word) => `${plain(label(row))} ${plain(row.place)}`.toLowerCase().includes(word))), (row) => row.place));
  const day = (at) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });
</script>

{#if app.view.local.logSource}
  <Section title="WHERE I LEFT IT" {open} ontoggle={toggle}>
    {#if !rows}
      <p class="dim">Reading the logs…</p>
    {:else}
      <input placeholder="Item or place" aria-label="Item or place" bind:value={query} />
      {#each places as [place, items] (place)}
        <h3>{plain(place)}</h3>
        <div class="items">
          {#each items as row (row.item)}
            <span title={row.item}><Rich text={label(row)} />{#if row.count > 1}<b> ×{row.count}</b>{/if} <i>{day(row.at)}</i></span>
          {/each}
        </div>
      {:else}
        <p class="dim">{rows.length ? 'No match.' : 'Your logs show nothing put into a station yet.'}</p>
      {/each}
      <p class="dim">From items you moved in and out of station storage, as far back as the game keeps logs. Counts are moves, not stack sizes, and cargo isn't included.</p>
    {/if}
  </Section>
{/if}

<style>
  input {
    width: 280px;
  }
  h3 {
    margin: 8px 0 2px;
    color: var(--orange);
    font-size: 14px;
    letter-spacing: 0.04em;
  }
  .items {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 0 16px;
    font-size: 14px;
  }
  b {
    color: var(--amber);
  }
  i,
  .dim {
    color: var(--grey);
    font-size: 13px;
    font-style: normal;
  }
</style>
