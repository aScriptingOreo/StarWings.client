<script>
  import Intro from '../hud/Intro.svelte';
  import { app, call, setSettings } from '../lib/store.svelte.js';

  /**
   * Step 2 of a first start, and "Telemetry setup" later on: a checklist that ticks itself off. Nobody gets past it before the
   * game has taken their passphrase once, here or on another device of theirs (`Core::sharing` in app/src/state.rs), because
   * everyone in here sees everyone else's telemetry.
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

  let local = $derived(view.local);
  let taken = $derived(Boolean(local.receiving || (ready && settings.passphrase && settings.telemetryProven !== false)));
  // The game refusing a passphrase says it is there and listening, too.
  let on = $derived(Boolean(taken || local.denied || local.gameSeen?.telemetry));
  let done = $derived([Boolean(on || local.gameSeen?.running), on, taken]);
  let now = $derived(done.indexOf(false)); // the step you're at, -1 when all are done
  let field = $state(null);
  // Taken off the clipboard by the app (`seek_game` in main.rs).
  $effect(() => {
    if (settings.passphrase) passphrase = settings.passphrase;
  });
  // Not from the start: in a small window that would scroll the steps before it away.
  $effect(() => {
    if (now === 2) field?.focus();
  });
</script>

{#snippet step(index, title, word, body)}
  <li class:done={done[index]} class:now={now === index} aria-current={now === index ? 'step' : undefined}>
    <span class="box" aria-hidden="true">
      {#if done[index]}<svg viewBox="0 0 16 16"><polyline points="3,8.5 6.5,12 13,4.5" /></svg>{:else}{index + 1}{/if}
    </span>
    <div class="what">
      <h3>{title}<em>{done[index] ? word : now === index ? 'WAITING' : ''}</em></h3>
      {#if body && !(done[index] && index < 2)}{@render body()}{/if}
    </div>
  </li>
{/snippet}

<!-- The game's own menu, drawn as it looks there: white on black, cut corners, arrows. -->
{#snippet choice(name)}
  <div class="line"><span>{name}</span><b><i>‹</i>Yes<i class="off">›</i></b></div>
{/snippet}
{#snippet start()}<p>Wait for its main menu.</p>{/snippet}
{#snippet options()}
  <p>In the game's options, open the last tab, scroll to the very bottom and set these two to Yes. Leave the rest as it is.</p>
  <div class="game" aria-hidden="true">
    <div class="tabs"><span class="tab">CONTROLS</span><span class="tab">KEYBINDINGS</span><span class="tab open">COMMS, FOIP, VR &amp; HEAD TRACKING</span></div>
    {@render choice('Game Telemetry')}
    {@render choice('Game Telemetry Debug Info')}
  </div>
{/snippet}
{#snippet paste()}
  <p>At the very bottom of the same tab, click the button with your passphrase: that copies it.</p>
  <div class="game" aria-hidden="true">
    <div class="line"><span>Game Telemetry Passphrase</span><b class="cut">three-random-words</b></div>
  </div>
  <p>StarWing takes it from your clipboard by itself. If not, paste it here with Ctrl+V.</p>
  <input
    type="text"
    spellcheck="false"
    autocomplete="off"
    bind:this={field}
    aria-label="Game Telemetry Passphrase"
    bind:value={passphrase}
    onchange={save}
    onpaste={() => setTimeout(save)}
    placeholder="Your passphrase"
  />
  <div class="status" role="status">
    {#if !valid}
      <p class="warn">That isn't a passphrase. Click its button in the game again, then paste.</p>
    {:else if local.denied}
      <p class="warn">The game refused this one. Click its button in the game again and paste the new copy.</p>
    {:else if taken}
      <p class="ok">The game took it. You are set.</p>
    {:else if ready && !settings.passphrase}
      <p class="ok">You share from another device already. Only set this up if you play on this one too.</p>
    {:else if settings.passphrase}
      <p>{on ? 'Asking the game…' : 'Saved. It is checked once Game Telemetry is on.'}</p>
    {/if}
  </div>
{/snippet}

<div class="backdrop">
  <div class="modal" role="dialog" aria-modal="true" aria-labelledby="setup-title">
    <Intro step={2} title="Share your telemetry" id="setup-title">
      <p class="why">You see your wing because they share theirs. Your org gets your ship, health, fuel, place and contracts. Your aUEC and the passphrase stay on this PC.</p>
      <ol>
        {@render step(0, 'Start Star Citizen', 'RUNNING', start)}
        {@render step(1, 'Turn on Game Telemetry', 'ON', options)}
        {@render step(2, 'Paste your passphrase', 'TAKEN', paste)}
      </ol>
      <div class="row">
        <button class="go" class:lit={ready} disabled={!ready} onclick={() => (save(), call('close_telemetry_setup'))}>ENTER STARWING</button>
        {#if !ready}<button onclick={() => call('sign_out')}>SIGN OUT</button>{/if}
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
  p {
    margin: 2px 0 6px;
  }
  ol {
    list-style: none;
    margin: 10px 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  li {
    display: flex;
    gap: 12px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-left: 3px solid var(--grey);
  }
  .now {
    border-left-color: var(--orange);
    background: var(--field);
  }
  .done {
    border-left-color: var(--green);
  }
  .box {
    flex: none;
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    border: 2px solid var(--grey);
    color: var(--grey);
    font-size: 16px;
  }
  .now .box {
    border-color: var(--orange);
    color: var(--orange);
  }
  .done .box {
    border-color: var(--green);
    background: var(--green);
  }
  .box svg {
    width: 20px;
    fill: none;
    stroke: #000;
    stroke-width: 2.5;
  }
  .what {
    flex: 1;
    min-width: 0;
  }
  h3 {
    display: flex;
    justify-content: space-between;
    margin: 0;
    font: inherit;
    font-size: 19px;
    line-height: 26px;
    color: var(--white);
  }
  em {
    font-style: normal;
    font-size: 14px;
    color: var(--amber);
  }
  .done em {
    color: var(--green);
  }
  .game {
    margin: 6px 0;
    padding: 8px 12px;
    background: #000;
    border: 1px solid #555;
    border-radius: 3px;
    color: #fff;
    font: 400 13px/1.2 Bahnschrift, 'DIN Alternate', 'Segoe UI', sans-serif;
    letter-spacing: 0.04em;
  }
  .tabs {
    display: flex;
    gap: 8px;
    margin-bottom: 4px;
    font-size: 11px;
    white-space: nowrap;
  }
  /* The game cuts the lower right corner of its buttons: the edge is a white shape with a black one on it. */
  .tab,
  .cut {
    --cut: polygon(0 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%);
    position: relative;
    z-index: 0;
    padding: 6px 10px;
    background: #fff;
    clip-path: var(--cut);
  }
  .tab::before,
  .cut::before {
    content: '';
    position: absolute;
    inset: 1px;
    z-index: -1;
    background: #000;
    clip-path: var(--cut);
  }
  .tab:first-child {
    min-width: 0;
    overflow: hidden;
  }
  .open::before {
    background: #4a4a4a;
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 30px;
  }
  .line b {
    width: 200px;
    font-weight: 400;
    text-align: center;
    display: flex;
    justify-content: space-between;
  }
  .line .cut {
    justify-content: center;
  }
  .line i {
    font-style: normal;
    font-size: 20px;
    line-height: 16px;
  }
  .off {
    color: #444;
  }
  input {
    width: 100%;
  }
  .status {
    min-height: 1.6em;
    margin-top: 4px;
  }
  .status p {
    margin: 0;
  }
  .ok {
    color: var(--green);
  }
  .warn {
    color: var(--amber);
  }
  .row {
    justify-content: center;
  }
  .go:disabled {
    color: var(--grey);
    border-color: var(--line);
    cursor: default;
  }
  .lit {
    background: var(--orange);
    color: #000;
  }
</style>
