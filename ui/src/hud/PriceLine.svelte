<script>
  /**
   * A commodity's best prices day by day (`past`: [[day, buy, sell]], 0 = nobody trades it): cyan to buy, amber to sell,
   * on one scale, dates below, and the day under the pointer above.
   */
  let { past } = $props();
  const [W, H, LEFT, RIGHT, TOP, FLOOR] = [960, 190, 56, 906, 8, 166]; // the box, and the plot in it
  const LINES = [[1, 'var(--cyan)', 'BUY'], [2, 'var(--amber)', 'SELL']];
  let prices = $derived(past.flatMap(([, buy, sell]) => [buy, sell]).filter(Boolean));
  let [low, high] = $derived([Math.min(...prices), Math.max(...prices)]);
  let [first, last] = $derived([past[0]?.[0] ?? 0, past.at(-1)?.[0] ?? 0]);
  const x = (day) => LEFT + ((day - first) / (last - first || 1)) * (RIGHT - LEFT);
  const y = (price) => FLOOR - 6 - ((price - low) / (high - low || 1)) * (FLOOR - 6 - TOP);
  // Every day while they fit, else every few, counted back from today.
  let step = $derived(Math.ceil((last - first) / 12) || 1);
  let days = $derived(past.map(([day]) => day).filter((day) => (last - day) % step === 0));
  // A day without a price breaks the line.
  const path = (field) => past.map((row, at) => (row[field] ? `${past[at - 1]?.[field] ? 'L' : 'M'}${x(row[0]).toFixed(1)} ${y(row[field]).toFixed(1)}` : '')).join('');
  let near = $state(null);
  function point(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    near = past.reduce((best, row) => (Math.abs(x(row[0]) - at) < Math.abs(x(best[0]) - at) ? row : best));
  }
  const date = (day) => new Date(day * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const money = (value) => (value ? value.toLocaleString('en-US') : '–');
  let end = $derived(past.at(-1));
</script>

{#if past.length > 1 && prices.length}
  <div class="read"><b>{date((near ?? end)[0])}</b>{#each LINES as [field, color, name] (field)}<span><i style:background={color}></i>{name} {money((near ?? end)[field])}</span>{/each}</div>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg viewBox="0 0 {W} {H}" role="img" aria-label="Best prices, {date(first)} to {date(last)}: buy {money(end[1])}, sell {money(end[2])}" onpointermove={point} onpointerleave={() => (near = null)}>
    {#each days as day (day)}
      <line x1={x(day)} x2={x(day)} y1={TOP} y2={FLOOR + 4} class="rule" />
      <text x={x(day)} y={H - 6} text-anchor="middle" class="scale">{date(day)}</text>
    {/each}
    {#each new Set([low, high]) as price (price)}
      <line x1={LEFT} x2={RIGHT} y1={y(price)} y2={y(price)} class="rule" />
      <text x={LEFT - 6} y={y(price) + 4} text-anchor="end" class="scale">{money(price)}</text>
    {/each}
    <line x1={LEFT} x2={RIGHT} y1={FLOOR} y2={FLOOR} class="floor" />
    {#if near}<line x1={x(near[0])} x2={x(near[0])} y1={TOP} y2={FLOOR} class="hair" />{/if}
    {#each LINES as [field, color, name] (field)}
      <path d={path(field)} stroke={color} />
      {#if end[field]}<text x={RIGHT + 8} y={y(end[field]) + 4}>{name}</text>{/if}
      {#if near?.[field]}<circle cx={x(near[0])} cy={y(near[field])} r="4" fill={color} />{/if}
    {/each}
  </svg>
{:else}
  <p>The price line starts with the second day of prices.</p>
{/if}

<style>
  svg {
    display: block;
    width: 100%;
    height: auto;
  }
  path {
    fill: none;
    stroke-width: 2;
    stroke-linejoin: round;
  }
  circle {
    stroke: var(--background);
    stroke-width: 2;
  }
  .rule {
    stroke: rgba(255, 153, 0, 0.2);
  }
  .floor {
    stroke: var(--orange);
  }
  .hair {
    stroke: var(--grey);
  }
  text {
    fill: var(--white);
    font-size: 12px;
  }
  .scale {
    fill: var(--grey);
  }
  .read {
    display: flex;
    gap: 14px;
    font-size: 13px;
  }
  i {
    display: inline-block;
    width: 12px;
    height: 3px;
    margin-right: 5px;
    vertical-align: middle;
  }
  p {
    margin: 4px 0;
    color: var(--grey);
    font-size: 13px;
  }
</style>
