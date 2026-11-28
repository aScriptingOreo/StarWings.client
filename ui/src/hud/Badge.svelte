<script>
  import { MODE_COLORS } from '../lib/hud.js';

  /** Hex badge with a glyph for what the pilot is doing; `size` 1 is the card's. */
  let { mode, size = 1 } = $props();

  let color = $derived(MODE_COLORS[mode]);
  const hex = Array.from({ length: 6 }, (_, i) => {
    const angle = (i * Math.PI) / 3;
    return `${17 * Math.cos(angle)},${17 * Math.sin(angle)}`;
  }).join(' ');
  const dots = Array.from({ length: 10 }, (_, i) => {
    const angle = (i * Math.PI) / 5;
    return [11 * Math.cos(angle), 11 * Math.sin(angle)];
  });
</script>

<svg width={38 * size} height={40 * size} viewBox="-19 -19 38 40" stroke={color} fill="none"
  stroke-width={1.8 * Math.max(size, 0.7) / size} stroke-linejoin="round" stroke-linecap="round">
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
