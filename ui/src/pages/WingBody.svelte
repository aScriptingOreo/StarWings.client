<script>
  import { untrack } from 'svelte';
  import Status from '../hud/Status.svelte';
  import { remembered, remember } from '../lib/store.svelte.js';
  import Cards from '../hud/Cards.svelte';
  import PilotRow from '../hud/PilotRow.svelte';
  import { shortShard } from '../lib/hud.js';
  import { arrive, fold, held, leave, still, typed, unfold } from '../lib/move.js';

  /**
   * Pilots in game first, grouped by shard (named once when the whole wing shares one),
   * then everyone linked-but-idle or offline folded away.
   * people: [{ key, name, hud, status, presence }]
   */
  /** `id`: remembers whether LINKED / OFFLINE is open, per wing, across restarts. */
  let { people, extra, moving = false, id = 'own' } = $props();
  // An emptied shard group stays until its last card has gone.
  let hold = $derived(moving ? held : still);
  // LINKED / OFFLINE folds like a wing (not a <details>, so its cards mount and unmount).
  let idleOpen = $state(remembered(`idleOpen:${untrack(() => id)}`, false));
  $effect(() => remember(`idleOpen:${id}`, idleOpen));

  let active = $derived(people.filter((person) => person.hud));
  let idle = $derived(people.filter((person) => !person.hud));
  let shards = $derived([...new Set(active.map((person) => person.presence?.shard ?? null))]);
  // Everyone on a shard is on the same server, so any pilot's reading of it will do.
  const serverFps = (shard) => active.find((person) => (person.presence?.shard ?? null) === shard && person.presence?.serverFps)?.presence.serverFps;
</script>

{#if shards.length === 0}
  <Status label="IN GAME" value="NOBODY" color="var(--grey)" />
{/if}
<!-- Keyed by shard, so a group (and its cards) stays put while pilots come and go. -->
{#each shards as shard (shard)}
  <div class="group" out:hold|global>
    {#if shard || shards.length > 1}
      <Status
        label="SHARD"
        value={(shard ? shortShard(shard) : 'UNKNOWN') + (shard && serverFps(shard) ? ` · SERVER ${serverFps(shard)} FPS` : '')}
        color={shards.length === 1 ? 'var(--green)' : 'var(--amber)'}
      />
    {/if}
    <Cards people={active.filter((person) => (person.presence?.shard ?? null) === shard)} {extra} {moving} />
  </div>
{/each}
{#if idle.length}
  <div class="idle">
    <!-- Text lines (here and in Status, Contracts, ManageWing) type with their wing: `typed`, lib/move.js. -->
    <button class="toggle" class:open={idleOpen} data-typed in:typed|global out:typed|global onclick={() => (fold(), (idleOpen = !idleOpen))}>
      LINKED / OFFLINE ({idle.length})
    </button>
    {#if idleOpen}
      <!-- Nothing to put on a card: a line each. -->
      <div in:unfold out:unfold>
        {#each idle as person (person.key)}
          <div data-key={person.key} in:arrive|global={{ key: person.key, caret: true }} out:leave|global={{ key: person.key, caret: true }}><PilotRow {person} {extra} /></div>
        {/each}
      </div>
    {/if}
  </div>
{/if}

<style>
  .group {
    position: relative;
  }
  .idle {
    margin-top: 2px;
  }
  /* Beats the global button:hover / :active looks: this is a heading, not a button. */
  .toggle,
  .toggle:hover:not(:disabled),
  .toggle:active:not(:disabled) {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    margin-bottom: 3px;
    border: none;
    background: transparent;
    color: var(--grey);
    font: inherit;
    font-size: 13px;
  }
  .toggle:hover:not(:disabled) {
    color: var(--white);
  }
  .toggle::before {
    content: '';
    border-left: 6px solid currentColor;
    border-block: 4px solid transparent;
    transition: rotate 0.12s;
  }
  .toggle.open::before {
    rotate: 90deg;
  }
</style>
