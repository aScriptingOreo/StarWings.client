<script>
  import Card from './Card.svelte';
  import { arrive, leave, shown, still } from '../lib/move.js';

  /**
   * One card per person, with all of their telemetry. Never grouped by ship: nothing says reliably when
   * someone left one, so people on foot would be shown aboard.
   * people: [{ key, name, hud, status, presence }]; `extra(person)` adds rows under a person.
   * Wide windows lay them side by side.
   */
  let { people, background, extra, moving = false } = $props();
  // `moving`: cards re-print between lists (lib/move.js), for the org view.
  // Otherwise cards only print in when their page comes on screen (`shown`).
  let enter = $derived(moving ? arrive : shown);
  let exit = $derived(moving ? leave : still);

  const kind = (person) => (person.hud ? 'ingame' : person.status === 'OFFLINE' ? 'lost' : 'online');

  // Offline people last; the sort is stable so everyone else keeps their order.
  let sorted = $derived([...people].sort((a, b) => (a.status === 'OFFLINE') - (b.status === 'OFFLINE')));
</script>

<!-- data-key, data-plate-kind: which card, and the status plate over it while it animates (lib/move.js). -->
<div class="cards">
  {#each sorted as person (person.key)}
    <div data-key={person.key} data-plate-kind={kind(person)} in:enter|global={{ key: person.key }} out:exit|global={{ key: person.key }}>
      <Card id={person.key} wing={person.wing} name={person.name} hud={person.hud} status={person.status} presence={person.presence} stale={person.stale} {background}>
        {#if extra}{@render extra(person)}{/if}
      </Card>
    </div>
  {/each}
</div>

<style>
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(400px, 100%), 1fr));
    gap: 0 6px;
    align-items: start;
  }
</style>
