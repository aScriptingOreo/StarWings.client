<script>
  // MAP: the rocks at the picked body (and the belts around it), and where a chosen ore is. Data in lib/mining.js.
  import Hint from '../hud/Hint.svelte';
  import Tag from '../hud/Tag.svelte';
  import Segments from '../hud/Segments.svelte';
  import { reach, usableRig } from '../lib/mining.js';
  import { percent } from '../lib/missions.svelte.js';
  import { remember, remembered } from '../lib/store.svelte.js';

  /** `fields` from `rocksAt`, `places` from `placesOf` for the ore being looked for (`seek`, its name). */
  let { mining, fields, places, seek = $bindable(null), onvisit, onbreak } = $props();

  let open = $state(remembered('mapRocks', true));
  $effect(() => remember('mapRocks', open));
  let mode = $state(remembered('mapRocksMode', 'SHIP'));
  $effect(() => remember('mapRocksMode', mode));
  let spread = $state(null); // the rock whose details show, `field/rock`

  let modes = $derived([...new Set(fields.flatMap((field) => field.modes.map((one) => one.mode)))]);
  let shown = $derived(modes.includes(mode) ? mode : modes[0]);
  let rig = $derived(mining.rigs ? usableRig(mining, remembered('miningRig', null)) : null);
  const ship = $derived(mining.rigs?.find((one) => one.id === rig?.ship)?.text.name);
  const kg = (value) => `${(Math.floor(value / 10) * 10).toLocaleString('en-US')} kg`;
  const plainOre = (name) => name.replace(/ \((Raw|Ore|R)\)$|^Raw /, '');
  const tough = (value) => (value >= 0.8 ? 'var(--red)' : value >= 0.4 ? 'var(--amber)' : 'var(--green)');
</script>

<div class="rocks">
  <div class="head">
    <Tag text={seek ? 'ORE' : 'ROCKS'} color="var(--amber)" />
    {#if seek}
      <b>{plainOre(seek)}</b>
      <button onclick={() => (seek = null)}>CLEAR</button>
    {:else}
      {#if open}{#each modes as one (one)}<button class="mode" aria-pressed={one === shown} onclick={() => (mode = one)}>{one}</button>{/each}{/if}
      <button class="fold" aria-expanded={open} onclick={() => (open = !open)}>{open ? 'HIDE' : 'SHOW'}</button>
    {/if}
  </div>
  {#if seek}
    <span class="dim">Best first <Hint text={places[0]?.rich == null ? 'Chance that a rock there holds it.' : '% = a rock there holds it. Bar = that and how thick rocks lie, against the best place in its list.'} /></span>
    {#each [false, true] as space (space)}
      {@const listed = places.filter((place) => place.space === space)}
      {#if listed.length}<span class="field">{space ? 'IN SPACE' : 'ON THE GROUND'}</span>{/if}
      <ul>
      {#each listed as place (place.id)}
        <li>
          <button class="rock" disabled={!place.at} title={place.at ? 'Go there' : "The game files don't say which points these are"} onclick={() => onvisit(place.at)}>
            <span class="name">{place.name}</span>
            <span class="dim">{Object.keys(place.chances).join(' ')}</span>
            {#if place.rich != null}<Segments value={place.rich * 100} />{/if}
            <span class="share">{percent(place.best)}</span>
          </button>
        </li>
      {/each}
      </ul>
    {/each}
  {:else if open}
    {#each fields as field (field.id)}
      {@const rocks = field.modes.find((one) => one.mode === shown)?.rocks ?? []}
      {#if fields.length > 1 && rocks.length}<span class="field">{field.name}</span>{/if}
      <ul>
        {#each rocks as rock (rock.id)}
          {@const key = `${field.id}/${rock.id}`}
          <li>
            <button class="rock" aria-expanded={spread === key} onclick={() => (spread = spread === key ? null : key)}>
              <span class="name">{plainOre(rock.name)}</span>
              <Segments value={rock.share * 100} />
              <span class="share">{percent(rock.share)}</span>
            </button>
            {#if spread === key}
              <div class="more">
                {#each rock.ores as ore (ore.name)}
                  <button class="ore" title="Show everywhere it is" onclick={() => (seek = ore.name)}>{plainOre(ore.name)}</button>
                  {#each ore.grades as grade, index (index)}
                    <span>
                      <i>{grade.min}–{grade.max}%</i> of the rock{grade.chance < 1 ? `, in ${percent(grade.chance)} of them` : ''}{#if grade.odds.length}, by quality:{:else if grade.most}, quality <b>{grade.least}–{grade.most}</b>{/if}
                    </span>
                    {#if grade.odds.length}
                      <span class="odds">{#each grade.odds as { value, chance } (value)}<span class:good={value >= 800}><b>{value}</b> {percent(chance)}</span>{/each}</span>
                    {/if}
                  {/each}
                {/each}
                {#if shown === 'SHIP'}
                  <span><i>RESISTANCE</i> up to <b style:color={tough(rock.resistance)}>{Math.round(rock.resistance * 100)}%</b> <i>INSTABILITY</i> up to {rock.instability}</span>
                  {#if rig}
                    {@const heaviest = reach(mining, rig, rock.resistance)}
                    <span>{heaviest > 0 ? `Your ${ship} breaks any up to ${kg(heaviest)}.` : `At its worst, too hard for your ${ship}.`}</span>
                  {/if}
                  {#if mining.rigs}<button class="check" onclick={() => onbreak(rock.ores[0].name)}>{rig ? 'CAN I BREAK IT?' : 'SET UP MY RIG'}</button>{/if}
                {/if}
                {#if rock.not.length}<span class="dim">None in: {rock.not.join(', ')}</span>{/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/each}
  {/if}
</div>

<style>
  .rocks {
    width: 270px;
    min-height: 0;
    overflow-y: auto;
    padding: 5px 8px;
    background: var(--background);
    border-right: 3px solid var(--amber);
    font-size: 14px;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .head b {
    font-size: 17px;
  }
  .head button {
    padding: 0 6px;
    font-size: 12px;
  }
  /* Mirrored like the panel: the title at the right edge, its button at the left. */
  .head > :global(:first-child) {
    order: 1;
  }
  .head button:last-child {
    order: -1;
    margin-right: auto;
  }
  .mode {
    border-color: transparent;
    background: transparent;
    color: var(--grey);
  }
  .mode[aria-pressed='true'] {
    border-color: var(--amber);
    color: var(--amber);
  }
  ul {
    margin: 3px 0 0;
    padding: 0;
    list-style: none;
  }
  .rock {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 2px 4px;
    border: none;
    background: transparent;
    color: var(--white);
    text-align: left;
  }
  .name {
    flex: 1;
    text-transform: uppercase;
  }
  .share {
    width: 40px;
    color: var(--amber);
    text-align: right;
  }
  .more {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    margin: 0 0 5px 4px;
    padding-left: 7px;
    border-left: 1px solid var(--line);
    font-size: 13px;
  }
  .ore {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    text-transform: uppercase;
  }
  .odds {
    display: flex;
    flex-wrap: wrap;
    gap: 0 8px;
    color: var(--grey);
    font-size: 12px;
  }
  .odds .good b {
    color: var(--green);
  }
  .check {
    padding: 0 8px;
  }
  .field {
    display: block;
    margin-top: 4px;
    color: var(--orange);
    font-size: 12px;
    text-transform: uppercase;
  }
  b {
    color: var(--white);
  }
  i {
    font-style: normal;
    color: var(--orange);
  }
  .dim {
    color: var(--grey);
    font-size: 12px;
  }
</style>
