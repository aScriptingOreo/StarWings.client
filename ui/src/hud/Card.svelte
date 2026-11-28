<script>
  import Panel from './Panel.svelte';
  import Badge from './Badge.svelte';
  import Strip from './Strip.svelte';
  import Tag from './Tag.svelte';
  import Bar from './Bar.svelte';
  import Shield from './Shield.svelte';
  import Lamps from './Lamps.svelte';
  import Readout from './Readout.svelte';
  import NameLine from './NameLine.svelte';
  import ShipTags from './ShipTags.svelte';
  import Ping from './Ping.svelte';
  import { mode, state as cardState, health } from '../lib/hud.js';
  import { change } from '../lib/fx.js';

  /** A pilot card: mode badge, state tag, gauges and readouts. `children` adds rows under them. */
  let { name, hud, status = 'OFFLINE', presence, background, children, id, wing } = $props();

  let [label, accent] = $derived(cardState(hud, status));
  let ship = $derived(hud?.type === 'Ship' ? hud : null);
  let actor = $derived(hud?.type === 'Actor' ? hud : null);
  const near = (value, target) => value != null && Math.abs(value - target) > 0.05;

  // `id` turns on the change cues (see lib/fx.js); a new object replays the animation.
  const CUES = {
    online: ['LINK ESTABLISHED', 'var(--green)'],
    ingame: ['IN GAME', 'var(--cyan)'],
    lost: ['SIGNAL LOST', 'var(--red)'],
    moved: ['REASSIGNED', 'var(--orange)'],
  };
  let inGame = $derived(Boolean(hud));
  let cue = $state(null);
  $effect(() => {
    const kind = id && change(id, { status, inGame, wing });
    if (kind) cue = { kind };
  });
</script>

<Panel {accent} {background}>
  <div class="card">
    {#key cue}
      {#if cue}
        {@const [text, color] = CUES[cue.kind]}
        <div class="cue {cue.kind}" style:--c={color}><span>{text}</span></div>
      {/if}
    {/key}
    <div class="side">
      <Badge mode={mode(hud)} />
      {#if hud}<Strip value={health(hud)} />{/if}
      {#if hud && presence?.ping != null}<Ping ms={presence.ping} />{/if}
    </div>
    <div class="body">
      <NameLine {presence}>
        <span class="name">{name}</span>
        <Tag text={label} color={accent} size={12} />
        {#if ship?.model}<span class="detail">{ship.model.toUpperCase()}</span>{/if}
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
          <Shield {ship} />
          <div class="stack">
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
        <div class="readouts"><Readout label="QT" value={presence.qt.toUpperCase()} color="var(--cyan)" /></div>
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
  /* Change cue: a scan sweeps the card, the edge lights up, a tag blinks in, all fade out. */
  .cue {
    position: absolute;
    inset: -5px -8px;
    z-index: 3;
    pointer-events: none;
    overflow: hidden;
    animation: cue-edge 1600ms ease-out both;
  }
  .cue.moved {
    animation-delay: 450ms; /* after the flight from the old wing (lib/move.js) */
  }
  .cue::before {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    height: 40%;
    background: linear-gradient(transparent, color-mix(in srgb, var(--c) 35%, transparent), transparent);
    animation: cue-sweep 650ms ease-out both;
    animation-delay: inherit;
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
    animation: cue-tag 1600ms linear both;
    animation-delay: inherit;
  }
  @keyframes cue-edge {
    0% {
      box-shadow:
        inset 0 0 0 1px var(--c),
        inset 0 0 28px color-mix(in srgb, var(--c) 45%, transparent);
    }
    100% {
      box-shadow:
        inset 0 0 0 1px transparent,
        inset 0 0 28px transparent;
    }
  }
  @keyframes cue-sweep {
    from {
      top: -40%;
    }
    to {
      top: 100%;
    }
  }
  @keyframes cue-tag {
    0%,
    8%,
    16% {
      opacity: 0;
    }
    4%,
    12%,
    20%,
    80% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }
</style>
