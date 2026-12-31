<script>
  import Badge from './Badge.svelte';
  import Cue from './Cue.svelte';
  import Tag from './Tag.svelte';
  import Glyph from './Glyph.svelte';
  import Segments from './Segments.svelte';
  import { mode, placeText, state, trouble, ROLE_COLORS, ROLE_SHORT } from '../lib/hud.js';
  import { plain } from '../lib/markup.js';

  /**
   * One pilot on one line, for lists of a hundred: who, in what, where, how they're holding up. The
   * rest is a click away (`onpick`). `extra` takes the place of the gauges.
   */
  let { person, open = false, onpick, extra } = $props();

  let hud = $derived(person.hud);
  let ship = $derived(hud?.type === 'Ship' ? hud : null);
  let [label, accent] = $derived(state(hud, person.status));
  let bad = $derived(trouble(hud));
  const where = (short) => (hud ? placeText(person.presence?.place, person.presence?.placeCode, short) : '');
  let doing = $derived(ship?.model ? plain(ship.model) : label);
  let gauges = $derived(ship ? [['HULL', ship.hull], ['SHD', ship.shields]] : hud ? [['HP', hud.health], ['O2', hud.oxygen]] : []);
</script>

<div class="pilot" class:open class:idle={!hud} class:bad={bad}>
  {#if onpick}<button class="hit" aria-expanded={open} aria-label="{person.name}: details" onclick={onpick}></button>{/if}
  <Badge mode={mode(hud)} size={0.56} />
  <span class="who">
    <span class="name" title={person.name}>{person.name}</span>
    {#if person.member && person.member.role !== 'member'}<small style:color={ROLE_COLORS[person.member.role]}>{ROLE_SHORT[person.member.role]}</small>{/if}
    {#if person.stale}<Glyph kind="UNPLUGGED" />{/if}
    {#if bad}<Tag text={bad} color="var(--red)" size={10} />{/if}
  </span>
  <span class="doing" style:color={ship ? 'var(--amber)' : accent} title={doing}>{doing.toUpperCase()}</span>
  {#if extra}
    <span class="extra">{@render extra(person)}</span>
  {:else}
    <span class="place" title={where()}>{where(true)}</span>
    {#each gauges as [name, value] (name)}
      <span class="gauge" title="{name} {value == null ? 'unknown' : `${Math.round(value)}%`}"><small>{name}</small><Segments {value} width={34} height={8} /></span>
    {/each}
  {/if}
  <Cue id={person.key} {hud} status={person.status} wing={person.wing} line />
</div>

<style>
  .pilot {
    position: relative;
    display: grid;
    grid-template-columns: 22px minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1.1fr) 60px 56px;
    align-items: center;
    gap: 0 8px;
    height: 25px;
    padding: 0 4px;
    border-bottom: 1px solid color-mix(in srgb, var(--grey) 22%, transparent);
    font-size: 13px;
    white-space: nowrap;
  }
  .pilot:hover,
  .open {
    background: rgba(255, 153, 0, 0.12);
  }
  .bad {
    background: rgba(255, 48, 48, 0.14);
  }
  /* The plates cover all but who it is about. */
  .pilot > :global(.line) {
    grid-column: 3 / -1;
  }
  .idle {
    color: var(--grey);
  }
  /* The whole line is the button; what sits in `extra` stays above it. */
  .hit,
  .hit:hover:not(:disabled),
  .hit:active:not(:disabled) {
    position: absolute;
    inset: 0;
    border: none;
    background: transparent;
  }
  .who {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .name {
    font-size: 15px;
  }
  .name,
  .doing,
  .place {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  small {
    font-size: 10px;
    color: var(--orange);
  }
  .gauge {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .extra {
    position: relative;
    grid-column: 4 / -1;
    justify-self: end;
  }
  .extra :global(.controls) {
    flex-wrap: nowrap;
    margin: 0;
  }
  .extra :global(select),
  .extra :global(button) {
    padding-block: 0;
    font-size: 13px;
  }
  /* A phone: the place is on the card, one tap away; the name needs the room. */
  @media (max-width: 700px) {
    .pilot {
      grid-template-columns: 22px minmax(0, 1.6fr) minmax(0, 1fr) 60px 56px;
    }
    .place {
      display: none;
    }
  }
</style>
