<svelte:options namespace="svg" />

<script>
  import { MODE_COLORS } from '../lib/hud.js';

  /** The drawn glyph for what a pilot is doing, about 20 units across, for a hexagon's middle. */
  let { mode } = $props();

  let color = $derived(MODE_COLORS[mode]);
  const dots = Array.from({ length: 10 }, (_, i) => {
    const angle = (i * Math.PI) / 5;
    return [11 * Math.cos(angle), 11 * Math.sin(angle)];
  });
</script>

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
