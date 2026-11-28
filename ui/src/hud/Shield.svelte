<script>
  import { shieldColor, RED, WHITE, GREY } from '../lib/hud.js';

  /** Front/back/left/right shield faces around the hull percentage. */
  let { ship } = $props();

  // ponytail: assumes the game lists faces front, back, left, right; unverified in combat.
  // Grey with "--" when the game sends nothing (shields are only reported while up),
  // dark red when the shield generators are unpowered.
  let faces = $derived(
    ship.shieldFaces.length >= 4
      ? ship.shieldFaces.slice(0, 4)
      : ship.shieldsOff
        ? [0, 0, 0, 0]
        : ship.shields != null
          ? Array(4).fill(ship.shields)
          : null,
  );
  const [EDGE, SPAN] = [23, 17];
  const SIDES = [
    [[-SPAN, -EDGE], [SPAN, -EDGE]],
    [[-SPAN, EDGE], [SPAN, EDGE]],
    [[-EDGE, -SPAN], [-EDGE, SPAN]],
    [[EDGE, -SPAN], [EDGE, SPAN]],
  ];
  const along = ([a, b], t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  // Damage opens a gap in the middle that spreads to both ends; recharging closes it.
  let lit = $derived(
    SIDES.map((side, index) => {
      const percent = faces?.[index];
      if (percent == null) return [];
      const color = shieldColor(percent);
      if (percent < 0.5) return [[side[0], side[1], color]];
      const part = (Math.min(100, Math.max(0, percent)) / 100) * 0.5;
      return [
        [side[0], along(side, part), color],
        [side[1], along([side[1], side[0]], part), color],
      ];
    }).flat(),
  );
  let hull = $derived(ship.hull == null ? '--' : ship.hull.toFixed(0));
  let ink = $derived(ship.hull == null ? GREY : ship.hull <= 20 ? RED : WHITE);
</script>

<svg width="62" height="62" viewBox="-31 -25 62 62" stroke-width="6">
  {#each SIDES as [a, b]}
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--off)" />
  {/each}
  {#each lit as [a, b, color]}
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} />
  {/each}
  <text y="5" text-anchor="middle" font-size="14" fill={ink}>{hull}</text>
  <text y="36" text-anchor="middle" font-size="11" fill="var(--orange)">HULL/SHLD</text>
</svg>

<style>
  svg {
    display: block;
    flex: none;
    overflow: visible;
  }
  text {
    font-family: inherit;
    font-weight: 600;
  }
</style>
