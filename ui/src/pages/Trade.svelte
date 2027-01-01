<script>
  // TOOLS > TRADE: which commodity to haul where. Prices are what players reported to UEX, asked of UEX by this
  // window (lib/uex.js); distances and times come from the map and your ship's quantum drive. Rules in lib/trade.js.
  import Section from '../hud/Section.svelte';
  import Search from '../hud/Search.svelte';
  import Sure from '../hud/Sure.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import Notice from '../hud/Notice.svelte';
  import Scanning from '../hud/Scanning.svelte';
  import RouteCard from './RouteCard.svelte';
  import GoodInfo from './GoodInfo.svelte';
  import { load as vehicles } from '../hud/Jump.svelte';
  import { app, liveFile, openUrl, remember, remembered } from '../lib/store.svelte.js';
  import { board } from '../lib/board.svelte.js';
  import { activeOrg } from '../lib/synced.svelte.js';
  import { groundMap } from '../lib/ground.svelte.js';
  import { slots, totals } from '../lib/loadout.js';
  import { base } from '../lib/garage.js';
  import { flown } from '../lib/quantum.js';
  import { fleetOf } from '../lib/vehicles.js';
  import { resolve } from '../lib/map.js';
  import { loadTrade } from '../lib/uex.js';
  import { ago, indexed, named, packed, priced, runs, unpacked } from '../lib/trade.js';
  import { endless } from '../lib/reveal.svelte.js';
  import { show, shown } from '../lib/move.js';
  import { nav } from '../lib/nav.svelte.js';

  let data = $state.raw(null);
  let loading = $state(true);
  $effect(() => {
    loadTrade(liveFile('finder').catch(() => null))
      .then((file) => file.goods.length && (show(), (data = indexed(file))))
      .catch((error) => console.error('trade', error))
      .finally(() => (loading = false));
  });
  let map = $derived(groundMap(app.view.dataVersion));
  let garage = $state.raw(null);
  $effect(() => {
    vehicles(app.view.dataVersion).then((files) => (garage = files?.parts ? files : null)).catch(() => {});
  });

  const preset = new URLSearchParams(location.search); // `?tool=trade&trade=goods|kept&good=Gold&hold=96&open=Gold` (previews)
  const VIEWS = [['routes', 'ROUTES'], ['goods', 'COMMODITIES'], ['kept', 'SAVED & ORG']];
  let view = $state(preset.get('trade') ?? remembered('tradeView', 'routes'));
  $effect(() => remember('tradeView', view));
  const PAGE = 24;
  let limit = $state(PAGE);
  const go = (id) => (show(), (limit = PAGE), (view = id));
  nav('trade', () => view, go);

  const USUAL = { ship: '', hold: null, budget: null, good: '', from: '', to: '', system: '', auto: false, docks: false, illegal: false, fill: false, loop: true, fresh: 7, stop: 6, sort: 'hour' };
  let asks = $state({ ...USUAL, ...remembered('tradeAsks', {}), ...(preset.has('good') && { good: preset.get('good') }), ...(preset.has('hold') && { hold: Number(preset.get('hold')) }) });
  $effect(() => remember('tradeAsks', $state.snapshot(asks)));
  nav('trade.asks', () => $state.snapshot(asks), (was) => (asks = { ...USUAL, ...was }));

  // The ship you're in, unless you picked one; its hold and quantum drive as you built it in VEHICLES.
  let hud = $derived(app.view.local.hud);
  let model = $derived(hud?.type === 'Ship' ? hud.model : null);
  let ship = $derived(garage && (garage.list.find((one) => one.id === asks.ship) ?? flown(garage.list, model) ?? garage.list.find((one) => one.id === remembered('vehicle', null))));
  let sums = $derived(ship?.ports ? totals(ship, slots(ship, garage.parts, remembered('vehicleBuilds', {})[ship.id] ?? {})) : null);
  let hold = $derived(asks.hold > 0 ? asks.hold : (sums?.cargo ?? 0));
  let owned = $derived(new Set(Object.keys(fleetOf(app.view.settings)).map(base)));
  let ships = $derived((garage?.list ?? []).filter((one) => one.ports && !one.ground).map((one) => ({ id: one.id, name: one.text.name, kind: owned.has(one.id) ? 'YOURS' : 'SHIP' })).sort((a, b) => (b.kind === 'YOURS') - (a.kind === 'YOURS')));

  let systems = $derived([...new Set(data?.shops.map((shop) => shop.system))].sort());
  let spots = $derived([...new Map(data?.shops.map((shop) => [shop.spot, { id: shop.spot, name: shop.place, kind: shop.system.toUpperCase(), terms: [shop.name] }])).values()]);
  let goodItems = $derived((data?.goods ?? []).map((good) => ({ id: good.name, name: good.name, kind: good.kind.toUpperCase(), terms: [good.code] })));
  // Where you are, when somebody trades there.
  let here = $derived.by(() => {
    const presence = app.view.local.presence;
    const at = map && presence?.placeCode && resolve(map, presence.placeCode, { jurisdiction: presence.jurisdiction });
    return at ? data?.shops.find((shop) => shop.mapId === at.id)?.spot : null;
  });

  // The rarer ones fold away; how many of them are set shows on the button.
  const RARE = ['stop', 'fresh', 'loop', 'auto', 'docks', 'illegal', 'fill'];
  let more = $state(remembered('tradeMore', false));
  $effect(() => remember('tradeMore', more));
  let set = $derived(RARE.filter((key) => (view === 'routes' || key === 'stop') && (asks[key] ?? USUAL[key]) !== USUAL[key]).length);
  let options = $derived({ ...asks, hold, budget: asks.budget ?? 0, stop: asks.stop ?? 0 });
  let found = $derived(data && hold > 0 && view === 'routes' ? runs(data, map, sums, options) : []);
  const today = (route) => priced(data, map, sums, route, options);

  // Kept on this PC; what you share goes on the org's board and stays 14 days.
  let kept = $state(remembered('tradeRoutes', []));
  $effect(() => remember('tradeRoutes', $state.snapshot(kept)));
  const isKept = (route) => kept.some((one) => packed(one) === packed(route));
  const keepIt = (route) => (kept = isKept(route) ? kept.filter((one) => packed(one) !== packed(route)) : [route, ...kept]);
  let posted = $derived(board.of('route').map((entry) => ({ entry, route: unpacked(entry.place) })).filter(({ route }) => route).sort((a, b) => b.entry.at - a.entry.at));
  const mineOut = (route) => posted.find((one) => board.mine(one.entry) && packed(one.route) === packed(route))?.entry;
  const share = (route) => {
    const out = mineOut(route);
    if (out) board.remove(out.id);
    else board.post({ kind: 'route', item: route[0][0], qty: Math.max(1, today(route).loads[0].run?.scu ?? hold), place: packed(route) });
  };

  let words = $state('');
  let listed = $derived.by(() => {
    const text = words.trim().toLowerCase();
    const best = (good) => (good.sells[0] && good.buys[0] ? good.buys[0].sell - good.sells[0].buy : -Infinity);
    return (data?.goods ?? [])
      .filter((good) => (asks.illegal || !good.illegal) && `${good.name} ${good.code} ${good.kind}`.toLowerCase().includes(text))
      .sort((a, b) => best(b) - best(a) || a.name.localeCompare(b.name));
  });
  let opened = $state(preset.get('open') ?? '');
  nav('trade.good', () => opened, (was) => (opened = was));
  let good = $derived(data?.byName.get(opened));
  const money = (value) => (value ? value.toLocaleString('en-US') : '–');
</script>

{#snippet saving(route)}
  {#if isKept(route)}<Sure on ask="FORGET IT?" onsure={() => keepIt(route)}>SAVED</Sure>{:else}<button onclick={() => keepIt(route)}>SAVE</button>{/if}
{/snippet}
{#snippet actionsOf(route)}
  {@render saving(route)}
  {#if activeOrg()}
    {#if mineOut(route)}<Sure on ask="STOP SHARING?" title="Your org sees it under SAVED & ORG for 14 days" onsure={() => share(route)}>SHARED WITH ORG</Sure>
    {:else}<button title="Your org sees it under SAVED & ORG for 14 days" onclick={() => share(route)}>SHARE WITH ORG</button>{/if}
  {/if}
{/snippet}

{#if data}
  <div class="pinned"><Section title="TRADE" hint="Players reported these prices, stock and demand; shops may have moved on since. Times are estimates: straight quantum jumps, 3 minutes per jump point and your minutes per stop. * = less than a full hold.">
    {#snippet stats()}
      {#if view === 'routes' && found.length}<span>best {found.length}</span>{:else if view === 'goods'}<span>{listed.length} commodities</span>{/if}
      <span>prices <button class="credit" title="Prices reported by players, collected by UEX" onclick={() => openUrl('https://uexcorp.space/commodities')}>UEX</button> {ago(data.taken)}</span>
    {/snippet}
    <div class="bar">
      <Tabs tabs={VIEWS} tab={view} size={12} onselect={go} />
    </div>
    {#if view !== 'goods'}
      <div class="asks">
        <div class="framed"><span>SHIP</span><Search items={ships} bind:value={() => ship?.id ?? '', (id) => ((asks.ship = id), (asks.hold = null))} placeholder="Your ship" /></div>
        <label class="framed"><span>HOLD SCU</span><input type="number" min="1" max="100000" placeholder={String(sums?.cargo ?? '')} bind:value={asks.hold} /></label>
        <label class="framed"><span>BUDGET aUEC</span><input type="number" class="money" min="0" step="10000" placeholder="any" bind:value={asks.budget} /></label>
        {#if view === 'routes'}
        {#each [['good', 'COMMODITY', goodItems, 'Any'], ['from', 'FROM', spots, 'Anywhere'], ['to', 'TO', spots, 'Anywhere']] as [key, label, items, any] (key)}
          <div class="framed">
            <span>{label}</span>
            {#key asks[key]}<Search {items} bind:value={asks[key]} placeholder={any} onenter={() => (limit = PAGE)} />{/key}
            {#if asks[key]}<button class="small" title="Any" aria-label="Clear {label.toLowerCase()}" onclick={() => (asks[key] = '')}>×</button>
            {:else if key === 'from' && here}<button class="small" onclick={() => (asks.from = here)}>HERE</button>{/if}
          </div>
        {/each}
        <label class="framed"><span>SYSTEM</span><select bind:value={asks.system}><option value="">All</option>{#each systems as system (system)}<option value={system}>Only {system}</option>{/each}</select></label>
        <label class="framed"><span>BEST BY</span><select bind:value={asks.sort}><option value="hour">Profit per hour</option><option value="profit">Profit per run</option><option value="roi">Return on money</option><option value="each">Profit per SCU</option></select></label>
        {/if}
        <button aria-expanded={more} onclick={() => (more = !more)}>{more ? '▾' : '▸'} MORE{set ? ` (${set} SET)` : ''}</button>
      </div>
    {/if}
    {#if more && view !== 'goods'}
      <div class="asks checks">
        <label class="framed" title="Landing, loading and getting away again; counted at both ends"><span>MIN PER STOP</span><input type="number" min="0" max="120" bind:value={asks.stop} /></label>
        {#if view === 'routes'}
        <label class="framed" title="Leaves out prices nobody has confirmed for longer"><span>REPORTED</span><select bind:value={asks.fresh}><option value={1}>Last day</option><option value={3}>Last 3 days</option><option value={7}>Last week</option><option value={0}>Any time</option></select></label>
        {#each [['loop', 'There and back', 'Adds the best load for the way back'], ['auto', 'Auto load only', 'Only shops that load your ship for you'], ['docks', 'Loading dock only', 'For ships too big for a pad'], ['illegal', 'Illegal goods', ''], ['fill', 'Ignore stock and demand', 'Fill the hold whatever was last reported']] as [key, label, title] (key)}
          <label {title}><input type="checkbox" bind:checked={asks[key]} /> {label}</label>
        {/each}
        {/if}
      </div>
    {/if}
    {#if view === 'goods'}
      <div class="asks checks">
        <input type="search" placeholder="Name, code or kind" aria-label="Filter commodities" bind:value={words} />
        <label><input type="checkbox" bind:checked={asks.illegal} /> Illegal goods</label>
      </div>
    {/if}
  </Section></div>

  {#if view === 'routes'}
    {#if !hold}
      <Notice text={ship ? `${ship.text.name} has no cargo hold. Pick another ship or type a hold.` : 'Pick your ship, or type how much your hold takes.'} color="var(--amber)" />
    {:else}
      <div class="tile-grid routes">
        {#each found.slice(0, limit) as run (run.id)}
          {@const route = named(run, asks.loop)}
          <RouteCard route={{ ...today(route), minutes: run.minutes, hour: run.hour }} back={asks.loop ? null : run.back} head={asks.loop && !run.back ? 'nothing to bring back' : ''} onopen={(name) => (opened = name)}>
            {#snippet actions()}{@render actionsOf(route)}{/snippet}
          </RouteCard>
        {/each}
      </div>
      {#if !found.length}<p class="dim">Nothing earns money with these settings.</p>{/if}
      {#if found.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}
    {/if}
  {:else if view === 'goods'}
    <div class="tile-grid">
      {#each listed.slice(0, limit) as one (one.name)}
        {@const [sell, buy] = [one.sells[0], one.buys[0]]}
        <article class="tile" data-plate-kind="good" in:shown|global>
          <h3><button class="open" title="Every price" onclick={() => (opened = one.name)}>{one.name}</button></h3>
          <div class="meta"><span>{one.kind}</span>{#if one.illegal}<span class="bad">ILLEGAL</span>{/if}{#if one.volatile}<span class="bad">UNSTABLE</span>{/if}</div>
          <dl>
            <dt><i class="buy"></i>BUY {sell ? `· ${sell.shop.place}` : ''}</dt><dd>{money(sell?.buy)}</dd>
            <dt><i class="sell"></i>SELL {buy ? `· ${buy.shop.place}` : ''}</dt><dd>{money(buy?.sell)}</dd>
          </dl>
          <div class="foot">{#if sell && buy}<span class:good={buy.sell > sell.buy} class="dim">{buy.sell > sell.buy ? '+' : ''}{(buy.sell - sell.buy).toLocaleString('en-US')} / SCU</span>{/if}</div>
        </article>
      {/each}
    </div>
    {#if !listed.length}<p class="dim">Nothing matches.</p>{/if}
    {#if listed.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}
  {:else}
    {#if board.error}<Notice text={board.error} color="var(--amber)" />{/if}
    <span class="label">SAVED ON THIS PC</span>
    <div class="tile-grid routes">
      {#each kept as route (packed(route))}
        <RouteCard route={today(route)} onopen={(name) => (opened = name)}>{#snippet actions()}{@render actionsOf(route)}{/snippet}</RouteCard>
      {/each}
    </div>
    {#if !kept.length}<p class="dim">Press SAVE on a route to keep it here, priced anew each time you look.</p>{/if}
    {#if activeOrg()}
      <span class="label">FROM YOUR ORG</span>
      <div class="tile-grid routes">
        {#each posted as { entry, route } (entry.id)}
          <RouteCard route={today(route)} head="by {board.mine(entry) ? 'you' : entry.author}, {ago(entry.at)}" onopen={(name) => (opened = name)}>
            {#snippet actions()}
              {@render saving(route)}
              {#if board.mine(entry) || board.data.manage}<Sure title="Off your org's list" onsure={() => board.remove(entry.id)}>TAKE DOWN</Sure>{/if}
            {/snippet}
          </RouteCard>
        {/each}
      </div>
      {#if !posted.length}<p class="dim">Nobody has shared a route yet.</p>{/if}
    {/if}
  {/if}
  {#if good}
    <GoodInfo {good} onclose={() => (opened = '')} onroute={() => ((opened = ''), (asks.good = good.name), go('routes'))} />
  {/if}
{:else if loading}
  <Scanning text="LOADING" />
{:else}
  <Notice text="UEX could not be reached for prices. Open this page again to retry." color="var(--amber)" />
{/if}

<style>
  .bar,
  .asks {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    margin-bottom: 5px;
  }
  .bar {
    justify-content: space-between;
  }
  .checks {
    align-items: center;
    font-size: 13px;
  }
  input[type='number'] {
    width: 76px;
  }
  input.money {
    width: 110px;
  }
  .small {
    padding: 2px 8px;
    font-size: 12px;
  }
  .credit {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    font-size: 12px;
    text-decoration: underline dotted;
    text-underline-offset: 2px;
  }
  .routes {
    --tall: 2;
  }
  .label {
    display: block;
    margin-top: 8px;
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  p {
    margin: 4px 0;
    font-size: 13px;
  }
  .dim {
    color: var(--grey);
  }
  .bad {
    color: var(--red);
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
  dt i {
    display: inline-block;
    width: 10px;
    height: 3px;
    margin-right: 5px;
    vertical-align: middle;
    background: var(--cyan);
  }
  dt i.sell {
    background: var(--amber);
  }
  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: auto;
    padding-bottom: 5px;
    font-size: 13px;
  }
  .good {
    color: var(--green);
  }
  .more {
    height: 1px;
  }
</style>
