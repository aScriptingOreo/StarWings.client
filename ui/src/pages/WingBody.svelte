<script>
  import Status from '../hud/Status.svelte';
  import Cards from '../hud/Cards.svelte';
  import { shortShard } from '../lib/hud.js';
  import { lifted, still } from '../lib/move.js';

  /**
   * Pilots in game first, grouped by shard (named once when the whole wing shares one),
   * then everyone linked-but-idle or offline folded away.
   * people: [{ key, name, hud, status, presence }]
   */
  let { people, extra, moving = false } = $props();
  // An emptied shard group leaves the layout at once and fades while its last card flies off.
  let fold = $derived(moving ? lifted : still);

  let active = $derived(people.filter((person) => person.hud));
  let idle = $derived(people.filter((person) => !person.hud));
  let shards = $derived([...new Set(active.map((person) => person.presence?.shard ?? null))]);
</script>

{#if shards.length === 0}
  <Status label="IN GAME" value="NOBODY" color="var(--grey)" />
{/if}
<!-- Keyed by shard, so a group (and its cards) stays put while pilots come and go. -->
{#each shards as shard (shard)}
  <div class="group" out:fold|global>
    {#if shard || shards.length > 1}
      <Status
        label="SHARD"
        value={shard ? shortShard(shard) : 'UNKNOWN'}
        color={shards.length === 1 ? 'var(--green)' : 'var(--amber)'}
      />
    {/if}
    <Cards people={active.filter((person) => (person.presence?.shard ?? null) === shard)} {extra} {moving} />
  </div>
{/each}
{#if idle.length}
  <details>
    <summary>LINKED / OFFLINE ({idle.length})</summary>
    <Cards people={idle} {extra} {moving} />
  </details>
{/if}

<style>
  .group {
    position: relative;
  }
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
