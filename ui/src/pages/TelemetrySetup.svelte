<script>
  import { app, call, setSettings } from '../lib/store.svelte.js';

  let receiving = $derived(app.view.local.receiving);
  let passphrase = $state(app.view.settings.passphrase ?? '');
  const save = () => setSettings({ passphrase: passphrase.trim() });
</script>

<div class="backdrop">
  <div class="modal">
    <h2>Connect game telemetry</h2>
    <div class="body">
      <p>In Star Citizen, open Options &gt; Comms, FOIP, VR &amp; Head Tracking and scroll to the end.</p>
      <p>Set Game Telemetry and Game Telemetry Debug Info (shard, ping, server FPS) to Yes, click Game Telemetry Passphrase to copy it, and paste it here.</p>
      <input type="text" spellcheck="false" autocomplete="off" bind:value={passphrase} onchange={save} placeholder="word-word-word" />
    </div>
    <hr />
    {#if receiving}
      <p class="ok">Receiving game telemetry.</p>
    {:else if app.view.local.denied}
      <p class="warn">The game refused this passphrase. Copy it again.</p>
    {:else if app.view.settings.passphrase}
      <p>Waiting for the game. Load into the universe.</p>
    {/if}
    <div class="row">
      <button onclick={() => call('close_telemetry_setup')}>{receiving ? 'Done' : 'Close'}</button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.6);
    display: grid;
    place-items: center;
    z-index: 10;
  }
  .modal {
    width: min(440px, calc(100vw - 42px));
    max-height: calc(100vh - 42px);
    display: flex;
    flex-direction: column;
    background: var(--background);
    border: 1px solid var(--orange);
    padding: 12px 14px;
  }
  .body {
    overflow-y: auto;
  }
  h2 {
    margin: 0 0 6px;
    font-size: 22px;
    font-weight: 600;
    color: var(--orange);
  }
  input {
    width: 100%;
  }
  hr {
    border: none;
    border-top: 1px solid var(--line);
    width: 100%;
  }
  .ok {
    color: var(--green);
  }
  .warn {
    color: var(--amber);
  }
  p {
    margin: 4px 0;
  }
</style>
