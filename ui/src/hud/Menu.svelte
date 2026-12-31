<script>
  /**
   * A right-click menu inside a positioned box `width` x `height`, opened at `x`, `y` in it.
   * `items`: `[{ text, color, run, sure }]`; one without `run` is a small heading, one with `sure` asks before it runs (as hud/Sure.svelte). Arrows move, Enter picks, Esc or a
   * press elsewhere closes.
   */
  let { x, y, width, height, title, items, onclose } = $props();
  let menu = $state();
  let [wide, tall] = $state([0, 0]);

  $effect(() => {
    const before = document.activeElement;
    menu.focus({ preventScroll: true });
    return () => menu?.contains(document.activeElement) && before?.focus?.({ preventScroll: true });
  });
  function keydown(event) {
    if (event.key === 'Escape') onclose();
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const rows = [...menu.querySelectorAll('button')];
    const at = rows.indexOf(document.activeElement);
    rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length]?.focus();
  }
  let asking = $state.raw(null);
  const pick = (item) => (item.sure && asking !== item ? (asking = item) : (onclose(), item.run()));
</script>

<svelte:window onpointerdowncapture={(event) => !menu?.contains(event.target) && onclose()} onblur={onclose} onresize={onclose} />

<div class="menu" role="menu" tabindex="-1" aria-label={title} bind:this={menu} bind:offsetWidth={wide} bind:offsetHeight={tall} onkeydown={keydown}
  oncontextmenu={(event) => event.preventDefault()}
  style:left="{Math.max(0, Math.min(x, width - wide))}px" style:top="{Math.max(0, Math.min(y, height - tall))}px">
  <b>{title}</b>
  {#each items as item, index (index)}
    {#if item.run}<button role="menuitem" style:color={asking === item ? 'var(--red)' : item.color} onclick={() => pick(item)}>{asking === item ? `SURE? ${item.text}` : item.text}</button>
    {:else}<i>{item.text}</i>{/if}
  {/each}
</div>

<style>
  .menu {
    position: absolute;
    z-index: 5;
    display: flex;
    flex-direction: column;
    min-width: 170px;
    max-width: 280px;
    padding: 4px 0;
    background: var(--background);
    border: 1px solid var(--line);
    border-left: 3px solid var(--orange);
    outline: none;
  }
  b {
    padding: 0 10px 2px;
    color: var(--white);
    font-weight: 600;
  }
  i {
    padding: 3px 10px 0;
    color: var(--orange);
    font-size: 11px;
    font-style: normal;
  }
  button {
    padding: 1px 10px;
    border: none;
    background: transparent;
    text-align: left;
  }
  button:hover,
  button:focus-visible {
    background: var(--off);
    outline: none;
  }
</style>
