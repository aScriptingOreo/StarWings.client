<script>
  import { app, setSettings } from '../lib/store.svelte.js';
  import { clock } from '../lib/clock.svelte.js';
  import { commsSource } from '../lib/hud.js';
  import { calledTarget, mayCall, painterOf } from '../lib/target.js';

  /** DISPLAYS: switches calling your targets by themselves on and off (`settings.autoTarget`), and says which one your wing is on. */
  let on = $derived(Boolean(app.view.settings.autoTarget));
  let source = $derived(commsSource(app.view));
  let called = $derived(calledTarget(app.view, source, clock.now));
  let may = $derived(mayCall(app.view, source));
  let painter = $derived(painterOf(app.view, app.view.activeOrg?.wingId));
</script>

<button class:on aria-pressed={on} onclick={() => setSettings({ autoTarget: !on })}>
  <small>AUTO TARGET</small>
  <b>{on ? 'ON' : 'OFF'}</b>
  <small class="name">{!may ? (painter ? `${painter.displayName.toUpperCase()} CALLS` : 'COMMANDERS AND UP') : (called?.name ?? 'NO TARGET')}</small>
</button>

<style>
  button,
  button:active:not(:disabled) {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    padding: 4px;
    overflow: hidden;
  }
  /* By the tile's size (DisplayTile.svelte's container). */
  small {
    font-size: clamp(11px, 9cqmin, 26px);
  }
  b {
    font-size: clamp(22px, 30cqmin, 96px);
    line-height: 1.1;
  }
  .name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .on,
  .on:hover:not(:disabled) {
    background: var(--orange);
    color: #000;
  }
</style>
