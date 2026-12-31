<script>
  import { untrack } from 'svelte';
  import { Tween } from 'svelte/motion';
  import { cubicInOut, linear } from 'svelte/easing';
  import ShipIcon from '../hud/ShipIcon.svelte';
  import { app, mapFile } from '../lib/store.svelte.js';
  import { game } from '../lib/displays.svelte.js';
  import { readout } from '../lib/displays.js';
  import { groundMap } from '../lib/ground.svelte.js';
  import { flown } from '../lib/quantum.js';
  import { chart, chevrons, clock, follow, heading } from '../lib/pilots.js';
  import { bodyOf, called, distance, resolve } from '../lib/map.js';
  import { failing, shieldColor, shieldFaces } from '../lib/hud.js';
  import { lasting } from '../lib/calm.svelte.js';
  import { plain } from '../lib/markup.js';

  /**
   * DISPLAYS: what the ship is doing. While the drive lines up or travels, a small map of the jump: where it began, where
   * it ends, the view following the ship on its way, and when it's there. Otherwise the ship from above in its shields, with what it has left.
   */
  const [ALIGNING, TRAVELING] = [3, 4];
  let craft = $derived(game.frame?.vehicle?.state);
  let drive = $derived(craft?.quantum);
  let going = $derived(drive?.state === TRAVELING);
  let jumping = $derived(going || (drive?.state === ALIGNING && Boolean(drive.destination)));

  let vehicles = $state.raw(null);
  let version = $derived(app.view.dataVersion);
  $effect(() => {
    version;
    mapFile('vehicles').then((file) => (vehicles = file?.vehicles ?? null)).catch((error) => console.error('vehicles', error));
  });
  let hud = $derived(app.view.local.hud?.type === 'Ship' ? app.view.local.hud : null);
  let model = $derived(hud?.model);
  let vehicle = $derived(vehicles && flown(vehicles, model));

  // Mid-jump the last named place still stands, so it is where the jump began.
  let map = $derived(jumping ? groundMap(version) : null);
  let presence = $derived(app.view.local.presence);
  let place = $derived(map && resolve(map, presence?.placeCode, { jurisdiction: presence?.jurisdiction }));
  let from = $derived(place && place.kind !== 'star' ? place : null);
  let target = $derived(drive?.destination?.id);
  let to = $derived(map && resolve(map, target, { system: from?.system }));
  let paired = $derived(Boolean(from && to && from.system === to.system && from.id !== to.id));

  let left = $derived(drive?.remaining_distance_m ?? null);
  // How long the whole way is, when no map can tell: the most there ever was to go.
  let most = $state(0);
  $effect(() => {
    most = going ? Math.max(most, left ?? 0) : 0;
  });
  let whole = $derived(paired ? distance(from.at, to.at) : most);
  let share = $derived(going && whole && left != null ? Math.min(1, Math.max(0, 1 - left / whole)) : 0);

  let [W, H] = $state([0, 0]);
  let around = $derived(paired ? chart(map, from, to) : null);
  let long = $derived(around?.long || whole || 1);
  let size = $derived(Math.round(Math.max(34, Math.min(H * 0.36, W * 0.24, 130))));
  // The view goes with the ship; from all of the way to there and back it takes a moment.
  const STEP = 120; // ms, a little over the time between two readings
  // At either end the planet or moon there is still bigger than the ship before it.
  let near = $derived(3 * ((paired && bodyOf(map, share < 0.5 ? from : to)?.radius) || 0) || long * 0.05);
  const camera = new Tween([0.5, 0, 0], { duration: 0 }); // the middle and the ship as shares of the way, half the width (its logarithm)
  let phase = null;
  $effect(() => {
    if (!jumping || !W) return void (phase = null);
    const [middle, half] = follow(long, going ? share * long : null, near);
    const now = going ? 'going' : 'aligning';
    const [first, turned] = [phase === null, phase !== now];
    phase = now;
    untrack(() => camera.set([middle / long, share, Math.log(half)], first ? { duration: 0 } : turned ? { duration: lasting(900), easing: cubicInOut } : { duration: lasting(STEP), easing: linear }));
  });
  let scale = $derived(W / 2 / Math.exp(camera.current[2])); // px a metre
  const across = (metres) => (metres - camera.current[0] * long) * scale;
  let x = $derived(across(camera.current[1] * long)); // px from the middle
  let [start, end] = $derived([across(0), across(long)]);
  let bodies = $derived((around?.bodies ?? []).map((body) => ({ ...body, x: across(body.x), y: body.y * scale, r: Math.max(body.r * scale, body.kind === 'moon' ? 1.5 : 3), orbit: body.orbit && { x: across(body.orbit.x), y: body.orbit.y * scale, r: body.orbit.r * scale } })));
  // The chevrons run towards the ship as it eats up the way.
  const EVERY = 18;
  let drift = $derived(going ? (camera.current[1] * 3000) % EVERY : 0);
  const END = 9;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => `M${a * END} ${b * (END - 6)}V${b * END}H${a * (END - 6)}`).join('');
  const RIGHT = heading([1, 0, 0]);
  const AWAY = heading([0, 1, 0]);

  // The ship itself, nose up, and its shield faces around it (`d` = which part of the ring each covers).
  let faces = $derived(shieldFaces(hud ?? {}));
  const arc = (middle) => {
    const at = (turn) => `${(46 * Math.sin((turn * Math.PI) / 180)).toFixed(2)} ${(-46 * Math.cos((turn * Math.PI) / 180)).toFixed(2)}`;
    return (half) => `M${at(middle - half)}A46 46 0 0 1 ${at(middle + half)}`;
  };
  // Ships without side shields have half the ring for each of the two.
  let ring = $derived([0, 180, 270, 90].map((middle, index) => ({ value: faces[index], d: arc(middle)(faces[2] === undefined ? 84 : 39) })).filter(({ value }) => value !== undefined));
  let body = $derived(Math.round(Math.min(W * 0.5, H * 0.72)));
  const TONES = { none: 'var(--grey)', amber: 'var(--amber)', red: 'var(--red)' };
  const reading = (label, id) => ({ label, ...readout(game.frame, id) });
  let sides = $derived([
    [reading('HULL', 'hull'), reading('SHIELDS', 'shields')],
    [reading('HYDROGEN', 'hydrogen'), reading('QUANTUM', 'quantumFuel')],
  ]);
  let doing = $derived([readout(game.frame, 'landed').text === 'ON' ? 'LANDED' : readout(game.frame, 'mode').text, ...(drive?.state === 5 ? ['DRIVE COOLING'] : [])]);
  let speed = $derived(readout(game.frame, 'speed'));
  let wrong = $derived(hud ? failing(hud).slice(0, 4) : []);
</script>

<div class="tile" bind:clientWidth={W} bind:clientHeight={H}>
  {#if !craft}
    <span class="name none">NO SHIP</span>
  {:else if jumping}
    <div class="view">
      <svg viewBox="{-W / 2} {-H / 2} {W} {H}" aria-hidden="true">
        {#each bodies as { id, kind, x, y, r, orbit } (id)}
          {#if orbit && orbit.r > 6 && orbit.r < 1e5}<circle class="orbit" cx={orbit.x} cy={orbit.y} r={orbit.r} />{/if}
          {#if Math.abs(x) - r < W && Math.abs(y) - r < H}<circle class="ball {kind}" cx={x} cy={y} {r} />{/if}
        {/each}
        <path class="flown" d="M{Math.max(start, -W)} 0H{x}" />
        <path class="way" transform="translate({-drift} 0)" d={chevrons([[{ x: x + size * 0.45, y: 0 }, { x: Math.min(end, W), y: 0 }]], W + EVERY * 2, H, EVERY)} />
        {#if start > -W}<circle class="start" cx={start} r="5" />{/if}
        {#if end < W}<path class="end" d={corners} transform="translate({end} 0)" />{/if}
      </svg>
      <div class="ship" style:left="{W / 2 + x}px">
        {#if vehicle}<ShipIcon {vehicle} axes={RIGHT} yaw={0} pitch={0.95} {size} color="#39ff14" />{:else}<svg width="22" height="22" viewBox="-11 -11 22 22"><path class="delta" d="M10 0L-9 8L-4 0L-9 -8Z" /></svg>{/if}
      </div>
      <div class="top">
        {#if going}
          <b>{drive.eta_seconds == null ? '--' : clock(Math.ceil(drive.eta_seconds))}</b>
          <span>{readout(game.frame, 'left').text}</span>
        {:else}
          {#each [['SPOOL', 'spool'], ['CALIBRATION', 'calibration']] as [label, id] (id)}
            {@const { text, share } = readout(game.frame, id)}
            <span class="load"><small>{label} {text}%</small><i class="bar"><i style:transform="scaleX({share ?? 0})"></i></i></span>
          {/each}
        {/if}
      </div>
      <i class="bar way-done"><i style:transform="scaleX({share})"></i></i>
      <div class="ends">
        <span><small>FROM</small>{from ? plain(called(map, from.id)) : '--'}</span>
        <span class="to"><small>TO</small>{to ? plain(called(map, to.id)) : (drive.destination?.display_name || 'Unmarked point')}</span>
      </div>
    </div>
  {:else}
    <div class="view still">
      <svg viewBox="-50 -50 100 100" style:width="{body}px" style:height="{body}px" aria-hidden="true">
        {#each ring as { value, d } (d)}
          <path class="face" {d} />
          {#if value != null && value > 0}<path class="face" {d} pathLength="100" stroke-dasharray="{value} 100" stroke-dashoffset={(value - 100) / 2} style:stroke={shieldColor(value)} />{/if}
        {/each}
        {#if !vehicle}<path class="delta" d="M0 -20L16 18L0 8L-16 18Z" />{/if}
      </svg>
      {#if vehicle && body}<div class="ship middle"><ShipIcon {vehicle} axes={AWAY} yaw={0} pitch={1.25} size={Math.round(body * 0.72)} color={hud.hull != null && hud.hull <= 25 ? '#ff3030' : hud.hull != null && hud.hull <= 60 ? '#ffc400' : '#ff9900'} /></div>{/if}
      {#each sides as side, index (index)}
        <div class="side" class:right={index}>
          {#each side as { label, text, unit, share, tone } (label)}
            <span class="load" style:--tone={TONES[tone] ?? 'var(--orange)'}><small>{label}</small><b>{text}{text === '--' ? '' : unit}</b><i class="bar"><i style:transform="scaleX({share ?? 0})"></i></i></span>
          {/each}
        </div>
      {/each}
      <div class="head"><span class="name">{vehicle ? plain(vehicle.text.name) : craft.name}</span><span class="name now">{doing.filter((one) => one !== '--').join(' · ')}</span></div>
      <div class="foot">
        <span class="speed">{speed.text} <small>{speed.unit}</small></span>
        <span class="wrong">{#each wrong as [label, color] (label)}<em style:background={color}>{label}</em>{/each}</span>
      </div>
    </div>
  {/if}
</div>

<style>
  .tile,
  .view {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    line-height: 1;
  }
  .tile:has(> .none) {
    display: grid;
    place-items: center;
  }
  /* Map and ship each open like a shutter. */
  .view {
    animation: open 0.3s ease-out;
  }
  @keyframes open {
    from {
      clip-path: inset(50% 0);
    }
    to {
      clip-path: inset(0);
    }
  }
  .view > svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .still > svg {
    inset: 50% auto auto 50%;
    translate: -50% -50%;
  }
  .orbit,
  .face,
  .flown,
  .start,
  .end {
    fill: none;
    stroke: var(--orange);
  }
  .orbit {
    stroke-opacity: 0.3;
  }
  .ball {
    fill: #3a2300;
    stroke: var(--orange);
    stroke-opacity: 0.6;
  }
  .ball.star {
    fill: var(--amber);
  }
  .flown {
    stroke: var(--green);
    stroke-width: 2;
  }
  .way {
    fill: var(--cyan);
  }
  .start {
    fill: var(--black, #000);
    stroke: var(--green);
    stroke-width: 2;
  }
  .end {
    stroke: var(--cyan);
    stroke-width: 2;
  }
  .delta {
    fill: var(--green);
  }
  .face {
    stroke: var(--off);
    stroke-width: 4;
  }
  .ship {
    position: absolute;
    top: 50%;
    translate: -50% -50%;
    mix-blend-mode: lighten; /* as in ShipIcon, whose own stops at this box */
  }
  .ship.middle {
    left: 50%;
  }
  .top,
  .ends,
  .head,
  .foot {
    position: absolute;
    right: 8px;
    left: 8px;
    display: flex;
    gap: 10px;
    justify-content: space-between;
  }
  .top {
    top: 6px;
    align-items: baseline;
    justify-content: center;
  }
  .top b {
    color: var(--white);
    font-size: clamp(20px, min(24cqh, 14cqw), 72px);
    font-weight: 600;
  }
  .top > span:not(.load) {
    color: var(--cyan);
    font-size: clamp(13px, min(11cqh, 7cqw), 32px);
  }
  .top .load {
    flex: 1;
    max-width: 260px;
    --tone: var(--cyan);
  }
  .way-done {
    --tone: var(--green);
    position: absolute;
    right: 8px;
    bottom: 5px;
    left: 8px;
  }
  .ends {
    bottom: calc(clamp(4px, 3cqh, 10px) + 10px);
    font-size: clamp(12px, min(10cqh, 5.5cqw), 28px);
  }
  .ends span {
    min-width: 0;
    overflow: hidden;
    color: var(--white);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ends .to {
    color: var(--cyan);
    text-align: right;
  }
  small {
    display: block;
    color: var(--orange);
    font-size: clamp(10px, min(6cqh, 3.6cqw), 16px);
  }
  .name {
    overflow: hidden;
    color: var(--orange);
    font-size: clamp(11px, min(8cqh, 5cqw), 22px);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .none {
    color: var(--grey);
  }
  .now {
    flex: none;
    color: var(--green);
  }
  .head {
    top: 6px;
  }
  .foot {
    bottom: 6px;
    align-items: flex-end;
  }
  .speed {
    color: var(--white);
    font-size: clamp(15px, min(13cqh, 8cqw), 40px);
    white-space: nowrap;
  }
  .speed small {
    display: inline;
  }
  .wrong {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    justify-content: flex-end;
  }
  em {
    padding: 2px 5px;
    color: #000;
    font-size: clamp(10px, min(7cqh, 4cqw), 17px);
    font-style: normal;
  }
  .side {
    position: absolute;
    top: 50%;
    left: 8px;
    display: grid;
    gap: 5cqh;
    width: 20%;
    translate: 0 -50%;
  }
  .side.right {
    right: 8px;
    left: auto;
    text-align: right;
  }
  .load b {
    color: var(--tone);
    font-size: clamp(13px, min(12cqh, 7cqw), 36px);
    font-weight: 600;
  }
  .bar {
    display: block;
    height: clamp(4px, 3cqh, 10px);
    margin-top: 2px;
    background: var(--off);
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--tone);
    transform-origin: left;
  }
  .right .bar i {
    transform-origin: right;
  }
</style>
