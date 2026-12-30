<script>
  import Panel from './Panel.svelte';
  import Badge from './Badge.svelte';
  import Hex from './Hex.svelte';
  import Mode from './Mode.svelte';
  import Cue from './Cue.svelte';
  import Glyph from './Glyph.svelte';
  import { mode, state, health, level, fixed, failing, shieldFaces, GREY, MODE_COLORS } from '../lib/hud.js';
  import { plain } from '../lib/markup.js';

  /**
   * One pilot on the overlay, in hexagons: a big one with their shield faces, then name, hull, decoys and noise (on foot: health, then oxygen,
   * food and water), then what is failing: a small one where there is a number, else a block. As wide as what it has to say.
   * A ship's bottom border is its fuel in slanted quarters: hydrogen amber, quantum cyan, what is gone dim.
   * `detailed` adds a small line with their ship and their place, or their quantum destination while they have one.
   */
  let { id, name, hud, presence, myShard, background, detailed = false, stale = false } = $props();

  const MOST = 4;
  const GLYPHS = ['O2', 'FOOD', 'WATER', 'H2', 'QT'];
  let [, accent] = $derived(state(hud, ''));
  let ship = $derived(hud.type === 'Ship');
  let own = $derived(health(hud));
  let gauges = $derived(ship ? [['H', hud.hull]] : [['O2', hud.oxygen], ['FOOD', hud.hunger], ['WATER', hud.thirst]]);
  let pods = $derived(ship ? [['FLARE', hud.decoys], ['NOISE', hud.noise]].filter(([, left]) => left != null) : []);
  let elsewhere = $derived(presence?.shard && myShard && presence.shard !== myShard);
  let bad = $derived([...failing(hud, presence?.ping), ...(elsewhere ? [['SHARD', 'var(--red)']] : [])]);
  const loud = (text) => plain(text ?? '').toUpperCase();
  const shade = (value) => (value == null ? GREY : level(value));
</script>

{#snippet gauge(label, reading, color, value)}
  {#snippet glyph()}<g transform="translate(-7,-7)"><Glyph kind={label} size={14} {color} /></g>{/snippet}
  <Hex {value} foot={fixed(reading)} {color} {label} children={GLYPHS.includes(label) ? glyph : undefined} />
{/snippet}

<Panel {accent} {background} slim>
  <div class="row">
    {#if ship}
      <Badge mode="ship" size={36 / 42} faces={shieldFaces(hud)} tight />
    {:else}
      <Hex height={36} value={own} foot={fixed(own)} color={shade(own)}>
        <g transform="scale(0.7)" stroke={MODE_COLORS[mode(hud)]} stroke-width="2.2" stroke-linecap="round"><Mode mode={mode(hud)} /></g>
      </Hex>
    {/if}
    <div class="who">
      <div class="top">
        <span class="name">{name}</span>
        {#if stale}<span title="Connection problem: showing their last known state"><Glyph kind="UNPLUGGED" size={14} /></span>{/if}
      </div>
      {#if detailed}<div class="about">
          {#if hud.model}<span>{loud(hud.model)}</span>{/if}
          <span class="place" class:qt={presence?.qt}>{presence?.qt ? `QT ${loud(presence.qt)}` : loud(presence?.place)}</span>
        </div>{/if}
    </div>
    <div class="state">
      <Cue {id} {hud} line />
      {#if hud.life}<b style:background="var(--red)">{hud.life.toUpperCase()}</b>{/if}
      {#each gauges as [label, value] (label)}{@render gauge(label, value, shade(value), value)}{/each}
      {#if pods.length}
        <div class="pods">
          {#each pods as [kind, left] (kind)}<span class:out={!left}><Glyph {kind} color={left ? 'var(--orange)' : 'var(--red)'} />{left}</span>{/each}
        </div>
      {/if}
      {#each bad.slice(0, MOST) as [label, color, reading] (label)}
        {#if reading === undefined}
          <b style:background={color}>{label}</b>
        {:else}
          {@render gauge(label, reading, color, label === 'MS' ? 100 : reading)}
        {/if}
      {/each}
      {#if bad.length > MOST}<span class="more">+{bad.length - MOST}</span>{/if}
    </div>
  </div>
  {#if ship}
    <div class="fuel">
      {#each [['Hydrogen', hud.hydrogen, 'var(--amber)'], ['Quantum', hud.quantum, 'var(--cyan)']] as [what, value, color] (what)}
        {#if value != null}<span title="{what} fuel {Math.round(value)}%" style:--c={color}>
          {#each [0, 25, 50, 75] as from (from)}<i style:--lit="{Math.min(1, Math.max(0, (value - from) / 25)) * 100}%"></i>{/each}
        </span>{/if}
      {/each}
    </div>
  {/if}
</Panel>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 40px; /* the big hexagon, and 2 px on every side of it */
    white-space: nowrap;
  }
  /* Fixed, so the hexagons of all rows line up. */
  .who {
    min-width: 60px;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 4px;
    max-width: 100px;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 17px;
    line-height: 19px;
  }
  .state {
    position: relative; /* for the plates */
    display: flex;
    align-items: center;
    gap: 3px;
    height: 34px;
  }
  /* Room for a plate's word, only while there is one. */
  .state:has(:global(.plate), :global(.cue)) {
    min-width: 100px;
  }
  b {
    padding: 0 4px;
    font-size: 14px;
    font-weight: 600;
    line-height: 17px;
    color: #000;
  }
  .pods {
    display: grid;
    margin: 0 2px;
    font-size: 14px;
    line-height: 16px;
  }
  .pods span {
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .out {
    color: var(--red);
  }
  .more {
    font-size: 12px;
    color: var(--grey);
  }
  /* Over the panel's own padding and bottom border. */
  .fuel {
    display: flex;
    gap: 7px;
    margin: 0 -6px -1px -2px;
    overflow: hidden; /* the slant of the outer ends */
  }
  .fuel span {
    flex: 1;
    display: flex;
    gap: 2px;
  }
  .fuel i {
    flex: 1;
    height: 5px;
    transform: skewX(-30deg);
    background: linear-gradient(90deg, var(--c) var(--lit), color-mix(in srgb, var(--c) 28%, #000) 0); /* two solid parts */
  }
  .about {
    display: flex;
    gap: 6px;
    max-width: 170px;
    font-size: 12px;
    line-height: 14px;
    color: var(--amber);
  }
  .about span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .about .place {
    flex: none;
    max-width: 100px;
    color: var(--white);
  }
  .about .qt {
    color: var(--cyan);
  }
</style>
