<script>
  import Panel from './Panel.svelte';
  import Tag from './Tag.svelte';
  import Digits from './Digits.svelte';
  import { call, nameOf } from '../lib/store.svelte.js';
  import { chronoMs, clockText, serverNow } from '../lib/hud.js';

  /**
   * A shared chronometer: the wing's, or the org-wide one (`wingId` "org"). A stopwatch or a
   * countdown that everyone sees tick in step (server time, see `clockOffset`). `controls`
   * shows start/stop, reset, clear and presets; chat's "/c" commands do the same.
   */
  let { wing, wingId, controls = false, background, height = 52 } = $props();
  let org = $derived(wingId === 'org');

  const PRESETS = [
    ['0:30', 30_000],
    ['1:00', 60_000],
    ['5:00', 300_000],
    ['10:00', 600_000],
  ];

  let chrono = $derived(wing?.chronos?.[wingId] ?? null);
  let now = $state(Date.now());
  // Every frame while running, for the hundredths; once otherwise. Stopped clocks cost nothing.
  $effect(() => {
    now = serverNow(wing);
    if (!chrono?.running) return;
    let frame = requestAnimationFrame(function tick() {
      now = serverNow(wing);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  });
  let ms = $derived(chronoMs(chrono, now));
  let countdown = $derived(chrono?.mode === 'countdown');
  let zero = $derived(countdown && ms === 0);
  let color = $derived(
    zero || (countdown && ms <= 10_000) ? 'var(--red)' : chrono?.running ? 'var(--green)' : 'var(--amber)',
  );
  let armed = $derived(countdown && !chrono?.running && chrono?.base === 0);
  let status = $derived(
    zero ? 'ZERO' : chrono?.running ? 'RUNNING' : armed ? 'ARMED' : chrono && (chrono.base > 0 || countdown) ? 'HOLD' : 'STANDBY',
  );
  let by = $derived(chrono?.by ? nameOf(wing, chrono.by).toUpperCase() : null);

  const send = (action, extra = {}) =>
    call('comms', { command: { type: 'chrono', action, ms: null, scope: org ? 'org' : null, ...extra } });
  let custom = $state('');
  function countdownFrom(text) {
    const [m, s] = text.includes(':') ? text.split(':') : [text, '0'];
    const total = (Number(m) * 60 + Number(s)) * 1000;
    if (total >= 1000 && total <= 86_400_000) send('countdown', { ms: total });
  }
</script>

<div class="chrono">
  <Panel accent={color} {background}>
    <div class="title">
      {#if org}<Tag text="全体 ORG" color="var(--red)" size={13} />{/if}
      <Tag text={countdown ? '残り COUNTDOWN' : '作戦時間 OP TIME'} color="var(--orange)" size={13} />
      <Tag text={status} {color} size={12} />
      <span class="line"></span>
      {#if by}<span class="by">BY {by}</span>{/if}
    </div>
    {#key zero}
      <div class="digits" class:zero>
        <Digits text={clockText(ms)} {color} {height} />
      </div>
    {/key}
    {#if controls}
      {#if wing?.comms}
        <div class="controls">
          <button onclick={() => send(chrono?.running ? 'stop' : 'start')}>{chrono?.running ? 'Stop' : 'Start'}</button>
          <button title="Back to the start (a countdown keeps its length)" onclick={() => send('reset')}>Reset</button>
          <button title="Forget it" onclick={() => send('clear')}>Clear</button>
          <span class="label">COUNTDOWN</span>
          {#each PRESETS as [label, value]}<button onclick={() => send('countdown', { ms: value })}>{label}</button>{/each}
          <input bind:value={custom} placeholder="m:ss" size="5"
            onkeydown={(event) => event.key === 'Enter' && countdownFrom(custom)} />
        </div>
      {:else}
        <div class="muted">The server doesn't relay the chronometer yet.</div>
      {/if}
    {/if}
  </Panel>
</div>

<style>
  .chrono {
    width: max-content;
    min-width: 260px;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 4px;
  }
  .line {
    flex: 1;
    min-width: 12px;
    height: 1px;
    background: rgba(255, 153, 0, 0.4);
  }
  .by {
    color: var(--grey);
    font-size: 12px;
  }
  .digits {
    padding: 2px 4px;
  }
  /* Hitting zero: one short flicker, then it holds steady. */
  .zero {
    animation: zero-flicker 600ms steps(1);
  }
  @keyframes zero-flicker {
    0%,
    34%,
    67% {
      opacity: 0.15;
    }
    17%,
    50%,
    84% {
      opacity: 1;
    }
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 6px;
    margin-top: 6px;
  }
  .controls button {
    padding: 1px 8px;
  }
  .controls input {
    width: 60px;
  }
</style>
