<script>
  /**
   * A commodity's best prices day by day (`past`: [[day, buy, sell]], 0 = nobody trades it): cyan to buy, amber to sell,
   * on one scale. `big` adds the scale, names at the line ends and the day under the pointer.
   */
  let { past, big = false } = $props();
  let [w, h] = $derived(big ? [960, 170] : [120, 26]);
  const LINES = [[1, 'var(--cyan)', 'BUY'], [2, 'var(--amber)', 'SELL']];
  let prices = $derived(past.flatMap(([, buy, sell]) => [buy, sell]).filter(Boolean));
  let [low, high] = $derived([Math.min(...prices), Math.max(...prices)]);
  let [first, last] = $derived([past[0]?.[0] ?? 0, past.at(-1)?.[0] ?? 0]);
  const x = (day) => 4 + ((day - first) / (last - first || 1)) * (w - (big ? 70 : 8));
  const y = (price) => h - 5 - ((price - low) / (high - low || 1)) * (h - 10);
  // A day without a price breaks the line.
  const path = (field) => past.map((row, at) => (row[field] ? `${past[at - 1]?.[field] ? 'L' : 'M'}${x(row[0]).toFixed(1)} ${y(row[field]).toFixed(1)}` : '')).join('');
  let near = $state(null);
  function point(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * w;
    near = past.reduce((best, row) => (Math.abs(x(row[0]) - at) < Math.abs(x(best[0]) - at) ? row : best));
  }
  const date = (day) => new Date(day * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const money = (value) => (value ? value.toLocaleString('en-US') : '–');
  let end = $derived(past.at(-1));
</script>

{#if past.length > 1 && prices.length}
  {#if big}
    <div class="read"><b>{date((near ?? end)[0])}</b>{#each LINES as [field, color, name] (field)}<span><i style:background={color}></i>{name} {money((near ?? end)[field])}</span>{/each}</div>
  {/if}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg viewBox="0 0 {w} {h}" class:big role="img" aria-label="Best prices, {date(first)} to {date(last)}: buy {money(end[1])}, sell {money(end[2])}" onpointermove={big ? point : undefined} onpointerleave={() => (near = null)}>
    {#if big}
      {#each [low, high] as price, at (at)}
        <line x1="4" x2={w - 66} y1={y(price)} y2={y(price)} class="rule" />
        <text x="4" y={at ? y(price) + 11 : y(price) - 3} class="scale">{money(price)}</text>
      {/each}
      {#if near}<line x1={x(near[0])} x2={x(near[0])} y1="2" y2={h - 2} class="hair" />{/if}
    {/if}
    {#each LINES as [field, color, name] (field)}
      <path d={path(field)} stroke={color} />
      {#if big && end[field]}<text x={x(last) + 8} y={Math.min(h - 3, y(end[field]) + 4)}>{name}</text>{/if}
      {#if near?.[field]}<circle cx={x(near[0])} cy={y(near[field])} r="4" fill={color} />{/if}
    {/each}
  </svg>
{:else if big}
  <p>The price line starts with the second day of prices.</p>
{/if}

<style>
  svg {
    display: block;
    width: 120px;
    height: 26px;
  }
  .big {
    width: 100%;
    height: auto;
  }
  path {
    fill: none;
    stroke-width: 2;
    stroke-linejoin: round;
  }
  svg:not(.big) path {
    stroke-width: 1.5;
  }
  circle {
    stroke: var(--background);
    stroke-width: 2;
  }
  .rule {
    stroke: rgba(255, 153, 0, 0.2);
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
    font-size: 11px;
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
