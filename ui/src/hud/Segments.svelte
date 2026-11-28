<script>
  import { level, GREY } from '../lib/hud.js';

  /** NERV-style slanted segments, one per 25%. The last lit one fills partway. */
  let { value, width = 46, height = 9 } = $props();

  const COUNT = 4;
  const GAP = 2;
  let slant = $derived(height * 0.5);
  let segment = $derived((width - slant - GAP * (COUNT - 1)) / COUNT);
  let color = $derived(value == null ? GREY : level(value));
  const quad = (left, span) =>
    `${left + slant},0 ${left + slant + span},0 ${left + span},${height} ${left},${height}`;
  let parts = $derived(
    Array.from({ length: COUNT }, (_, index) => {
      const left = index * (segment + GAP);
      const filled = value == null ? 0 : Math.min(1, Math.max(0, (value - 25 * index) / 25));
      return { left, lit: filled > 0 ? Math.max(1, segment * filled) : 0 };
    }),
  );
</script>

<svg {width} {height} viewBox="0 0 {width} {height}">
  {#each parts as { left, lit }}
    <polygon points={quad(left, segment)} fill="var(--off)" />
    {#if lit}<polygon points={quad(left, lit)} fill={color} />{/if}
  {/each}
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }
</style>
