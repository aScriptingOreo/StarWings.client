<script>
  import { untrack } from 'svelte';
  import Sure from '../hud/Sure.svelte';
  import { orgAct } from '../lib/store.svelte.js';
  import { WING_COLORS } from '../lib/hud.js';

  /** Rename, recolor and delete, for admins and ops. Delete asks first (hud/Sure.svelte). */
  let { wing } = $props();

  // The draft starts from the saved name; Org.svelte re-creates this when the name changes.
  let name = $state(untrack(() => wing.name));
  const edit = (change) => orgAct({ type: 'editWing', wingId: wing.id, ...change });
  let trimmed = $derived(name.trim());
</script>

<div class="manage">
  <div class="row">
    <input bind:value={name} />
    <button disabled={!trimmed || trimmed === wing.name} onclick={() => edit({ name: trimmed })}>RENAME</button>
  </div>
  <div class="row">
    <span class="label">COLOR</span>
    {#each WING_COLORS as hex}
      <button
        class="swatch"
        class:current={wing.color?.toUpperCase() === hex}
        style:background={hex}
        title={hex}
        aria-label="Color {hex}"
        onclick={() => edit({ color: hex })}
      ></button>
    {/each}
    {#if wing.color}<button onclick={() => edit({ color: null })}>DEFAULT</button>{/if}
  </div>
  <div class="row">
    <Sure ask="SURE? ITS PILOTS BECOME UNASSIGNED" onsure={() => orgAct({ type: 'deleteWing', wingId: wing.id })}>DELETE WING</Sure>
  </div>
</div>

<style>
  .manage {
    margin-top: 4px;
  }
  .row {
    margin: 4px 0;
  }
  input {
    width: 160px;
  }
  .swatch,
  .swatch:hover {
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
  }
  .swatch.current {
    outline: 2px solid var(--white);
    outline-offset: 2px;
  }
</style>
