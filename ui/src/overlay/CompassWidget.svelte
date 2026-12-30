<script module>
  import { near } from '../lib/compass.js';

  // Your heading, counted on past north so the tape never spins back.
  let turned = 0;
  const follow = (heading) => (turned = near(heading, turned));
</script>

<script>
  import Notice from '../hud/Notice.svelte';
  import { app } from '../lib/store.svelte.js';
  import { SPAN, lay, ticks } from '../lib/compass.js';
  import { bearing, bodyOf, length, locate, stand } from '../lib/map.js';
  import { groundMap, needBody } from '../lib/ground.svelte.js';
  import { board, followBoard } from '../lib/board.svelte.js';
  import { elsewhere, mark } from '../lib/board.js';
  import { goal, led } from '../lib/goal.svelte.js';

  /**
   * Which way your wing and the org's marks are, over the same planet or moon: only in a vehicle, as on foot the game
   * gives no heading. With a goal (the MAP's NAVIGATE), what to do next to get there, everywhere.
   */
  let { background, mode } = $props();
  const WIDE = 460;
  const EDGE = 3; // names at each end
  const SIDE = 150; // px for them, inside the widget

  $effect(followBoard);
  let view = $derived(app.view);
  let hud = $derived(view.local.hud);
  let heading = $derived(hud?.type === 'Ship' ? hud.heading : null);
  let map = $derived(heading == null && !goal.target ? null : groundMap(view.dataVersion));
  let me = $derived(map && stand(map, hud, view.local.presence));
  let body = $derived(me && bodyOf(map, me));
  $effect(() => {
    if (body) needBody(body.id);
  });
  let way = $derived(led(map, view.local));
  $effect(() => {
    const there = way && bodyOf(map, way.place);
    if (there) needBody(there.id);
  });
  let turn = $derived(heading == null ? 0 : follow(heading));
  let marks = $derived.by(() => {
    if (heading == null || !body || me.loose || me === body) return [];
    const shard = view.local.presence.shard;
    const mates = (view.wing?.members ?? [])
      .filter((one) => one.memberId !== view.ownId && one.connected && one.hud && !one.hud.jump)
      .filter((one) => !view.wing.orgView || one.wingId === view.activeOrg?.wingId)
      .filter((one) => !shard || !one.presence?.shard || one.presence.shard === shard)
      .map((one) => ({ id: one.memberId, name: one.displayName, color: 'var(--cyan)', place: stand(map, one.hud, one.presence) }));
    const flags = [...board.of('marker'), ...board.of('note').filter((note) => !elsewhere(note, shard))].filter((entry) => entry.item !== goal.target?.id).map((entry) => ({ id: entry.id, name: mark(entry).text || mark(entry).kind, color: mark(entry).color, place: locate(map, entry.item) }));
    return [...mates, ...flags]
      .filter(({ place }) => place && !place.loose && place !== body && bodyOf(map, place) === body)
      .map((one) => ({ ...one, ...bearing(body, me, one.place) }))
      .sort((a, b) => a.far - b.far)
      .map((one) => ({ ...one, name: one.name.slice(0, 18), wide: Math.max(one.name.slice(0, 18).length, length(one.far).length) * 6.5 }));
  });
  // Your goal first, so its name always has room.
  let aim = $derived(heading != null && way?.step === 'fly' ? [{ id: 'goal', name: way.name.slice(0, 18), color: 'var(--green)', angle: way.angle, far: way.far, wide: Math.min(18, way.name.length) * 6.5 }] : []);
  let laid = $derived(lay([...aim, ...marks], turn, WIDE));
  // Room for the rows in use, so the box stays small.
  let rows = $derived(Math.max(1, ...laid.on.map(({ row }) => (row ?? 0) + 1), Math.ceil((Math.min(EDGE, Math.max(laid.left.length, laid.right.length)) * 16) / 28)));
  const px = (at) => (at / SPAN) * WIDE;
</script>

{#if way}
  <div class="way" style:width="{WIDE + SIDE * 2}px">
    <span style:background><b>{way.name}</b> <strong>{way.what}</strong> {#if way.more}<em>{way.more}</em>{/if}</span>
    {#if way.how}<small style:background>{way.how}</small>{/if}
  </div>
{/if}
{#if marks.length || aim.length}
  <div class="compass" style:width="{WIDE + SIDE * 2}px" style:height="{34 + rows * 28}px">
    <div class="window" style:inset="0 {SIDE}px" style:background>
      <div class="tape" style:transform="translateX({WIDE / 2 - px(turn)}px)">
        {#each ticks(turn) as { at, text } (at)}<span class="tick" style:left="{px(at)}px">{text}</span>{/each}
        {#each laid.on as one (one.id)}
          <span class="mark" style:left="{px(one.at)}px" style:color={one.color}>
            <i></i>
            {#if one.row != null}<b style:top="{12 + one.row * 28}px">{one.name}<em>{length(one.far)}</em></b>{/if}
          </span>
        {/each}
      </div>
      <span class="ahead"></span>
    </div>
    {#each ['left', 'right'] as side (side)}
      <div class="end {side}" style:width="{SIDE - 8}px">
        {#each laid[side].slice(0, EDGE) as one (one.id)}
          <span style:color={one.color}>{#if side === 'left'}◂{/if}<b>{one.name}</b><em>{length(one.far)}</em>{#if side === 'right'}▸{/if}</span>
        {/each}
      </div>
    {/each}
  </div>
{:else if mode === 'layout' && !way}
  <Notice text="COMPASS: YOUR WING AND ORG MARKS, IN A SHIP OVER A PLANET" color="var(--grey)" {background} />
{/if}

<style>
  .way {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    margin-bottom: 4px;
    font-size: 15px;
    line-height: 20px;
  }
  .way span,
  .way small {
    padding: 0 8px;
    white-space: nowrap;
  }
  .way b {
    color: var(--white);
  }
  .way strong {
    margin: 0 6px;
    color: var(--green);
  }
  .way em {
    font-size: 14px;
  }
  .way small {
    color: var(--amber);
    font-size: 13px;
  }
  .compass {
    position: relative;
    line-height: 14px;
  }
  .window {
    position: absolute;
    overflow: hidden;
  }
  .tape {
    position: absolute;
    left: 0;
    top: 0;
    transition: transform 0.25s linear;
  }
  .tick,
  .mark {
    position: absolute;
    top: 0;
  }
  .tick {
    translate: -50% 0;
    color: var(--orange);
    font-size: 12px;
  }
  .mark {
    top: 18px;
  }
  .mark i {
    position: absolute;
    left: -5px;
    width: 10px;
    height: 8px;
    background: currentColor;
    clip-path: polygon(50% 0, 100% 100%, 0 100%);
  }
  .mark b {
    position: absolute;
    translate: -50% 0;
    font-size: 13px;
    font-weight: 600;
    text-align: center;
    white-space: nowrap;
  }
  em {
    color: var(--white);
    font-size: 12px;
    font-style: normal;
  }
  .mark em {
    display: block;
  }
  .ahead {
    position: absolute;
    left: 50%;
    top: 14px;
    width: 1px;
    height: 5px;
    background: var(--white);
  }
  .end {
    position: absolute;
    top: 18px;
    display: flex;
    flex-direction: column;
    font-size: 13px;
    line-height: 16px;
    white-space: nowrap;
  }
  .end span {
    display: flex;
    gap: 4px;
    max-width: 100%;
    padding: 0 4px;
    background: rgba(6, 6, 6, 0.6);
  }
  .end b {
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 600;
  }
  .left {
    left: 0;
    align-items: flex-end;
  }
  .right {
    right: 0;
    align-items: flex-start;
  }
</style>
