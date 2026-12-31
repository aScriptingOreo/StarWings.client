<script>
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import Tag from '../hud/Tag.svelte';
  import Badge from '../hud/Badge.svelte';
  import Segments from '../hud/Segments.svelte';
  import Shield from '../hud/Shield.svelte';
  import Lamps from '../hud/Lamps.svelte';
  import ShipTags from '../hud/ShipTags.svelte';
  import ShardTime from '../hud/ShardTime.svelte';
  import Feed from '../hud/Feed.svelte';
  import Contracts from '../hud/Contracts.svelte';
  import LeaveButton from './LeaveButton.svelte';
  import LinkStatus from './LinkStatus.svelte';
  import Chrono from '../hud/Chrono.svelte';
  import FirstFlight from './FirstFlight.svelte';
  import Pay from './Pay.svelte';
  import Recap from './Recap.svelte';
  import Servers from './Servers.svelte';
  import Stash from './Stash.svelte';
  import Ready from '../hud/Ready.svelte';
  import { app, call, feedLine, remote } from '../lib/store.svelte.js';
  import { ROLE_LABELS, GREY, callsReady, chronoSet, commsSource, seesOrg, mode, state as cardState, health, level, fixed, pingColor, placeText, shortShard } from '../lib/hud.js';
  import { plain } from '../lib/markup.js';

  let view = $derived(app.view);
  let org = $derived(view.activeOrg);
  let wing = $derived(view.wing);
  // The wing link's chat and chrono, or local ones while nothing relays them.
  let source = $derived(commsSource(view));
  let feed = $derived(
    (wing?.feed ?? []).slice(-10).reverse().map((entry) => feedLine(wing, entry)),
  );
  let linkAccent = $derived(
    wing?.connection === 'connected'
      ? 'var(--green)'
      : wing?.connection === 'offline' || wing?.connection === 'replaced'
        ? 'var(--red)'
        : 'var(--amber)',
  );

  let hud = $derived(view.local.hud);
  let ship = $derived(hud?.type === 'Ship' ? hud : null);
  let actor = $derived(hud?.type === 'Actor' ? hud : null);
  let presence = $derived(view.local.presence);
  let missions = $derived(view.local.missions ?? []);
  let [label, accent] = $derived(cardState(hud, 'NO GAME DATA'));

  let gauges = $derived(
    ship
      ? [['HYDROGEN', ship.hydrogen], (!ship.kind || ship.quantum != null) && ['QUANTUM', ship.quantum], ship.boost != null && ['BOOST', ship.boost]].filter(Boolean)
      : actor
        ? [['OXYGEN', actor.oxygen], ['FOOD', actor.hunger], ['WATER', actor.thirst]].filter(([, value]) => value != null)
        : [],
  );

  const off = (value, normal) => value != null && Math.abs(value - normal) > 0.05;
  // [label, value, caution]; whatever the game doesn't send is left out.
  let readings = $derived.by(() => {
    const list = [];
    const add = (name, value, text, caution = false) => value != null && list.push([name, text(value), caution]);
    if (ship) {
      add('SPEED M/S', ship.speed, (v) => v.toFixed(0));
      add('VERTICAL M/S', Math.abs(ship.verticalSpeed ?? 0) >= 0.5 ? ship.verticalSpeed : null, (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}`);
      add('ALTITUDE M', ship.radarAltitude ?? ship.altitude, (v) => Math.round(v).toLocaleString('en-US'));
      add('HEADING', ship.heading, (v) => `${v.toFixed(0).padStart(3, '0')}°`);
      add('G LOAD', ship.gLoad, (v) => v.toFixed(1), Math.abs(ship.gLoad) >= (ship.gLimit ?? Infinity) * 0.8);
      add('GUN GROUP', ship.preset || null, (v) => v.toUpperCase());
      add('GUNS', ship.gunsReady, (v) => `${v[0]}/${v[1]}`, ship.gunsReady?.[0] === 0);
      add('DECOYS', ship.decoys, String, ship.decoys === 0);
      add('NOISE', ship.noise, String, ship.noise === 0);
      add('POWERED OFF', ship.powerOff.length ? ship.powerOff : null, (v) => v.join(' '), true);
    } else if (actor) {
      add('HEART BPM', actor.heartRate, (v) => v.toFixed(0));
      add('BODY °C', actor.temperature, (v) => v.toFixed(1));
      add('OUTSIDE °C', actor.outsideTemperature, (v) => v.toFixed(0));
      add('RADIATION', actor.radiation, (v) => v.toFixed(2), true);
      add('ATMOSPHERE', actor.breathable === false ? 'NO AIR' : null, String, true);
      add('INTOXICATION', actor.intoxication, String, true);
      add('GRAVITY G', off(actor.gravity, 1) ? actor.gravity : null, (v) => v.toFixed(2));
      add('PRESSURE', off(actor.pressure, 1) ? actor.pressure : null, (v) => v.toFixed(2), actor.pressure < 0.5);
    }
    return list;
  });
</script>

<!-- Who you are and whether your wing hears you. -->
<Section title="PILOT" accent={linkAccent}>
  <div class="ident">
    <LeaveButton title="Disconnect from this organization" onclick={() => call('select_org', { orgId: null })} />
    <span class="name">{view.session.name.toUpperCase()}</span>
    <Tag text={ROLE_LABELS[org.role]} color="var(--amber)" size={12} />
    {#if org.wingName}
      <Status label="WING" value={org.wingName.toUpperCase()} color="var(--green)" />
    {:else}
      <Status label="WING" value="AWAITING ASSIGNMENT" color="var(--amber)" />
    {/if}
    <span class="spacer"></span>
    <LinkStatus {wing} />
  </div>
</Section>

<FirstFlight />

<div class="hero">
  <Section title={ship ? 'YOUR SHIP' : 'YOU'} {accent}>
    <div class="head">
      <div class="badge">
        <Badge mode={mode(hud)} size={1.7} health={hud ? health(hud) : undefined} />
        {#if hud}
          <span class="hp" style:color={health(hud) == null ? GREY : level(health(hud))}>{fixed(health(hud))}</span>
          <span class="label">HEALTH</span>
        {/if}
      </div>
      <div class="what">
        <Tag text={label} color={accent} size={15} />
        {#if view.local.elsewhere}<Tag text="ON ANOTHER DEVICE" color="var(--cyan)" size={12} />{/if}
        {#if ship?.model}<span class="model">{plain(ship.model).toUpperCase()}</span>{/if}
        {#if !hud}
          {#if view.local.denied}
            <p class="bad">The game refused your passphrase.</p>
          {:else if !view.settings.passphrase}
            <p class="caution">Game telemetry isn't set up.</p>
          {:else}
            <p>Start Star Citizen and load into the universe.</p>
          {/if}
          {#if !remote && (view.local.denied || !view.settings.passphrase)}
            <button onclick={() => call('open_telemetry_setup')}>TELEMETRY SETUP</button>
          {/if}
        {:else if ship}
          <ShipTags {ship} />
        {/if}
      </div>
      {#if ship}
        <Shield {ship} size={1.8} />
        {#if ship.annunciators.length}<div class="lamps"><Lamps lamps={ship.annunciators} /></div>{/if}
      {/if}
    </div>
    {#if gauges.length}
      <div class="gauges">
        {#each gauges as [name, value] (name)}
          <span class="label">{name}</span>
          <Segments {value} width={180} height={14} />
          <b style:color={value == null ? GREY : level(value)}>{fixed(value)}</b>
        {/each}
      </div>
    {/if}
    {#if readings.length}
      <div class="tiles">
        {#each readings as [name, value, caution] (name)}
          <div><span class="label">{name}</span><b class:bad={caution}>{value}</b></div>
        {/each}
      </div>
    {/if}
  </Section>

  <Section title="LOCATION" accent="var(--cyan)">
    <div class="place">{placeText(presence?.place, presence?.placeCode) || 'UNKNOWN'}</div>
    {#if presence?.jurisdiction}<div class="label">{presence.jurisdiction.toUpperCase()}</div>{/if}
    {#if presence?.armistice}<div><Tag text="ARMISTICE ZONE" color="var(--green)" size={12} /></div>{/if}
    <dl>
      {#if presence?.qt}<dt>QT TARGET</dt><dd class="cyan">{placeText(presence.qt, presence.qtCode)}</dd>{/if}
      <dt>SERVER</dt><dd>{presence?.shard ? shortShard(presence.shard) : '--'}</dd>
      {#if presence?.shard && presence.shardSince}<dt>ON SERVER</dt><dd><ShardTime since={presence.shardSince} /></dd>{/if}
      {#if presence?.ping != null}<dt>PING</dt><dd style:color={pingColor(presence.ping)}>{presence.ping} MS</dd>{/if}
      {#if presence?.serverFps != null}<dt>SERVER FPS</dt><dd>{presence.serverFps}</dd>{/if}
    </dl>
  </Section>
</div>

<Pay />

<div class="pair">
  <Section title="CONTRACTS">
    <Contracts people={[{ name: 'YOU', missions }]} />
    {#if !missions.length}<p class="muted">No tracked contracts.</p>{/if}
  </Section>
  <Section title="ACTIVITY" accent="var(--amber)">
    <Feed entries={feed} bare />
    {#if !feed.length}<p class="muted">Nothing yet.</p>{/if}
  </Section>
</div>

{#if source.chronoKey}
  <Section title={source.local || !org.wingId ? 'CHRONO (LOCAL)' : 'WING OPS'}>
    <div class="ops">
      {#if !source.local && chronoSet(source.chronos?.org)}<Chrono wing={source} wingId="org" controls={seesOrg(org.role)} />{/if}
      <Chrono wing={source} wingId={source.chronoKey} controls />
      {#if !source.local && org.wingId}
        <Ready wing={source} wingId={org.wingId} ownId={view.ownId} controls canCall={callsReady(org.role)} />
      {/if}
    </div>
  </Section>
{/if}

<Recap />
<Servers />
<Stash />

<style>
  .ident,
  .head,
  .ops {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
  }
  .ops {
    align-items: flex-start;
  }
  .name {
    font-size: 26px;
    color: var(--white);
  }
  .spacer {
    flex: 1;
  }
  .hero,
  .pair {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    column-gap: 3px;
  }
  .hero > :global(.section),
  .pair > :global(.section) {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .hero > :global(.section > .panel),
  .pair > :global(.section > .panel) {
    flex: 1;
  }
  .hero > :global(.section:first-child) {
    flex: 3 1 440px;
  }
  .hero > :global(.section:last-child) {
    flex: 1 1 220px;
  }
  .pair > :global(.section) {
    flex: 1 1 340px;
  }
  .badge,
  .what {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .what {
    flex: 1;
    min-width: 170px;
    align-items: flex-start;
    gap: 5px;
  }
  .lamps {
    zoom: 1.4;
  }
  dd :global(*) {
    font-size: inherit;
  }
  .hp {
    font-size: 34px;
    line-height: 1;
  }
  .model,
  .place {
    font-size: 30px;
    line-height: 1.1;
    color: var(--white);
  }
  .label,
  dt {
    color: var(--orange);
    font-size: 12px;
    letter-spacing: 0.06em;
  }
  .gauges {
    display: grid;
    grid-template-columns: max-content max-content max-content;
    align-items: center;
    gap: 5px 10px;
    margin-top: 12px;
  }
  b {
    font-weight: 600;
    color: var(--white);
  }
  .gauges b {
    font-size: 19px;
    line-height: 1;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 3px;
    margin-top: 12px;
  }
  .tiles div {
    display: grid;
    border: 1px solid var(--line);
    padding: 2px 6px;
  }
  .tiles b {
    font-size: 22px;
    line-height: 1.15;
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    align-items: baseline;
    gap: 2px 12px;
    margin: 10px 0 0;
  }
  dd {
    margin: 0;
    font-size: 17px;
  }
  .cyan {
    color: var(--cyan);
  }
  .bad,
  .tiles b.bad {
    color: var(--red);
  }
  .caution {
    color: var(--amber);
  }
  .muted {
    color: var(--grey);
    margin: 0;
  }
  p {
    margin: 0;
  }
</style>
