<script>
  import Card from './Card.svelte';
  import { appear, arrive, leave, shown, still, vanish } from '../lib/move.js';

  /**
   * One card per person, with all of their telemetry. Never grouped by ship: nothing says reliably when
   * someone left one, so people on foot would be shown aboard.
   * people: [{ key, name, hud, status, presence }]; `extra(person)` adds rows under a person.
   * `column` keeps one card per row (the overlay); otherwise wide windows lay them side by side.
   */
  let { people, background, extra, column = false, moving = false, appearing = false } = $props();
  // `moving`: cards re-print between lists (lib/move.js), for the org view.
  // `appearing`: cards plate in and out as people join or leave the list, for the overlay.
  // Otherwise cards only print in when their page comes on screen (`shown`).
  let enter = $derived(moving ? arrive : shown);
  const born = performance.now(); // tells `appear` a list change from this component mounting
  let exit = $derived(moving ? leave : still);

  const kind = (person) => (person.hud ? 'ingame' : person.status === 'OFFLINE' ? 'lost' : 'online');

  // Offline people last; the sort is stable so everyone else keeps their order.
  let sorted = $derived([...people].sort((a, b) => (a.status === 'OFFLINE') - (b.status === 'OFFLINE')));
</script>

{#snippet card(person)}
  <Card id={person.key} wing={person.wing} name={person.name} hud={person.hud} status={person.status} presence={person.presence} stale={person.stale} {background}>
    {#if extra}{@render extra(person)}{/if}
  </Card>
{/snippet}

<!-- data-key, data-plate-kind: which card, and the status plate over it while it animates (lib/move.js). -->
<div class="cards" class:column>
  {#if appearing}
    <!-- Out is local: the widget (or a visor strip copy) unmounting never lingers. -->
    {#each sorted as person (person.key)}
      <div data-key={person.key} data-plate-kind={kind(person)} in:appear|global={{ key: person.key, born }} out:vanish={{ key: person.key }}>{@render card(person)}</div>
    {/each}
  {:else}
    {#each sorted as person (person.key)}
      <div data-key={person.key} data-plate-kind={kind(person)} in:enter|global={{ key: person.key }} out:exit|global={{ key: person.key }}>
        {@render card(person)}
      </div>
    {/each}
  {/if}
</div>

<style>
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(380px, 1fr));
    gap: 0 6px;
    align-items: start;
  }
  .column {
    grid-template-columns: max-content;
  }
</style>
