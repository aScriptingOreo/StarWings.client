<script>
  import { MODE_COLORS, level, GREY } from '../lib/hud.js';

  /**
   * Hex badge with a glyph for what the pilot is doing; `size` 1 is the card's.
   * `health` (0–100) wraps it in a six-segment hex ring, one side per sixth, filling clockwise
   * from the top; `undefined` draws no ring, `null` an empty one.
   */
  let { mode, size = 1, health = undefined } = $props();

  let color = $derived(MODE_COLORS[mode]);
  const corner = (radius, i) => [radius * Math.cos((i * Math.PI) / 3), radius * Math.sin((i * Math.PI) / 3)];
  const hex = Array.from({ length: 6 }, (_, i) => corner(17, i).join(',')).join(' ');
  const dots = Array.from({ length: 10 }, (_, i) => {
    const angle = (i * Math.PI) / 5;
    return [11 * Math.cos(angle), 11 * Math.sin(angle)];
  });

  // Ring sides from the top one (corners 4 → 5) clockwise, trimmed at the corners for the gaps.
  const RING = 23;
  const TRIM = 0.1;
  const SIDES = Array.from({ length: 6 }, (_, k) => {
    const [a, b] = [corner(RING, (4 + k) % 6), corner(RING, (5 + k) % 6)];
    const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    return { from: at(TRIM), to: at(1 - TRIM), at };
  });
  let ring = $derived(
    SIDES.map((side, k) => {
      const filled = health == null ? 0 : Math.min(1, Math.max(0, (health - (100 / 6) * k) / (100 / 6)));
      return { ...side, end: filled > 0 ? side.at(TRIM + (1 - 2 * TRIM) * filled) : null };
    }),
  );
  let ink = $derived(health == null ? GREY : level(health));
  let ringed = $derived(health !== undefined);
  let box = $derived(ringed ? 54 : 38);
</script>

<svg width={box * size} height={(ringed ? 50 : 40) * size} viewBox={ringed ? '-27 -25 54 50' : '-19 -19 38 40'} stroke={color} fill="none"
  stroke-width={1.8 * Math.max(size, 0.7) / size} stroke-linejoin="round" stroke-linecap="round">
  {#if ringed}
    {#each ring as side}
      <line x1={side.from[0]} y1={side.from[1]} x2={side.to[0]} y2={side.to[1]} stroke="var(--off)" stroke-width="4" stroke-linecap="butt" />
      {#if side.end}<line x1={side.from[0]} y1={side.from[1]} x2={side.end[0]} y2={side.end[1]} stroke={ink} stroke-width="4" stroke-linecap="butt" />{/if}
    {/each}
  {/if}
  <polygon points={hex} fill={color} fill-opacity="0.12" stroke-width="1.5" />
  {#snippet person(s)}
    <circle cy={-7 * s} r={2.6 * s} />
    <polyline points="0,{-4 * s} 0,{3 * s}" />
    <polyline points="{-5 * s},0 0,{-2.5 * s} {5 * s},0" />
    <polyline points="{-4 * s},{10 * s} 0,{3 * s} {4 * s},{10 * s}" />
  {/snippet}
  {#if mode === 'foot'}
    {@render person(1)}
  {:else if mode === 'eva'}
    {@render person(0.75)}
    {#each dots as [x, y]}<circle cx={x} cy={y} r="1" fill={color} stroke="none" />{/each}
  {:else if mode === 'ship'}
    <polygon points="0,-10 9,8 0,4 -9,8" fill={color} fill-opacity="0.35" />
  {:else}
    <polyline points="-6,0 6,0" />
  {/if}
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }
</style>
