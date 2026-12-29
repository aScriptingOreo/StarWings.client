<script>
  import Notice from '../hud/Notice.svelte';
  import Panel from '../hud/Panel.svelte';
  import Tag from '../hud/Tag.svelte';
  import { radio } from '../lib/radio.svelte.js';

  /** Who is on air on your frequencies, you included; nothing while it's quiet. */
  let { background, mode } = $props();
  let air = $derived(radio.air);
</script>

{#if air.refused || air.out || air.in.length}
  <Panel accent={air.refused ? 'var(--red)' : air.out ? 'var(--amber)' : 'var(--green)'} {background}>
    {#if air.refused}<div class="line"><Tag text="圏外 NO LINK" color="var(--red)" size={13} /><span>NOBODY HEARS YOU</span></div>{/if}
    {#if air.out}<div class="line"><Tag text="送信 ON AIR" color="var(--amber)" size={13} /><span>{air.out.toUpperCase()}</span></div>{/if}
    {#each air.in as { name, who }, index (index)}
      <div class="line"><Tag text={name.toUpperCase()} color="var(--green)" size={13} /><span>{who.join(', ')}</span></div>
    {/each}
  </Panel>
{:else if mode === 'layout'}
  <Notice text="WHO TALKS ON THE RADIO SHOWS HERE" color="var(--grey)" {background} />
{/if}

<style>
  .line {
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 420px;
    font-size: 18px;
    white-space: nowrap;
  }
  .line span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
