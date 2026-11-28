<script>
  import Panel from '../hud/Panel.svelte';
  import Tag from '../hud/Tag.svelte';
  import Notice from '../hud/Notice.svelte';
  import { app } from '../lib/store.svelte.js';
  import { hostiles } from '../lib/hud.js';

  /** Who has been killing the wing: handle, ships lost to them, how long ago. */
  let { background, mode } = $props();

  let list = $derived(hostiles(app.view.wing?.feed ?? []).slice(0, 8));
  let now = $state(Date.now());
  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(tick);
  });
  const ago = (at) => {
    const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
    return minutes < 60 ? `${minutes}M AGO` : `${Math.floor(minutes / 60)}H AGO`;
  };
</script>

{#if list.length}
  <div class="hostiles">
    <Panel accent="var(--red)" {background}>
      <div class="title">
        <Tag text="敵性 HOSTILES" color="var(--red)" size={13} />
        <span class="line"></span>
      </div>
      {#each list as { who, count, last } (who)}
        <div class="row">
          <span class="who">{who.toUpperCase()}</span>
          <span class="count">×{count}</span>
          <span class="ago">{ago(last)}</span>
        </div>
      {/each}
    </Panel>
  </div>
{:else if mode === 'layout'}
  <Notice text="KILLERS OF YOUR WING SHOW HERE" color="var(--grey)" {background} />
{/if}

<style>
  .hostiles {
    width: max-content;
    min-width: 220px;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 3px;
  }
  .line {
    flex: 1;
    height: 1px;
    background: rgba(255, 48, 48, 0.4);
  }
  .row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    font-size: 15px;
  }
  .who {
    flex: 1;
    color: var(--white);
  }
  .count {
    color: var(--red);
  }
  .ago {
    color: var(--grey);
    font-size: 12px;
  }
</style>
