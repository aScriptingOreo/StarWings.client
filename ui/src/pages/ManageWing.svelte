<script>
  import { untrack } from 'svelte';
  import { call, remembered, remember } from '../lib/store.svelte.js';
  import { WING_COLORS } from '../lib/hud.js';
  import { typed } from '../lib/move.js';

  /** Rename, recolor and delete, for admins and ops. Delete takes a second click. */
  let { wing } = $props();

  // The draft starts from the saved name; Org.svelte re-creates this when the name changes.
  let name = $state(untrack(() => wing.name));
  let deleting = $state(false);
  const edit = (change) => call('org_action', { action: { type: 'editWing', wingId: wing.id, ...change } });
  let trimmed = $derived(name.trim());
  // Open or shut is remembered per wing across restarts.
  let open = $state(remembered(`manageWing:${untrack(() => wing.id)}`, false));
  $effect(() => remember(`manageWing:${wing.id}`, open));
</script>

<details bind:open data-typed in:typed|global out:typed|global>
  <summary>MANAGE WING</summary>
  <div class="row">
    <input bind:value={name} />
    <button disabled={!trimmed || trimmed === wing.name} onclick={() => edit({ name: trimmed })}>Rename</button>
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
    {#if wing.color}<button onclick={() => edit({ color: null })}>Default</button>{/if}
  </div>
  <div class="row">
    {#if deleting}
      <span class="warn">Its pilots become unassigned.</span>
      <button onclick={() => call('org_action', { action: { type: 'deleteWing', wingId: wing.id } })}>
        Confirm delete
      </button>
      <button onclick={() => (deleting = false)}>Cancel</button>
    {:else}
      <button onclick={() => (deleting = true)}>Delete wing</button>
    {/if}
  </div>
</details>

<style>
  details {
    margin-top: 4px;
  }
  summary {
    color: var(--grey);
    font-size: 13px;
    cursor: pointer;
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
  .warn {
    color: var(--amber);
    font-size: 12px;
  }
</style>
