<script>
  import Section from '../hud/Section.svelte';
  import Slide from '../hud/Slide.svelte';
  import Tag from '../hud/Tag.svelte';
  import Rich from '../hud/Rich.svelte';
  import NoData from './NoData.svelte';
  import ShipView from './ShipView.svelte';
  import Build from './Build.svelte';
  import Compare from './Compare.svelte';
  import Builds from './Builds.svelte';
  import { app, liveFile, mapFile, openUrl, orgFleet, remember, remembered, setSettings, told } from '../lib/store.svelte.js';
  import { openPlace } from '../lib/missions.svelte.js';
  import { index } from '../lib/finder.js';
  import { unpack } from '../lib/site.js';
  import { HOW, fleetOf, hangarShips, matches, shopsFor } from '../lib/vehicles.js';
  import { owners, sharing } from '../lib/marks.js';
  import { shown as figure, slots, totals } from '../lib/loadout.js';

  // Every ship and ground vehicle (vehicles.json, server/data/vehicles.py), fetched when the page
  // first opens; each model when its vehicle is picked; every ship module (parts.json, which
  // vehicles.json names) right after the list. Owned marks live in settings (`fleet`).
  let list = $state.raw(null);
  let parts = $state.raw(null);
  let loading = $state(true);
  let version = $derived(app.view.dataVersion);
  $effect(() => {
    const now = version;
    loading = true;
    mapFile('vehicles')
      .then((file) => {
        if (now !== version) return;
        list = file?.vehicles ?? null;
        // Packs from before loadouts name no parts file: nothing to wait for.
        if (file?.parts) mapFile(...file.parts).then((pack) => now === version && (parts = pack?.parts ?? null));
        else if (file) parts = {};
      })
      .catch((error) => console.error('vehicles', error))
      .finally(() => now === version && (loading = false));
  });

  // Where each vehicle sells or rents in game: FINDER's data (UEX through our server), read when the page opens.
  let finder = $state.raw(null);
  $effect(() => {
    liveFile('finder')
      .then((data) => data?.shops && (finder = index(data)))
      .catch((error) => console.error('finder', error));
  });
  let shops = $derived(shopsFor(finder, list));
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
  if (preset.get('build')) open.build = true;
  if (preset.get('compare')) open.compare = true;
  $effect(() => remember('vehicleSlides', open));
  $effect(() => remember('vehicleBuild', building));
  $effect(() => remember('vehicleBuilds', builds));
  $effect(() => remember('vehicleCompare', compared));

  let fleet = $derived(fleetOf(app.view?.settings));

  // The org's shared fleet (server, members of this org only), read when the page opens and after each share.
  let org = $derived(app.view?.session && app.view?.activeOrg ? app.view.activeOrg : null);
  let shared = $state.raw(null);
  let shareError = $state('');
  const share = (next) =>
    orgFleet(next)
      .then((answer) => ((shared = answer), (shareError = '')))
      .catch((error) => (shareError = told(error)));
  $effect(() => {
    shared = null;
    if (org?.orgId) share(null);
  });
  let held = $derived(owners(shared, 'vehicles'));
  let sharingNow = $derived(sharing(shared));

  const KEEP = { '': () => true, mine: (vehicle) => fleet[vehicle.id], org: (vehicle) => held[vehicle.id] };
  let shown = $derived((list ?? []).filter((vehicle) => (KEEP[only] ?? KEEP[''])(vehicle) && matches(vehicle, query)));
  let chosen = $derived(list?.find((vehicle) => vehicle.id === picked) ?? shown[0] ?? null);

  // The picked vehicle's model, unpacked; null while it loads or when it has none.
  let model = $state.raw(null);
  $effect(() => {
    const vehicle = chosen;
    model = null;
    if (!vehicle?.model) return;
    mapFile(...vehicle.model)
      .then(async (file) => file?.mesh && chosen === vehicle && (model = { id: vehicle.id, packed: file.mesh, mesh: await unpack(file.mesh) }))
      .catch((error) => console.error('vehicle model', error));
  });

  const mark = (id, how) => {
    const next = { ...fleet };
    if (how) next[id] = how;
    else delete next[id];
    setSettings({ fleet: next });
    if (sharingNow) share(next);
  };
  // Fill the fleet in from an export of the player's own RSI hangar. Marks already set stay as they are.
  let imported = $state('');
  async function importHangar(event) {
    const [file] = event.currentTarget.files;
    event.currentTarget.value = '';
    if (!file) return;
    const { ids, unknown } = hangarShips(await file.text(), list);
    const fresh = ids.filter((id) => !fleet[id]);
    if (fresh.length) {
      const next = { ...fleet, ...Object.fromEntries(fresh.map((id) => [id, 'pledge'])) };
      setSettings({ fleet: next });
      if (sharingNow) share(next);
    }
    imported = ids.length
      ? `${ids.length} ${ids.length === 1 ? 'ship' : 'ships'} found, ${fresh.length} newly marked as pledged.${unknown.length ? ` Not a ship here: ${unknown.slice(0, 8).join(', ')}${unknown.length > 8 ? ` and ${unknown.length - 8} more` : ''}.` : ''}`
      : 'No ship names found in that file. Pick a JSON or CSV export of your hangar.';
  }
  const claimText = ([wait, least, fee]) => `${minutes(wait)} wait · expedite ${fee.toLocaleString('en-US')} aUEC (${minutes(least)})`;
  const minutes = (value) => (value < 1 ? `${Math.round(value * 60)} s` : `${Math.round(value * 10) / 10} min`);
  const metres = (value) => `${Math.round(value * 10) / 10} m`;

  let built = $derived(list?.find((vehicle) => vehicle.id === building) ?? null);
  const custom = (id) => Object.keys(builds[id] ?? {}).length > 0;
  // The picked vehicle as you built it (or stock), for its quick line.
  let quick = $derived(parts && chosen?.ports ? totals(chosen, slots(chosen, parts, builds[chosen.id] ?? {})) : null);
  const startBuild = (id) => ((building = id), (open.build = true));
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
  <div class="slides">
    <Slide title="VEHICLES" grow={1.1} open={open.list} ontoggle={() => (open.list = !open.list)} count={shown.length}>
      <div class="vehicles">
        <Section title="LIST">
          <div class="filters">
            <input class="find" bind:value={query} placeholder="Ship, maker, role…" />
            <select bind:value={only}>
              <option value="">All vehicles</option>
              <option value="mine">My fleet ({Object.keys(fleet).length})</option>
              {#if org}<option value="org">Org fleet ({Object.keys(held).length})</option>{/if}
            </select>
          </div>
          <label class="import" title="Pick a JSON or CSV export of your RSI hangar, made with a tool of your choice. It is read on this PC only.">
            <input type="file" accept=".json,.csv,.txt" onchange={importHangar} />
            <span>IMPORT MY HANGAR</span>
          </label>
          {#if imported}<p class="dim">{imported}</p>{/if}
          {#if org}
            <label class="check share" title="Members of {org.name} see what you marked as owned. Untick to take it back.">
              <input type="checkbox" checked={sharingNow} onchange={(event) => share(event.currentTarget.checked ? fleet : {})} />
              Share my fleet with {org.name}
            </label>
            {#if shareError}<p class="error">{shareError}</p>{/if}
          {/if}
          <div class="list">
            {#each shown as vehicle (vehicle.id)}
              <button class="row" class:on={vehicle === chosen} onclick={() => (picked = vehicle.id)}>
                {#if vehicle.unreleased}<Tag text="UNRELEASED" color="var(--amber)" size={9} />{/if}
                <span class="name"><Rich text={vehicle.text.name} /></span>
                <span class="role">{vehicle.role?.name ?? ''}</span>
                {#if custom(vehicle.id)}<span class="built" title="You have a build for this one">◆</span>{/if}
                {#if held[vehicle.id]}<span class="count" title="Members of the org who own one">×{held[vehicle.id].length}</span>{/if}
                {#if fleet[vehicle.id]}<Tag text={HOW[fleet[vehicle.id]]} color="var(--green)" size={10} />{/if}
              </button>
            {:else}
              <p class="dim">{only === 'mine' ? 'Nothing marked as owned yet.' : only === 'org' ? 'Nobody in the org shared one yet.' : 'No match.'}</p>
            {/each}
          </div>
          <p class="credit">Unreleased ships: RSI's ship matrix, through the <a href="https://star-citizen.wiki" onclick={(event) => (event.preventDefault(), openUrl('https://star-citizen.wiki'))}>Star Citizen Wiki</a>.</p>
        </Section>

        {#if chosen}
          <Section title={chosen.text.name.toUpperCase()}>
            <div class="shown">
              <div class="stage" class:empty={!chosen.model}>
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
                      <span><i>DPS</i> {figure(quick.pilotDps)}</span>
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
                {#each Object.entries(HOW) as [how, label] (how)}
                  <button class:on={fleet[chosen.id] === how} onclick={() => mark(chosen.id, fleet[chosen.id] === how ? null : how)}>{label}</button>
                {/each}
                <span class="dim">{sharingNow ? `Shared with ${org.name}` : 'Kept on this PC.'}</span>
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
                    <span class="owner" class:you={owner.you}>{owner.name} <i>{HOW[owner.how]}</i></span>
                  {:else}
                    <span class="dim">Nobody shared one.</span>
                  {/each}
                </div>
              {/if}
            </div>
          </Section>
        {/if}
      </div>
    </Slide>

    <Slide title="BUILD" grow={1.5} color="var(--cyan)" open={open.build} ontoggle={() => (open.build = !open.build)} count={built ? 1 : null}>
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
        <Build vehicle={built} {parts} picks={builds[built.id] ?? {}} onpick={pick} onreset={() => (builds = { ...builds, [built.id]: {} })} />
      {/if}
    </Slide>

    <Slide title="COMPARE" color="var(--amber)" open={open.compare} ontoggle={() => (open.compare = !open.compare)} count={compared.length}>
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
    gap: 4px;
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
  .vehicles {
    display: grid;
    grid-template-columns: minmax(240px, 320px) 1fr;
    gap: 6px;
    align-items: start;
  }
  .import {
    color: var(--amber);
    font-size: 13px;
    cursor: pointer;
  }
  .import input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .import span {
    display: inline-block;
    padding: 1px 8px;
    border: 1px solid var(--orange);
  }
  .import:focus-within span,
  .import:hover span {
    border-color: var(--amber);
    background: rgba(255, 153, 0, 0.15);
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
  .check {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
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
  .act.compare {
    border-color: var(--amber);
    color: var(--amber);
  }
  .act.compare.on {
    background: var(--amber);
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
  .share {
    margin-bottom: 4px;
  }
  .error {
    color: var(--red);
    font-size: 12px;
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
    height: min(50vh, 480px);
    border: 1px solid var(--line);
    display: grid;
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
    background: var(--green);
    border-color: var(--green);
    color: #000;
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
</style>
