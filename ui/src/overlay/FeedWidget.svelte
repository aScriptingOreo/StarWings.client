<script>
  import Feed from '../hud/Feed.svelte';
  import Notice from '../hud/Notice.svelte';
  import { app, nameOf } from '../lib/store.svelte.js';

  /** The last few wing events, each shown for a minute after this window first saw it. */
  let { background, mode } = $props();

  const TICKER_MS = 60_000;

  let wing = $derived(app.view.wing);
  const seen = new Map();
  let now = $state(Date.now());
  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(tick);
  });
  let ticker = $derived(
    (wing?.feed ?? [])
      .filter(({ event }) => {
        if (!seen.has(event.key)) seen.set(event.key, Date.now());
        return now - seen.get(event.key) < TICKER_MS;
      })
      .slice(-3)
      .reverse()
      .map((entry) => ({ name: nameOf(wing, entry.memberId), event: entry.event })),
  );
</script>

<div class="feed">
  {#if ticker.length}
    <Feed entries={ticker} {background} />
  {:else if mode === 'layout'}
    <Notice text="NEW WING EVENTS SHOW HERE FOR A MINUTE" color="var(--grey)" {background} />
  {/if}
</div>

<style>
  .feed {
    width: max-content;
    min-width: 280px;
    max-width: 700px;
  }
</style>
