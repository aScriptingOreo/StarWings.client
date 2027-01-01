<script>
  import Section from '../hud/Section.svelte';
  import Slide from '../hud/Slide.svelte';
  import Grip from '../hud/Grip.svelte';
  import Split from '../hud/Split.svelte';
  import Tag from '../hud/Tag.svelte';
  import Rich from '../hud/Rich.svelte';
  import NoData from './NoData.svelte';
  import ShipView from './ShipView.svelte';
  import Build from './Build.svelte';
  import Compare from './Compare.svelte';
  import Builds from './Builds.svelte';
  import { openUrl, remember, remembered } from '../lib/store.svelte.js';
  import { jump, openPlace } from '../lib/missions.svelte.js';
  import { garage } from '../lib/garage.svelte.js';
  import { copies, withCopies } from '../lib/garage.js';
  import { shipModel } from '../lib/models.js';
  import { HOW, matches } from '../lib/vehicles.js';
  import { owners } from '../lib/marks.js';
  import { shown as figure, slots } from '../lib/loadout.js';
  import { summed } from '../lib/power.js';
  import { nav } from '../lib/nav.svelte.js';

  // The list, the modules, the shops, your marks and the org's; each model when its vehicle is picked.
  const all = garage();
  let { list, parts, loading, finder, shops, fleet, org, shared } = $derived(all);
  const price = (value) => (value ? `${value.toLocaleString('en-US')} aUEC` : '–');

  // `?vehicle=aegs-gladius&build=aegs-gladius&compare=aegs-gladius,anvl-arrow` (previews)
  const preset = new URLSearchParams(location.search);
  let query = $state('');
  // '' every vehicle, 'mine' your fleet, 'org' what anyone in the org shared.
  let only = $state(remembered('vehiclesOnly', ''));
  $effect(() => remember('vehiclesOnly', only));
  let picked = $state(preset.get('vehicle') ?? remembered('vehicle', ''));
  $effect(() => remember('vehicle', picked));

  // Three slides: the list, BUILD (one vehicle's loadout) and COMPARE. Which are open, what's being
  // built, every build's picks (vehicle id -> port path -> part id) and the compared ids are remembered.
  let open = $state(remembered('vehicleSlides', { list: true, build: false, compare: false }));
  let building = $state(preset.get('build') ?? remembered('vehicleBuild', ''));
  let builds = $state(remembered('vehicleBuilds', {}));
  let compared = $state(preset.get('compare')?.split(',') ?? remembered('vehicleCompare', []));
  // The slides and which ship each shows. Loadout edits are not steps.
  nav('vehicles', () => ({ picked, open, building }), (was) => (({ picked, building } = was), Object.assign(open, was.open)));
  if (preset.get('build')) open.build = true;
  if (preset.get('compare')) open.compare = true;
  // Building takes the whole width: the list folds away, and is back when BUILD closes. Its rail opens it meanwhile.
  const showBuild = (on) => ((open.build = on), (open.list = !(on && building)));
  if (open.build) showBuild(true);
  $effect(() => remember('vehicleSlides', open));
  // Each slide's share of the width, moved between two open neighbours by the divider between them.
  const SHARES = { list: 1.1, build: 1.5, compare: 1 };
  const LEAST = 280;
  let shares = $state(remembered('vehicleShares', { ...SHARES }));
  $effect(() => remember('vehicleShares', shares));
  let widths = $state({ list: 0, build: 0, compare: 0 });
  const before = (id) => Object.keys(SHARES).slice(0, Object.keys(SHARES).indexOf(id)).findLast((one) => open[one]);
  const share2 = (left, right, part) => {
    const both = shares[left] + shares[right];
    Object.assign(shares, { [left]: both * part, [right]: both * (1 - part) });
  };
  function widen(left, right, px) {
    const room = widths[left] + widths[right];
    const least = Math.min(LEAST, room / 2);
    share2(left, right, Math.max(least, Math.min(px, room - least)) / room);
  }
  // The model's height.
  const STAGE = 420;
  let stage = $state(remembered('vehicleStage', STAGE));
  $effect(() => remember('vehicleStage', stage));
  $effect(() => remember('vehicleBuild', building));
  $effect(() => remember('vehicleBuilds', builds));
  $effect(() => remember('vehicleCompare', compared));

  let held = $derived(owners(shared, 'vehicles'));

  const KEEP = { '': () => true, mine: (vehicle) => fleet[vehicle.id], org: (vehicle) => held[vehicle.id] };
  let shown = $derived((list ?? []).filter((vehicle) => (KEEP[only] ?? KEEP[''])(vehicle) && matches(vehicle, query)));
  let chosen = $derived(list?.find((vehicle) => vehicle.id === picked) ?? shown[0] ?? null);

  // The picked vehicle's model, unpacked; null while it loads or when it has none.
  let model = $state.raw(null);
  $effect(() => {
    const vehicle = chosen;
    model = null;
    if (!vehicle?.model) return;
    shipModel(vehicle)
      .then((found) => found && chosen === vehicle && (model = { id: vehicle.id, packed: found, mesh: found.mesh }))
      .catch((error) => console.error('vehicle model', error));
  });

  const mark = (id, how) => {
    all.set(withCopies(fleet, id, how ? [how] : []));
  };
  const claimText = ([wait, least, fee]) => `${minutes(wait)} wait · expedite ${fee.toLocaleString('en-US')} aUEC (${minutes(least)})`;
  const minutes = (value) => (value < 1 ? `${Math.round(value * 60)} s` : `${Math.round(value * 10) / 10} min`);
  const metres = (value) => `${Math.round(value * 10) / 10} m`;

  let built = $derived(list?.find((vehicle) => vehicle.id === building) ?? null);
  const custom = (id) => Object.keys(builds[id] ?? {}).length > 0;
  // The picked vehicle as you built it (or stock), for its quick line.
  let quick = $derived(parts && chosen?.ports ? summed(chosen, slots(chosen, parts, builds[chosen.id] ?? {})) : null);
  const startBuild = (id) => ((building = id), showBuild(true));
  const pick = (path, id) => (builds = { ...builds, [building]: { ...(builds[building] ?? {}), [path]: id } });
  const loadBuild = (id, picks) => ((builds = { ...builds, [id]: picks }), startBuild(id));
  const toggleCompare = (id) => {
    if (compared.includes(id)) compared = compared.filter((other) => other !== id);
    else ((compared = [...compared, id]), (open.compare = true));
  };
</script>

{#if !list}
  {#if loading}<p class="dim">Loading vehicles…</p>{:else}<NoData />{/if}
{:else}
  {#snippet divider(right)}
    {@const left = before(right)}
    {#if left && open[right]}
      <Grip label="Resize the slides" size={() => widths[left]} onsize={(px) => widen(left, right, px)} onreset={() => share2(left, right, SHARES[left] / (SHARES[left] + SHARES[right]))} />
    {/if}
  {/snippet}
  <div class="slides">
    <Slide title="VEHICLES" hint="Every ship and ground vehicle in the game: its numbers, its modules, what it costs. PLEDGE or IN-GAME marks one as yours; what you own stands in FLEET." grow={shares.list} bind:width={widths.list} open={open.list} ontoggle={() => (open.list = !open.list)} count={shown.length}>
      <div class="vehicles">
      <Split id="vehicles" start={300} min={200} rest={240}>
        {#snippet first()}
        <Section title="LIST">
          <div class="filters">
            <input type="search" class="find" bind:value={query} placeholder="Ship, maker, role…" />
            <select bind:value={only}>
              <option value="">All vehicles</option>
              <option value="mine">My fleet ({Object.keys(fleet).length})</option>
              {#if org}<option value="org">Org fleet ({Object.keys(held).length})</option>{/if}
            </select>
          </div>
          <button class="act mine" title="How strong it is, import and export, sharing" onclick={() => (jump.tab = 'fleet')}>OPEN FLEET</button>
          <div class="list">
            {#each shown as vehicle (vehicle.id)}
              <button class="row" class:on={vehicle === chosen} onclick={() => (picked = vehicle.id)}>
                {#if vehicle.unreleased}<Tag text="UNRELEASED" color="var(--amber)" size={9} />{/if}
                <span class="name"><Rich text={vehicle.text.name} /></span>
                <span class="role">{vehicle.role?.name ?? ''}</span>
                {#if custom(vehicle.id)}<span class="built" title="You have a build for this one">◆</span>{/if}
                {#if held[vehicle.id]}<span class="count" title="How many the org's members own">×{held[vehicle.id].reduce((sum, owner) => sum + owner.count, 0)}</span>{/if}
                {#if fleet[vehicle.id]}{@const many = copies(fleet, vehicle.id).length}<Tag text={many > 1 ? `OWNED ×${many}` : HOW[fleet[vehicle.id]]} color="var(--green)" size={10} />{/if}
              </button>
            {:else}
              <p class="dim">{only === 'mine' ? 'Nothing marked as owned yet.' : only === 'org' ? 'Nobody in the org shared one yet.' : 'No match.'}</p>
            {/each}
          </div>
          <p class="credit">Unreleased ships: RSI's ship matrix, models through <a href="https://fleetyards.net" onclick={(event) => (event.preventDefault(), openUrl('https://fleetyards.net'))}>FleetYards</a>.</p>
        </Section>
        {/snippet}

        {#snippet second()}
        {#if chosen}
          <Section title={chosen.text.name.toUpperCase()}>
            <div class="shown">
              <div class="stage" class:empty={!chosen.model} style:height={chosen.model ? `${stage}px` : null}>
                {#key chosen.id}
                  {#if model?.id === chosen.id}
                    <ShipView mesh={model.mesh} packed={model.packed} />
                  {:else if chosen.model}
                    <p class="dim">Loading model…</p>
                  {:else if chosen.source === 'matrix'}
                    <p class="dim">Not in the game files yet: no model.</p>
                  {:else}
                    <p class="dim">No model for this one.</p>
                  {/if}
                {/key}
              </div>
              {#if chosen.model}<Grip flat label="Resize the model" size={() => stage} onsize={(px) => (stage = Math.max(262, Math.min(1200, Math.round(px))))} onreset={() => (stage = STAGE)} />{/if}
              {#if chosen.unreleased}
                <p class="note"><Tag text="UNRELEASED" color="var(--amber)" size={10} /> Not flight ready on RSI's ship matrix.</p>
              {/if}
              {#if chosen.source !== 'matrix'}
                <div class="actions">
                  <button class="act" onclick={() => startBuild(chosen.id)}>{custom(chosen.id) ? 'EDIT BUILD' : 'BUILD'}</button>
                  <button class="act compare" class:on={compared.includes(chosen.id)} onclick={() => toggleCompare(chosen.id)}>
                    {compared.includes(chosen.id) ? 'COMPARING' : 'COMPARE'}
                  </button>
                  {#if quick}
                    <span class="quick" title={custom(chosen.id) ? 'Your build' : 'Stock loadout'}>
                      <span title="What all its guns keep up, turrets too; then the pilot's"><i>DPS</i> {figure(quick.sim.total.sustained)} <i>PILOT {figure(quick.sim.seats.pilot?.sustained ?? 0)}</i></span>
                      <span><i>SHIELD</i> {figure(quick.shieldHp)}</span>
                      <span><i>HULL</i> {figure(quick.hull)}</span>
                      <span><i>SCM</i> {figure(quick.flight?.scm, 'm/s')}</span>
                      {#if quick.cargo}<span><i>CARGO</i> {figure(quick.cargo, 'SCU')}</span>{/if}
                      {#if quick.quantum?.stats?.speed}<span><i>QT</i> {figure(quick.quantum.stats.speed / 1e6, 'Mm/s')}</span>{/if}
                    </span>
                  {:else if !parts}<span class="dim">Loading modules…</span>{/if}
                </div>
              {/if}
              <dl>
                {#if chosen.career}<dt>CAREER</dt><dd>{chosen.career.name}</dd>{/if}
                {#if chosen.role}<dt>ROLE</dt><dd>{chosen.role.name}</dd>{/if}
                {#if chosen.crew}<dt>CREW</dt><dd>{chosen.crew}</dd>{/if}
                <dt>SIZE</dt><dd>{metres(chosen.size[1])} long · {metres(chosen.size[0])} wide · {metres(chosen.size[2])} high</dd>
                {#if chosen.claim}<dt>CLAIM</dt><dd>{claimText(chosen.claim)}</dd>{/if}
              </dl>
              <div class="owned">
                <span class="label">OWNED</span>
                {#if copies(fleet, chosen.id).length > 1}
                  <button class="on" title="Several are counted in FLEET" onclick={() => (jump.tab = 'fleet')}>×{copies(fleet, chosen.id).length} IN FLEET</button>
                {:else}
                  {#each Object.entries(HOW) as [how, label] (how)}
                    <button class:on={fleet[chosen.id] === how} onclick={() => mark(chosen.id, fleet[chosen.id] === how ? null : how)}>{label}</button>
                  {/each}
                {/if}
                <span class="dim">{all.sharing ? `Shared with ${org.name}` : 'Kept on this PC.'}</span>
              </div>
              <div class="buy">
                <span class="label">BUY IN GAME</span>
                {#each shops[chosen.id] ?? [] as offer, at (at)}
                  <div class="offer">
                    {#if offer.place}<button class="link" title="Show on the map" onclick={() => openPlace(offer.place)}>{offer.where}</button>{:else}<span>{offer.where}</span>{/if}
                    <span class="dim">{offer.system} · {offer.name}</span>
                    <span class="price">{offer.buy ? price(offer.buy) : ''}{offer.rent ? `${offer.buy ? ' · ' : ''}rent ${price(offer.rent)}/day` : ''}</span>
                  </div>
                {:else}
                  <span class="dim">{finder ? 'No shop sells it for aUEC (pledge store, loot or missions only).' : 'Loading shops…'}</span>
                {/each}
                {#if finder && shops[chosen.id]}<p class="credit">Shops and prices: <a href="https://uexcorp.space" onclick={(event) => (event.preventDefault(), openUrl('https://uexcorp.space'))}>UEX</a>, reported by players.</p>{/if}
              </div>
              {#if org}
                <div class="owners">
                  <span class="label">IN {org.name.toUpperCase()}</span>
                  {#each held[chosen.id] ?? [] as owner (owner.name + owner.how)}
                    <span class="owner" class:you={owner.you}>{owner.name} <i>{HOW[owner.how]}{owner.count > 1 ? ` ×${owner.count}` : ''}</i></span>
                  {:else}
                    <span class="dim">Nobody shared one.</span>
                  {/each}
                </div>
              {/if}
            </div>
          </Section>
        {/if}
        {/snippet}
      </Split>
      </div>
    </Slide>

    {@render divider('build')}
    <Slide title="BUILD" grow={shares.build} bind:width={widths.build} color="var(--cyan)" open={open.build} ontoggle={() => showBuild(!open.build)} count={built ? 1 : null}>
      {#snippet actions()}{#if built}<button class="slide-name" title="Show in VEHICLES" onclick={() => ((picked = built.id), (open.list = true))}>{built.text.name.toUpperCase()}</button>{/if}{/snippet}
      {#if parts}
        <Builds {list} {parts} {org} current={built?.ports ? { vehicle: built.id, picks: builds[built.id] ?? {} } : null} onload={loadBuild} />
      {/if}
      {#if !built}
        <p class="dim">Pick a vehicle in VEHICLES and press BUILD, or load a saved one.</p>
      {:else if !parts}
        <p class="dim">Loading modules…</p>
      {:else if !built.ports}
        <p class="dim">{list.some((vehicle) => vehicle.ports) ? 'No loadout for this one in the game files.' : "The server's data pack has no loadouts yet. They come with its next upload (Ctrl+R to sync)."}</p>
      {:else}
        <Build vehicle={built} {list} {parts} picks={builds[built.id] ?? {}} onpick={pick} onreset={() => (builds = { ...builds, [built.id]: {} })} />
      {/if}
    </Slide>

    {@render divider('compare')}
    <Slide title="COMPARE" grow={shares.compare} bind:width={widths.compare} color="var(--amber)" open={open.compare} ontoggle={() => (open.compare = !open.compare)} count={compared.length}>
      {#if parts}
        <Compare
          ids={compared}
          {list}
          {parts}
          {builds}
          onremove={(id) => (compared = compared.filter((other) => other !== id))}
          onadd={(id) => id && (compared = [...compared, id])}
          onopen={(id) => ((picked = id), (open.list = true))}
        />
      {:else}
        <p class="dim">Loading modules…</p>
      {/if}
    </Slide>
  </div>
{/if}

<style>
  .slides {
    display: flex;
    height: calc(100vh - 84px);
    min-height: 0;
  }
  .slide-name,
  .slide-name:active {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--white);
    font-size: 13px;
  }
  /* Too narrow for both side by side: the vehicle comes under a shorter list. */
  .vehicles > :global(.stacked .list) {
    max-height: 30vh;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    margin-bottom: 4px;
  }
  .find {
    flex: 1;
    min-width: 140px;
  }
  .stage.empty {
    height: 70px;
  }
  .note {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 8px 0 0;
    font-size: 13px;
    color: var(--amber);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    margin-top: 8px;
  }
  .act {
    padding: 2px 12px;
    border: 1px solid var(--cyan);
    color: var(--cyan);
  }
  .act.mine {
    margin-bottom: 4px;
  }
  .act.compare {
    border-color: var(--amber);
    color: var(--amber);
  }
  .act.compare.on {
    background: var(--orange);
    color: #000;
  }
  .quick {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
    font-size: 13px;
    color: var(--white);
  }
  .quick i {
    font-style: normal;
    color: var(--orange);
    font-size: 11px;
  }
  .credit {
    margin: 6px 0 0;
    font-size: 11px;
    color: var(--grey);
  }
  .credit a {
    color: var(--orange);
  }
  .count {
    color: var(--cyan);
    font-size: 11px;
  }
  .built {
    color: var(--cyan);
    font-size: 10px;
  }
  .buy {
    margin-top: 8px;
    font-size: 13px;
  }
  .offer {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0 8px;
    padding: 2px 0;
    border-bottom: 1px solid var(--line);
  }
  .offer .price {
    color: var(--white);
    white-space: nowrap;
  }
  .offer .dim {
    grid-column: 1 / -1;
    grid-row: 2;
    font-size: 11px;
  }
  .link {
    justify-self: start;
    text-align: left;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    font-size: 13px;
  }
  .owners {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
    margin-top: 8px;
    font-size: 13px;
  }
  .owner {
    color: var(--white);
  }
  .owner.you {
    color: var(--green);
  }
  .owner i {
    font-style: normal;
    color: var(--grey);
    font-size: 11px;
  }
  .list {
    max-height: calc(100vh - 226px);
    overflow-y: auto;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 3px 6px;
    text-align: left;
    font-size: 13px;
    border-left: 2px solid transparent;
  }
  .row:hover {
    background: rgba(255, 153, 0, 0.08);
  }
  .row.on {
    border-left-color: var(--amber);
    background: rgba(255, 196, 0, 0.12);
  }
  .row .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--white);
  }
  .row .role {
    color: var(--grey);
    font-size: 11px;
  }
  .stage {
    border: 1px solid var(--line);
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    place-items: center;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 2px 12px;
    margin: 8px 0;
    font-size: 13px;
  }
  dt,
  .label {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  dd {
    margin: 0;
    color: var(--white);
  }
  .owned {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
  }
  .owned button {
    padding: 2px 10px;
    border: 1px solid var(--orange);
    color: var(--orange);
  }
  .owned button.on {
    background: var(--orange);
    border-color: var(--orange);
    color: #000;
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
</style>
