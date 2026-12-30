<script>
  import { untrack } from 'svelte';
  import PilotRow from '../hud/PilotRow.svelte';
  import Card from '../hud/Card.svelte';
  import Cards from '../hud/Cards.svelte';
  import Contracts from '../hud/Contracts.svelte';
  import MemberControls from './MemberControls.svelte';
  import ManageWing from './ManageWing.svelte';
  import { remembered, remember } from '../lib/store.svelte.js';
  import { groupContracts, shortShard } from '../lib/hud.js';
  import { arrive, fold, held, leave } from '../lib/move.js';

  /**
   * A wing in the whole-org view: a line per pilot in game, by shard, and everything else (who isn't in
   * game, the wing's contracts, managing) behind one line of switches. `opened`: whose cards show;
   * `cards`: everyone's do, instead of lines. `all`: a filter is on, so whoever matches shows, in game or not.
   */
  let { wing, people, details, opened, onopen, cards = false, all = false } = $props();

  let active = $derived(people.filter((person) => person.hud));
  let idle = $derived(people.filter((person) => !person.hud).sort((a, b) => (a.status === 'OFFLINE') - (b.status === 'OFFLINE')));
  let shards = $derived([...new Set(active.map((person) => person.presence?.shard ?? null))]);
  let contracts = $derived(groupContracts(people).length);
  const on = (shard) => active.filter((person) => (person.presence?.shard ?? null) === shard);
  const fps = (list) => list.find((person) => person.presence?.serverFps)?.presence.serverFps;

  // One drawer at a time, remembered per wing across restarts.
  let drawer = $state(remembered(`wingDrawer:${untrack(() => wing.id)}`, ''));
  $effect(() => remember(`wingDrawer:${wing.id}`, drawer));
  let drawers = $derived([idle.length && !all && ['idle', `NOT IN GAME ${idle.length}`], contracts && ['contracts', `CONTRACTS ${contracts}`], ['manage', 'MANAGE']].filter(Boolean));
</script>

{#snippet controls(person)}<MemberControls {details} member={person.member} />{/snippet}
{#snippet row(person)}
  <div data-key={person.key} in:arrive|global={{ key: person.key, caret: true }} out:leave|global={{ key: person.key, caret: true }}>
    <PilotRow {person} open={opened.includes(person.key)} onpick={() => onopen(person.key)} />
    {#if opened.includes(person.key)}
      <Card name={person.name} hud={person.hud} status={person.status} presence={person.presence} stale={person.stale}>
        {@render controls(person)}
      </Card>
    {/if}
  </div>
{/snippet}

{#each shards as shard (shard)}
  {@const list = on(shard)}
  <div class="group" out:held|global>
    <div class="shard" class:split={shards.length > 1}>
      {shard ? shortShard(shard) : 'UNKNOWN SERVER'}{fps(list) ? ` · ${fps(list)} FPS` : ''}{shards.length > 1 ? ` · ${list.length} HERE` : ''}
    </div>
    {#if cards}
      <Cards people={list} extra={controls} moving />
    {:else}
      {#each list as person (person.key)}{@render row(person)}{/each}
    {/if}
  </div>
{/each}
{#if all}{#each idle as person (person.key)}{@render row(person)}{/each}{/if}

<div class="drawers">
  {#each drawers as [id, label] (id)}
    <button aria-expanded={drawer === id} onclick={() => (fold(), (drawer = drawer === id ? '' : id))}>{label}</button>
  {/each}
</div>
{#if drawer === 'idle' && !all}
  {#each idle as person (person.key)}{@render row(person)}{/each}
{:else if drawer === 'contracts'}
  <Contracts {people} />
{:else if drawer === 'manage'}
  {#key wing.id + wing.name}<ManageWing {wing} />{/key}
{/if}

<style>
  .group {
    position: relative;
  }
  .shard {
    color: var(--grey);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  /* The wing isn't together: worth a look. */
  .split {
    color: var(--amber);
  }
  .drawers {
    display: flex;
    gap: 14px;
    margin-top: 3px;
  }
  .drawers button,
  .drawers button:hover:not(:disabled),
  .drawers button:active:not(:disabled) {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--grey);
    font-size: 12px;
  }
  .drawers button:hover:not(:disabled) {
    color: var(--white);
  }
  .drawers button[aria-expanded='true'] {
    color: var(--orange);
  }
</style>
