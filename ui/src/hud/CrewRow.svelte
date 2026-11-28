<script>
  import Tag from './Tag.svelte';
  import Readout from './Readout.svelte';

  /** A crewmate folded into the card of the ship they're aboard. */
  let { name, hud } = $props();
</script>

{#if hud?.type === 'Ship'}
  <div class="crew">
    <span class="name">{name}</span>
    {#if hud.life}
      <Tag text={hud.life.toUpperCase()} color="var(--red)" />
    {:else}
      <Tag text={(hud.role ?? 'Crew').toUpperCase()} color="var(--green)" />
    {/if}
    {#if hud.crewHealth != null}
      <Readout label="HP" value={hud.crewHealth.toFixed(0)} caution={hud.crewHealth <= 20} />
    {/if}
  </div>
{/if}

<style>
  .crew {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .name {
    font-size: 14px;
  }
</style>
