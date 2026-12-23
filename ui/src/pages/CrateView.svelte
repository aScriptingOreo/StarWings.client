<script module>
  import { mapFile } from '../lib/store.svelte.js';

  // crates.json, fetched when the first item with crates opens and kept while the data version stands.
  let loaded = { version: -1, file: null };
  const load = (version) => {
    if (loaded.version !== version) loaded = { version, file: mapFile('crates') };
    return loaded.file;
  };
</script>

<script>
  import ShipView from './ShipView.svelte';
  import { app } from '../lib/store.svelte.js';
  import { unpack } from '../lib/site.js';

  /** What an item's loot lies in: rough models of its crates and racks (server/data/crates.py), one at a time. `ids`: likeliest first. */
  let { ids } = $props();
  const MOST = 6;

  let crates = $state.raw(null);
  $effect(() => {
    load(app.view.dataVersion)
      .then((file) => (crates = file?.crates ?? null))
      .catch(() => {}); // the places still show
  });
  let listed = $derived(ids.filter((id) => crates?.[id]).slice(0, MOST));
  let picked = $state(null);
  let shown = $derived(listed.includes(picked) ? picked : (listed[0] ?? null));

  let model = $state.raw(null);
  $effect(() => {
    const id = shown;
    model = null;
    if (id) unpack(crates[id].mesh).then((mesh) => shown === id && (model = { id, mesh, packed: crates[id].mesh })).catch((error) => console.error('crate model', error));
  });
  const metres = (size) => size.map((value) => value.toFixed(1)).join(' × ');
</script>

{#if shown}
  <div class="crates">
    <div class="names">
      {#each listed as id (id)}
        <button class:on={id === shown} aria-pressed={id === shown} onclick={() => (picked = id)}>{crates[id].name} <span>{metres(crates[id].size)} m</span></button>
      {/each}
    </div>
    <div class="stage">
      {#key shown}{#if model?.id === shown}<ShipView mesh={model.mesh} packed={model.packed} />{/if}{/key}
    </div>
  </div>
{/if}

<style>
  .crates {
    display: grid;
    grid-template-columns: minmax(120px, 1fr) minmax(160px, 1.4fr);
    align-self: stretch;
    gap: 8px;
    margin-bottom: 6px;
  }
  .names {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .names button {
    padding: 3px 8px;
    border: none;
    border-left: 3px solid var(--line);
    background: transparent;
    color: var(--white);
    text-align: left;
  }
  .names button.on {
    border-left-color: var(--cyan);
    color: var(--cyan);
  }
  .names span {
    display: block;
    color: var(--grey);
    font-size: 12px;
  }
  .stage {
    height: 190px;
    border: 1px solid var(--line);
  }
  .stage :global(.view) {
    min-height: 0;
  }
</style>
