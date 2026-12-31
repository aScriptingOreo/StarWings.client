<script>
  import Notice from '../hud/Notice.svelte';
  import Tag from '../hud/Tag.svelte';
  import { app } from '../lib/store.svelte.js';
  import { clock } from '../lib/clock.svelte.js';
  import { calm } from '../lib/calm.svelte.js';
  import { commsSource } from '../lib/hud.js';
  import { calledTarget } from '../lib/target.js';

  /** The target your wing's commander calls (lib/target.js): the same both ways, for the middle of the screen. */
  let { background, mode } = $props();
  let called = $derived(calledTarget(app.view, commsSource(app.view), clock.now));
  let by = $derived(called && (called.memberId === app.view.ownId || app.view.wing == null ? 'YOU' : called.by.toUpperCase()));
</script>

{#snippet arrows()}
  <svg viewBox="0 0 34 40" aria-hidden="true"><path d="M0 0H9L23 20L9 40H0L14 20Z M15 6H22L32 20L22 34H15L25 20Z" /></svg>
{/snippet}

{#if called}
  {#key called.at}
    <div class="target" class:calm={calm()} style:background>
      {@render arrows()}
      <div class="what">
        <Tag text="TARGET" color="var(--red)" size={14} />
        <strong>{called.name}</strong>
        <small>CALLED BY {by}</small>
      </div>
      <span class="back">{@render arrows()}</span>
    </div>
  {/key}
{:else if mode === 'layout'}
  <Notice text="THE TARGET YOUR WING IS CALLED ON SHOWS HERE" color="var(--grey)" {background} />
{/if}

<style>
  .target {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    width: max-content;
    padding: 6px 14px;
    border-block: 3px solid var(--red);
  }
  .what {
    display: grid;
    justify-items: center;
    gap: 2px;
    text-align: center;
  }
  strong {
    max-width: 460px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--white);
    font-size: 34px;
    line-height: 1;
  }
  small {
    color: var(--red);
    font-size: 13px;
  }
  svg {
    display: block;
    width: 34px;
    height: 40px;
    fill: var(--red);
  }
  .back {
    transform: scaleX(-1);
  }
  /* A new call: solid red that opens from the middle, once. */
  .target:not(.calm)::after {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--red);
    animation: call 0.7s 0.15s ease-in both;
  }
  @keyframes call {
    from {
      clip-path: polygon(0 0, 50% 0, 50% 100%, 50% 100%, 50% 0, 100% 0, 100% 100%, 0 100%);
    }
    to {
      clip-path: polygon(0 0, 0 0, 0 100%, 100% 100%, 100% 0, 100% 0, 100% 100%, 0 100%);
    }
  }
</style>
