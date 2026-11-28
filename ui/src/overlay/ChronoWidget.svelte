<script>
  import Chrono from '../hud/Chrono.svelte';
  import { app } from '../lib/store.svelte.js';
  import { chronoSet, commsSource } from '../lib/hud.js';

  /**
   * Your chronometer (the wing's, or the local one with no wing link), with the org-wide timer
   * above it while that one's set. No buttons: the widget looks the same in every mode, so
   * layout editing shows its real size. Control it with "/c" in chat or from the ME tab.
   */
  let { background } = $props();
  let view = $derived(app.view);
  let source = $derived(commsSource(view));
  let org = $derived(!source.local && chronoSet(source.chronos?.org));
</script>

<div class="stack">
  {#if org}
    <Chrono wing={source} wingId="org" {background} height={56} />
  {/if}
  {#if source.chronoKey}
    <Chrono wing={source} wingId={source.chronoKey} {background} height={org ? 40 : 56} />
  {/if}
</div>

<style>
  .stack {
    display: flex;
    flex-direction: column;
  }
</style>
