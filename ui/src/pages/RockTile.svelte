<script>
  import { app, gameData, keep, recall, remembered } from '../lib/store.svelte.js';
  import { describe, indexed, kg, says, stockRig, usableRig, verdict } from '../lib/mining.js';
  import { flown } from '../lib/quantum.js';

  /**
   * DISPLAYS: whether your lasers break the rock you scanned. The ship is the one you're in, fitted as in TOOLS >
   * BREAK ROCK on this device, else as sold. The game shares neither mass nor resistance: both are typed off the scan.
   */
  let mining = $state.raw(null);
  let version = $derived(app.view.dataVersion);
  $effect(() => {
    version;
    Promise.all([gameData('mining'), gameData('crafting').catch(() => null)]).then(([data, crafting]) => (mining = data?.rigs?.length ? indexed(data, crafting) : null)).catch((error) => console.error('mining', error));
  });
  let model = $derived(app.view.local.hud?.type === 'Ship' ? app.view.local.hud.model : null);
  let rig = $derived.by(() => {
    if (!mining) return null;
    const mine = usableRig(mining, remembered('miningRig', null));
    const seat = flown(mining.rigs, model);
    return mine && (!seat || mine.ship === seat.id) ? mine : stockRig(mining, seat?.id ?? 'misc-prospector');
  });
  let ship = $derived(mining?.rigs.find(({ id }) => id === rig.ship));

  let mass = $state(recall('rockMass', ''));
  let scanned = $state(recall('rockResistance', ''));
  $effect(() => (keep('rockMass', mass), keep('rockResistance', scanned)));
  let typed = $derived(scanned !== '' && scanned != null);
  let resistance = $derived(typed ? Math.min(1, Number(scanned) / 100) : 0);
  let result = $derived(rig && (typed || mass) ? verdict(mining, rig, resistance, Number(mass) || null) : null);
  let [text, color] = $derived(result ? says(result, true) : ['TYPE YOUR SCAN', 'var(--grey)']);
  let more = $derived(!result ? '' : result.state === 'crew' ? `Laser ${result.more.map((index) => index + 1).join(' and ')} too` : result.fix ? `${result.state === 'swap' ? 'Fit' : 'Needs'} ${describe(mining, result.fix)}` : result.state ? `Up to ${kg(result.limits.fitted)}` : '');
</script>

<div class="rock" style:--c={color}>
  <span class="name">ROCK BREAKER</span>
  {#if rig}
    <div class="fields">
      <label><span>MASS KG</span><input type="number" inputmode="numeric" min="0" placeholder="--" bind:value={mass} /></label>
      <label><span>RESISTANCE %</span><input type="number" inputmode="numeric" min="-100" max="100" placeholder="0" bind:value={scanned} /></label>
    </div>
    <div class="says" role="status"><b>{text}</b>{#if more}<span>{more}</span>{/if}</div>
    <small title={describe(mining, rig)}>{ship.text.name}: {describe(mining, rig)}</small>
  {:else}
    <small>Mining data comes with the next sync.</small>
  {/if}
</div>

<style>
  .rock {
    display: flex;
    flex-direction: column;
    gap: 2cqh;
    height: 100%;
    padding: 6px 8px;
    border-left: 3px solid var(--c);
  }
  .name,
  label span {
    color: var(--orange);
    font-size: clamp(11px, 5cqmin, 18px);
  }
  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  label {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  input {
    width: 100%;
    min-width: 0;
    height: clamp(30px, 20cqh, 84px);
    color: var(--white);
    font-size: clamp(18px, 14cqmin, 60px);
    appearance: textfield;
  }
  .says {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    overflow: hidden;
  }
  .says b {
    color: var(--c);
    font-size: clamp(16px, min(13cqh, 9cqw), 54px);
    font-weight: 600;
    line-height: 1.05;
  }
  .says span {
    color: var(--white);
    font-size: clamp(12px, 6cqmin, 22px);
  }
  small {
    overflow: hidden;
    color: var(--grey);
    font-size: clamp(11px, 4.5cqmin, 16px);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
</style>
