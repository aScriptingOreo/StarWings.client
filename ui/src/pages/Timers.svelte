<script>
  import Countdowns from '../hud/Countdowns.svelte';
  import HangarClock from '../hud/HangarClock.svelte';
  import Section from '../hud/Section.svelte';
  import { CYCLE } from '../lib/hangar.js';
  import { askHangar, hangar } from '../lib/hangar.svelte.js';
  import { app, setSettings } from '../lib/store.svelte.js';
  import { span } from '../lib/timers.js';
  import { timers } from '../lib/timers.svelte.js';
  import { openPlace } from '../lib/missions.svelte.js';

  /** TOOLS > TIMERS: your own countdowns, and when Pyro's executive hangar opens, from one time somebody saw it open. */
  askHangar();
  let now = $derived(hangar.now);
  const COMING = 8;
  const time = (at) => new Date(at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  let widget = $derived(app.view.settings.overlayWidgets.timers);
  const show = (on) => setSettings({ overlayWidgets: { ...app.view.settings.overlayWidgets, timers: { ...widget, on } } });
  let name = $state('');
  let length = $state('');
  let ms = $derived(span(length));
  function add(event) {
    event.preventDefault();
    if (!ms) return;
    timers.add(name.trim() || 'Timer', ms);
    name = length = '';
  }
</script>

<Section title="MY TIMERS">
  <div class="mine">
    <form onsubmit={add}>
      <input placeholder="Refinery job, claim, terminal…" aria-label="Name" maxlength="60" bind:value={name} />
      <input class="short" placeholder="1h 20m" aria-label="How long" bind:value={length} />
      <button disabled={!ms}>START</button>
      {#if widget}<label><input type="checkbox" checked={widget.on} onchange={(event) => show(event.currentTarget.checked)} /> Show timers on the overlay</label>{/if}
    </form>
    <Countdowns buttons />
    <p class="dim">Bare numbers are minutes. A timer that ends flashes on the overlay's ALERTS while the app runs.</p>
  </div>
</Section>

<Section title="EXECUTIVE HANGAR">
  <div class="page">
    <div class="now">
      {#if now}
        <HangarClock size={52} />
        <p class="dim">
          {now.own ? 'From your own mark' : 'From the StarWing server'}, seen opening {time(hangar.mark.opened)}.
          {#if now.rough}That's days ago: expect it to be some minutes off.{/if}
        </p>
      {:else}
        <p>Nobody marked it on this game build yet. Watch the hangar once and press a button below: every opening after that follows.</p>
      {/if}
      <div class="buttons">
        <button onclick={hangar.opened}>IT JUST OPENED</button>
        <button onclick={hangar.closed}>IT JUST CLOSED</button>
        {#if now?.own}<button onclick={hangar.forget}>FORGET MY MARK</button>{/if}
        <button onclick={() => openPlace('asteroidclusterbase_pyro_dungeon_executive_001')}>SHOW ON MAP</button>
      </div>
      <p class="dim">Two hours of charging (a light turns green every 24 minutes), one hour open, five minutes of reset. These lengths are players' timing, not game data.</p>
    </div>
    {#if now}
      <table>
        <thead><tr><th>OPENS NEXT (YOUR TIME)</th></tr></thead>
        <tbody>
          {#each { length: COMING } as _, at (at)}<tr><td>{time(now.next + at * CYCLE)}</td></tr>{/each}
        </tbody>
      </table>
    {/if}
  </div>
</Section>

<style>
  .mine {
    max-width: 640px;
  }
  form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
  }
  form input:not([type='checkbox']) {
    width: 260px;
  }
  form .short:not([type='checkbox']) {
    width: 100px;
  }
  .page {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 60px;
  }
  .now {
    max-width: 460px;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 10px 0;
  }
  p {
    margin: 8px 0;
    font-size: 15px;
  }
  .dim {
    color: var(--grey);
  }
  table {
    align-self: flex-start;
    border-collapse: collapse;
  }
  th {
    color: var(--orange);
    font-weight: 600;
    text-align: left;
  }
  td {
    padding: 3px 0;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    color: var(--white);
  }
</style>
