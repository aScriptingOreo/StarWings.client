<script>
  import { app } from '../lib/store.svelte.js';

  /** DISPLAYS: who is on your frequencies and who speaks, to look at only. The main window's radio says so (`view.radio`), so every window and device sees it. */
  let radio = $derived(app.view.radio);
  let tuned = $derived((radio?.channels ?? []).filter(({ on }) => on));
  const COLORS = { on: 'var(--green)', tuning: 'var(--amber)', lost: 'var(--red)' };
</script>

<div class="radio">
  <div class="line top"><span>RADIO</span>{#if radio?.refused}<b class="bad">NOBODY HEARS YOU</b>{:else if radio?.out}<b class="out">ON AIR, {radio.out.toUpperCase()}</b>{/if}</div>
  {#each tuned as one (one.id)}
    <section style:--c={COLORS[one.state]}>
      <div class="line"><b>{one.name.toUpperCase()}</b>{#if one.state !== 'on'}<i>{one.state.toUpperCase()}</i>{/if}</div>
      <div class="line people">
        {#each one.people as { name, talking, muted }, index (index)}<span class:talking class:muted>{name}</span>{:else}<span class="muted">NOBODY HERE</span>{/each}
      </div>
    </section>
  {:else}
    <small>{radio?.channels.length ? 'Not tuned in anywhere.' : "No frequencies yet: add one in RADIO in StarWing's main window."}</small>
  {/each}
</div>

<style>
  .radio {
    display: flex;
    flex-direction: column;
    gap: 6px;
    height: 100%;
    padding: 6px 8px;
    overflow-y: auto;
  }
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
  .top {
    justify-content: space-between;
    color: var(--orange);
  }
  .out {
    color: var(--amber);
  }
  .bad {
    color: var(--red);
  }
  section {
    padding: 4px 8px 6px;
    border: 1px solid var(--line);
    border-left: 3px solid var(--c);
  }
  section b {
    font-size: 18px;
  }
  i {
    color: var(--c);
    font-size: 12px;
    font-style: normal;
  }
  .people span {
    padding: 2px 8px;
    border: 1px solid var(--line);
    font-size: 16px;
  }
  .people .talking {
    color: #000;
    background: var(--green);
  }
  .people .muted,
  small {
    color: var(--grey);
  }
</style>
