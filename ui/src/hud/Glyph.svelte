<script>
  /** Small line icons standing in for gauge labels, drawn on a 13 px grid. */
  let { kind, size = 13, color = 'var(--orange)' } = $props();

  const droplet = Array.from({ length: 13 }, (_, step) => {
    const angle = (Math.PI * step) / 12;
    return `${4 * Math.cos(angle)},${2 + 4 * Math.sin(angle)}`;
  })
    .concat('0,-6')
    .join(' ');
</script>

<svg width={size} height={size} viewBox="-6.5 -6.5 13 13" stroke={color} fill="none" stroke-width="1.4"
  stroke-linejoin="round" stroke-linecap="round">
  {#if kind === 'O2'}
    <circle cx="-1.5" cy="1.5" r="3.6" /><circle cx="3.5" cy="-3.5" r="2" />
  {:else if kind === 'FOOD'}
    <polyline points="0,-6 0,6" /><polyline points="-3,-6 -3,-2 3,-2 3,-6" />
  {:else if kind === 'WATER'}
    <polygon points={droplet} />
  {:else if kind === 'H2'}
    <polyline points="-4,-3 -4,6 4,6 4,-3 -4,-3" /><polyline points="-1,-3 -1,-6 2,-6" />
  {:else if kind === 'QT'}
    <circle r="5.5" /><circle r="1.8" fill={color} stroke="none" />
  {:else if kind === 'BOOST'}
    <polyline points="-5,-5 0,0 -5,5" /><polyline points="0,-5 5,0 0,5" />
  {:else if kind === 'HULL'}
    <polygon points="0,-6 5.5,5 0,2.5 -5.5,5" />
  {:else if kind === 'SHD'}
    <polygon points="-5,-5 5,-5 5,0 0,6 -5,0" />
  {/if}
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }
</style>
