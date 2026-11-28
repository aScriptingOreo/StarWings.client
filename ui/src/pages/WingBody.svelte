<script>
  import Status from '../hud/Status.svelte';
  import Cards from '../hud/Cards.svelte';
  import { shortShard } from '../lib/hud.js';

  /**
   * Pilots in game first, grouped by shard (named once when the whole wing shares one),
   * then everyone linked-but-idle or offline folded away.
   * people: [{ key, name, hud, status, presence }]
   */
  let { people, extra } = $props();

  let active = $derived(people.filter((person) => person.hud));
  let idle = $derived(people.filter((person) => !person.hud));
  let shards = $derived([...new Set(active.map((person) => person.presence?.shard ?? null))]);
</script>

{#if shards.length === 0}
  <Status label="IN GAME" value="NOBODY" color="var(--grey)" />
{:else if shards.length === 1}
  {#if shards[0]}<Status label="SHARD" value={shortShard(shards[0])} color="var(--green)" />{/if}
  <Cards people={active} {extra} />
{:else}
  {#each shards as shard}
    <Status label="SHARD" value={shard ? shortShard(shard) : 'UNKNOWN'} color="var(--amber)" />
    <Cards people={active.filter((person) => (person.presence?.shard ?? null) === shard)} {extra} />
  {/each}
{/if}
{#if idle.length}
  <details>
    <summary>LINKED / OFFLINE ({idle.length})</summary>
    <Cards people={idle} {extra} />
  </details>
{/if}

<style>
  details {
    margin-top: 2px;
  }
  summary {
    color: var(--grey);
    font-size: 13px;
    cursor: pointer;
    margin-bottom: 3px;
  }
</style>
