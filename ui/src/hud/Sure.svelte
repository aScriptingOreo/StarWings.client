<script>
  /**
   * The one way to remove something that is gone for others too, or can't be brought back: the first press asks,
   * the second does it. Looking elsewhere, or waiting, takes the question back.
   * `on`: drawn as a pressed button, for one that takes back what it did (SHARED WITH ORG).
   */
  let { onsure, on = false, ask = 'SURE?', label, title, children } = $props();
  let asking = $state(false);
  $effect(() => {
    if (!asking) return;
    const timer = setTimeout(() => (asking = false), 4000);
    return () => clearTimeout(timer);
  });
</script>

<button type="button" class:asking class:on {title} aria-label={asking ? `${ask} ${label ?? ''}` : label} onblur={() => (asking = false)}
  onclick={() => (asking ? ((asking = false), onsure()) : (asking = true))}>{#if asking}{ask}{:else}{@render children()}{/if}</button>

<style>
  .on {
    background: var(--orange);
    color: #000;
  }
  .asking,
  .asking:hover:not(:disabled) {
    border-color: var(--red);
    background: var(--red);
    color: #000;
  }
</style>
