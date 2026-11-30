<script>
  import Card from './Card.svelte';
  import CrewRow from './CrewRow.svelte';
  import { shipGroups } from '../lib/hud.js';
  import { appear, arrive, leave, shown, still, vanish } from '../lib/move.js';

  /**
   * One card per person, except crew aboard the same ship share the pilot's card.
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
  let groups = $derived(
    shipGroups(people).sort((a, b) => (a[0].status === 'OFFLINE') - (b[0].status === 'OFFLINE')),
  );
</script>

{#snippet card(lead, crew)}
  <Card id={lead.key} wing={lead.wing} name={lead.name} hud={lead.hud} status={lead.status} presence={lead.presence} stale={lead.stale} {background}>
    {#if extra}{@render extra(lead)}{/if}
    {#if crew.length}<span class="label crew-label">CREW</span>{/if}
    {#each crew as person (person.key)}
      <CrewRow name={person.name} hud={person.hud} />
      {#if extra}{@render extra(person)}{/if}
    {/each}
  </Card>
{/snippet}

<!-- data-key, data-plate-kind: which card, and the status plate over it while it animates (lib/move.js). -->
<div class="cards" class:column>
  {#if appearing}
    <!-- Out is local: the widget (or a visor strip copy) unmounting never lingers. -->
    {#each groups as [lead, ...crew] (lead.key)}
      <div data-key={lead.key} data-plate-kind={kind(lead)} in:appear|global={{ key: lead.key, born }} out:vanish={{ key: lead.key }}>{@render card(lead, crew)}</div>
    {/each}
  {:else}
    {#each groups as [lead, ...crew] (lead.key)}
      <div data-key={lead.key} data-plate-kind={kind(lead)} in:enter|global={{ key: lead.key }} out:exit|global={{ key: lead.key }}>
        {@render card(lead, crew)}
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
  .crew-label {
    font-size: 11px;
  }
</style>
