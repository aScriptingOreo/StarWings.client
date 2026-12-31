<script>
  import Hint from '../hud/Hint.svelte';
  import Section from '../hud/Section.svelte';
  import NoData from './NoData.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import Search from '../hud/Search.svelte';
  import Scanning from '../hud/Scanning.svelte';
  import { revealer, endless } from '../lib/reveal.svelte.js';
  import Segments from '../hud/Segments.svelte';
  import BreakRock from './BreakRock.svelte';
  import Starters from '../hud/Starters.svelte';
  import { looked } from '../lib/recent.js';
  import Timers from './Timers.svelte';
  import Keybinds from './Keybinds.svelte';
  import Trade from './Trade.svelte';
  import Market from './Market.svelte';
  import { app, gameData, recall, keep, remembered, remember } from '../lib/store.svelte.js';
  import { indexed, placesOf } from '../lib/mining.js';
  import { show, shown } from '../lib/move.js';
  import { nav } from '../lib/nav.svelte.js';

  // Mining data (from the server), reloaded when a sync brings a new build.
  // `build` is a number, so this reruns only when it changes, not on every state push.
  let mining = $state(null);
  let build = $derived(app.view.dataVersion); // bumped by every sync that wrote files
  $effect(() => {
    build;
    Promise.all([gameData('mining'), gameData('crafting').catch(() => null)])
      .then(([data, crafting]) => {
        // The first load lands after the tab's print-in pass ended: print the page in now, in order.
        if (!mining && data) show();
        mining = data && indexed(named(data), crafting);
      })
      .catch((error) => console.error('game_data', error));
  });

  /** Entries the game gives no name (packs from before the script filled them): their id, tidied. */
  function named(data) {
    for (const item of [...data.elements, ...data.deposits, ...data.locations]) {
      // Same rule as the server's data pack: the id's last part, `minableelement_fps_vlklimpet` → `Vlklimpet`.
      const last = item.id.split('_').at(-1);
      item.text ??= { key: '', name: last[0].toUpperCase() + last.slice(1) };
    }
    return data;
  }

  // `?scan=9400&ore=…` fill the pickers (previews).
  const preset = new URLSearchParams(location.search);
  // One tool on screen at a time; switching prints it in like a page. (What spawns at a place is the MAP's job.)
  const TOOLS = [
    ['scan', 'SCAN'],
    ['find', 'FIND ORE'],
    ['break', 'BREAK ROCK'],
    ['ores', 'ORES'],
    ['refining', 'REFINING METHODS'],
    ['trade', 'TRADE'],
    ['market', 'MARKET'],
    ['keys', 'KEYBINDS'],
    ['timers', 'TIMERS'],
  ];
  const presetTool = preset.has('keys') ? 'keys' : preset.has('ore') ? 'find' : preset.has('scan') ? 'scan' : null;
  // A tab remembered from older versions (LOCATION, CRAFTING) opens SCAN.
  const known = (id) => (TOOLS.some(([tab]) => tab === id) ? id : 'scan');
  let tool = $state(known(preset.get('tool') ?? presetTool ?? remembered('toolsTab', 'scan')));
  $effect(() => remember('toolsTab', tool));
  // Enter or a pick in a search re-prints its results (lib/move.js `show`).
  const reveal = revealer(350);
  // Cards drawn so far: more print in as the list scrolls (waterfall); a new search starts over.
  const PAGE = 24;
  let limit = $state(PAGE);
  const replay = () => reveal.run(() => (limit = PAGE));
  const readScan = () => (looked('scan', { label: matches.length ? String(scan) : '', scan }), replay());
  const findOre = () => (looked('ore', { label: oreName ?? '', ore }), replay());
  const ORES = ['Quantainium', 'Gold', 'Bexalite', 'Taranite', 'Hadanite', 'Aphorite'];
  // Something your scanner could really show: a few rocks of one kind.
  let signals = $derived([...new Set((mining?.deposits ?? []).filter(({ modes }) => modes.includes('ship')).flatMap(({ signatures }) => signatures))].slice(0, 5).map((signature, at) => ({ label: String(signature * (at + 1)), scan: signature * (at + 1) })));
  const pick = (id) => (show(), (limit = PAGE), (tool = id));
  nav('tool', () => tool, pick);
  let strip = $state(0); // the pinned strip's height: search panels pin right under it
  const MODE_OF = { ship: 'SHIP', vehicle: 'ROC', fps: 'HAND' };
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
          if (!seen.has(key)) seen.set(key, { name: deposit.text.name, signature, count, modes: deposit.modes, holds: new Map() });
          const { holds } = seen.get(key);
          for (const part of deposit.parts) {
            const name = elements.get(part.element)?.text.name;
            if (name) holds.set(name, Math.max(holds.get(name) ?? 0, part.probability));
          }
        }
      }
    }
    return [...seen.values()].map((match) => ({ ...match, holds: [...match.holds].sort((a, b) => b[1] - a[1]).map(([name]) => name) })).sort((a, b) => a.count - b.count);
  });

  // FIND ORE: per location and mode, the chance a deposit there carries the ore.
  let ore = $state(preset.get('ore') ?? recall('toolsOre', ''));
  nav('tool.scan', () => scan, (next) => (scan = next));
  nav('tool.ore', () => ore, (next) => ((ore = next), (limit = PAGE)));
  $effect(() => keep('toolsOre', ore));
  let places = $derived.by(() => {
    return mining && oreName ? placesOf(mining, oreName) : [];
  });
</script>

<div style:--pin="{strip}px">
<div class="subtabs pinned" bind:offsetHeight={strip}><Tabs tabs={TOOLS} tab={tool} size={13} onselect={pick} /></div>
{#if tool === 'trade'}
  <Trade />
{:else if tool === 'market'}
  <Market />
{:else if tool === 'keys'}
  <Keybinds />
{:else if tool === 'timers'}
  <Timers />
{:else if !mining}
  <NoData />
{:else}
  {#if tool === 'scan'}
    <div class="pinned"><Section title="SCAN">
      <div class="row">
        <span class="label">RADAR SIGNATURE</span>
        <input type="number" min="0" step="1" placeholder="e.g. 9400" bind:value={scan} onkeydown={(event) => event.key === 'Enter' && readScan()} />
        <span class="total">{scan ? `${matches.length} fit${matches.length === 1 ? 's' : ''}` : ''}</span>
      </div>
    </Section></div>
    {#if reveal.busy}
      <Scanning height={70} />
    {:else}
      {#key reveal.round}
        <div class="tile-grid">
          {#each matches.slice(0, limit) as match (match.name + match.signature)}
            <article class="tile" data-plate-kind="signal" in:shown|global>
              <h3><span class="count">{match.count} ×</span> {match.name}</h3>
              <div class="meta"><span>{match.signature} each</span>{#each match.modes as mode (mode)}<span>{MODE_OF[mode] ?? mode}</span>{/each}</div>
              <!-- No chances: the same rock differs from place to place (FIND ORE has them). -->
              <p class="fill"><span class="label">CAN HOLD</span> {match.holds.join(', ')}</p>
            </article>
          {/each}
        </div>
        {#if scan && !matches.length}<p class="dim">No rock kind adds up to {scan}.</p>{/if}
        {#if !scan}<Starters id="scan" text="Your scanner shows a number over every signal. Type it here to see which rocks it is, and how many." examples={signals} onpick={(one) => ((scan = one.scan), readScan())} />{/if}
      {/key}
      {#if matches.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}
    {/if}

  {:else if tool === 'find'}
    <div class="pinned"><Section title="FIND ORE">
      <div class="row">
        <Search items={oreItems} bind:value={ore} onenter={findOre} placeholder="Ore, rock or refined, e.g. quanta" />
        <span class="total">{ore ? `${places.length} places` : ''}</span>
      </div>
    </Section></div>
    {#if reveal.busy}
      <Scanning height={70} />
    {:else if ore}
      {#key reveal.round}
        <p class="dim">Chance that a deposit there carries {oreName ?? 'this ore'}, best first.{#if places[0]?.rich != null}<Hint text="RICHNESS also counts how thick rocks lie, against the best place in its list." />{/if}</p>
        {#each [false, true] as space (space)}
        {@const listed = places.slice(0, limit).filter((spot) => spot.space === space)}
        {#if listed.length}<span class="label">{space ? 'IN SPACE' : 'ON THE GROUND'}</span>{/if}
        <div class="tile-grid">
          {#each listed as spot (spot.id)}
            <article class="tile" data-plate-kind="deposit" in:shown|global>
              <h3>{spot.name}</h3>
              <div class="modes">
                {#each ['SHIP', 'ROC', 'HAND'] as mode (mode)}
                  <div class="mode" class:dim={!spot.chances[mode]}>
                    <span class="label">{mode}</span>
                    <Segments value={spot.chances[mode] ? spot.chances[mode] * 100 : null} />
                    <span class="value">{spot.chances[mode] ? pct(spot.chances[mode]) : '–'}</span>
                  </div>
                {/each}
              </div>
              {#if spot.rich != null}
                <div class="rich"><span class="label">RICHNESS</span><Segments value={spot.rich * 100} /><span class="value">{spot.rich > 0.995 ? 'BEST' : `${spot.rich.toFixed(2)}× best`}</span></div>
              {/if}
            </article>
          {/each}
        </div>
        {/each}
      {/key}
      {#if places.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}
    {:else}
      <Starters id="ore" text="Pick an ore to see where it is mined, best places first, by ship, ROC or hand." examples={oreItems.filter(({ name }) => ORES.some((ore) => name.startsWith(ore))).map(({ id, name }) => ({ label: name, ore: id }))} onpick={(one) => ((ore = one.ore), findOre())} />
    {/if}

  {:else if tool === 'break'}
    <BreakRock {mining} items={oreItems} bind:ore />

  {:else if tool === 'ores'}
    <div class="tile-grid">
      {#each ores.slice(0, limit) as element (element.id)}
        <article class="tile" data-plate-kind="ore" in:shown|global>
          <h3>{element.text.name}</h3>
          <div class="meta"><span>{element.refined?.name ? `Refines to ${element.refined.name}` : 'Not refined'}</span></div>
          <dl>
            <dt>INSTABILITY</dt><dd>{element.instability}</dd>
            <dt>RESISTANCE</dt><dd>{pct(element.resistance)}</dd>
            <dt>OPTIMAL WINDOW</dt><dd>{pct(element.window)} ± {pct(element.windowRandomness)}</dd>
            <dt>EXPLOSIVE</dt><dd>{element.explosion}×</dd>
          </dl>
        </article>
      {/each}
    </div>
    {#if ores.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}

  {:else if tool === 'refining'}
    {@const processes = mining.refining.filter((process) => process.text)}
    <div class="tile-grid">
      {#each processes.slice(0, limit) as process (process.id)}
        <!-- The game's "High Yield // Low Cost // Slowest". -->
        {@const [yields, cost, speed, ...rest] = (process.detail?.name ?? '').split(' // ')}
        <article class="tile" data-plate-kind="process" in:shown|global>
          <h3>{process.text.name}</h3>
          {#if speed && !rest.length}
            <dl>
              <dt>YIELD</dt><dd>{yields.replace(/ yield$/i, '')}</dd>
              <dt>COST</dt><dd>{cost.replace(/ cost$/i, '')}</dd>
              <dt>SPEED</dt><dd>{speed.replace(/ speed$/i, '')}</dd>
            </dl>
          {:else if process.detail?.name}<p class="dim fill">{process.detail.name}</p>{/if}
        </article>
      {/each}
    </div>
    {#if processes.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}
  {/if}
{/if}
</div>

<style>
  .subtabs {
    padding: 2px 0 6px;
  }
  .total {
    margin-left: auto;
    color: var(--grey);
    font-size: 13px;
  }
  .dim {
    color: var(--grey);
  }
  .label {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .value {
    color: var(--amber);
  }
  .more {
    height: 1px;
  }
  p {
    margin: 4px 0;
    font-size: 13px;
  }
  .count {
    color: var(--amber);
  }
  .modes {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
    margin-top: 4px;
  }
  .mode {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 13px;
  }
  .rich {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 5px;
    font-size: 13px;
  }
</style>
