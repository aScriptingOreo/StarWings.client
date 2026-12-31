<script>
  import Tag from '../hud/Tag.svelte';
  import Row from '../hud/Row.svelte';
  import Notice from '../hud/Notice.svelte';
  import { appear, vanish } from '../lib/move.js';
  import { app } from '../lib/store.svelte.js';

  /** You plus wingmates in game, one row each. */
  let { background, layout } = $props();
  let flip = $derived(layout?.x > 0.5); // on the right side of the screen: mirrored
  const born = performance.now(); // tells `appear` a wingmate joining from this widget mounting

  let view = $derived(app.view);
  let org = $derived(view.activeOrg);
  let wing = $derived(view.wing);
  // Pushed over the wing link (members can't load the org), else from the org roster.
  let wingColor = $derived(
    [...(wing?.wings ?? []), ...(view.org?.wings ?? [])].find((w) => w.id === org?.wingId)?.color ?? 'var(--orange)',
  );

  // The overlay is for flying: you, plus wingmates in game sending telemetry, in your own wing.
  let people = $derived.by(() => {
    const people = view.local.hud
      ? [{ away: false, key: 'you', name: 'YOU', hud: view.local.hud, presence: view.local.presence }]
      : [];
    if (wing?.connection === 'connected') {
      for (const member of wing.members) {
        if (member.memberId === view.ownId || !member.connected || !member.hud) continue;
        if (wing.orgView && member.wingId !== org?.wingId) continue;
        const own = view.local.presence.shard;
        const away = Boolean(own && member.presence?.shard && member.presence.shard !== own);
        if (away && view.settings.overlayHideOthers) continue;
        people.push({ away, key: member.memberId, name: member.displayName, hud: member.hud, presence: member.presence, stale: member.stale });
      }
    }
    return people.sort((a, b) => a.away - b.away); // the greyed out last
  });
</script>

<div class="wing" class:flip>
  <div class="header">
    <Tag text="STARWING" color="var(--orange)" size={15} />
    {#if org?.wingName}<span class="name" style:color={wingColor}>{org.wingName.toUpperCase()}</span>{/if}
    <span class="line"></span>
    {#if wing && (org?.wingId || wing.orgView)}
      {@const linked = wing.members.filter((member) => member.connected).length}
      <span class="linked" style:color={linked > 0 ? 'var(--green)' : 'var(--grey)'}>{linked} LINKED</span>
    {/if}
  </div>
  <!-- Out is local: the widget unmounting never lingers. -->
  {#each people as person (person.key)}
    <div class="pilot" class:away={person.away} data-key={person.key} data-plate-kind="ingame" in:appear|global={{ key: person.key, born }} out:vanish={{ key: person.key }}>
      <Row id={person.key} name={person.name} hud={person.hud} presence={person.presence} {background} detailed={view.settings.overlayDetailed} {flip} stale={person.stale} />
    </div>
  {/each}
  {#if wing && org?.wingId && wing.connection !== 'connected'}
    <Notice text="WING LINK UNAVAILABLE" color="var(--red)" {background} />
  {:else if wing && org?.wingId && !wing.members.length}
    <Notice text="AWAITING WING MEMBERS…" color="var(--amber)" {background} />
  {/if}
</div>

<style>
  .wing {
    width: max-content;
    max-width: 1100px;
  }
  .flip,
  .flip .pilot {
    margin-left: auto;
  }
  .flip .header {
    flex-direction: row-reverse;
  }
  .pilot {
    width: max-content;
    position: relative; /* for the plates */
  }
  /* On another game server: nobody you can help or be helped by. */
  .pilot.away {
    filter: grayscale(1);
    opacity: 0.5;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 2px;
  }
  .name {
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
