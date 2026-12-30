<script>
  import Intro from '../hud/Intro.svelte';
  import { app, call, setSettings } from '../lib/store.svelte.js';

  let view = $derived(app.view);
  let receiving = $derived(view.local.receiving);
  let passphrase = $state(app.view.settings.passphrase ?? '');
  // The game's own limits: up to 128 printable ASCII characters, no space at either end.
  let valid = $derived(/^[\x20-\x7e]{0,128}$/.test(passphrase.trim()));
  // Not on every keystroke: the game stalls for a second after each wrong passphrase.
  const save = () => valid && setSettings({ passphrase: passphrase.trim() });
  const rows = ['Game Telemetry', 'Game Telemetry Debug Info'];
</script>

<div class="backdrop">
  <div class="modal" role="dialog" aria-modal="true" aria-labelledby="setup-title">
    <Intro step={2} title="Game telemetry" id="setup-title">
      <p>StarWing reads your ship and vitals from the game itself. The game only answers with your passphrase.</p>
      <ol>
        <li>In Star Citizen, open <b>Options</b>, then <b>Comms, FOIP, VR &amp; Head Tracking</b>.</li>
        <li>Scroll to the <b>end of the list</b>.</li>
        <li>Set both switches to <b>Yes</b>, then click <b>Game Telemetry Passphrase</b> to copy it:</li>
      </ol>
      <!-- A drawing of those rows in the game's menu. -->
      <div class="menu" aria-hidden="true">
        <div class="head">COMMS, FOIP, VR &amp; HEAD TRACKING <span>bottom of the list</span></div>
        {#each rows as row (row)}
          <div class="line"><span>{row}</span><em>Yes</em></div>
        {/each}
        <div class="line pick"><span>Game Telemetry Passphrase</span><em>click to copy</em></div>
      </div>
      <ol start="4">
        <li>Paste it here (Ctrl+V). Debug Info adds shard, ping and server FPS.</li>
      </ol>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        type="text"
        spellcheck="false"
        autocomplete="off"
        autofocus
        aria-label="Game Telemetry Passphrase"
        bind:value={passphrase}
        onchange={save}
        onpaste={() => setTimeout(save)}
        placeholder="paste your passphrase"
      />
    <hr />
    {#if !valid}
      <p class="warn">That isn't a passphrase: copy it again with the button in game.</p>
    {:else if receiving}
      <p class="ok">Connected. Receiving game telemetry.</p>
    {:else if view.local.denied}
      <p class="warn">The game refused this passphrase. Copy it again.</p>
    {:else if view.settings.passphrase}
      <p>Saved. Waiting for the game: start Star Citizen and load into the universe.</p>
    {:else}
      <p>Without it your wing sees nothing from you.</p>
    {/if}
    <div class="row">
      <button onclick={() => (save(), call('close_telemetry_setup'))}>
        {receiving ? 'Done' : view.settings.passphrase ? 'Continue' : 'Skip for now'}
      </button>
    </div>
    </Intro>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.92);
    display: grid;
    place-items: center;
    z-index: 10;
  }
  .modal {
    width: min(560px, calc(100vw - 42px));
    height: calc(100vh - 42px);
    display: grid;
    place-content: center;
    grid-template: minmax(0, max-content) / minmax(0, 100%);
  }
  ol {
    margin: 6px 0;
    padding-left: 20px;
  }
  b {
    font-weight: 600;
    color: var(--amber);
  }
  .menu {
    border: 1px solid var(--line);
    padding: 4px 8px 6px;
    margin-left: 20px;
  }
  .head {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    color: var(--orange);
    font-size: 13px;
    margin-bottom: 4px;
  }
  .head span {
    color: var(--grey);
  }
  .line {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 1px 6px;
  }
  .line em {
    font-style: normal;
    color: var(--green);
  }
  .pick {
    outline: 1px solid var(--amber);
    color: var(--amber);
  }
  .pick em {
    color: var(--amber);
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
  .row {
    justify-content: center;
  }
</style>
