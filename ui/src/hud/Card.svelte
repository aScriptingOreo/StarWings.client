<script>
  import Panel from './Panel.svelte';
  import Cue from './Cue.svelte';
  import Badge from './Badge.svelte';
  import Tag from './Tag.svelte';
  import Bar from './Bar.svelte';
  import Segments from './Segments.svelte';
  import Shield from './Shield.svelte';
  import Lamps from './Lamps.svelte';
  import Readout from './Readout.svelte';
  import NameLine from './NameLine.svelte';
  import ShipTags from './ShipTags.svelte';
  import Ping from './Ping.svelte';
  import ShardTime from './ShardTime.svelte';
  import Glyph from './Glyph.svelte';
  import { mode, state as cardState, health, level, fixed, placeText, GREY } from '../lib/hud.js';
  import { plain } from '../lib/markup.js';

  /**
   * A pilot card: mode badge, state tag, gauges and readouts. The same slots for everybody, "--" where the
   * game says nothing, so cards are all one size and nothing moves while it updates. `children` adds
   * rows under them.
   */
  let { name, hud, status = 'OFFLINE', presence, background, children, id, wing, stale = false } = $props();

  let [label, accent] = $derived(cardState(hud, status));
  let ship = $derived(hud?.type === 'Ship' ? hud : null);
  let actor = $derived(hud?.type === 'Actor' ? hud : null);
  const say = (value, text) => (value == null ? null : text(value));
  let gauges = $derived(
    ship
      ? [['H2', ship.hydrogen], ['QT', ship.quantum], ['BOOST', ship.boost]]
      : [['O2', actor?.oxygen], ['FOOD', actor?.hunger], ['WATER', actor?.thirst]],
  );
  let altitude = $derived(ship?.radarAltitude ?? ship?.altitude);
  // [label, value, caution], always eight.
  let slots = $derived(
    ship
      ? [
          ['SPD', say(ship.speed, (v) => `${v.toFixed(0)} M/S`)],
          ['VS', say(ship.verticalSpeed, (v) => `${v >= 0.5 ? '+' : ''}${Math.abs(v) < 0.5 ? 0 : v.toFixed(0)}`)],
          ['ALT', say(altitude, (v) => (v < 10_000 ? `${v.toFixed(0)} M` : `${(v / 1000).toFixed(0)} KM`))],
          ['HDG', say(ship.heading, (v) => `${v.toFixed(0).padStart(3, '0')}°`)],
          ['G', say(ship.gLoad, (v) => v.toFixed(1)), Math.abs(ship.gLoad) >= (ship.gLimit ?? Infinity) * 0.8],
          ['GUNS', say(ship.gunsReady, (v) => `${v[0]}/${v[1]}`), ship.gunsReady?.[0] === 0],
          ['DECOY', say(ship.decoys, String), ship.decoys === 0],
          ['NOISE', say(ship.noise, String), ship.noise === 0],
        ]
      : actor
        ? [
            ['HR', say(actor.heartRate, (v) => `${v.toFixed(0)} BPM`)],
            ['TEMP', say(actor.temperature, (v) => `${v.toFixed(1)}°C`)],
            ['EXT', say(actor.outsideTemperature, (v) => `${v.toFixed(0)}°C`)],
            ['GRAV', say(actor.gravity, (v) => `${v.toFixed(2)} G`)],
            ['AIR', say(actor.breathable, (v) => (v ? 'OK' : 'NONE')), actor.breathable === false],
            ['PRESS', say(actor.pressure, (v) => v.toFixed(2)), actor.pressure < 0.5],
            ['RAD', say(actor.radiation, (v) => v.toFixed(2)), true],
            ['INTOX', say(actor.intoxication, String), true],
          ]
        : [],
  );
</script>

<Panel {accent} {background}>
  <div class="card">
    <!-- `id` turns on the change cues. -->
    <Cue {id} {hud} {status} {wing} />
    <div class="side">
      <!-- Health rings the badge; the number sits under it. -->
      <Badge mode={mode(hud)} health={hud ? health(hud) : undefined} />
      {#if hud}<span class="hp" style:color={health(hud) == null ? GREY : level(health(hud))}>{fixed(health(hud))}</span>{/if}
      <!-- Link or telemetry lost: the card holds its last state for a few seconds (Core::steady). -->
      {#if stale}<span class="stale" title="Connection problem: showing their last known state"><Glyph kind="UNPLUGGED" size={18} /></span>{/if}
      {#if hud && presence?.ping != null}<Ping ms={presence.ping} />{/if}
      {#if hud && presence?.shard}<ShardTime since={presence.shardSince} />{/if}
    </div>
    <div class="body">
      <NameLine {presence}>
        <span class="name">{name}</span>
        <Tag text={label} color={accent} size={12} />
        {#if ship?.model}<span class="detail">{plain(ship.model).toUpperCase()}</span>{/if}
      </NameLine>
      {#if hud}
        {#if ship}
        <div class="gauges">
          <Shield {ship} />
          <div class="stack">
            {#each gauges as [kind, value] (kind)}<Bar label={kind} {value} />{/each}
          </div>
          {#if ship.annunciators.length}<Lamps lamps={ship.annunciators} />{/if}
        </div>
        <div class="tags">
          {#if ship.powerOff.length}<Tag text="{ship.powerOff.join(' ')} NO POWER" color="var(--red)" />{/if}
          <ShipTags {ship} row />
          {#if ship.preset}<Tag text="GUNS: {ship.preset.toUpperCase()}" color="var(--grey)" />{/if}
        </div>
        {:else}
          <!-- On foot there is less to say: it takes the ship's room, larger. -->
          <div class="vitals">
            {#each gauges as [kind, value] (kind)}
              <div>
                <span class="vital" style:color={value == null ? GREY : level(value)}><Glyph {kind} size={22} color={value == null ? GREY : level(value)} />{fixed(value)}</span>
                <Segments {value} width={84} height={11} />
              </div>
            {/each}
          </div>
        {/if}
        <div class="slots">
          {#each slots as [kind, value, caution] (kind)}<Readout label={kind} value={value ?? '--'} {caution} color={value == null ? 'var(--grey)' : undefined} />{/each}
        </div>
        <div class="qt">
          {#if ship}
            {#each [['O2', ship.oxygen], ['FOOD', ship.hunger], ['WATER', ship.thirst]] as [kind, value] (kind)}<Readout label={kind} value={fixed(value)} color={value == null ? GREY : level(value)} />{/each}
          {/if}
          {#if hud?.goal && !presence?.qt}<Readout label="NAV" value={plain(hud.goal.name).toUpperCase()} />
          {:else}<Readout label="QT" value={placeText(presence?.qt, presence?.qtCode) || '--'} color={presence?.qt ? 'var(--cyan)' : 'var(--grey)'} />{/if}
        </div>
      {/if}
      {#if children}<div class="extra">{@render children()}</div>{/if}
    </div>
  </div>
</Panel>

<style>
  .card {
    position: relative;
    display: flex;
    gap: 8px;
    align-items: flex-start;
  }
  .side {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .stale {
    margin-top: 2px;
  }
  .hp {
    margin-top: -2px;
    font-size: 15px;
    line-height: 1;
  }
  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .name {
    font-size: 17px;
    color: var(--white);
  }
  .detail {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 13px;
    color: var(--amber);
  }
  /* Heights are fixed: a lamp lighting up must not push anything. */
  .gauges {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 62px;
    overflow: hidden;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .tags {
    display: flex;
    gap: 2px;
    height: 15px;
    overflow: hidden;
  }
  .vitals {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: center;
    height: 80px; /* .gauges, .tags and the gap between them */
  }
  .vitals div {
    display: grid;
    gap: 5px;
  }
  .vital {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 26px;
    line-height: 1;
  }
  .slots {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0 8px;
  }
  .qt {
    display: flex;
    gap: 12px;
  }
  .slots,
  .qt {
    white-space: nowrap;
    overflow: hidden;
  }
  .extra {
    min-height: 30px;
  }
  /* Reassigned: the frame lights orange and a tag holds, then both fade. Solid, no flicker. */
</style>
