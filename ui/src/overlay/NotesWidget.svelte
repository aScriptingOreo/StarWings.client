<script module>
  import { remember, remembered } from '../lib/store.svelte.js';

  // Shared by every visor strip (see lib/clock.svelte.js). Kept on this PC.
  let text = $state(remembered('notes', ''));
</script>

<script>
  import Notice from '../hud/Notice.svelte';
  import Panel from '../hud/Panel.svelte';
  import Tag from '../hud/Tag.svelte';

  /** Free text you keep in view; typed while the overlay takes the mouse. */
  let { background, mode } = $props();
  const write = (event) => remember('notes', (text = event.currentTarget.value));
</script>

{#if mode === 'interactive' || text.trim()}
  <div class="notes">
    <Panel accent="var(--orange)" {background}>
      <Tag text="覚書 NOTES" color="var(--orange)" size={13} />
      {#if mode === 'interactive'}
        <textarea rows="6" maxlength="2000" placeholder="Anything you want in view…" aria-label="Notes" value={text} oninput={write}></textarea>
      {:else}
        <p>{text}</p>
      {/if}
    </Panel>
  </div>
{:else if mode === 'layout'}
  <Notice text="YOUR NOTES SHOW HERE" color="var(--grey)" {background} />
{/if}

<style>
  .notes {
    width: 280px;
  }
  p {
    margin: 4px 0 0;
    color: var(--white);
    font-size: 15px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  textarea {
    width: 100%;
    margin-top: 4px;
    padding: 4px 6px;
    resize: none;
    border: 1px solid var(--line);
    background: var(--background);
    color: var(--white);
    font: inherit;
    font-size: 15px;
  }
</style>
