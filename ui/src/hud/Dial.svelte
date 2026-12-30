<script>
  /** A round gauge in slanted steps, open at the bottom: `share` 0-1 lit in `color`, the number in the middle. */
  let { share, text, unit = '', color = 'var(--orange)' } = $props();
  const STEPS = 24;
  const [FROM, TURN] = [-220, 260]; // degrees, clockwise from the right
  const spot = (angle, r) => `${(Math.cos((angle * Math.PI) / 180) * r).toFixed(2)},${(Math.sin((angle * Math.PI) / 180) * r).toFixed(2)}`;
  const step = (index) => {
    const from = FROM + (index * TURN) / STEPS;
    const to = from + TURN / STEPS - 2.5;
    return `${spot(from + 3, 48)} ${spot(to + 3, 48)} ${spot(to, 38)} ${spot(from, 38)}`;
  };
  let lit = $derived(share == null ? 0 : Math.ceil(share * STEPS - 0.001));
</script>

<svg viewBox="-50 -50 100 90" aria-hidden="true">
  {#each { length: STEPS }, index}<polygon points={step(index)} fill={index < lit ? color : 'var(--off)'} />{/each}
  <text y="9" font-size={text.length > 5 ? 22 : 29} fill={share == null ? 'var(--grey)' : 'var(--white)'}>{text}</text>
  {#if unit}<text y="26" font-size="12" fill="var(--orange)">{unit}</text>{/if}
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  text {
    font-family: inherit;
    font-weight: 600;
    text-anchor: middle;
  }
</style>
