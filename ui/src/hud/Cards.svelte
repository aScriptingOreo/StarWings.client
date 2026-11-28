<script>
  import Card from './Card.svelte';
  import CrewRow from './CrewRow.svelte';
  import { shipGroups } from '../lib/hud.js';
  import { arrive, leave, still } from '../lib/move.js';

  /**
   * One card per person, except crew aboard the same ship share the pilot's card.
   * people: [{ key, name, hud, status, presence }]; `extra(person)` adds rows under a person.
   * `column` keeps one card per row (the overlay); otherwise wide windows lay them side by side.
   */
  let { people, background, extra, column = false, moving = false } = $props();
  // `moving`: cards fly between lists (see lib/move.js), for the org view.
  let enter = $derived(moving ? arrive : still);
  let exit = $derived(moving ? leave : still);

  // Offline people last; the sort is stable so everyone else keeps their order.
  let groups = $derived(
    shipGroups(people).sort((a, b) => (a[0].status === 'OFFLINE') - (b[0].status === 'OFFLINE')),
  );
</script>

<div class="cards" class:column>
  {#each groups as [lead, ...crew] (lead.key)}
    <div in:enter|global={{ key: lead.key }} out:exit|global={{ key: lead.key }}>
      <Card id={lead.key} wing={lead.wing} name={lead.name} hud={lead.hud} status={lead.status} presence={lead.presence} {background}>
        {#if extra}{@render extra(lead)}{/if}
        {#if crew.length}<span class="label crew-label">CREW</span>{/if}
        {#each crew as person (person.key)}
          <CrewRow name={person.name} hud={person.hud} />
          {#if extra}{@render extra(person)}{/if}
        {/each}
      </Card>
    </div>
  {/each}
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
  .crew-label {
    font-size: 11px;
  }
</style>
