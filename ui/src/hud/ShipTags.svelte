<script>
  import Tag from './Tag.svelte';

  /** State tags, only for what differs from a ship cruising normally. */
  let { ship, row = false } = $props();

  let tags = $derived.by(() => {
    const tags = [];
    const add = (text, color) => tags.push([text, color]);
    if (ship.mode) {
      const color = { SCM: 'var(--green)', NAV: 'var(--cyan)' }[ship.mode] ?? 'var(--grey)';
      add(ship.spooled ? ship.mode.toUpperCase() : `${ship.mode.toUpperCase()} SPOOLING`, color);
    }
    if (ship.kind) add(ship.kind.toUpperCase(), 'var(--grey)');
    if (ship.landed) add('LANDED', 'var(--grey)');
    if (ship.gear === 'Deployed') add('GEAR DOWN', 'var(--amber)');
    if (ship.gear === 'Moving') add('GEAR MOVING', 'var(--amber)');
    if (ship.vtol === 'Deployed') add('VTOL', 'var(--amber)');
    if (ship.vtol === 'Moving') add('VTOL MOVING', 'var(--amber)');
    if (ship.decoupled) add('DECOUPLED', 'var(--amber)');
    if (ship.cruise) add('CRUISE', 'var(--cyan)');
    if (ship.boostCritical) add('BOOST CRIT', 'var(--red)');
    else if (ship.boostEngaged) add('BOOST', 'var(--cyan)');
    if (ship.gSafeOff) add('G-SAFE OFF', 'var(--red)');
    if (ship.espOff) add('ESP OFF', 'var(--amber)');
    if (ship.doorsOpen === true) add('DOORS OPEN', 'var(--amber)');
    else if (ship.doorsLocked === false) add('UNLOCKED', 'var(--amber)');
    if (ship.lights) add('LIGHTS', 'var(--white)');
    return tags;
  });
</script>

{#if tags.length}
  <div class="tags" class:row>
    {#each tags as [text, color]}<Tag {text} {color} />{/each}
  </div>
{/if}

<style>
  .tags {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
  }
  .row {
    flex-direction: row;
  }
</style>
