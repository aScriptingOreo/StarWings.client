<script>
  import Tag from './Tag.svelte';
  import { groupContracts } from '../lib/hud.js';
  import { typed } from '../lib/move.js';

  /** Contracts and who's on them, from [{ name, missions }]. */
  let { people } = $props();
</script>

{#each groupContracts(people) as { mission, names } (mission.id)}
  <div class="contract" data-typed in:typed|global out:typed|global>
    <Tag text="CONTRACT" color="var(--orange)" />
    <span class="title">{mission.title.toUpperCase()}</span>
    <span class="names">{names.join(', ').toUpperCase()}</span>
    {#if mission.objective}<span class="muted">{mission.objective}</span>{/if}
  </div>
{/each}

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
</style>
