<script module>
  // When this window first saw each event: shared by every visor strip copy of the widget, so
  // they all drop a line at the same moment (a copy made later would otherwise restart its minute).
  const seen = new Map();
</script>

<script>
  import Feed from '../hud/Feed.svelte';
  import Notice from '../hud/Notice.svelte';
  import { updatesOnly } from './widgets.js';
  import { app, nameOf } from '../lib/store.svelte.js';
  import { clock } from '../lib/clock.svelte.js';

  /** The last few wing events; "only on update" shows each for a minute after this window first saw it. */
  let { background, mode, layout } = $props();

  const TICKER_MS = 60_000;

  let wing = $derived(app.view.wing);
  let onUpdate = $derived(updatesOnly(layout, 'feed'));
  let ticker = $derived(
    (wing?.feed ?? [])
      .filter(({ event }) => {
        if (!seen.has(event.key)) seen.set(event.key, Date.now());
        return !onUpdate || clock.now - seen.get(event.key) < TICKER_MS;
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
