<script>
  import Panel from './Panel.svelte';
  import Badge from './Badge.svelte';
  import Tag from './Tag.svelte';
  import Bar from './Bar.svelte';
  // import Shield from './Shield.svelte'; // shield faces read wrong; back when the game reports them properly
  import Lamps from './Lamps.svelte';
  import Readout from './Readout.svelte';
  import NameLine from './NameLine.svelte';
  import ShipTags from './ShipTags.svelte';
  import Ping from './Ping.svelte';
  import ShardTime from './ShardTime.svelte';
  import Glyph from './Glyph.svelte';
  import { mode, state as cardState, health, level, fixed, GREY } from '../lib/hud.js';
  import { change, dress, PLATES, MODE_KANJI } from '../lib/fx.js';
  import { quiet } from '../lib/move.js';
  import { plain } from '../lib/markup.js';

  /** A pilot card: mode badge, state tag, gauges and readouts. `children` adds rows under them. */
  let { name, hud, status = 'OFFLINE', presence, background, children, id, wing, stale = false } = $props();

  let [label, accent] = $derived(cardState(hud, status));
  let ship = $derived(hud?.type === 'Ship' ? hud : null);
  let actor = $derived(hud?.type === 'Actor' ? hud : null);
  const near = (value, target) => value != null && Math.abs(value - target) > 0.05;

  // `id` turns on the change cues (see lib/fx.js); a new object replays the animation.
  // Online, in game, offline, a mode change (on foot / EVA / seated) and health going down
  // (DAMAGED, red) or up (HEALED, green) get a status plate
  // (app.css `.plate`), a reassignment a lit frame.
  let inGame = $derived(Boolean(hud));
  let cue = $state(null);
  $effect(() => {
    const kind = id && change(id, { status, inGame, wing, mode: mode(hud), health: hud ? health(hud) : null });
    // A fold or tab switch remounts cards: they get no stale news (a fold plays its own plates).
    if (kind && !quiet()) cue = { kind };
  });
</script>

<Panel {accent} {background}>
  <div class="card">
    {#key cue}
      {#if cue?.kind === 'moved'}
        <div class="cue" style:--c="var(--orange)"><span>REASSIGNED</span></div>
      {:else if cue}
        {@const [text, kanji, color] = cue.kind === 'mode' ? [label, MODE_KANJI[mode(hud)], accent] : PLATES[cue.kind]}
        <div class="plate {cue.kind}" style:--c={color} use:dress={[text, kanji]}></div>
      {/if}
    {/key}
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
      {#if actor}
        <div class="gauges">
          {#if actor.oxygen != null}<Bar label="O2" value={actor.oxygen} />{/if}
          {#if actor.hunger != null}<Bar label="FOOD" value={actor.hunger} />{/if}
          {#if actor.thirst != null}<Bar label="WATER" value={actor.thirst} />{/if}
        </div>
        <div class="readouts">
          {#if actor.heartRate != null}<Readout label="HR" value="{actor.heartRate.toFixed(0)} BPM" />{/if}
          {#if actor.temperature != null}<Readout label="TEMP" value="{actor.temperature.toFixed(1)}°C" />{/if}
          {#if actor.outsideTemperature != null}<Readout label="EXT" value="{actor.outsideTemperature.toFixed(0)}°C" />{/if}
          {#if actor.radiation != null}<Readout label="RAD" value={actor.radiation.toFixed(2)} caution />{/if}
          {#if actor.breathable === false}<Readout label="ATMO" value="NO AIR" caution />{/if}
          {#if actor.intoxication != null}<Readout label="INTOX" value={actor.intoxication} caution />{/if}
          {#if near(actor.gravity, 1)}<Readout label="GRAV" value="{actor.gravity.toFixed(2)} G" />{/if}
          {#if near(actor.pressure, 1)}<Readout label="PRESS" value={actor.pressure.toFixed(2)} caution={actor.pressure < 0.5} />{/if}
        </div>
      {:else if ship}
        <div class="gauges ship">
          <!-- <Shield {ship} /> -->
          <div class="stack">
            <Bar label="HULL" value={ship.hull} />
            <Bar label="H2" value={ship.hydrogen} />
            <!-- The game often sends no quantum fuel; keep the slot so missing data reads as "--". -->
            {#if !ship.kind || ship.quantum != null}<Bar label="QT" value={ship.quantum} />{/if}
            {#if ship.boost != null}<Bar label="BOOST" value={ship.boost} />{/if}
          </div>
          {#if ship.annunciators.length}<Lamps lamps={ship.annunciators} />{/if}
          <ShipTags {ship} />
        </div>
        <div class="readouts">
          {#if ship.speed != null}<Readout label="SPD" value="{ship.speed.toFixed(0)} M/S" />{/if}
          {#if ship.verticalSpeed != null && Math.abs(ship.verticalSpeed) >= 0.5}
            <Readout label="VS" value="{ship.verticalSpeed > 0 ? '+' : ''}{ship.verticalSpeed.toFixed(0)} M/S" />
          {/if}
          {#if (ship.radarAltitude ?? ship.altitude) != null}
            <Readout label="ALT" value="{(ship.radarAltitude ?? ship.altitude).toFixed(0)} M" />
          {/if}
          {#if ship.heading != null}<Readout label="HDG" value="{ship.heading.toFixed(0).padStart(3, '0')}°" />{/if}
          {#if ship.gLoad != null}
            <Readout label="G" value={ship.gLoad.toFixed(1)} caution={Math.abs(ship.gLoad) >= (ship.gLimit ?? Infinity) * 0.8} />
          {/if}
          {#if ship.preset}<Readout label="GRP" value={ship.preset.toUpperCase()} />{/if}
          {#if ship.gunsReady}<Readout label="GUNS" value="{ship.gunsReady[0]}/{ship.gunsReady[1]}" caution={ship.gunsReady[0] === 0} />{/if}
          {#if ship.decoys != null}<Readout label="DECOY" value={ship.decoys} caution={ship.decoys === 0} />{/if}
          {#if ship.noise != null}<Readout label="NOISE" value={ship.noise} caution={ship.noise === 0} />{/if}
          {#if ship.powerOff.length}<Readout label="PWR OFF" value={ship.powerOff.join(' ')} caution />{/if}
        </div>
      {/if}
      {#if presence?.qt}
        <div class="readouts"><Readout label="QT" value={plain(presence.qt).toUpperCase()} color="var(--cyan)" /></div>
      {/if}
      {#if children}{@render children()}{/if}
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
    font-size: 13px;
    color: var(--amber);
  }
  .gauges {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 2px 8px;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .readouts {
    display: flex;
    flex-wrap: wrap;
    gap: 0 10px;
  }
  /* Reassigned: the frame lights orange and a tag holds, then both fade. Solid, no flicker. */
  .cue {
    position: absolute;
    inset: -5px -8px;
    z-index: 3;
    pointer-events: none;
    animation: cue-edge 1600ms ease-out both;
    animation-delay: 450ms; /* once the card has wiped in at its new spot (lib/move.js) */
  }
  .cue span {
    position: absolute;
    right: 6px;
    bottom: 4px;
    padding: 0 10px;
    background: var(--c);
    color: #000;
    font-size: 12px;
    letter-spacing: 0.12em;
    clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%);
    animation: cue-tag 1600ms ease-out both;
    animation-delay: inherit;
  }
  @keyframes cue-edge {
    from {
      box-shadow: inset 0 0 0 1px var(--c);
    }
    to {
      box-shadow: inset 0 0 0 1px transparent;
    }
  }
  @keyframes cue-tag {
    0% {
      opacity: 0;
    }
    10%,
    75% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }
</style>
