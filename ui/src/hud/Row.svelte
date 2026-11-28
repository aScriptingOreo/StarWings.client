<script>
  import Panel from './Panel.svelte';
  import Badge from './Badge.svelte';
  import Strip from './Strip.svelte';
  import Tag from './Tag.svelte';
  import Bar from './Bar.svelte';
  import Readout from './Readout.svelte';
  import NameLine from './NameLine.svelte';
  import Ping from './Ping.svelte';
  import { mode, state, health } from '../lib/hud.js';

  /** Compact overlay panel: badge over a health strip; name, state and place, then vitals. */
  let { name, hud, presence, myShard, background, crew = false } = $props();

  let [label, accent] = $derived(state(hud, ''));
</script>

<Panel {accent} {background}>
  <div class="row">
    {#if crew}<span class="arrow">↳</span>{/if}
    <div class="side">
      <Badge mode={mode(hud)} size={0.8} />
      <Strip value={health(hud)} width={30} />
      {#if presence?.ping != null}<Ping ms={presence.ping} />{/if}
    </div>
    <div class="body">
      <NameLine {presence} {myShard}>
        <span class="name">{name}</span>
        <Tag text={label} color={accent} />
      </NameLine>
      <div class="gauges">
        {#if hud?.type === 'Actor'}
          {#if hud.oxygen != null}<Bar label="O2" value={hud.oxygen} />{/if}
          {#if hud.hunger != null}<Bar label="FOOD" value={hud.hunger} />{/if}
          {#if hud.thirst != null}<Bar label="WATER" value={hud.thirst} />{/if}
        {:else if hud?.type === 'Ship' && !crew}
          {#if hud.hull != null}<Bar label="HULL" value={hud.hull} />{/if}
          {#if hud.shields != null}<Bar label="SHD" value={hud.shields} />{/if}
          {#if hud.quantum != null}<Bar label="QT" value={hud.quantum} />{/if}
        {/if}
        {#if presence?.qt}<Readout label="QT" value={presence.qt.toUpperCase()} color="var(--cyan)" />{/if}
      </div>
    </div>
  </div>
</Panel>

<style>
  .row {
    display: flex;
    gap: 6px;
    align-items: flex-start;
  }
  .arrow {
    color: var(--orange);
    font-size: 14px;
  }
  .side {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .name {
    font-size: 15px;
  }
  .gauges {
    display: flex;
    align-items: center;
    gap: 2px 4px;
    white-space: nowrap;
  }
</style>
