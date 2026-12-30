<script>
  import { SIZE, modelOf, paint } from '../lib/shipicons.js';

  /** A vehicle's own model, small: nose along `axes`, seen like the map around it. Nothing while there's no model. */
  let { vehicle, axes, yaw, pitch, roll = 0, size = SIZE, color = null } = $props();
  let canvas = $state();
  let part = $state.raw(null);
  $effect(() => {
    let current = true;
    modelOf(vehicle).then((found) => current && (part = found));
    return () => (current = false);
  });
  $effect(() => {
    if (part) paint(canvas, part, axes, { yaw, pitch }, size, color);
  });
</script>

<canvas bind:this={canvas} style:rotate="{-roll}rad" style:width="{size}px" style:height="{size}px"></canvas>

<style>
  canvas {
    display: block;
    flex: none;
    /* The picture's own near-black ground drops out over the map. */
    mix-blend-mode: lighten;
  }
</style>
