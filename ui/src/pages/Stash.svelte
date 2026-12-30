<script>
  import Rich from '../hud/Rich.svelte';
  import Section from '../hud/Section.svelte';
  import { day, matcher } from '../lib/days.js';
  import { hhmm } from '../lib/hud.js';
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
  const label = (row) => row.name ?? row.item.replaceAll('_', ' ');
  let dated = $derived((rows ?? []).map((row) => ({ ...row, date: day(row.at) })));
  let match = $derived(matcher(query));
  // Rows come last moved first, so days and the places in them are newest first.
  let days = $derived(Map.groupBy(dated.filter((row) => match(`${plain(label(row))} ${plain(row.place)} ${row.date}`)), (row) => row.date));
</script>

{#if app.view.local.logSource}
  <Section title="WHERE I LEFT IT" {open} ontoggle={toggle}>
    {#if !rows}
      <p class="dim">Reading the logs…</p>
    {:else}
      <input placeholder="Item or place" aria-label="Item or place" bind:value={query} />
      <div class="list">
        {#each days as [date, moved] (date)}
          <div class="day" style:contain-intrinsic-size="auto {25 + moved.length * 25}px">
            <h3>{date}</h3>
            {#each Map.groupBy(moved, (row) => row.place) as [place, items] (place)}
              <h4>{plain(place)}</h4>
              <div class="items">
                {#each items as row (`${row.item} ${row.place} ${row.at}`)}
                  <span title={row.item}><Rich text={label(row)} />{#if row.count > 1}<b> ×{row.count}</b>{/if} <i>{hhmm(row.at)}</i></span>
                {/each}
              </div>
            {/each}
          </div>
        {:else}
          <p class="dim">{rows.length ? 'No match.' : 'Your logs show nothing put into a station yet.'}</p>
        {/each}
      </div>
      <p class="dim">From items you moved in and out of station storage, kept even after the game deletes its logs. Counts are moves, not stack sizes, and cargo isn't included.</p>
    {/if}
  </Section>
{/if}

<style>
  input {
    width: 280px;
    max-width: 100%;
  }
  .list {
    max-height: 320px;
    margin-top: 6px;
    overflow-y: auto;
  }
  .day {
    content-visibility: auto;
  }
  h3 {
    position: sticky;
    top: 0;
    z-index: 1;
    margin: 0;
    padding: 6px 0 2px;
    background: var(--background);
    color: var(--orange);
    font-size: 14px;
    letter-spacing: 0.04em;
  }
  h4 {
    margin: 2px 0 0;
    color: var(--white);
    font-size: 14px;
    font-weight: 600;
  }
  .items {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
    gap: 0 16px;
    padding-left: 10px;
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
  .dim {
    margin: 6px 0 0;
  }
</style>
