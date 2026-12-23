<script>
  import Tag from './Tag.svelte';
  import Rich from './Rich.svelte';
  import { plain } from '../lib/markup.js';
  import { groupContracts, hhmm } from '../lib/hud.js';
  import { typed } from '../lib/move.js';
  import { marks } from '../lib/marks.svelte.js';
  import { missionPack, missionsFor, dropsOf, percent, openMission } from '../lib/missions.svelte.js';

  /** Contracts and who's on them, from [{ name, missions }]. */
  let { people } = $props();

  // A title found in missions.json gets a dotted underline; hovering it shows what it drops,
  // clicking it opens it in MISSIONS.
  let pack = $derived(missionPack());
  let hover = $state(null); // { x, y, found }
  let list = $state(); // the preview's drop list

  /**
   * While the pointer is on a title whose preview list overflows, the wheel scrolls that list
   * instead of the page. Not passive, so it can keep the page still.
   */
  function grabWheel(node) {
    const wheel = (event) => {
      if (!list || list.scrollHeight <= list.clientHeight) return;
      event.preventDefault();
      list.scrollTop += event.deltaY;
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return { destroy: () => node.removeEventListener('wheel', wheel) };
  }

  /** Drops of every pack mission sharing this title, merged: one row per blueprint/item. */
  function lookup(title) {
    const found = pack ? missionsFor(pack, title) : [];
    if (!found.length) return null;
    const drops = new Map();
    for (const mission of found) {
      for (const drop of dropsOf(pack, mission)) {
        const key = drop.bp ? `bp:${drop.id}` : `item:${drop.name}`;
        const seen = drops.get(key);
        if (!seen || (drop.share ?? 0) > (seen.share ?? 0)) drops.set(key, drop);
      }
    }
    const wanted = [...drops.values()].filter((drop) => drop.bp && marks()[drop.id] === 'want');
    return { wanted, mission: found[0], count: found.length, drops: [...drops.values()], rep: found[0].rep.filter((one) => one.amount), aUEC: found[0].aUEC };
  }

  function enter(event, found) {
    // Fixed to the viewport, so scrolling or clipped intel columns never cut it off.
    const box = event.currentTarget.getBoundingClientRect();
    const below = box.bottom + 260 < innerHeight;
    hover = { x: Math.min(box.left, innerWidth - 330), y: below ? box.bottom + 2 : box.top - 2, below, found };
  }
</script>

{#each groupContracts(people) as { mission, names, acceptedAt } (mission.id)}
  {@const found = lookup(mission.title)}
  <div class="contract" data-typed in:typed|global out:typed|global>
    {#if hhmm(acceptedAt)}<span class="stamp" title="Accepted {new Date(acceptedAt).toLocaleString()}">{hhmm(acceptedAt)}</span>{/if}
    <Tag text="CONTRACT" color="var(--orange)" />
    {#if found}
      <span class="title known" role="link" tabindex="-1" use:grabWheel title="Open in MISSIONS"
        onclick={() => ((hover = null), openMission(found.mission))} onkeydown={(event) => event.key === 'Enter' && openMission(found.mission)}
        onmouseenter={(event) => enter(event, found)} onmouseleave={() => (hover = null)}>
        <Rich text={mission.title} upper />
      </span>
      {#if found.wanted.length}<span title="Can drop {found.wanted.map((drop) => plain(drop.name)).join(', ')}, which you want"><Tag text="WANTED BP" color="var(--cyan)" size={10} /></span>{/if}
    {:else}
      <span class="title"><Rich text={mission.title} upper /></span>
    {/if}
    <span class="names">{names.join(', ').toUpperCase()}</span>
    {#if mission.objective}<span class="muted"><Rich text={mission.objective} /></span>{/if}
  </div>
{/each}

{#if hover}
  {@const { found } = hover}
  <div class="drops" class:above={!hover.below} style:left="{hover.x}px" style:top="{hover.y}px">
    <div class="head">
      <span class="label">DROPS</span>
      <span class="dim">{[found.count > 1 && `${found.count} contracts share this title`, found.drops.length > 10 && 'wheel scrolls'].filter(Boolean).join(' · ')}</span>
    </div>
    <div class="list" bind:this={list}>
    {#each found.drops as drop, index (index)}
      <div class="drop">
        {#if drop.bp && marks()[drop.id]}<Tag text={marks()[drop.id] === 'want' ? 'WANT' : 'OWNED'} color={marks()[drop.id] === 'want' ? 'var(--cyan)' : 'var(--green)'} size={10} />{/if}
        {#if drop.bp}
          <Tag text="BP" color="var(--amber)" size={10} />
          <span class="name"><Rich text={drop.name} /></span>
          <span class="dim">{drop.chance < 1 ? `${percent(drop.chance)} × ` : ''}{percent(drop.share)}</span>
        {:else}
          <span class="item">ITEM</span>
          <span class="name"><Rich text={drop.name} /></span>
          <span class="dim">× {drop.amount}</span>
        {/if}
      </div>
    {:else}
      <div class="dim">No drops</div>
    {/each}
    </div>
    <div class="foot">
      <span><span class="label">aUEC</span> {found.aUEC ? found.aUEC.toLocaleString('en-US') : 'Unknown'}</span>
      <span>
        <span class="label">REP</span>
        {#each found.rep as { faction, amount } (faction.name)}<span class="value">+{amount}</span> <Rich text={faction.name} />{' '}{:else}–{/each}
      </span>
    </div>
  </div>
{/if}

<style>
  .contract {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 6px;
    font-size: 13px;
  }
  .names {
    color: var(--green);
    font-size: 12px;
  }
  .known {
    cursor: pointer;
    text-decoration: underline dotted var(--amber);
    text-underline-offset: 3px;
  }
  /* Hover card: solid panel, amber edge, no animation (it follows the pointer in and out). */
  .drops {
    position: fixed;
    z-index: 20;
    width: 320px;
    padding: 4px 8px;
    background: #0e0900;
    border: 1px solid rgba(255, 153, 0, 0.6);
    border-left: 3px solid var(--amber);
    font-size: 13px;
    pointer-events: none;
  }
  .drops.above {
    transform: translateY(-100%);
  }
  .head,
  .foot {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .foot {
    margin-top: 3px;
    padding-top: 2px;
    border-top: 1px solid var(--line);
    color: var(--grey);
  }
  .list {
    max-height: 200px;
    overflow-y: auto;
  }
  .drop {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--white);
  }
  .item {
    color: var(--green);
    font-size: 10px;
    border: 1px solid var(--green);
    padding: 0 3px;
  }
  .label {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .value {
    color: var(--amber);
  }
  .dim {
    color: var(--grey);
  }
</style>
