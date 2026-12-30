<script>
  import Menu from '../hud/Menu.svelte';
  import Section from '../hud/Section.svelte';
  import { clock } from '../lib/clock.svelte.js';
  import { day, matcher } from '../lib/days.js';
  import { hhmm, onServer, shortShard } from '../lib/hud.js';
  import { app, logShards, setSettings } from '../lib/store.svelte.js';

  /** Every server you were on and for how long, from your own Game.logs. Read when opened. */
  let open = $state(false);
  let rows = $state.raw(null);
  let query = $state('');
  let menu = $state.raw(null);
  let [width, height] = $state([0, 0]);
  let box = $state();
  let here = $derived(app.view.local.presence);
  let since = $derived(here.shard ? here.shardSince : null);
  $effect(() => {
    void since; // Joined or left a server: read again.
    if (open) logShards().then((list) => (rows = list));
  });
  let flagged = $derived(new Set(app.view.settings.flaggedServers));
  let dated = $derived((rows ?? []).map((stay) => ({ ...stay, date: day(stay.joined) })));
  let match = $derived(matcher(query));
  let days = $derived(Map.groupBy(dated.filter((stay) => match(`${shortShard(stay.shard)} ${stay.shard} ${stay.date} ${flagged.has(stay.shard) ? 'flagged' : ''}`)), (stay) => stay.date));

  let opener;
  function ask(shard, row, x, y) {
    opener = row;
    const at = box.getBoundingClientRect();
    const on = flagged.has(shard);
    const run = () => setSettings({ flaggedServers: on ? [...flagged].filter((id) => id !== shard) : [...flagged, shard] });
    menu = { x: x - at.left, y: y - at.top, title: shortShard(shard), items: [{ text: on ? 'UNFLAG SERVER' : 'FLAG SERVER', color: 'var(--amber)', run }] };
  }
  // Menu cannot hand focus back once it is gone, so the row takes it here.
  function close() {
    if (document.activeElement?.closest('.menu')) opener.focus({ preventScroll: true });
    menu = null;
  }
  function contextmenu(event, shard) {
    event.preventDefault();
    ask(shard, event.currentTarget, event.clientX, event.clientY);
  }
  function keydown(event, shard) {
    if (!(['ContextMenu', 'Enter', ' '].includes(event.key) || (event.shiftKey && event.key === 'F10'))) return;
    event.preventDefault();
    const at = event.currentTarget.getBoundingClientRect();
    ask(shard, event.currentTarget, at.left + 20, at.bottom);
  }
</script>

{#if app.view.local.logSource || here.shard}
  <Section title="SERVERS" {open} ontoggle={() => ((open = !open), (menu = null))}>
    {#snippet stats()}
      {#if here.shard}<b title={here.shard}>{shortShard(here.shard)}</b> {onServer(since, clock.now) ?? ''}{:else}NOT ON A SERVER{/if}
    {/snippet}
    {#if !rows}
      <p class="dim">Reading the logs…</p>
    {:else}
      <input placeholder="Server or date" aria-label="Server or date" bind:value={query} />
      <!-- The menu sits beside the scroller, not in it, so the list never clips it. -->
      <div class="box" bind:this={box} bind:clientWidth={width} bind:clientHeight={height}>
        <div class="list" onscroll={() => menu && close()}>
          {#each days as [date, stays] (date)}
            <div class="day" style:contain-intrinsic-size="auto {25 + stays.length * 17}px">
              <h3>{date}</h3>
              {#each stays as stay (stay.joined)}
                <div class="stay" class:now={!stay.left || stay.shard === here.shard} role="button" tabindex="0" aria-haspopup="menu"
                  oncontextmenu={(event) => contextmenu(event, stay.shard)} onkeydown={(event) => keydown(event, stay.shard)}>
                  <span class="shard" title={stay.shard}>{shortShard(stay.shard)}
                    {#if flagged.has(stay.shard)}
                      <svg viewBox="0 0 10 12" role="img" aria-label="Flagged"><title>Flagged: you get a notification when you join it again</title><path d="M1 0h1.5v1H10L7.5 4 10 7H2.5v5H1z" /></svg>
                    {/if}
                  </span>
                  <span title="{new Date(stay.joined).toLocaleString()} – {stay.left ? new Date(stay.left).toLocaleString() : 'now'}">{hhmm(stay.joined)} – {stay.left ? hhmm(stay.left) : 'NOW'}</span>
                  <span class="time">{onServer(stay.joined, stay.left ? Date.parse(stay.left) : clock.now)}</span>
                </div>
              {/each}
            </div>
          {:else}
            <p class="dim">{rows.length ? 'No match.' : 'Your logs name no server yet.'}</p>
          {/each}
        </div>
        {#if menu}<Menu {...menu} {width} {height} onclose={close} />{/if}
      </div>
      <p class="dim">Kept from your game logs, even after the game deletes them. This list stays on your PC; your wing only sees the server you're on and since when. Right-click a server to flag it.</p>
    {/if}
  </Section>
{/if}

<style>
  input {
    width: 280px;
    max-width: 100%;
  }
  .box {
    position: relative;
    margin-top: 6px;
  }
  .list {
    max-height: 320px;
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
  .stay {
    display: grid;
    grid-template-columns: 110px 120px auto;
    gap: 0 12px;
    font-size: 14px;
    scroll-margin-top: 26px; /* The day heading sticks over the top of the list. */
  }
  .stay:hover,
  .stay:focus-visible {
    background: var(--off);
  }
  .stay:focus-visible {
    outline: 1px solid var(--amber);
    outline-offset: -1px;
  }
  .shard,
  b {
    color: var(--white);
    font-weight: 600;
  }
  svg {
    width: 9px;
    height: 11px;
    margin-left: 4px;
    fill: var(--amber);
  }
  .time {
    color: var(--amber);
  }
  .now .shard,
  .now .time {
    color: var(--green);
  }
  .dim {
    margin: 6px 0 0;
    color: var(--grey);
    font-size: 13px;
  }
</style>
