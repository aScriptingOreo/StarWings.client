<script>
  import Notice from '../hud/Notice.svelte';
  import { app } from '../lib/store.svelte.js';
  import { SPAN, blur, climb, off, sure } from '../lib/compass.js';
  import { bodyOf, length, stand } from '../lib/map.js';
  import { groundMap, needBody } from '../lib/ground.svelte.js';
  import { goal, led } from '../lib/goal.svelte.js';

  /**
   * The way to what you picked with NAVIGATE on the MAP, and nothing without it. It goes with the game's own compass:
   * no headings, no box. Only from where you are now: when that isn't known well enough there is no pointer.
   */
  let { background, mode } = $props();
  const WIDE = 460;

  let local = $derived(app.view.local);
  let hud = $derived(local.hud);
  let heading = $derived(hud?.type === 'Ship' ? hud.heading : null);
  let map = $derived(goal.target && !hud?.jump ? groundMap(app.view.dataVersion) : null);
  let way = $derived(hud && led(map, local, true));
  let over = $derived(way && bodyOf(map, stand(map, hud, local.presence))?.id);
  let there = $derived(way && bodyOf(map, way.place)?.id);
  $effect(() => {
    for (const body of [over, there]) if (body) needBody(body);
  });
  let rough = $derived(way && ['fly', 'there'].includes(way.step) && way.far > 100 && !sure(way.far, hud.fix));
  let turn = $derived(way?.step === 'fly' && !rough && heading != null ? off(way.angle, heading) : null);
  let ahead = $derived(turn != null && Math.abs(turn) <= SPAN / 2);
  // How much steeper up (or down) to fly, once the goal is ahead and near enough to say.
  let flies = $derived(ahead && way.lift != null ? climb(hud) : null);
  let pull = $derived(flies == null ? 0 : Math.round(way.lift - flies));
</script>

{#if way}
  <div class="way" style:width="{WIDE}px">
    {#if turn != null}
      <div class="line"><i class:ahead style:translate="{((Math.max(-SPAN / 2, Math.min(SPAN / 2, turn)) / SPAN) * WIDE).toFixed(1)}px 0">{ahead ? '' : turn < 0 ? `◂ ${Math.round(-turn)}°` : `${Math.round(turn)}° ▸`}{#if Math.abs(pull) >= 2}<b>{pull > 0 ? '▴' : '▾'} {Math.abs(pull)}°</b>{/if}</i></div>
    {/if}
    <span><b>{way.name}</b> <strong>{rough ? `Within ${length(way.far + blur(hud.fix))}` : way.what}</strong></span>
    {#if rough && !way.hop}<em>your position is too rough to point the way</em>{:else if way.more}<em>{way.more}</em>{/if}
  </div>
{:else if mode === 'layout'}
  <Notice text="COMPASS: THE WAY TO WHAT YOU PICK WITH NAVIGATE ON THE MAP" color="var(--grey)" {background} />
{/if}

<style>
  /* On the game's picture itself: a dark rim keeps it readable instead of a box. */
  .way {
    display: flex;
    flex-direction: column;
    align-items: center;
    font-size: 15px;
    line-height: 18px;
    white-space: nowrap;
    opacity: 0.85;
    text-shadow:
      0 0 2px #000,
      0 0 2px #000;
  }
  .line {
    display: flex;
    justify-content: center;
    height: 18px;
  }
  .line i {
    color: var(--green);
    font-style: normal;
    transition: translate 0.25s linear;
  }
  .line i.ahead {
    position: relative;
    width: 14px;
    height: 11px;
  }
  .line i.ahead::before {
    content: '';
    position: absolute;
    inset: 0;
    background: currentColor;
    clip-path: polygon(50% 0, 100% 100%, 50% 70%, 0 100%);
  }
  .line b {
    position: absolute;
    top: -4px;
    left: 20px;
  }
  .way strong {
    margin-inline-start: 6px;
    color: var(--green);
  }
  .way em {
    color: var(--white);
    font-size: 13px;
    font-style: normal;
  }
</style>
