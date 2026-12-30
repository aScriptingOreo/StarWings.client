<script>
  import Status from '../hud/Status.svelte';
  import Tag from '../hud/Tag.svelte';
  import Grip from '../hud/Grip.svelte';
  import Rail from '../hud/Rail.svelte';
  import Split from '../hud/Split.svelte';
  import Feed from '../hud/Feed.svelte';
  import Chat from '../hud/Chat.svelte';
  import { app, feedLine, setSettings, remembered, remember, remote } from '../lib/store.svelte.js';
  import { commsSource, hostiles as killers } from '../lib/hud.js';

  /**
   * Intel lives in its own column so new events don't shove the wings around: on the right, or
   * under the wings (`bottom`, App.svelte says when), feed and chat side by side. On a `phone` it is a drawer at the foot
   * of the screen, shut until you pull it up, the chat under the feed. Other devices remember for themselves whether it's open.
   */
  let view = $derived(app.view);
  let { bottom, phone } = $props();
  let drawer = $state(remembered('intelDrawer', false));
  let column = $state(remembered('intelColumn', true));
  let open = $derived(phone ? drawer : remote ? column : view.settings.intelOpen);
  function toggle(on) {
    if (phone) remember('intelDrawer', (drawer = on));
    else if (remote) remember('intelColumn', (column = on));
    else setSettings({ intelOpen: on });
  }
  let feed = $derived(view.wing?.feed ?? []);
  let entries = $derived(
    feed.slice(-15).reverse().map((entry) => feedLine(view.wing, entry)),
  );
  let hostiles = $derived(killers(feed));

  const [WIDTH, HEIGHT] = [320, 220];
  let width = $state(remembered('intelWidth', WIDTH));
  $effect(() => remember('intelWidth', width));
  let height = $state(remembered('intelHeight', HEIGHT));
  $effect(() => remember('intelHeight', height));
  let pulled = $state(remembered('intelPulled', null)); // the drawer's height
  $effect(() => remember('intelPulled', pulled));
  // Never more than most of the window, also when it was saved in a bigger one.
  let room = $state({ x: innerWidth, y: innerHeight });
  const fit = (px) => Math.round(Math.max(bottom ? 140 : 240, Math.min(px, bottom ? room.y - 260 : room.x - 420)));
  let size = $derived(fit(phone ? (pulled ?? room.y * 0.55) : bottom ? height : width));
  function resize(px) {
    if (phone) pulled = fit(px);
    else if (bottom) height = fit(px);
    else width = fit(px);
  }
  const usual = () => (phone ? (pulled = null) : resize(bottom ? HEIGHT : WIDTH));
  let side = $derived(bottom && !phone); // feed and chat side by side
</script>

<svelte:window onresize={() => (room = { x: innerWidth, y: innerHeight })} />

{#if open}
  <Grip back flat={bottom} label="Resize intel" size={() => size} onsize={resize} onreset={usual} />
  <aside style:width={bottom ? null : `${size}px`} style:height={bottom ? `${size}px` : null}>
    <div class="panel">
      <div class="title">
        <Tag text="INTEL" color="var(--red)" size={13} />
        <span class="line"></span>
        <button class="chevron" title="Hide intel" onclick={() => toggle(false)}>
          <svg viewBox="-6 -7 12 14" class:down={bottom}><polyline points="-3,-6 3,0 -3,6" /></svg>
        </button>
      </div>
      <!-- Feed and chat: over each other, or side by side when docked under the wings. -->
      <div class="body">
      {#key side}
      <Split id={side ? 'intel-wide' : 'intel'} flat={!side} start={side ? 480 : 190} min={side ? 300 : 110} rest={side ? 260 : 80} end>
      {#snippet first()}
      <div class="scroll">
        {#if entries.length}
          <Feed {entries} bare />
          {#if hostiles.length}
            <div class="hostiles">
              <span class="label">HOSTILES</span>
              {#each hostiles as { who, count } (who)}
                <Tag text="{who.toUpperCase()}{count > 1 ? ` ×${count}` : ''}" color="var(--red)" />
              {/each}
            </div>
          {/if}
        {:else}
          <Status label="EVENTS" value="NONE YET" color="var(--grey)" />
        {/if}
      </div>
      {/snippet}
      {#snippet second()}<div class="chat"><Chat wing={commsSource(view)} input max={50} fill /></div>{/snippet}
      </Split>
      {/key}
      </div>
    </div>
  </aside>
{:else}
  <Rail title="INTEL" color="var(--red)" count={feed.length || null} back={!bottom} flat={bottom} onclick={() => toggle(true)} />
{/if}

<style>
  aside {
    position: relative;
    flex: none;
    display: flex;
    min-height: 0;
  }
  .panel {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--line);
    border-left: 3px solid var(--red);
    padding: 5px 8px;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 5px;
  }
  .line {
    flex: 1;
    height: 1px;
    background: rgba(255, 48, 48, 0.4);
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .body > :global(.split) {
    flex: 1;
  }
  .scroll {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  /* Never taller than the window: its handle sits in the middle. */
  .body :global(.grip svg) {
    top: auto;
    bottom: auto;
  }
  .body :global(.pane) {
    overflow-y: auto;
  }
  .chat {
    height: 100%;
  }
  .hostiles {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 6px;
    margin-top: 4px;
  }
  svg {
    width: 12px;
    height: 14px;
    fill: none;
    stroke: var(--orange);
    stroke-width: 1.5;
  }
  svg.down {
    rotate: 90deg;
  }
  .chevron,
  .chevron:active {
    padding: 2px 5px;
    border: none;
    background: transparent;
  }
  .chevron:hover {
    background: rgba(255, 153, 0, 0.25);
  }
</style>
