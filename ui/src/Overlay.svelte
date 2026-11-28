<script>
  import { currentMonitor, getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
  import Tag from './hud/Tag.svelte';
  import Row from './hud/Row.svelte';
  import Cards from './hud/Cards.svelte';
  import Feed from './hud/Feed.svelte';
  import Notice from './hud/Notice.svelte';
  import { app, nameOf, inTauri } from './lib/store.svelte.js';
  import { shipGroups } from './lib/hud.js';

  /** How long a wing event stays on the overlay ticker. */
  const TICKER_MS = 60_000;

  let view = $derived(app.view);
  let settings = $derived(view?.settings);
  let org = $derived(view?.activeOrg);
  let wing = $derived(view?.wing);
  // Pushed over the wing link (members can't load the org), else from the org roster.
  let wingColor = $derived(
    [...(wing?.wings ?? []), ...(view?.org?.wings ?? [])].find((w) => w.id === org?.wingId)?.color ?? 'var(--orange)',
  );
  let background = $derived(`rgba(6, 6, 6, ${1 - (settings?.hudBackgroundTransparency ?? 0)})`);

  // The overlay is for flying: you, plus wingmates in game sending telemetry, in your own wing.
  let people = $derived.by(() => {
    if (!view) return [];
    const people = view.local.hud
      ? [{ key: 'you', name: 'YOU', hud: view.local.hud, status: '', presence: view.local.presence }]
      : [];
    if (wing?.connection === 'connected') {
      for (const member of wing.members) {
        if (member.memberId === view.ownId || !member.connected || !member.hud) continue;
        if (wing.orgView && member.wingId !== org?.wingId) continue;
        people.push({ key: member.memberId, name: member.displayName, hud: member.hud, status: '', presence: member.presence });
      }
    }
    return people;
  });

  // Events count as new from when this window first saw them.
  const seen = new Map();
  let now = $state(Date.now());
  setInterval(() => (now = Date.now()), 1000);
  let ticker = $derived(
    (wing?.feed ?? [])
      .filter(({ event }) => {
        if (!seen.has(event.key)) seen.set(event.key, Date.now());
        return now - seen.get(event.key) < TICKER_MS;
      })
      .slice(-3)
      .reverse()
      .map((entry) => ({ name: nameOf(wing, entry.memberId), event: entry.event })),
  );

  // Fit the window to the cards so nothing is clipped, and bend it toward the screen edge.
  let content = $state();
  let leftEdge = $state(true);
  const win = inTauri ? getCurrentWindow() : null;

  /** Which half of its monitor the overlay sits in (physical pixels throughout). */
  async function findEdge() {
    const [position, size, monitor] = await Promise.all([win.outerPosition(), win.outerSize(), currentMonitor()]);
    if (monitor) leftEdge = position.x + size.width / 2 < monitor.position.x + monitor.size.width / 2;
  }
  if (win) win.onMoved(findEdge);

  $effect(() => {
    if (!content || !win || view?.wayland) return;
    // Read so a size or curve change refits; the box below already includes both.
    void [settings.overlayScale, settings.visorCurve, leftEdge];
    const fit = () => {
      const box = content.getBoundingClientRect();
      const width = Math.ceil(box.width) + 6;
      const height = Math.ceil(box.height) + 6;
      win.setSize(new LogicalSize(Math.min(1600, Math.max(120, width)), Math.min(1000, Math.max(40, height))));
      findEdge();
    };
    const observer = new ResizeObserver(fit);
    observer.observe(content);
    fit();
    return () => observer.disconnect();
  });
  // Pivot on the edge nearest the screen border: that side stays full size and the inner
  // side recedes, like the game's visor HUD, without pushing anything off the window.
  let tilt = $derived(view?.wayland ? 0 : (settings?.visorCurve ?? 0) * 45);
</script>

{#if view}
  <!-- "deep": a press anywhere inside drags (a bare attribute only counts presses on the box itself). -->
  <div class="stage" class:adjust={view.adjustOverlay} data-tauri-drag-region={view.adjustOverlay ? 'deep' : undefined}>
    <div
      class="overlay"
      bind:this={content}
      style:zoom={settings.overlayScale}
      style:transform="perspective(700px) rotateY({leftEdge ? tilt : -tilt}deg)"
      style:transform-origin={leftEdge ? 'left center' : 'right center'}
    >
      <!-- Nothing may appear only while repositioning: the cards would shift once it's done. -->
      <div class="header">
        <Tag text="STARWING" color="var(--orange)" size={15} />
        {#if org?.wingName}<span class="wing" style:color={wingColor}>{org.wingName.toUpperCase()}</span>{/if}
        <span class="line"></span>
        {#if wing}
          {@const linked = wing.members.filter((member) => member.connected).length}
          <span class="linked" style:color={linked > 0 ? 'var(--green)' : 'var(--grey)'}>{linked} LINKED</span>
        {/if}
      </div>
      {#if settings.overlayDetailed}
        <Cards {people} {background} column />
      {:else}
        {#each shipGroups(people) as group (group[0].key)}
          {#each group as person, position (person.key)}
            <!-- Your own row never warns about your own shard. -->
            <Row name={person.name} hud={person.hud} presence={person.presence} {background}
              myShard={person.key === 'you' ? null : view.local.presence.shard} crew={position > 0} />
          {/each}
        {/each}
      {/if}
      <Feed entries={ticker} {background} />
      {#if wing && wing.connection !== 'connected'}
        <Notice text="WING LINK UNAVAILABLE" color="var(--red)" {background} />
      {:else if wing && !wing.members.length}
        <Notice text="AWAITING WING MEMBERS…" color="var(--amber)" {background} />
      {/if}
    </div>
  </div>
{/if}

<style>
  .stage {
    height: 100vh;
    padding: 2px;
  }
  .stage.adjust {
    outline: 1px dashed var(--amber);
    outline-offset: -1px;
    cursor: move;
  }
  .overlay {
    width: max-content;
    min-width: 280px;
    max-width: 1100px;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 2px;
  }
  .wing {
    font-size: 15px;
  }
  .line {
    flex: 1;
    min-width: 20px;
    height: 1px;
    background: rgba(255, 153, 0, 0.5);
  }
  .linked {
    font-size: 12px;
  }
</style>
