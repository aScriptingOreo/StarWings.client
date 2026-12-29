<script module>
  import { mapFile } from '../lib/store.svelte.js';

  // The vehicle list and modules, fetched when the first jump is asked about and kept while the data version stands.
  let loaded = { version: -1, files: null };
  export const load = (version) => {
    if (loaded.version !== version) {
      loaded = { version, files: mapFile('vehicles').then(async (file) => file?.parts && { list: file.vehicles, parts: (await mapFile(...file.parts))?.parts }) };
    }
    return loaded.files;
  };
</script>

<script>
  import { app, remembered } from '../lib/store.svelte.js';
  import { slots, totals } from '../lib/loadout.js';
  import { flown, trip } from '../lib/quantum.js';
  import { length } from '../lib/map.js';

  /** A quantum jump of `metres` with the ship you're in, else the one last looked at in VEHICLES, as you built it there. */
  let { metres } = $props();
  let data = $state.raw(null);
  $effect(() => {
    load(app.view.dataVersion).then((files) => (data = files?.parts ? files : null)).catch(() => {});
  });
  let hud = $derived(app.view.local.hud);
  let ship = $derived(data && (flown(data.list, hud?.type === 'Ship' && hud.model) ?? data.list.find((vehicle) => vehicle.id === remembered('vehicle', null))));
  let sums = $derived(ship?.ports ? totals(ship, slots(ship, data.parts, remembered('vehicleBuilds', {})[ship.id] ?? {})) : null);
  let jump = $derived(sums?.quantum ? trip(sums.quantum.stats, sums.qtFuel, metres) : null);
  const time = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;
</script>

{#if jump}
  <span title="Straight line, without what's in the way. {ship.text.name}, {sums.quantum.text.name} drive{jump.range ? `, ${length(jump.range)} on a full tank` : ''}">
    <i>QT</i> ~{time(jump.seconds)}
    {#if jump.share}<b class:far={jump.share > 1}>{jump.share > 1 ? 'TOO FAR FOR ONE TANK' : `${Math.max(1, Math.round(jump.share * 100))}% of a tank`}</b>{/if}
  </span>
  <span class="dim">in {ship.text.name}</span>
{/if}

<style>
  i {
    color: var(--orange);
    font-style: normal;
    font-size: 12px;
  }
  b {
    color: var(--cyan);
    font-weight: 600;
  }
  .far {
    color: var(--red);
  }
  .dim {
    color: var(--grey);
  }
</style>
