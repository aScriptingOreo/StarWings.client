<script>
  import Section from '../hud/Section.svelte';
  import Notice from '../hud/Notice.svelte';
  import NoData from './NoData.svelte';
  import ItemInfo from './ItemInfo.svelte';
  import Search from '../hud/Search.svelte';
  import Rich from '../hud/Rich.svelte';
  import Scanning from '../hud/Scanning.svelte';
  import { show, shown } from '../lib/move.js';
  import { revealer, endless } from '../lib/reveal.svelte.js';
  import { app, gameData, liveFile, openUrl, remember, remembered } from '../lib/store.svelte.js';
  import { missionPack, dropsOf, openBlueprint, openDrop, openPlace } from '../lib/missions.svelte.js';
  import { plain } from '../lib/markup.js';
  import { index, lootOf, search, suggestions } from '../lib/finder.js';

  // Items from the game files, shops and prices from UEX (finder.json, which the server keeps up to
  // date: asked for each time the page opens, downloaded only when it changed). Blueprints come from CRAFTING's file, mission drops from MISSIONS'.
  let data = $state.raw(null);
  let loading = $state(true);
  let crafting = $state.raw(null);
  let version = $derived(app.view.dataVersion);
  $effect(() => {
    const now = version;
    loading = true;
    liveFile('finder')
      .then((file) => {
        if (now !== version) return;
        if (!data && file) show(); // first load: remembered chips' cards print in, in order
        data = file && index(file);
      })
      .catch((error) => console.error('finder', error))
      .finally(() => now === version && (loading = false));
    gameData('crafting')
      .then((pack) => now === version && (crafting = pack))
      .catch((error) => console.error('game_data', error));
  });
  let missions = $derived(missionPack());

  // Typed words filter; a pick from the list becomes a chip, and chips narrow together.
  const preset = new URLSearchParams(location.search); // `?find=arclight` (previews)
  let text = $state(preset.get('find') ?? '');
  let query = $state(preset.get('find') ?? '');
  let chips = $state(remembered('finderChips', []));
  $effect(() => remember('finderChips', chips));
  let only = $state(remembered('finderOnly', '')); // '', 'shop' or 'loot'
  $effect(() => remember('finderOnly', only));
  const reveal = revealer();
  const run = () => reveal.run(() => ((query = text), (limit = PAGE)));
  const addChip = ({ kind, value }) => {
    if (!chips.some((chip) => chip.kind === kind && chip.value === value)) chips = [...chips, { kind, value }];
  };
  const dropChip = (at) => ((chips = chips.filter((_, other) => other !== at)), run());

  // Cards drawn so far: more print in as the list scrolls (waterfall).
  const PAGE = 24;
  let limit = $state(PAGE);
  const SPOTS = 25; // loot rows on a card
  let asked = $derived(Boolean(query.trim() || chips.length));
  let items = $derived(data ? suggestions(data) : []);
  let found = $derived(data && asked ? search(data, query, chips, only) : []);

  /** Where else an item comes from, by name: its recipe and the missions that drop it (or its blueprint). */
  let sources = $derived.by(() => {
    const out = new Map();
    const at = (name) => {
      const key = plain(name).toLowerCase();
      if (!out.has(key)) out.set(key, { recipe: null, blueprint: null, blueprints: 0, drop: null, drops: 0 });
      return out.get(key);
    };
    for (const recipe of crafting?.blueprints ?? []) at(recipe.text.name).recipe ??= recipe.id;
    for (const mission of missions?.missions ?? []) {
      const counted = new Set();
      for (const drop of dropsOf(missions, mission)) {
        const key = `${drop.bp}:${drop.name}`;
        if (counted.has(key)) continue;
        counted.add(key);
        const source = at(drop.name);
        if (drop.bp) {
          source.blueprint ??= { kind: 'BP', value: drop.id, name: drop.name };
          source.blueprints++;
        } else {
          source.drop ??= { kind: 'ITEM', value: drop.name, name: drop.name };
          source.drops++;
        }
      }
    }
    return out;
  });
  // The item whose window is open. `?item=<name>` opens one (previews).
  let opened = $state.raw(null);
  $effect(() => {
    if (data && preset.has('item')) opened = data.items.find((item) => item.name.toLowerCase() === preset.get('item').toLowerCase()) ?? null;
  });
  const missionCount = (count) => `${count} mission${count === 1 ? '' : 's'}`;
  const price = (value) => (value ? value.toLocaleString('en-US') : '–');
  const day = (date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const detail = (item) => [item.kind, item.size != null && `Size ${item.size}`, item.grade && `Grade ${item.grade}`, item.maker && plain(item.maker.name)].filter(Boolean);
</script>

{#if data}
  <div class="pinned"><Section title="FINDER">
    <div class="filters">
      <Search {items} bind:query={text} free limit={10} onpick={addChip} onenter={run} placeholder="Item, ship, commodity, maker, place… then Enter" />
      {#each chips as chip, at (chip.kind + chip.value)}
        <button class="chip" title="Remove" onclick={() => dropChip(at)}>
          <span class="kind">{chip.kind}</span><span>{chip.value}</span><span class="x">×</span>
        </button>
      {/each}
      {#each [['shop', 'In shops only'], ['loot', 'Loot only']] as [value, label] (value)}
        <label class="check"><input type="checkbox" checked={only === value} onchange={() => ((only = only === value ? '' : value), run())} /> {label}</label>
      {/each}
      <span class="count">{asked ? `${found.length} of ${data.items.length}` : `${data.items.length} entries`}</span>
    </div>
  </Section></div>
    <p class="dim credit">
      Items: game files. Shops and prices: <button class="link" onclick={() => openUrl('https://uexcorp.space')}>UEX</button>, reported by
      players, last changed {day(new Date(data.taken * 1000))}. Prices in aUEC, commodities per SCU; each shows the day it was last reported. Loot: where
      the game files can spawn it, best odds first; NPC drops and mission spawns aren't in there.
    </p>

  {#if reveal.busy}
    <Scanning />
  {:else if asked}
    {#key reveal.round}
      <div class="grid">
        {#each found.slice(0, limit) as item (item.id)}
          {@const loot = item.looted ? lootOf(data, item, chips) : []}
          {@const source = sources.get(item.name.toLowerCase())}
          <article class="card" data-plate-kind="contract" in:shown|global>
            <header>
              <h3><button class="open" title="Full information" onclick={() => (opened = data.items[item.id])}><Rich text={item.text.name} /></button></h3>
              <div class="meta">{#each detail(item) as part, at (at)}<span>{part}</span>{/each}</div>
            </header>
            <div class="offers">
              {#if item.offers.length}
                <table>
                  <thead><tr><th>WHERE</th><th>BUY</th><th>{item.offers.some((offer) => offer.rent) ? 'RENT' : 'SELL'}</th><th></th></tr></thead>
                  <tbody>
                    {#each item.offers as offer, at (at)}
                      <tr>
                        <td>
                          {#if offer.place}
                            <button class="link" title="Show on the map" onclick={() => openPlace(offer.place)}>{offer.where}</button>
                          {:else}<span title="Not on the map">{offer.where}</span>{/if}
                          <span class="dim">{offer.system}</span>
                          <div class="dim shop">{offer.name}</div>
                        </td>
                        <td class:dim={!offer.buy}>{price(offer.buy)}</td>
                        <td class:dim={!offer.rent && !offer.sell}>{price(offer.rent || offer.sell)}</td>
                        <td class="dim day">{day(offer.date)}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              {:else if !loot.length}
                <div class="dim">No shop or loot spot known</div>
              {/if}
            </div>
            {#if loot.length}
              <div class="offers loot">
                <table>
                  <thead><tr><th>LOOT</th><th>SPOTS</th></tr></thead>
                  <tbody>
                    {#each loot.slice(0, SPOTS) as spot (spot.place)}
                      <tr>
                        <td>
                          <button class="link" title="Show on the map" onclick={() => openPlace(spot.place)}>{spot.where}</button>
                          <span class="dim">{spot.count > 1 ? `× ${spot.count} ` : ''}{spot.where === spot.system ? '' : spot.system}{spot.body ? ' · caves and unmarked sites' : ''}</span>
                        </td>
                        <td>{spot.spots}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
                {#if loot.length > SPOTS}<div class="dim">+{loot.length - SPOTS} more: add a place or system to the search</div>{/if}
              </div>
            {/if}
            {#if source}
              <footer>
                {#if source.recipe}<button class="link" onclick={() => openBlueprint(source.recipe)}>Craftable</button>{/if}
                {#if source.blueprint}<button class="link" onclick={() => openDrop(source.blueprint)}>Blueprint from {missionCount(source.blueprints)}</button>{/if}
                {#if source.drop}<button class="link" onclick={() => openDrop(source.drop)}>Reward of {missionCount(source.drops)}</button>{/if}
              </footer>
            {/if}
          </article>
        {/each}
      </div>
    {/key}
    {#if !found.length}<p class="dim">Nothing matches.</p>{/if}
    {#if found.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}
  {/if}
  {#if opened}
    {#key opened}<ItemInfo item={opened} {data} {crafting} {missions} meta={detail(opened)} onclose={() => (opened = null)} />{/key}
  {/if}
{:else if loading}
  <Scanning text="LOADING" small="読込中" />
{:else if app.view.session && app.view.dataBuild && !app.view.dataSyncing}
  <Notice text="The finder could not be downloaded, or the server has none yet. Open this page again to retry." color="var(--amber)" />
{:else}
  <NoData />
{/if}

<style>
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 6px 10px;
  }
  .chip {
    display: flex;
    align-items: baseline;
    gap: 6px;
    padding: 2px 8px;
    border: 1px solid var(--amber);
    color: var(--white);
  }
  .chip .kind {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .chip .x {
    color: var(--grey);
  }
  .chip:hover .x {
    color: var(--red);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 3px;
  }
  .count {
    margin: 3px 0 0 auto;
    color: var(--grey);
    font-size: 13px;
  }
  .dim {
    color: var(--grey);
  }
  .more {
    height: 1px;
  }
  .credit {
    padding: 0 4px 0 14px;
  }
  p {
    margin: 4px 0;
    font-size: 13px;
  }
  .link {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    text-align: left;
    text-decoration: underline dotted;
    text-underline-offset: 2px;
  }
  .link:hover {
    color: var(--white);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
    gap: 6px;
    margin-top: 3px;
  }
  /* The same card as MISSIONS: thin frame, clipped top-right corner, 3 px accent on the left. */
  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid rgba(255, 153, 0, 0.45);
    border-left: 3px solid var(--orange);
    clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%);
    padding: 6px 10px 0;
  }
  .card::after {
    content: '';
    position: absolute;
    top: 6px;
    right: -4px;
    width: 20px;
    height: 1px;
    background: rgba(255, 153, 0, 0.7);
    transform: rotate(45deg);
  }
  h3 {
    margin: 0 14px 2px 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--white);
    text-transform: uppercase;
    letter-spacing: 0.02em;
  }
  .open {
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    text-align: left;
    text-transform: inherit;
    text-decoration: underline dotted var(--orange);
    text-underline-offset: 3px;
  }
  .open:hover {
    color: var(--amber);
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 10px;
    font-size: 12px;
    color: var(--orange);
  }
  /* Every shop, scrolling past about five. */
  .offers {
    flex: 1;
    margin: 6px 0;
    max-height: 210px;
    overflow-y: auto;
    padding-right: 8px;
    font-size: 13px;
  }
  .loot {
    flex: none;
    max-height: 130px;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
  th {
    position: sticky;
    top: 0;
    background: #0e0900;
    color: var(--orange);
    font-size: 11px;
    text-align: right;
    padding: 1px 0 1px 8px;
  }
  th:first-child {
    text-align: left;
    padding-left: 0;
  }
  td {
    padding: 2px 0 2px 8px;
    border-top: 1px solid rgba(255, 153, 0, 0.12);
    text-align: right;
    vertical-align: top;
    white-space: nowrap;
    color: var(--amber);
  }
  td:first-child {
    width: 100%;
    padding-left: 0;
    text-align: left;
    white-space: normal;
    color: var(--white);
  }
  td.dim,
  td .dim {
    color: var(--grey);
  }
  .shop,
  .day {
    font-size: 12px;
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 14px;
    border-top: 1px solid var(--line);
    margin: 0 -10px;
    padding: 4px 10px 5px;
    font-size: 13px;
  }
</style>
