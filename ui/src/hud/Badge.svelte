<script>
  import Mode from './Mode.svelte';
  import { MODE_COLORS, level, shieldColor, GREY } from '../lib/hud.js';

  /**
   * Hex badge with a glyph for what the pilot is doing; `size` 1 is the card's.
   * `health` (0–100) wraps it in a six-segment hex ring, one side per sixth, filling clockwise
   * from the top; `undefined` draws no ring, `null` an empty one. `faces` ([front, back, left, right] in percent,
   * see `shieldFaces`) makes the ring a ship's shields instead: front on top, a hit side opens from its corners.
   * `tight` leaves no room around the ring, for a caller that spaces it.
   */
  let { mode, size = 1, health = undefined, faces = null, tight = false } = $props();

  let color = $derived(MODE_COLORS[mode]);
  const corner = (radius, i) => [radius * Math.cos((i * Math.PI) / 3), radius * Math.sin((i * Math.PI) / 3)];
  const hex = Array.from({ length: 6 }, (_, i) => corner(17, i).join(',')).join(' ');

  // Ring sides from the top one (corners 4 → 5) clockwise, trimmed at the corners for the gaps.
  const RING = 23;
  const TRIM = 0.07;
  const SIDES = Array.from({ length: 6 }, (_, k) => {
    const [a, b] = [corner(RING, (4 + k) % 6), corner(RING, (5 + k) % 6)];
    const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    return { from: at(TRIM), to: at(1 - TRIM), at };
  });
  let ink = $derived(health == null ? GREY : level(health));
  // The shield face each side belongs to. With only a front and a back, each has half the ring.
  let face = $derived(faces?.[2] === undefined ? [0, 0, 1, 1, 1, 0] : [0, 3, 3, 1, 2, 2]);
  let ring = $derived(
    SIDES.map((side, k) => {
      if (faces) {
        const percent = faces[face[k]];
        const half = percent == null ? 0 : (0.5 - TRIM) * (percent < 0.5 ? 1 : Math.min(1, percent / 100));
        return { ...side, start: side.at(0.5 - half), end: half ? side.at(0.5 + half) : null, color: shieldColor(percent) };
      }
      const filled = health == null ? 0 : Math.min(1, Math.max(0, (health - (100 / 6) * k) / (100 / 6)));
      return { ...side, start: side.from, end: filled > 0 ? side.at(TRIM + (1 - 2 * TRIM) * filled) : null, color: ink };
    }),
  );
  let ringed = $derived(faces != null || health !== undefined);
  let [width, height] = $derived(tight ? [48, 42] : ringed ? [54, 50] : [38, 40]);
</script>

<svg width={width * size} height={height * size} viewBox="{-width / 2} {ringed ? -height / 2 : -19} {width} {height}" stroke={color} fill="none"
  stroke-width={1.8 * Math.max(size, 0.7) / size} stroke-linejoin="round" stroke-linecap="round">
  {#if ringed}
    {#each ring as side}
      <line x1={side.from[0]} y1={side.from[1]} x2={side.to[0]} y2={side.to[1]} stroke="var(--off)" stroke-width="4" stroke-linecap="butt" />
      {#if side.end}<line x1={side.start[0]} y1={side.start[1]} x2={side.end[0]} y2={side.end[1]} stroke={side.color} stroke-width="4" stroke-linecap="butt" />{/if}
    {/each}
  {/if}
  <polygon points={hex} fill={color} fill-opacity="0.12" stroke-width="1.5" />
  <Mode {mode} />
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }
</style>
