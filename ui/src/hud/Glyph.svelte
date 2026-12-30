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
    <!-- Lungs: windpipe forking into two lobes. -->
    <polyline points="0,-6 0,-1.5" /><polyline points="-1.6,0 0,-1.5 1.6,0" />
    <path d="M -1.6,-1.5 C -5,-3 -6,1.5 -5.6,4.5 C -5.3,6 -2.5,6 -1.6,4.6 Z" fill={color} fill-opacity="0.3" />
    <path d="M 1.6,-1.5 C 5,-3 6,1.5 5.6,4.5 C 5.3,6 2.5,6 1.6,4.6 Z" fill={color} fill-opacity="0.3" />
  {:else if kind === 'FOOD'}
    <!-- Fork and knife. -->
    <polyline points="-5.2,-6 -5.2,-2.5 -1.2,-2.5 -1.2,-6" /><polyline points="-3.2,-6 -3.2,6" />
    <path d="M 3.2,6 L 3.2,-6 C 5.8,-4.5 5.8,-0.5 3.2,0.5" fill={color} fill-opacity="0.3" />
  {:else if kind === 'WATER'}
    <!-- A drop. -->
    <polygon points={droplet} fill={color} fill-opacity="0.3" />
  {:else if kind === 'H2'}
    <polyline points="-4,-3 -4,6 4,6 4,-3 -4,-3" /><polyline points="-1,-3 -1,-6 2,-6" />
  {:else if kind === 'QT'}
    <circle r="5.5" /><circle r="1.8" fill={color} stroke="none" />
  {:else if kind === 'BOOST'}
    <polyline points="-5,-5 0,0 -5,5" /><polyline points="0,-5 5,0 0,5" />
  {:else if kind === 'HULL'}
    <polygon points="0,-6 5.5,5 0,2.5 -5.5,5" />
  {:else if kind === 'UNPLUGGED'}
    <!-- Plug pulled from its socket: cable, plug with two prongs, a gap, the open socket, cable. -->
    <polyline points="-6.5,0 -5,0" /><rect x="-5" y="-2.6" width="3.4" height="5.2" fill={color} fill-opacity="0.3" />
    <polyline points="-1.6,-1.3 0,-1.3" /><polyline points="-1.6,1.3 0,1.3" />
    <polyline points="4.6,-2.6 2.6,-2.6 2.6,2.6 4.6,2.6" /><polyline points="4.6,0 6.5,0" />
  {:else if kind === 'FLARE'}
    <!-- A burning flare: a core with sparks all around. -->
    <circle r="1.8" fill={color} />
    <path d="M 0,-3.8 V -6 M 0,3.8 V 6 M -3.8,0 H -6 M 3.8,0 H 6 M -2.7,-2.7 L -4.3,-4.3 M 2.7,-2.7 L 4.3,-4.3 M -2.7,2.7 L -4.3,4.3 M 2.7,2.7 L 4.3,4.3" />
  {:else if kind === 'NOISE'}
    <!-- A jammed signal. -->
    <polyline points="-6,0 -4.5,0 -3,-4 -1,5 1,-6 3,3.5 4.5,0 6,0" />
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
