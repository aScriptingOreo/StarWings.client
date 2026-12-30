<script>
  // Another device opened StarWing for the first time (lib/remote.svelte.js).
  import Intro from '../hud/Intro.svelte';
  import { enter } from '../lib/remote.svelte.js';

  let code = $state('');
  let busy = $state(false);
  let said = $state('');
  async function submit(event) {
    event.preventDefault();
    busy = true;
    said = await enter(code.replace(/\D/g, ''));
    busy = false;
  }
</script>

<div class="cover">
  <Intro title="Remote access">
    <form onsubmit={submit}>
      <p>Type the code StarWing shows on your PC: SETTINGS, APP, Remote access.</p>
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:value={code} inputmode="numeric" autocomplete="off" maxlength="7" placeholder="000 000" aria-label="Code" autofocus />
      <button class="go" disabled={busy || code.replace(/\D/g, '').length < 6}>Connect</button>
      {#if said}<p class="bad" role="alert">{said}</p>{/if}
    </form>
  </Intro>
</div>

<style>
  .cover {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: grid;
    place-items: center;
    padding: 12px;
    background: var(--background);
  }
  form {
    display: grid;
    gap: 10px;
    text-align: center;
  }
  p {
    margin: 4px 0;
  }
  input {
    font-size: 48px;
    letter-spacing: 0.15em;
    text-align: center;
    color: var(--amber);
    min-width: 0;
    width: 100%;
  }
  .go {
    min-height: 40px;
    font-size: 20px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .bad {
    color: var(--red);
  }
</style>
