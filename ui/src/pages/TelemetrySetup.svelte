<script>
  import Intro from '../hud/Intro.svelte';
  import { app, call, setSettings } from '../lib/store.svelte.js';

  /**
   * Step 2 of a first start, and "Telemetry setup" later on. Nobody gets past it before the game has taken their
   * passphrase once, here or on another device of theirs (`Core::sharing` in app/src/state.rs), because everyone in here sees everyone else's telemetry.
   */
  let view = $derived(app.view);
  let settings = $derived(view.settings);
  let ready = $derived(view.sharing);
  let passphrase = $state(app.view.settings.passphrase ?? '');
  // The game's own limits: up to 128 printable ASCII characters, no space at either end.
  let valid = $derived(/^[\x20-\x7e]{0,128}$/.test(passphrase.trim()));
  // Not on every keystroke: the game stalls for a second after each wrong passphrase.
  const save = () => {
    const typed = passphrase.trim();
    if (valid && typed && typed !== settings.passphrase) setSettings({ passphrase: typed, telemetryProven: settings.telemetryProven ?? (settings.passphrase ? null : false) });
  };
</script>

<div class="backdrop">
  <div class="modal" role="dialog" aria-modal="true" aria-labelledby="setup-title">
    <Intro step={2} title="Share your telemetry" id="setup-title">
      <p>You see your wing because they share their telemetry. To come in, share yours: it takes a minute, once.</p>
      <p class="shares"><b>Your org sees</b> your ship, health, shields, fuel, place and contracts. <b>Stays on this PC:</b> your aUEC and this passphrase.</p>
      <ol>
        <li><b>Start Star Citizen</b> on this PC and wait for the main menu.</li>
        <li>Open <b>Options</b>, then the tab <b>Comms, FOIP, VR &amp; Head Tracking</b>.</li>
        <li>Scroll to the <b>very bottom</b>. Set the two switches to <b>Yes</b>, as below.</li>
        <li>Click the button beside <b>Game Telemetry Passphrase</b>. That copies it.</li>
      </ol>
      <!-- A drawing of those rows in the game's menu. -->
      <div class="menu" aria-hidden="true">
        <div class="head">COMMS, FOIP, VR &amp; HEAD TRACKING <span>bottom of the list</span></div>
        <div class="line"><i>3</i><span>Game Telemetry</span><em>Yes</em></div>
        <div class="line"><i>3</i><span>Game Telemetry Debug Info</span><em>Yes</em></div>
        <div class="line pick"><i>4</i><span>Game Telemetry Passphrase</span><em>click to copy</em></div>
        <div class="line rest"><i></i><span>Everything else there</span><em>leave as it is</em></div>
      </div>
      <ol start="5">
        <li>Come back here, click the field and press <b>Ctrl+V</b>:</li>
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
        placeholder="paste your passphrase here"
      />
      <div class="status" role="status">
        {#if !valid}
          <p class="warn">That isn't a passphrase. Click the button beside Game Telemetry Passphrase again, then paste.</p>
        {:else if view.local.denied}
          <p class="warn">The game refused this passphrase. Click its button in the game again and paste the new copy.</p>
        {:else if view.local.receiving || (ready && settings.telemetryProven)}
          <p class="ok">{view.local.receiving ? 'Connected: your telemetry is coming in.' : 'The game took your passphrase. You are set.'}</p>
        {:else if ready && !settings.passphrase}
          <p class="ok">You share from another device. Only set this up if you play on this one too.</p>
        {:else if settings.passphrase}
          <p class="warn">No answer from the game yet. Is it running, with Game Telemetry on Yes? This goes green on its own.</p>
        {:else}
          <p>Waiting for your passphrase.</p>
        {/if}
      </div>
      <div class="row">
        <button class="go" disabled={!ready} onclick={() => (save(), call('close_telemetry_setup'))}>{ready ? 'Enter StarWing' : 'Enter once the game has answered'}</button>
        {#if !ready}<button onclick={() => call('sign_out')}>Sign out</button>{/if}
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
  .shares {
    font-size: 13px;
  }
  .line i {
    width: 10px;
    font-style: normal;
    color: var(--orange);
  }
  .line span {
    flex: 1;
  }
  .rest,
  .rest em {
    color: var(--grey);
  }
  .status {
    min-height: 2.6em;
    display: grid;
    align-content: center;
    text-align: center;
  }
  .go:disabled {
    color: var(--grey);
    border-color: var(--line);
    cursor: default;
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
