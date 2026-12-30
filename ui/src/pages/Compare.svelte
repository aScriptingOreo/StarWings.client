<script>
  import Tag from '../hud/Tag.svelte';
  import { ROWS, best, shown, slots } from '../lib/loadout.js';
  import { summed } from '../lib/power.js';

  /**
   * COMPARE: vehicles side by side, each as you built it (BUILD) or stock, its power dealt by us. The best value of a row
   * shows green. `list` is every vehicle, for the add picker.
   */
  let { ids, list, parts, builds, onremove, onadd, onopen } = $props();

  let columns = $derived(
    ids
      .map((id) => list.find((vehicle) => vehicle.id === id))
      .filter(Boolean)
      .map((vehicle) => ({ vehicle, built: Boolean(builds[vehicle.id] && Object.keys(builds[vehicle.id]).length), sum: summed(vehicle, slots(vehicle, parts, builds[vehicle.id] ?? {})) })),
  );
  let addable = $derived(list.filter((vehicle) => vehicle.ports && !ids.includes(vehicle.id)));
</script>

<div class="compare">
  <select class="add" value="" onchange={(event) => (onadd(event.currentTarget.value), (event.currentTarget.value = ''))}>
    <option value="">Add a vehicle…</option>
    {#each addable as vehicle (vehicle.id)}<option value={vehicle.id}>{vehicle.text.name}</option>{/each}
  </select>
  {#if columns.length}
    <table>
      <thead>
        <tr>
          <th></th>
          {#each columns as { vehicle, built } (vehicle.id)}
            <th class="ship">
              <button class="name" title="Open in VEHICLES" onclick={() => onopen(vehicle.id)}>{vehicle.text.name}</button>
              <span class="tags">
                <Tag text={built ? 'BUILD' : 'STOCK'} color={built ? 'var(--cyan)' : 'var(--grey)'} size={9} />
                <button class="x" title="Remove" onclick={() => onremove(vehicle.id)}>×</button>
              </span>
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each ROWS as [name, value, unit, better, kind] (name)}
          {#if kind === 'section'}
            <tr class="section"><th colspan={columns.length + 1}>{name}</th></tr>
          {:else}
            {@const values = columns.map(({ vehicle, sum }) => value(sum, vehicle))}
            {@const top = best(values, better)}
            <tr>
              <td class="label">{name}</td>
              {#each values as amount, index (index)}<td class="value" class:top={index === top}>{shown(amount, unit)}</td>{/each}
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="dim">Nothing to compare yet. Add vehicles here, or press COMPARE on one in VEHICLES.</p>
  {/if}
</div>

<style>
  .add {
    margin-bottom: 6px;
    max-width: 280px;
  }
  table {
    border-collapse: collapse;
    font-size: 13px;
  }
  thead th {
    position: sticky;
    top: 0;
    background: var(--background);
    z-index: 1;
  }
  .ship {
    min-width: 120px;
    padding: 2px 8px;
    text-align: right;
    vertical-align: bottom;
    font-weight: normal;
    border-bottom: 1px solid var(--line);
  }
  .name {
    display: block;
    width: 100%;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--white);
    text-align: right;
  }
  .name:hover {
    color: var(--amber);
  }
  .tags {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 6px;
  }
  .x {
    padding: 0 4px;
    border: none;
    background: transparent;
    color: var(--grey);
  }
  .x:hover {
    color: var(--red);
  }
  .section th {
    padding: 6px 0 1px;
    text-align: left;
    color: var(--orange);
    font-size: 11px;
    font-weight: normal;
    letter-spacing: 0.06em;
    border-bottom: 1px solid var(--line);
  }
  td {
    padding: 1px 8px 1px 0;
  }
  .label {
    color: var(--grey);
    white-space: nowrap;
  }
  .value {
    color: var(--white);
    text-align: right;
    padding-left: 8px;
  }
  .value.top {
    color: var(--green);
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
</style>
