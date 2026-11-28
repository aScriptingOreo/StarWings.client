<script>
  /**
   * Seven-segment readout in inline SVG, slanted like a cockpit timer, with every unlit
   * segment ghosted behind it. `text` may hold digits, ':', '.' and '-'.
   */
  let { text, color = 'var(--green)', height = 48 } = $props();

  const T = 10; // segment thickness in a 60×100 cell
  const horizontal = (y) => `7,${y} 12,${y - T / 2} 48,${y - T / 2} 53,${y} 48,${y + T / 2} 12,${y + T / 2}`;
  const vertical = (x, top, bottom) =>
    `${x},${top} ${x + T / 2},${top + 5} ${x + T / 2},${bottom - 5} ${x},${bottom} ${x - T / 2},${bottom - 5} ${x - T / 2},${top + 5}`;
  const SEGMENTS = {
    a: horizontal(5),
    b: vertical(55, 7, 49),
    c: vertical(55, 51, 93),
    d: horizontal(95),
    e: vertical(5, 51, 93),
    f: vertical(5, 7, 49),
    g: horizontal(50),
  };
  const LIT = {
    0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g',
  };
  const ADVANCE = 72;
  const NARROW = 22;

  let cells = $derived.by(() => {
    let x = 0;
    return [...text].map((char) => {
      const cell = { char, x };
      x += char === ':' || char === '.' ? NARROW : ADVANCE;
      return cell;
    });
  });
  let width = $derived(cells.length ? cells.at(-1).x + (/[:.]/.test(cells.at(-1).char) ? NARROW : ADVANCE) : 0);
</script>

<svg viewBox="-6 -2 {width + 12} 104" height={height} style:--c={color} aria-label={text} role="img">
  <g transform="skewX(-7)">
    {#each cells as { char, x }}
      <g transform="translate({x} 0)">
        {#if char === ':'}
          <rect class="on" x="3" y="26" width="10" height="10" />
          <rect class="on" x="3" y="66" width="10" height="10" />
        {:else if char === '.'}
          <rect class="on" x="3" y="88" width="10" height="10" />
        {:else}
          {#each Object.entries(SEGMENTS) as [name, points]}
            <polygon {points} class:on={(LIT[char] ?? '').includes(name)} />
          {/each}
        {/if}
      </g>
    {/each}
  </g>
</svg>

<style>
  /* One glow for the whole readout: cheaper than one per segment on a full-screen overlay. */
  svg {
    display: block;
    overflow: visible;
    filter: drop-shadow(0 0 4px var(--c));
  }
  polygon,
  rect {
    fill: var(--c);
    opacity: 0.08;
  }
  .on {
    opacity: 1;
  }
</style>
