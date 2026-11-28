<script>
  import Ready from '../hud/Ready.svelte';
  import Notice from '../hud/Notice.svelte';
  import { app } from '../lib/store.svelte.js';
  import { seesOrg } from '../lib/hud.js';

  /** Only there while a ready check runs (and a little after); answer by hotkey or click. */
  let { background, mode } = $props();
  let view = $derived(app.view);
  let role = $derived(view.activeOrg?.role);
</script>

{#if mode === 'layout'}
  <Notice text="READY CHECKS SHOW HERE" color="var(--grey)" {background} />
{:else if view.wing?.comms}
  <Ready wing={view.wing} wingId={view.activeOrg?.wingId} ownId={view.ownId} controls={mode === 'interactive'}
    canCall={seesOrg(role) || role === 'commander'} {background} />
{/if}
