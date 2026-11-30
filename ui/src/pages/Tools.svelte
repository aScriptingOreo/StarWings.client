<script>
  import Section from '../hud/Section.svelte';
  import NoData from './NoData.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import Search from '../hud/Search.svelte';
  import Scanning from '../hud/Scanning.svelte';
  import { revealer } from '../lib/reveal.svelte.js';
  import Crafting from './Crafting.svelte';
  import { app, gameData, recall, keep, remembered, remember } from '../lib/store.svelte.js';
  import { show, shown } from '../lib/move.js';

  // Mining data from the game files (scripts/datapack.py), reloaded when a sync brings a new build.
  // `build` is a number, so this reruns only when it changes, not on every state push.
  let mining = $state(null);
  let build = $derived(app.view.dataVersion); // bumped by every sync that wrote files
  $effect(() => {
    build;
    gameData('mining')
      .then((data) => (mining = data && named(data)))
      .catch((error) => console.error('game_data', error));
  });

  /** Entries the game gives no name (packs from before the script filled them): their id, tidied. */
  function named(data) {
    for (const item of [...data.elements, ...data.deposits, ...data.locations]) {
      // Same rule as datapack.py: the id's last part, `minableelement_fps_vlklimpet` → `Vlklimpet`.
      const last = item.id.split('_').at(-1);
      item.text ??= { key: '', name: last[0].toUpperCase() + last.slice(1) };
    }
    return data;
  }

  // `?scan=9400&ore=…&place=…` fill the pickers (previews).
  const preset = new URLSearchParams(location.search);
  // One tool on screen at a time; switching prints it in like a page.
  const TOOLS = [
    ['scan', 'SCAN'],
    ['find', 'FIND ORE'],
    ['location', 'LOCATION'],
    ['ores', 'ORES'],
    ['refining', 'REFINING'],
    ['craft', 'CRAFTING'],
  ];
  const presetTool = preset.has('blueprint') ? 'craft' : preset.has('ore') ? 'find' : preset.has('place') ? 'location' : preset.has('scan') ? 'scan' : null;
  let tool = $state(preset.get('tool') ?? presetTool ?? remembered('toolsTab', 'scan'));
  $effect(() => remember('toolsTab', tool));
  const MODES = { SpaceShip_Mineables: 'SHIP', GroundVehicle_Mineables: 'ROC', FPS_Mineables: 'HAND' };
  // Enter or a pick in a search re-prints its results (lib/move.js `show`).
  const reveal = revealer(350);
  const replay = () => reveal.run();
  const pct = (value) => `${Math.round(value * 100)}%`;
  let elements = $derived(new Map((mining?.elements ?? []).map((element) => [element.id, element])));
  let deposits = $derived(new Map((mining?.deposits ?? []).map((deposit) => [deposit.id, deposit])));
  let ores = $derived([...elements.values()].sort((a, b) => a.text.name.localeCompare(b.text.name)));
  // Some ores share a name across records (two "Aphorite"): one entry, and FIND ORE matches them all.
  // Omnisearch terms: an ore is also found by its rocks and refined name, a place by its ores.
  const oresIn = (deposit) => deposit?.parts.map((part) => elements.get(part.element)?.text.name).filter(Boolean) ?? [];
  let rocksOf = $derived.by(() => {
    const rocks = {};
    for (const deposit of deposits.values()) for (const ore of oresIn(deposit)) (rocks[ore] ??= new Set()).add(deposit.text.name);
    return rocks;
  });
  let oreItems = $derived([
    ...new Map(
      ores.map((element) => {
        const name = element.text.name;
        return [name, { id: element.id, name, kind: 'ORE', terms: [element.refined?.name, ...(rocksOf[name] ?? [])].filter(Boolean) }];
      }),
    ).values(),
  ]);
  let oreName = $derived(elements.get(ore)?.text.name);

  // SCAN: a cluster's radar signature is a whole number of rocks of one kind.
  let scan = $state(preset.get('scan') ?? '');
  let matches = $derived.by(() => {
    const value = Number(scan);
    if (!mining || !(value > 0)) return [];
    const seen = new Map();
    for (const deposit of mining.deposits) {
      for (const signature of deposit.signatures) {
        const count = value / signature;
        if (Number.isInteger(count) && count <= 30) {
          const key = `${deposit.text.name}|${signature}`;
          if (!seen.has(key)) seen.set(key, { name: deposit.text.name, signature, count, modes: deposit.modes });
        }
      }
    }
    return [...seen.values()].sort((a, b) => a.count - b.count);
  });

  // FIND ORE: per location and mode, the chance a deposit there carries the ore.
  let ore = $state(preset.get('ore') ?? recall('toolsOre', ''));
  $effect(() => keep('toolsOre', ore));
  let places = $derived.by(() => {
    if (!mining || !ore) return [];
    return mining.locations
      .map((location) => {
        const chances = {};
        for (const group of location.groups) {
          const mode = MODES[group.name] ?? group.name;
          let chance = 0;
          for (const { composition, share } of group.deposits) {
            const parts = deposits.get(composition)?.parts.filter((part) => elements.get(part.element)?.text.name === oreName) ?? [];
            chance += share * (1 - parts.reduce((missing, part) => missing * (1 - part.probability), 1));
          }
          if (chance > 0) chances[mode] = Math.max(chances[mode] ?? 0, chance);
        }
        return { name: location.text.name, chances, best: Math.max(0, ...Object.values(chances)) };
      })
      .filter((place) => place.best > 0)
      .sort((a, b) => b.best - a.best);
  });

  // LOCATION: what spawns where.
  let place = $state(preset.get('place') ?? recall('toolsPlace', ''));
  $effect(() => keep('toolsPlace', place));
  let field = $derived(mining?.locations.find((spot) => spot.id === place));
  let placeItems = $derived(
    (mining?.locations ?? [])
      .map((spot) => {
        const found = spot.groups.flatMap((group) => group.deposits.flatMap(({ composition }) => oresIn(deposits.get(composition))));
        return { id: spot.id, name: spot.text.name, kind: 'PLACE', terms: [...new Set(found)] };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  );

  /** A deposit's ores, likeliest first: `Copper 100%`. Some compositions list an ore twice (two % ranges): one entry each. */
  function partsOf(deposit) {
    const ores = new Map();
    for (const part of deposit.parts) {
      const seen = ores.get(part.element);
      ores.set(part.element, {
        name: elements.get(part.element)?.text.name ?? part.element,
        chance: 1 - (1 - (seen?.chance ?? 0)) * (1 - part.probability),
        min: Math.min(seen?.min ?? Infinity, part.min),
        max: Math.max(seen?.max ?? 0, part.max),
      });
    }
    return [...ores.values()]
      .sort((a, b) => b.chance - a.chance)
      .map((ore) => ({ ...ore, range: `${ore.min}–${ore.max}%` }));
  }
</script>

<div class="subtabs"><Tabs tabs={TOOLS} tab={tool} size={13} onselect={(id) => (show(), (tool = id))} /></div>
{#if tool === 'craft'}
  <Crafting />
{:else if !mining}
  <NoData />
{:else}
  {#if tool === 'scan'}
  <Section title="SCAN">
    <div class="row">
      <span class="label">RADAR SIGNATURE</span>
      <input type="number" min="0" step="1" placeholder="e.g. 9400" bind:value={scan} />
    </div>
    {#each matches as match (match.name + match.signature)}
      <div class="line">
        <span class="count">{match.count} ×</span>
        <span class="name">{match.name}</span>
        <span class="dim">{match.signature} each · {match.modes.map((mode) => ({ ship: 'SHIP', vehicle: 'ROC', fps: 'HAND' })[mode]).join(' / ')}</span>
      </div>
    {:else}
      {#if scan}<p class="dim">No rock kind adds up to {scan}.</p>{/if}
    {/each}
  </Section>

  {:else if tool === 'find'}
  <Section title="FIND ORE">
    <Search items={oreItems} bind:value={ore} onenter={replay} placeholder="Ore, rock or refined, e.g. quanta" />
    {#if reveal.busy}
      <Scanning height={70} />
    {:else}
    {#key reveal.round}
    {#if ore}
      <div in:shown>
      <table>
        <thead><tr><th>WHERE</th><th>SHIP</th><th>ROC</th><th>HAND</th></tr></thead>
        <tbody>
          {#each places as spot (spot.name)}
            <tr>
              <td>{spot.name}</td>
              {#each ['SHIP', 'ROC', 'HAND'] as mode}
                <td class:dim={!spot.chances[mode]}>{spot.chances[mode] ? pct(spot.chances[mode]) : '–'}</td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="dim">Chance that a deposit there carries this ore.</p>
      </div>
    {/if}
    {/key}
    {/if}
  </Section>

  {:else if tool === 'location'}
  <Section title="LOCATION">
    <Search items={placeItems} bind:value={place} onenter={replay} placeholder="Place or ore found there, e.g. aberdeen" />
    {#if reveal.busy}
      <Scanning height={70} />
    {:else}
    {#key reveal.round}
    {#if field}
      <div in:shown>
      {#each field.groups as group (group.name)}
        <h4>{MODES[group.name] ?? group.name}</h4>
        {#each group.deposits as { composition, share } (composition)}
          {@const deposit = deposits.get(composition)}
          {#if deposit}
            <div class="line">
              <span class="count">{pct(share)}</span>
              <span class="name">{deposit.text.name}</span>
              <span class="parts">
                {#each partsOf(deposit) as part}<span class:dim={part.chance < 0.5} title={part.range}>{part.name} {pct(part.chance)}</span>{/each}
              </span>
            </div>
          {/if}
        {/each}
      {/each}
      </div>
    {/if}
    {/key}
    {/if}
  </Section>

  {:else if tool === 'ores'}
  <Section title="ORES">
    <table>
      <thead><tr><th>ORE</th><th>REFINES TO</th><th>INSTABILITY</th><th>RESISTANCE</th><th>OPTIMAL WINDOW</th><th>EXPLOSIVE</th></tr></thead>
      <tbody>
        {#each ores as element (element.id)}
          <tr>
            <td>{element.text.name}</td>
            <td class="dim">{element.refined?.name ?? '–'}</td>
            <td>{element.instability}</td>
            <td>{pct(element.resistance)}</td>
            <td>{pct(element.window)} ± {pct(element.windowRandomness)}</td>
            <td>{element.explosion}×</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </Section>

  {:else if tool === 'refining'}
  <Section title="REFINING">
    {#each mining.refining.filter((process) => process.text) as process (process.id)}
      <div class="line">
        <span class="name">{process.text.name}</span>
        <span class="dim">{process.detail?.name ?? ''}</span>
      </div>
    {/each}
  </Section>
  {/if}
{/if}

<style>
  .subtabs {
    margin: 2px 0 6px;
  }
  .label {
    color: var(--orange);
    font-size: 13px;
  }
  .line {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin: 3px 0;
  }
  .count {
    color: var(--amber);
    min-width: 42px;
    text-align: right;
  }
  .name {
    min-width: 150px;
  }
  .parts {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 10px;
    font-size: 13px;
  }
  .dim {
    color: var(--grey);
  }
  h4 {
    margin: 8px 0 2px;
    color: var(--orange);
    font-size: 13px;
  }
  table {
    border-collapse: collapse;
    width: 100%;
    font-size: 14px;
  }
  th {
    color: var(--orange);
    font-size: 12px;
    text-align: left;
    border-bottom: 1px solid var(--line);
    padding: 2px 8px 2px 0;
  }
  td {
    padding: 2px 8px 2px 0;
    border-bottom: 1px solid rgba(255, 153, 0, 0.08);
  }
  p {
    margin: 4px 0;
    font-size: 13px;
  }
</style>
