<script>
  import { app, call, openUrl, inTauri } from '../lib/store.svelte.js';

  const GUIDE = 'https://github.com/Sokren/sc-telemetry-deck#enabling-telemetry-in-star-citizen';
  const windows = inTauri ? navigator.userAgent.includes('Windows') : true;

  let receiving = $derived(app.view.local.receiving);
  let checked = $state(null);
  let copied = $state('');
  const copy = (text) => navigator.clipboard.writeText(text).then(() => (copied = text));
  const check = async () => (checked = inTauri ? await call('check_telemetry') : false);
  const WINE = `WINEPREFIX="/path/to/star-citizen-prefix" wine reg add 'HKCU\\Environment' /v GRPC_CLIENT_SERVER_ENABLED /t REG_SZ /d true /f`;
</script>

{#snippet command(text, label)}
  <code>{text}</code>
  <button onclick={() => copy(text)}>{copied === text ? 'Copied' : label}</button>
{/snippet}

<div class="backdrop">
  <div class="modal">
    <h2>Enable game telemetry</h2>
    <div class="body">
      {#if windows}
        <p>Close Star Citizen and the RSI Launcher completely. Run this in PowerShell, then reopen the launcher and start the game.</p>
        {@render command('setx GRPC_CLIENT_SERVER_ENABLED true', 'Copy command')}
      {:else}
        <p>On desktops that use the systemd user environment, create ~/.config/environment.d/90-starwing-telemetry.conf and add this line. Sign out and back in, then reopen the RSI Launcher and StarWing.</p>
        {@render command('GRPC_CLIENT_SERVER_ENABLED=true', 'Copy setting')}
        <details>
          <summary>Wine prefix setup</summary>
          <p>Close the game and launcher. Replace the path with your Star Citizen Wine prefix, run this command, then restart Wine for that prefix. Start the game and spawn to verify the feed.</p>
          {@render command(WINE, 'Copy Wine command')}
        </details>
      {/if}
      <p><button class="link" onclick={() => openUrl(GUIDE)}>Setup for other game versions</button></p>
    </div>
    <hr />
    {#if receiving}
      <p class="ok">Receiving game telemetry.</p>
    {:else if checked != null}
      <p class={checked ? 'ok' : 'warn'}>
        {checked ? 'Telemetry setting detected.' : 'StarWing can’t see the telemetry setting yet.'}
      </p>
    {/if}
    <div class="row">
      {#if !receiving}<button onclick={check}>Check again</button>{/if}
      <button onclick={() => call('close_telemetry_setup')}>{receiving || checked ? 'Done' : 'Set up later'}</button>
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
  code {
    display: block;
    margin: 4px 0;
    font-family: Consolas, monospace;
    font-size: 13px;
    color: var(--white);
    user-select: text;
    -webkit-user-select: text;
    word-break: break-all;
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
  .link,
  .link:hover {
    border: none;
    background: none;
    padding: 0;
    color: var(--amber);
    text-decoration: underline;
  }
  p {
    margin: 4px 0;
  }
</style>
