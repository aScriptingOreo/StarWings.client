<script>
  import Section from '../hud/Section.svelte';
  import { app, call, openUrl } from '../lib/store.svelte.js';

  let view = $derived(app.view);
  let server = $state(app.view.server);
</script>

<Section title="SIGN IN">
  <div class="label">SERVER</div>
  <input class="server" bind:value={server} placeholder="https://starwing.dev" disabled={view.busy} />
  {#if view.pairing}
    <p>Match this code in your browser.</p>
    <div class="code">{view.pairing.code}</div>
    <div class="row">
      <button onclick={() => openUrl(view.pairing.url)}>Open sign-in page</button>
      <button onclick={() => call('cancel_sign_in')}>Cancel</button>
    </div>
  {:else}
    <button class="wide" disabled={view.busy} onclick={() => call('sign_in', { server })}>
      {view.busy ? 'Signing in…' : 'Sign in with Discord'}
    </button>
  {/if}
</Section>

<style>
  .server {
    width: 100%;
    margin: 2px 0 8px;
  }
  .wide {
    width: 100%;
    min-height: 28px;
  }
  p {
    margin: 4px 0;
  }
  .code {
    font-size: 34px;
    color: var(--amber);
    margin-bottom: 6px;
    user-select: text;
    -webkit-user-select: text;
  }
</style>
