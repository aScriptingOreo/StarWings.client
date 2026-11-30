<script>
  import Panel from './Panel.svelte';
  import Badge from './Badge.svelte';
  import Tag from './Tag.svelte';
  import Bar from './Bar.svelte';
  import Readout from './Readout.svelte';
  import NameLine from './NameLine.svelte';
  import Ping from './Ping.svelte';
  import Glyph from './Glyph.svelte';
  import { mode, state, health, level, fixed, GREY } from '../lib/hud.js';
  import { plain } from '../lib/markup.js';

  /** Compact overlay panel: badge ringed by health, the number under it; name, state and place, then vitals. */
  let { name, hud, presence, myShard, background, crew = false, stale = false } = $props();

  let [label, accent] = $derived(state(hud, ''));
</script>

<Panel {accent} {background}>
  <div class="row">
    {#if crew}<span class="arrow">↳</span>{/if}
    <div class="side">
      <Badge mode={mode(hud)} size={0.8} health={health(hud)} />
      <span class="hp" style:color={health(hud) == null ? GREY : level(health(hud))}>{fixed(health(hud))}</span>
      {#if stale}<span title="Connection problem: showing their last known state"><Glyph kind="UNPLUGGED" size={15} /></span>{/if}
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
          <!-- {#if hud.shields != null}<Bar label="SHD" value={hud.shields} />{/if} shields read wrong for now -->
          {#if hud.quantum != null}<Bar label="QT" value={hud.quantum} />{/if}
        {/if}
        {#if presence?.qt}<Readout label="QT" value={plain(presence.qt).toUpperCase()} color="var(--cyan)" />{/if}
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
  .hp {
    margin-top: -2px;
    font-size: 13px;
    line-height: 1;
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
