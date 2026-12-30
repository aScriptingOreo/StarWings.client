<script>
  import { GREY, WHITE } from '../lib/hud.js';

  /**
   * A gauge as a small hexagon: the number `foot` stands in for its bottom, the rest fills clockwise from
   * the lower left with `value` percent (`null`: no data). What it is about goes in the middle: `label`, or children
   * drawn around 0,0.
   */
  let { value, foot, color, label = '', height = 32, children } = $props();

  // Drawn in pixels of the final size, so words and lines keep theirs. Flat top, all sides alike.
  const LINE = 2.5;
  const NUMBER = 16;
  const CAPS = 0.7; // height of a capital or digit in this font
  const middle = (LINE - CAPS * NUMBER) / 2; // halfway between the top side and the number, at any height
  let side = $derived((height - LINE) / Math.sqrt(3));
  let half = $derived((height - LINE) / 2);
  let width = $derived(2 * side + LINE);
  let ring = $derived(`M ${-side * 0.78},${half * 0.44} L ${-side},0 L ${-side / 2},${-half} L ${side / 2},${-half} L ${side},0 L ${side * 0.78},${half * 0.44}`);
</script>

<svg {width} {height} viewBox="{-width / 2} {-height / 2} {width} {height}" fill="none" stroke-width={LINE} stroke-linejoin="round">
  <path d={ring} stroke="var(--off)" />
  {#if value > 0}<path d={ring} stroke={color} pathLength="100" stroke-dasharray="{Math.min(100, value)} 200" />{/if}
  <g transform="translate(0,{middle})">
    {#if children}{@render children()}{:else}<text y={(CAPS * 15) / 2} font-size="15" fill={color}>{label}</text>{/if}
  </g>
  <text y={half + LINE / 2} font-size={NUMBER} fill={value == null ? GREY : WHITE}>{foot}</text>
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }
  text {
    font-family: inherit;
    font-weight: 600;
    text-anchor: middle;
  }
</style>
