<script>
  import Notice from '../hud/Notice.svelte';
  import Section from '../hud/Section.svelte';
  import { search, unpacked } from '../lib/fits.js';
  import { nav } from '../lib/nav.svelte.js';
  import { liveFile, openUrl } from '../lib/store.svelte.js';

  const SOURCE = 'https://citizen-starter-guide.com/what-fits-in-star-citizen-ships/';
  const WORDS = { Y: 'fits', M: 'tight fit', N: "doesn't fit", '?': 'not known' };
  let chart = $state.raw(null);
  let failed = $state(false);
  liveFile('fits').then((file) => (file ? (chart = unpacked(file)) : (failed = true)), () => (failed = true));

  let picked = $state.raw([]);
  let query = $state(new URLSearchParams(location.search).get('fit') ?? ''); // `?fit=nova hercules` in previews
  nav('cargofit', () => picked, (next) => (picked = next));
  let found = $derived(chart && search(chart, query, picked));
  let pair = $derived(found?.named && found.ships.length === 1 && found.vehicles.length === 1 ? said(found.ships[0], found.vehicles[0]) : null);
  const said = (ship, vehicle) => ({ fit: ship.fits[vehicle.at], text: `${vehicle.name} in ${ship.name}: ${WORDS[ship.fits[vehicle.at]]}${ship.why[vehicle.at] ? `, ${ship.why[vehicle.at]}` : ''}` });

  // The chart scrolls in a box of its own, as high as what is left of the page: only so both its headings stay put.
  let top = $state(0);
  let box = $state();
  let room = $state(400);
  $effect(() => {
    top;
    if (!box) return;
    const main = box.closest('main');
    const measure = () => (room = Math.max(240, main.getBoundingClientRect().bottom - box.getBoundingClientRect().top - main.scrollTop));
    const watch = new ResizeObserver(measure);
    watch.observe(main);
    return () => watch.disconnect();
  });
  const pick = (vehicle) => (picked = picked.includes(vehicle) ? picked.filter((one) => one !== vehicle) : [...picked, vehicle]);
</script>

{#if found}
  <div class="pinned" bind:offsetHeight={top}>
    <Section title="CARGO FIT" hint="Type two names to see whether one goes in the other (pisces carrack), or press names on top to see only the ships that take them. Each is meant on its own, not all of them at once. Worked out from the sizes of the ships, so try a tight one before you rely on it.">
      {#snippet stats()}{found.ships.length} of {chart.ships.length} ships · Alpha {chart.build}, by <button class="link" onclick={() => openUrl(SOURCE)}>Citizen Starter Guide</button>{/snippet}
      <div class="legend">
        <input type="search" bind:value={query} placeholder="Two names: nova hercules" aria-label="Ship and vehicle names" />
        {#if pair}<strong class={pair.fit}>{pair.text.toUpperCase()}</strong>{/if}
        {#if found.missed.length}<span class="dim">Not in the chart: {found.missed.join(', ')}</span>{/if}
        {#each Object.entries(WORDS) as [fit, words] (fit)}<span><i class={fit}></i> {words.toUpperCase()}</span>{/each}
        {#if picked.length || query}<button onclick={() => ((picked = []), (query = ''))}>SHOW ALL SHIPS</button>{/if}
      </div>
    </Section>
  </div>

  <div class="box" bind:this={box} style:max-height="{room}px">
    <table>
      <thead>
        <tr>
          <th></th>
          {#each found.vehicles as vehicle (vehicle.at)}
            <th scope="col"><button class="vehicle" aria-pressed={picked.includes(vehicle.name)} title="Only ships that take the {vehicle.name}" onclick={() => pick(vehicle.name)}>{vehicle.name}</button></th>
          {/each}
          <th class="end"></th>
        </tr>
      </thead>
      <tbody>
        {#each found.ships as ship (ship.name)}
          <tr>
            <th scope="row" title={ship.note || null}>{ship.name}</th>
            {#each found.vehicles as vehicle (vehicle.at)}<td class:lit={picked.includes(vehicle.name)} title={said(ship, vehicle).text}><i class={ship.fits[vehicle.at]}></i></td>{/each}
          </tr>
        {:else}
          <tr><td colspan={found.vehicles.length + 1} class="dim">No ship takes that.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else}
  <Notice text={failed ? "The chart can't be reached. It needs a signed-in connection once, then it stays saved." : 'Loading the chart…'} color="var(--amber)" />
{/if}

<style>
  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 16px;
    min-height: 26px;
    font-size: 13px;
  }
  .dim {
    color: var(--grey);
  }
  input {
    width: 260px;
    max-width: 100%;
  }
  strong.Y {
    color: var(--green);
  }
  strong.M {
    color: var(--amber);
  }
  strong.N {
    color: var(--red);
  }
  .box {
    overflow: auto;
  }
  table {
    border-spacing: 0;
    font-size: 14px;
  }
  /* The whole head sticks, not each cell: a cell's own ground would cover the slanted name beside it. */
  thead {
    position: sticky;
    top: 0;
    z-index: 2;
    background: var(--background);
  }
  thead th {
    position: relative;
    min-width: 30px;
    height: 104px;
    padding: 0;
  }
  thead th:first-child,
  tbody th {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--background);
  }
  /* Room for the last name, which leans out over its column. */
  thead .end {
    min-width: 90px;
  }
  .vehicle {
    position: absolute;
    bottom: 0;
    left: 20px;
    height: 20px;
    padding: 0 6px;
    border: none;
    background: transparent;
    clip-path: none;
    color: var(--white);
    font-size: 14px;
    line-height: 20px;
    white-space: nowrap;
    transform: rotate(-45deg);
    transform-origin: 0 100%;
  }
  .vehicle:hover {
    color: var(--amber);
  }
  .vehicle[aria-pressed='true'] {
    background: var(--orange);
    color: #000;
  }
  tbody th {
    padding: 2px 14px 2px 6px;
    color: var(--white);
    font-weight: normal;
    text-align: left;
    white-space: nowrap;
  }
  tbody th,
  td {
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
  }
  .lit,
  tbody tr:hover > * {
    background: color-mix(in srgb, var(--orange) 12%, var(--background));
  }
  td {
    padding: 2px 0;
    text-align: center;
  }
  /* One box per cell, drawn by CSS: the whole chart is 13,000 of them. */
  i {
    display: inline-block;
    width: 16px;
    height: 12px;
    vertical-align: middle;
    clip-path: polygon(4px 0, 100% 0, 12px 100%, 0 100%);
  }
  i.Y {
    background: var(--green);
  }
  i.M {
    background: linear-gradient(transparent 50%, var(--amber) 50%), color-mix(in srgb, var(--amber) 35%, var(--background));
  }
  i.N {
    height: 1px;
    width: 6px;
    clip-path: none;
    background: var(--grey);
  }
  i.\? {
    clip-path: none;
    font-style: normal;
    font-size: 12px;
    line-height: 12px;
    text-align: center;
    color: var(--grey);
  }
  i.\?::before {
    content: '?';
  }
</style>
