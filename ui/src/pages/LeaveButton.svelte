<script>
  /** Hex button with a door and an outward arrow. */
  let { title, onclick } = $props();
  const hex = Array.from({ length: 6 }, (_, i) => `${13 * Math.cos((i * Math.PI) / 3)},${13 * Math.sin((i * Math.PI) / 3)}`).join(' ');
</script>

<button {title} {onclick} aria-label={title}>
  <svg width="30" height="28" viewBox="-15 -14 30 28">
    <polygon points={hex} class="hex" />
    <polyline points="1,-6 -5,-6 -5,6 1,6" />
    <line x1="-2" y1="0" x2="7" y2="0" />
    <polyline points="4,-3 7,0 4,3" />
  </svg>
</button>

<style>
  button,
  button:hover,
  button:active {
    padding: 0;
    border: none;
    background: none;
  }
  svg {
    display: block;
    fill: none;
    stroke: var(--amber);
    stroke-width: 1.6;
  }
  .hex {
    fill: rgba(255, 153, 0, 0.12);
    stroke: var(--orange);
    stroke-width: 1.5;
  }
  button:hover svg {
    stroke: var(--white);
  }
  button:hover .hex {
    fill: rgba(255, 153, 0, 0.3);
    stroke: var(--orange);
  }
</style>
