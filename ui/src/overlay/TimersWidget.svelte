<script>
  import Countdowns from '../hud/Countdowns.svelte';
  import HangarClock from '../hud/HangarClock.svelte';
  import Notice from '../hud/Notice.svelte';
  import Panel from '../hud/Panel.svelte';
  import Tag from '../hud/Tag.svelte';
  import { askHangar, hangar } from '../lib/hangar.svelte.js';
  import { timers } from '../lib/timers.svelte.js';

  /** Your countdowns and the executive hangar's (TOOLS > TIMERS). */
  let { background, mode } = $props();
  askHangar();
</script>

{#if hangar.now || timers.list.length}
  <Panel accent="var(--orange)" {background}>
    {#if timers.list.length}<Tag text="計時 TIMERS" color="var(--amber)" size={13} /><Countdowns />{/if}
    {#if hangar.now}<Tag text="格納庫 EXEC HANGAR" color="var(--orange)" size={13} /><HangarClock size={26} />{/if}
  </Panel>
{:else if mode === 'layout'}
  <Notice text="YOUR TIMERS (TOOLS) SHOW HERE" color="var(--grey)" {background} />
{/if}
