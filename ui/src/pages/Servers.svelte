<script>
  import Section from '../hud/Section.svelte';
  import { clock } from '../lib/clock.svelte.js';
  import { hhmm, onServer, shortShard } from '../lib/hud.js';
  import { app, logShards } from '../lib/store.svelte.js';

  /** Every server you were on and for how long, from your own Game.logs. Read when opened. */
  const FIRST = 15;
  let open = $state(false);
  let all = $state(false);
  let rows = $state.raw(null);
  let here = $derived(app.view.local.presence);
  let since = $derived(here.shard ? here.shardSince : null);
  $effect(() => {
    void since; // Joined or left a server: read again.
    if (open) logShards().then((list) => (rows = list));
  });
  let shown = $derived(all ? (rows ?? []) : (rows ?? []).slice(0, FIRST));
  const day = (at) => new Date(at).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  let days = $derived(Map.groupBy(shown, (stay) => day(stay.joined)));
</script>

{#if app.view.local.logSource || here.shard}
  <Section title="SERVERS" {open} ontoggle={() => (open = !open)}>
    {#snippet stats()}
      {#if here.shard}<b title={here.shard}>{shortShard(here.shard)}</b> {onServer(since, clock.now) ?? ''}{:else}NOT ON A SERVER{/if}
    {/snippet}
    {#if !rows}
      <p class="dim">Reading the logs…</p>
    {:else}
      {#each days as [date, stays] (date)}
        <h3>{date}</h3>
        {#each stays as stay (stay.joined)}
          <div class="stay" class:now={!stay.left}>
            <span class="shard" title={stay.shard}>{shortShard(stay.shard)}</span>
            <span title="{new Date(stay.joined).toLocaleString()} – {stay.left ? new Date(stay.left).toLocaleString() : 'now'}">{hhmm(stay.joined)} – {stay.left ? hhmm(stay.left) : 'NOW'}</span>
            <span class="time">{onServer(stay.joined, stay.left ? Date.parse(stay.left) : clock.now)}</span>
          </div>
        {/each}
      {:else}
        <p class="dim">Your logs name no server yet.</p>
      {/each}
      {#if rows.length > shown.length}<button onclick={() => (all = true)}>SHOW ALL {rows.length}</button>{/if}
      <p class="dim">As far back as the game keeps logs. This list stays on your PC; your wing only sees the server you're on and since when.</p>
    {/if}
  </Section>
{/if}

<style>
  h3 {
    margin: 8px 0 2px;
    color: var(--orange);
    font-size: 14px;
    letter-spacing: 0.04em;
  }
  .stay {
    display: grid;
    grid-template-columns: 110px 120px auto;
    gap: 0 12px;
    font-size: 14px;
  }
  .shard,
  b {
    color: var(--white);
    font-weight: 600;
  }
  .time {
    color: var(--amber);
  }
  .now .shard,
  .now .time {
    color: var(--green);
  }
  button {
    margin-top: 6px;
    font-size: 12px;
  }
  .dim {
    margin: 6px 0 0;
    color: var(--grey);
    font-size: 13px;
  }
</style>
