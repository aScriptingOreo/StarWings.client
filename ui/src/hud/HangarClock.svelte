<script>
  import { hangar } from '../lib/hangar.svelte.js';

  /** The executive hangar's phase, lights and countdown (lib/hangar.js). Draws nothing without a mark. */
  let { size = 34 } = $props();
  const PHASES = { open: ['OPEN', 'var(--green)', 'closes in'], reset: ['RESETTING', 'var(--grey)', 'charges in'], charge: ['CHARGING', 'var(--red)', 'opens in'] };
  let now = $derived(hangar.now);
  let [name, color, until] = $derived(PHASES[now?.phase ?? 'reset']);
  const two = (value) => String(value).padStart(2, '0');
  const left = (ms) => {
    const seconds = Math.ceil(ms / 1000);
    return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  };
</script>

{#if now}
  <div class="clock" style:--c={color}>
    <div class="lights" role="img" aria-label="{now.lights} of 5 lights green">
      {#each { length: 5 } as _, at (at)}<i class:lit={at < now.lights} class:off={now.phase === 'reset'}></i>{/each}
    </div>
    <div><b>{name}</b> <span>{until}</span></div>
    <div class="time" style:font-size="{size}px">{now.rough ? '~' : ''}{left(now.left)}</div>
  </div>
{/if}

<style>
  .lights {
    display: flex;
    gap: 5px;
    margin-top: 5px;
    margin-bottom: 4px;
  }
  i {
    width: 22px;
    height: 9px;
    background: var(--red);
    transform: skewX(-20deg);
  }
  i.lit {
    background: var(--green);
  }
  i.off {
    background: var(--line);
  }
  b {
    color: var(--c);
  }
  span {
    color: var(--grey);
  }
  .time {
    line-height: 1;
    color: var(--white);
    font-variant-numeric: tabular-nums;
  }
</style>
