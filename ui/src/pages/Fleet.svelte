<script>
  import Section from '../hud/Section.svelte';
  import Search from '../hud/Search.svelte';
  import ShipIcon from '../hud/ShipIcon.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import Tag from '../hud/Tag.svelte';
  import NoData from './NoData.svelte';
  import Lineup from './Lineup.svelte';
  import { app, remembered, remember, saveFleet, setSettings, told } from '../lib/store.svelte.js';
  import { garage } from '../lib/garage.svelte.js';
  import { JOBS, colorOf, copies, counts, flagOf, fleetYards, hangarShips, jobsOf, merged, nextHow, pooled, short, strengths, summed, valued, withCopies, withFlag } from '../lib/garage.js';
  import { shown as figure } from '../lib/loadout.js';
  import { plain } from '../lib/markup.js';
  import { HOW, matches } from '../lib/vehicles.js';
  import { openVehicle } from '../lib/missions.svelte.js';
  import { nav } from '../lib/nav.svelte.js';
  import { endless } from '../lib/reveal.svelte.js';
  import { show, shown as printed } from '../lib/move.js';

  /**
   * FLEET: your hangar, and what the org's members shared of theirs: how strong it is, what it can do and
   * every ship in it, coloured by class: yours as cards, the org's parked in 3D, a lane per member or all as one fleet. Yours counts ships as you built them in VEHICLES, the org's as they come.
   */
  const all = garage();
  let { list, parts, lows, loading, finder, shops, dollars, org, shared } = $derived(all);

  const asked = new URLSearchParams(location.search);
  let picked = $state(asked.get('of') ?? remembered('fleetOf', 'mine'));
  $effect(() => remember('fleetOf', picked));
  let whose = $derived(org ? picked : 'mine');
  let sort = $state(remembered('fleetSort', 'power'));
  $effect(() => remember('fleetSort', sort));
  let stands = $state(remembered('fleetHall', 'count')); // how the org's hall is sorted
  $effect(() => remember('fleetHall', stands));
  let job = $state(null); // only what does this job
  let member = $state(null); // only this member's ships (org)
  let query = $state('');
  nav('fleet', () => ({ picked, job, member, stands }), (was) => ({ picked, job, member, stands } = was));

  let byId = $derived(new Map((list ?? []).map((vehicle) => [vehicle.id, vehicle])));
  let stock = $derived(list && parts ? strengths(list, parts) : null);
  let built = $derived(list && parts ? strengths(list, parts, remembered('vehicleBuilds', {})) : null);
  let strengthOf = $derived(whose === 'mine' ? built : stock);

  let members = $derived(shared?.members ?? []);
  // Every ship on show as one fleet.
  let fleet = $derived(whose === 'mine' ? all.fleet : pooled((member ? members.filter((one) => one.discordId === member) : members).map(({ vehicles }) => vehicles)));
  let sum = $derived(strengthOf ? summed(fleet, byId, strengthOf) : null);
  let table = $derived(
    stock
      ? members
          .map((one) => {
            const own = summed(one.vehicles, byId, stock);
            const best = [...counts(one.vehicles).keys()].filter((id) => byId.has(id)).sort((a, b) => (stock(b)?.power ?? 0) - (stock(a)?.power ?? 0))[0];
            return { ...one, own, usd: pledged(one.vehicles).total, auec: bought(one.vehicles).total, best: byId.get(best)?.text.name ?? '' };
          })
          .sort((a, b) => b.own.power - a.own.power)
      : [],
  );
  let strongest = $derived(Math.max(1, ...table.map(({ own }) => own.power)));

  // The cheapest a shop sells it for, in aUEC.
  const priceOf = (id) => Math.min(...(shops[id] ?? []).map((offer) => offer.buy).filter(Boolean));
  // Each ship in the money it was got for.
  const pledged = (fleet) => valued(fleet, 'pledge', (id) => dollars[id], byId);
  const bought = (fleet) => valued(fleet, 'auec', priceOf, byId);
  let lacking = $derived(sum?.ships ? JOBS.filter(([name]) => !sum.jobs[name]).map(([name]) => name) : []);
  let flagship = $derived(flagOf(all.fleet));
  let worth = $derived(bought(fleet));
  let store = $derived(pledged(fleet));
  const usd = (value) => `$${Math.round(value).toLocaleString('en-US')}`;

  const SORTS = {
    power: ['Power', (a, b) => (strengthOf(b.id)?.power ?? -1) - (strengthOf(a.id)?.power ?? -1)],
    cargo: ['Cargo', (a, b) => (strengthOf(b.id)?.cargo ?? -1) - (strengthOf(a.id)?.cargo ?? -1)],
    length: ['Length', (a, b) => (b.vehicle.size?.[1] ?? 0) - (a.vehicle.size?.[1] ?? 0)],
    count: ['How many', (a, b) => b.count - a.count],
    name: ['Name', (a, b) => a.vehicle.text.name.localeCompare(b.vehicle.text.name)],
  };
  let ships = $derived(
    strengthOf && whose === 'mine'
      ? [...counts(fleet)]
          .map(([id, count]) => ({ id, count, vehicle: byId.get(id) }))
          .filter(({ vehicle }) => vehicle && (!job || jobsOf(vehicle).includes(job)) && matches(vehicle, query))
          .sort((a, b) => (SORTS[sort] ?? SORTS.power)[1](a, b) || SORTS.name[1](a, b))
          // A card for those pledged and one for those bought in game.
          .flatMap(({ id, vehicle }) => {
            const hows = copies(fleet, id);
            return Object.keys(HOW).filter((how) => hows.includes(how)).map((how, at) => ({ id, vehicle, how, first: !at, owned: hows.filter((one) => one === how).length }));
          })
      : [],
  );
  // The org's floor (Lineup.svelte), every ship on its own: a lane per member, side by side with the big ships in the back or whoever
  // is strongest first, each with their flagship on show (the one they picked, else the biggest of three or more); or
  // all as one fleet, the biggest its flagship.
  const HALL = { count: 'Members, big ships in the back', power: 'Members, strongest first', org: 'One fleet, by size' };
  const most = ({ size }) => Math.max(...size);
  const biggest = (ships) => ships.toSorted((a, b) => most(b) - most(a))[0]?.id ?? null;
  const reach = ({ ships }) => Math.max(0, ...ships.map(most));
  let people = $derived(
    table
      .filter((one) => !member || one.discordId === member)
      .map((one) => ({
        id: one.discordId,
        name: one.name,
        note: `${ship(one.own.ships)} · ${times(one.own.power)}×${one.usd ? ` · ${usd(one.usd)}` : ''}${one.auec ? ` · ${figure(one.auec)} aUEC` : ''}`,
        ships: [...counts(one.vehicles)].flatMap(([id, count]) => {
          const vehicle = byId.get(id);
          return vehicle?.size && (!job || jobsOf(vehicle).includes(job)) && matches(vehicle, query) ? Array(count).fill(vehicle) : [];
        }),
      }))
      .map((one) => ({ ...one, flag: flagOf(members.find(({ discordId }) => discordId === one.id).vehicles) ?? (one.ships.length > 2 ? biggest(one.ships) : null) })),
  );
  let lanes = $derived.by(() => {
    if (stands === 'power') return people;
    if (stands === 'count') return people.toSorted((a, b) => reach(a) - reach(b) || a.ships.length - b.ships.length);
    const ships = people.flatMap((one) => one.ships.map((vehicle) => ({ vehicle, owner: { id: one.id, name: one.name } })));
    return [{ id: null, name: member ? people[0]?.name : org?.name, note: ship(ships.length), flag: biggest(ships.map(({ vehicle }) => vehicle)), ships }];
  });
  const PAGE = 24;
  let limit = $state(PAGE);
  $effect(() => {
    [whose, job, member, query, sort];
    limit = PAGE;
  });
  const switched = (id) => (show(), (picked = id), (member = null), (job = null));

  // Owned ones up and down, by how they were bought.
  const step = (id, how, by) => {
    const mine = copies(all.fleet, id);
    if (by > 0) mine.push(how);
    else mine.splice(mine.lastIndexOf(how), 1);
    all.set(withCopies(all.fleet, id, mine));
    if (by > 0) wish(id, false);
  };
  // Ships you want: in your settings only, the org never gets them.
  let wishes = $derived((app.view.settings.wishlist ?? []).filter((id) => byId.has(id)));
  const wish = (id, on) => {
    const now = app.view.settings.wishlist ?? [];
    if (now.includes(id) !== on) setSettings({ wishlist: on ? [...now, id] : now.filter((one) => one !== id) });
  };
  let wished = $state('');
  let wishful = $state(remembered('fleetWishes', false)); // the list folds, its totals stay on the title line
  $effect(() => remember('fleetWishes', wishful));
  let wishing = $derived({ usd: wishes.reduce((sum, id) => sum + (dollars[id] ?? 0), 0), auec: wishes.map(priceOf).filter(Number.isFinite).reduce((sum, price) => sum + price, 0) });
  let choices = $derived((list ?? []).map((vehicle) => ({ id: vehicle.id, name: vehicle.text.name, kind: vehicle.role?.name, terms: [vehicle.role?.name, vehicle.career?.name].filter(Boolean) })));
  let typed = $state('');

  let note = $state('');
  let bad = $state(false);
  const say = (text, error = false) => ((note = text), (bad = error));
  const ship = (count) => `${count} ship${count === 1 ? '' : 's'}`;
  async function read(event) {
    const [file] = event.currentTarget.files;
    event.currentTarget.value = '';
    if (!file) return;
    const found = hangarShips(await file.text(), list);
    if (found.owners.length > 1) return say(`That is a whole fleet's export (${found.owners.length} owners). Export your own hangar instead.`, true);
    if (!found.ships.length) return say('No ship names found in that file. Pick a JSON or CSV export of your hangar.', true);
    const next = merged(all.fleet, found.ships);
    if (next.added) all.set(next.fleet);
    const { unknown } = found;
    say(`${ship(found.ships.length)} in the file, ${next.added} new here.${unknown.length ? ` Not a ship here: ${unknown.slice(0, 8).join(', ')}${unknown.length > 8 ? ` and ${unknown.length - 8} more` : ''}.` : ''}`);
  }
  const write = () => saveFleet(fleetYards(all.fleet, list)).then((where) => say(`Saved ${where}. FleetYards reads it under Hangar > Import.`)).catch((error) => say(told(error), true));

  /** What a ship's sign in the hall says. */
  const facts = (vehicle) => {
    const one = stock(vehicle.id);
    const name = short(vehicle.text.name);
    const metres = (value) => `${figure(value)} m`;
    return {
      name,
      maker: plain(vehicle.text.name).trim().slice(0, -name.length).trim(),
      role: vehicle.role?.name ?? '',
      power: one ? `${times(one.power)}×` : '',
      stats: one
        ? [['DPS', figure(one.dps)], ['SHIELD', figure(one.shield)], ['HULL', figure(one.hull)], ['CREW', String(one.crew)], one.scm ? ['SCM', `${figure(one.scm)} m/s`] : ['LENGTH', metres(vehicle.size[1])], one.cargo ? ['SCU', figure(one.cargo)] : null].filter(Boolean)
        : [['LENGTH', metres(vehicle.size[1])], ['WIDTH', metres(vehicle.size[0])], ['HEIGHT', metres(vehicle.size[2])], ...(vehicle.crew ? [['CREW', String(vehicle.crew)]] : [])],
    };
  };
  const FACING = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const LOOK = { yaw: -Math.PI * 0.8, pitch: 0.42 };
  const times = (value) => (value >= 100 ? Math.round(value).toLocaleString('en-US') : value.toFixed(1));
  const POWER = "Counted in stock Aegis Gladiuses: the root of all guns' damage per second times hull and shield. It says nothing about speed, range or pilots.";
</script>

{#if !list}
  {#if loading}<p class="dim">Loading vehicles…</p>{:else}<NoData />{/if}
{:else}
  <div class="bar">
    {#if org}<Tabs tabs={[['mine', 'MY HANGAR'], ['org', `${org.name.toUpperCase()} FLEET`]]} tab={whose} size={13} onselect={switched} />{/if}
    {#if sum}{@render tools()}{/if}
    {#if !sum?.ships}<span class="spacer"></span>{@render files()}{/if}
  </div>
  {#if note}<p class="note" class:bad>{note}</p>{/if}
  {#if all.shareError}<p class="note bad">{all.shareError}</p>{/if}

  {#if !sum}
    <p class="dim">Loading modules…</p>
  {:else}
    {#if whose === 'org' && sum.ships}
      {#if people.some(({ ships }) => ships.length)}
        <Lineup people={lanes} {info} {facts} {lows} filter="{member}|{job}|{query}" sort={stands} beside={stands === 'count'} onperson={(id) => id && (member = member === id ? null : id)} />
      {:else}<p class="dim">Nothing matches.</p>{/if}
    {/if}
    {#if sum.ships}
      <Section title="STRENGTH" actions={files} hint={[POWER, lacking.length && `Nothing here for: ${lacking.join(', ').toLowerCase()}.`, sum.unknown && `${ship(sum.unknown)} without numbers yet (not in the game files): counted, but not in the totals.`].filter(Boolean).join('\n\n')}>
        <div class="figures">
          <div class="figure main" title={POWER}><b>{times(sum.power)}<i>×</i></b><span>STOCK GLADIUS POWER</span></div>
          <div class="figure"><b>{sum.ships}</b><span>{sum.ships === 1 ? 'SHIP' : 'SHIPS'}</span></div>
          <div class="figure" title="Every gun, turrets included"><b>{figure(sum.dps)}</b><span>DPS</span></div>
          <div class="figure"><b>{figure(sum.hp)}</b><span>HULL + SHIELD</span></div>
          <div class="figure"><b>{figure(sum.cargo)}</b><span>SCU CARGO</span></div>
          <div class="figure" title="To man every seat at once"><b>{sum.crew}</b><span>CREW SEATS</span></div>
          <div class="figure" title="Ships marked IN-GAME, at the cheapest shop for each (UEX).{worth.unsold ? ` ${worth.unsold} no shop sells.` : ''}"><b>{finder ? figure(worth.total) : '…'}</b><span>aUEC, BOUGHT IN GAME{worth.unsold ? ` · ${worth.unsold} NOT SOLD` : ''}</span></div>
          <div class="figure" title="Ships marked PLEDGE, at the RSI store's standard price, no warbond (UEX).{store.unsold ? ` ${store.unsold} were never sold for dollars.` : ''}"><b>{finder ? usd(store.total) : '…'}</b><span>USD, PLEDGED{store.unsold ? ` · ${store.unsold} NOT SOLD` : ''}</span></div>
        </div>
      </Section>
    {/if}

    {#if whose === 'org'}
      <Section title="MEMBERS">
        {#snippet stats()}{members.length} SHARING{/snippet}
        <div class="members">
          {#each table as one (one.discordId)}
            <button class="member" aria-pressed={member === one.discordId} title="Show only theirs" onclick={() => (member = member === one.discordId ? null : one.discordId)}>
              <span class="who">{one.name}</span>
              <span class="track"><span style:width="{(one.own.power / strongest) * 100}%"></span></span>
              <b title={POWER}>{times(one.own.power)}×</b>
              <span class="dim">{ship(one.own.ships)}</span>
              <span class="best">{one.best}</span>
            </button>
          {:else}
            <p class="dim">{shared ? 'Nobody shared their ships yet.' : 'Loading…'}</p>
          {/each}
        </div>
      </Section>
    {/if}

    {#if whose === 'mine'}
      <Section title="WISHLIST" accent="var(--cyan)" open={wishful} ontoggle={() => (wishful = !wishful)} hint="Ships you want. Only you see them: they are never shared with an org and count in no total. Got one? PLEDGE or IN-GAME moves it to your hangar.">
        {#snippet stats()}{#if wishes.length}{ship(wishes.length)}{wishing.usd ? ` · ${usd(wishing.usd)}` : ''}{wishing.auec ? ` · ${figure(wishing.auec)} aUEC` : ''} · PRICES UEX{/if}{/snippet}
        <div class="add"><Search items={choices.filter(({ id }) => !wishes.includes(id))} bind:query={wished} free placeholder="Wish for a ship" onpick={(item) => wish(item.id, true)} /></div>
        {#if wishes.length}
          <div class="tile-grid">
            {#each wishes as id (id)}
              {@const vehicle = byId.get(id)}
              <article class="tile" style:border-left-color={colorOf(vehicle)} in:printed|global>
                <div class="picture">{#if vehicle.model}<ShipIcon {vehicle} axes={FACING} {...LOOK} size={104} color={colorOf(vehicle)} />{/if}</div>
                <div class="text">
                  <h3><button class="open" title="Open in VEHICLES" onclick={() => openVehicle(id)}>{vehicle.text.name}</button></h3>
                  <div class="meta"><span style:color={colorOf(vehicle)}>{vehicle.role?.name ?? ''}</span>{#if vehicle.unreleased}<Tag text="UNRELEASED" color="var(--amber)" size={9} />{/if}</div>
                  <div class="numbers">
                    <span title="RSI's store, standard price"><i>USD</i> {dollars[id] ? usd(dollars[id]) : '--'}</span>
                    <span title="Cheapest shop in game"><i>aUEC</i> {Number.isFinite(priceOf(id)) ? figure(priceOf(id)) : '--'}</span>
                  </div>
                  <div class="steps">
                    <span class="ways">{#each Object.entries(HOW) as [way, label] (way)}<button title="Got it: into your hangar" onclick={() => step(id, way, 1)}>{label}</button>{/each}</span>
                    <button class="flag" onclick={() => wish(id, false)}>REMOVE</button>
                  </div>
                </div>
              </article>
            {/each}
          </div>
        {/if}
      </Section>
    {/if}

    {#if whose === 'mine' && !sum.ships}
      <p class="dim">Your hangar is empty here. Add your ships above, or IMPORT a hangar export: FleetYards, Star Citizen Hangar XPLORer and the SC Hangar Extension all work.</p>
    {/if}
    <div class="tile-grid">
      {#each ships.slice(0, limit) as { id, vehicle, how, first, owned } (`${id} ${how}`)}
        {@const one = strengthOf(id)}
        <article class="tile" style:border-left-color={colorOf(vehicle)} in:printed|global>
          <div class="picture">{#if vehicle.model}<ShipIcon {vehicle} axes={FACING} {...LOOK} size={104} color={colorOf(vehicle)} />{/if}</div>
          <div class="text">
            <h3><button class="open" title="Open in VEHICLES" onclick={() => openVehicle(id)}>{vehicle.text.name}</button></h3>
            <div class="meta"><span style:color={colorOf(vehicle)}>{vehicle.role?.name ?? ''}</span>{#if vehicle.unreleased}<Tag text="UNRELEASED" color="var(--amber)" size={9} />{/if}</div>
            <div class="numbers">
              {#if one}
                <span title={POWER}><i>POWER</i> {times(one.power)}×</span>
                <span><i>DPS</i> {figure(one.dps)}</span>
                {#if one.cargo}<span><i>SCU</i> {figure(one.cargo)}</span>{/if}
              {:else}<span class="dim">No numbers yet</span>{/if}
            </div>
            <div class="steps">
              <span class="ways">
                {#each Object.entries(HOW) as [way, label] (way)}
                  <button aria-pressed={way === how} title="How you got it. Have one of each? Add the ship again." onclick={() => way !== how && all.set(withCopies(all.fleet, id, copies(all.fleet, id).map((one) => (one === how ? way : one))))}>{label}</button>
                {/each}
              </span>
              <span class="step"><button aria-label="One less" title={owned > 1 ? 'One less' : 'Take it out of your hangar'} onclick={() => step(id, how, -1)}>−</button><b>{owned}</b><button aria-label="One more" onclick={() => step(id, how, 1)}>+</button></span>
              {#if org && first}<button class="flag" aria-pressed={flagship === id} title="Your showpiece in the {org.name} fleet: it stands apart from your other ships, its side to the viewer" onclick={() => all.set(withFlag(all.fleet, flagship === id ? null : id))}>FLAGSHIP</button>{/if}
            </div>
          </div>
        </article>
      {/each}
    </div>
    {#if ships.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}
    {#if whose === 'mine' && sum.ships && !ships.length}<p class="dim">Nothing matches.</p>{/if}
  {/if}
{/if}

<!-- Sharing, importing, exporting: on STRENGTH's title line, or in the bar while the hangar is empty. -->
{#snippet files()}
    {#if org}
      <label title="Members of {org.name} see what you own, and each ship you add or remove. Untick to take it back and keep it to yourself.">
        <input type="checkbox" checked={all.sharing} onchange={(event) => all.share(event.currentTarget.checked)} />
        Share mine with {org.name}
      </label>
    {/if}
    {#if whose === 'mine'}
      <label class="file" title="FleetYards, Star Citizen Hangar XPLORer or the SC Hangar Extension: any JSON or CSV that names ships. Read on this PC only.">
        <input type="file" accept=".json,.csv,.txt" onchange={read} />
        <span>IMPORT</span>
      </label>
      <button disabled={!Object.keys(all.fleet).length} title="A file FleetYards imports, saved to your Downloads" onclick={write}>EXPORT</button>
    {/if}
{/snippet}
{#snippet tools()}
    {#if whose === 'mine'}
      <div class="add"><Search items={choices} bind:query={typed} free placeholder="Add a ship you own" onpick={(item) => step(item.id, nextHow(all.fleet, item.id), 1)} /></div>
    {/if}
    {#if sum.ships}
      <input type="search" class="filter" bind:value={query} placeholder="Filter: ship, maker, role" aria-label="Filter ships" />
      {#if whose === 'mine'}<label class="framed"><span>SORT</span><select bind:value={sort}>{#each Object.entries(SORTS) as [id, [name]] (id)}<option value={id}>{name}</option>{/each}</select></label>
      {:else}<label class="framed"><span>SORT</span><select bind:value={stands}>{#each Object.entries(HALL) as [id, name] (id)}<option value={id}>{name}</option>{/each}</select></label>{/if}
      <span class="jobs">{#each JOBS.filter(([name]) => sum.jobs[name] || job === name) as [name, , color] (name)}<button class="job" style:--c={color} aria-pressed={job === name} title={job === name ? 'Show all' : 'Show only these'} onclick={() => (job = job === name ? null : name)}>{name} <b>{sum.jobs[name] ?? 0}</b></button>{/each}</span>
      {#if member}<button class="chip" title="Show all" onclick={() => (member = null)}>{members.find((one) => one.discordId === member)?.name} ×</button>{/if}
    {/if}
{/snippet}
{#snippet info(vehicle, { name })}
  {@const one = strengthOf(vehicle.id)}
  <b class="ship">{vehicle.text.name}</b>
  <div class="dim">{name} · <span style:color={colorOf(vehicle)}>{vehicle.role?.name ?? 'Ship'}</span>{#if vehicle.unreleased}&nbsp;<Tag text="UNRELEASED" color="var(--amber)" size={9} />{/if}</div>
  <div class="dim">{vehicle.size.map((value) => figure(value)).join(' × ')} m{dollars[vehicle.id] ? ` · ${usd(dollars[vehicle.id])}` : ''}</div>
  <div class="numbers">
    {#if one}
      <span><i>POWER</i> {times(one.power)}×</span><span><i>DPS</i> {figure(one.dps)}</span>{#if one.cargo}<span><i>SCU</i> {figure(one.cargo)}</span>{/if}
    {:else}<span class="dim">No numbers yet</span>{/if}
  </div>
{/snippet}

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    margin-bottom: 5px;
  }
  .spacer {
    flex: 1;
  }
  .file {
    position: relative;
    color: var(--amber);
    cursor: pointer;
  }
  .file input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  .file span {
    display: inline-block;
    padding: 1px 10px;
    border: 1px solid var(--orange);
  }
  .file:hover span,
  .file:focus-within span {
    border-color: var(--amber);
    background: rgba(255, 153, 0, 0.15);
  }
  .note {
    margin: 0 0 5px;
    color: var(--green);
    font-size: 13px;
  }
  .note.bad {
    color: var(--red);
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
  .ship {
    font-size: 15px;
    color: var(--white);
  }
  p.dim {
    margin: 4px 0;
  }
  .figures {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 28px;
  }
  .figure {
    display: flex;
    flex-direction: column;
  }
  .figure b {
    font-size: 26px;
    line-height: 1.1;
    font-weight: 600;
    color: var(--white);
  }
  .figure.main b {
    color: var(--green);
  }
  .figure.main i {
    font-style: normal;
    font-size: 18px;
  }
  .figure span,
  .numbers i {
    color: var(--orange);
    font-size: 12px;
    font-style: normal;
  }
  .jobs {
    display: flex;
    flex: 1 1 400px;
    flex-wrap: wrap;
    gap: 3px;
  }
  .job,
  .job:active:not(:disabled) {
    padding: 1px 6px;
    border: 1px solid color-mix(in srgb, var(--c) 45%, transparent);
    border-left: 3px solid var(--c);
    background: transparent;
    color: var(--c);
    font-size: 12px;
  }
  .job:hover:not(:disabled) {
    background: color-mix(in srgb, var(--c) 18%, transparent);
  }
  .job b {
    color: var(--white);
  }
  .job[aria-pressed='true']:not(:disabled) {
    border-color: var(--c);
    background: var(--c);
    color: #0b0b0b;
  }
  .job[aria-pressed='true'] b {
    color: inherit;
  }
  .track {
    grid-column: 1 / -1;
    height: 4px;
    background: color-mix(in srgb, var(--orange) 16%, transparent);
  }
  .track span {
    display: block;
    height: 100%;
    background: var(--orange);
  }
  .member[aria-pressed='true'] {
    border-color: var(--amber);
    background: rgba(255, 196, 0, 0.14);
  }
  .members {
    max-height: 210px;
    overflow-y: auto;
  }
  .member,
  .member:active:not(:disabled) {
    display: grid;
    grid-template-columns: minmax(90px, 200px) minmax(60px, 1fr) 60px 70px minmax(0, 1fr);
    align-items: center;
    gap: 0 12px;
    width: 100%;
    padding: 3px 6px;
    border: 1px solid transparent;
    background: transparent;
    text-align: left;
    font-size: 13px;
    white-space: nowrap;
  }
  .member .track {
    grid-column: auto;
    height: 7px;
  }
  .member .track span {
    background: var(--green);
  }
  .member b {
    color: var(--green);
    text-align: right;
  }
  .who,
  .best {
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--white);
  }
  .best {
    color: var(--amber);
  }
  .add {
    width: 300px;
  }
  .filter {
    width: 210px;
  }
  .chip {
    padding: 1px 10px;
    border-color: var(--amber);
    color: var(--amber);
    font-size: 13px;
  }
  .tile {
    flex-direction: row;
    gap: 10px;
  }
  .picture {
    flex: none;
    width: 104px;
    height: 104px;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .open,
  .open:hover:not(:disabled),
  .open:active:not(:disabled) {
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-transform: inherit;
    text-align: left;
  }
  .open:hover:not(:disabled) {
    color: var(--amber);
  }
  .meta {
    white-space: nowrap;
  }
  .numbers {
    display: flex;
    gap: 0 10px;
    overflow: hidden;
    white-space: nowrap;
    font-size: 13px;
    color: var(--white);
  }
  .steps {
    display: flex;
    gap: 10px;
    margin-top: auto;
    padding-bottom: 7px;
  }
  .step {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
  }
  .step b {
    min-width: 10px;
    text-align: center;
    color: var(--green);
  }
  .ways {
    display: flex;
  }
  .ways button {
    padding: 0 6px;
    font-size: 11px;
  }
  .ways button + button {
    border-left: 0;
  }
  .ways [aria-pressed='true'],
  .ways [aria-pressed='true']:hover {
    background: var(--orange);
    color: #0b0b0b;
  }
  .flag {
    margin-left: auto;
    padding: 0 6px;
    font-size: 11px;
  }
  .flag[aria-pressed='true'] {
    background: var(--orange);
    color: #0b0b0b;
  }
  .step button {
    width: 19px;
    height: 19px;
    padding: 0;
    line-height: 1;
  }
</style>
