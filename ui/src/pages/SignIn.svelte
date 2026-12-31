<script>
  import Intro from '../hud/Intro.svelte';
  import { app, call, openUrl } from '../lib/store.svelte.js';

  let view = $derived(app.view);
  let server = $state(app.view.server);
</script>

<div class="center">
  <Intro step={1} title="Sign in">
    <div class="body">
      {#if view.pairing}
        <p>Match this code in your browser.</p>
        <div class="code">{view.pairing.code}</div>
        <div class="row">
          <button onclick={() => openUrl(view.pairing.url)}>OPEN SIGN-IN PAGE</button>
          <button onclick={() => call('cancel_sign_in')}>CANCEL</button>
        </div>
      {:else}
        <p>Your Discord servers tell StarWing which org you fly with. It sees your name and your server list, never your messages.</p>
        <button class="go" disabled={view.busy} onclick={() => call('sign_in', { server })}>
          {view.busy ? 'SIGNING IN…' : 'SIGN IN WITH DISCORD'}
        </button>
      {/if}
      <!-- Only self-hosters and development need another server. -->
      <details>
        <summary class="label">SERVER</summary>
        <input bind:value={server} placeholder="https://starwing.dev" disabled={view.busy || Boolean(view.pairing)} />
      </details>
    </div>
  </Intro>
</div>

<style>
  .center {
    min-height: 100%;
    display: grid;
    place-content: center;
    place-items: center;
    grid-template-columns: minmax(0, 100%);
  }
  .body {
    text-align: center;
  }
  p {
    margin: 4px 0 10px;
  }
  .go {
    width: 100%;
    min-height: 40px;
    font-size: 20px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .row {
    justify-content: center;
  }
  .code {
    font-size: 48px;
    letter-spacing: 0.2em;
    color: var(--amber);
    margin-bottom: 10px;
    user-select: text;
    -webkit-user-select: text;
  }
  details {
    margin-top: 12px;
  }
  summary {
    cursor: pointer;
  }
  input {
    width: 100%;
    margin-top: 4px;
  }
</style>
