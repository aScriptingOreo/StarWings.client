<script>
  import Glyph from './Glyph.svelte';
  import Segments from './Segments.svelte';
  import { level, fixed, GREY } from '../lib/hud.js';

  /** A labelled bar gauge: icon or label, segments, number ("--" without data). */
  let { label, value } = $props();
  const GLYPHS = ['O2', 'FOOD', 'WATER', 'H2', 'QT', 'BOOST', 'HULL', 'SHD'];
  // Vitals tint their icon with the gauge colour, so a low one reads at a glance.
  const VITALS = ['O2', 'FOOD', 'WATER'];
  let tint = $derived(VITALS.includes(label) ? (value == null ? GREY : level(value)) : undefined);
</script>

<span class="bar" title={label}>
  <span class="label" class:icon={GLYPHS.includes(label)}>
    {#if GLYPHS.includes(label)}<Glyph kind={label} color={tint} />{:else}{label}{/if}
  </span>
  <Segments {value} />
  <span class="number" style:color={value == null ? GREY : level(value)}>{fixed(value)}</span>
</span>

<style>
  .bar {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 15px;
    flex: none;
  }
  .label {
    min-width: 30px;
    font-size: 11px;
    color: var(--orange);
  }
  .label.icon {
    min-width: 14px;
  }
  .number {
    width: 24px;
    font-size: 13px;
  }
</style>
