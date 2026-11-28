<script>
  import Chrono from '../hud/Chrono.svelte';
  import { app } from '../lib/store.svelte.js';
  import { chronoSet, commsSource, seesOrg } from '../lib/hud.js';

  /**
   * Your chronometer (the wing's, or the local one with no wing link), with the org-wide timer
   * above it while that one's set. Buttons show while the overlay takes input.
   */
  let { background, mode } = $props();
  let view = $derived(app.view);
  let source = $derived(commsSource(view));
  let org = $derived(!source.local && chronoSet(source.chronos?.org));
</script>

<div class="stack">
  {#if org}
    <Chrono wing={source} wingId="org" controls={mode === 'interactive' && seesOrg(view.activeOrg?.role)} {background} height={56} />
  {/if}
  {#if source.chronoKey}
    <Chrono wing={source} wingId={source.chronoKey} controls={mode === 'interactive'} {background} height={org ? 40 : 56} />
  {/if}
</div>

<style>
  .stack {
    display: flex;
    flex-direction: column;
  }
</style>
