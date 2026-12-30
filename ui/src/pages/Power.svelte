<script>
  import { LABELS, press } from '../lib/power.js';
  import { shown as figure } from '../lib/loadout.js';

  /**
   * BUILD's power panel: a column of pips per system. Pressing a pip gives that many (again: one less);
   * the first block of some systems is several pips at once. `onpips(null)` hands it back to us.
   */
  let { sim, onpips, onnav } = $props();

  let left = $derived(sim.make - sim.spent);
  const set = (column, pips) => onpips({ ...sim.pips, [column.id]: pips });
  const why = (column) =>
    column.off ? (sim.nav ? 'Off in NAV mode' : 'Runs in NAV mode') : `${LABELS[column.kind]}: ${column.parts.map((part) => part.text.name).join(', ')}`;
  // One word under each column; coolers are numbered.
  const SHORT = { weapons: 'GUNS', engines: 'ENG', shields: 'SHLD', quantum: 'QT', tools: 'TOOL', emp: 'EMP', interdict: 'QED', radar: 'RDR', life: 'LIFE' };
  const short = (column) => SHORT[column.kind] ?? `COOL ${sim.columns.filter((other) => other.kind === 'cooler').indexOf(column) + 1}`;
</script>

<div class="modes">
  <button class:on={!sim.nav} onclick={() => onnav(false)}>SCM</button>
  <button class:on={sim.nav} title="Quantum drive on, guns and shields off" onclick={() => onnav(true)}>NAV</button>
  <span class="left" class:bad={left < 0}>{left < 0 ? `${-left} TOO MANY` : `${left} FREE`} <i>of {sim.make}</i></span>
  <button class="auto" class:on={sim.auto} title="Guns, shields, engines, then radar, with the coolers kept ahead" onclick={() => onpips(null)}>AUTO</button>
</div>

<div class="columns">
  {#each sim.columns as column (column.id)}
    {@const pips = sim.pips[column.id]}
    <div class="column" class:off={column.off} title={why(column)}>
      <b>{pips}</b>
      <div class="pips">
        {#each { length: column.max } as _, index (index)}
          {@const at = index + 1}
          <button
            class="pip"
            class:lit={at <= pips}
            class:joined={at < column.min}
            disabled={column.off}
            aria-label="{LABELS[column.kind]} {at}"
            onclick={() => set(column, press(column, pips, at))}
          ></button>
        {/each}
      </div>
      <span>{short(column)}</span>
    </div>
  {/each}
</div>

<div class="bars">
  <div class="bar" class:bad={sim.load > 1} title="Heat made against what the coolers carry off">
    <span>HEAT</span>
    <div class="track"><div style:transform="scaleX({Math.min(1, sim.load || 0)})"></div></div>
    <b>{Number.isFinite(sim.load) ? `${Math.floor(sim.load * 100)}%` : 'NO COOLING'}</b>
  </div>
</div>
<div class="signs">
  <span title="Infrared signature"><i>IR</i> {figure(sim.ir)}</span>
  <span title="Electromagnetic signature"><i>EM</i> {figure(sim.em)}</span>
  {#if sim.cs}<span title="Cross-section: from the side, the front, above"><i>CS</i> {sim.cs.map((value) => figure(value / 1000)).join(' / ')}k</span>{/if}
  {#if sim.aim != null}<span title="How far aim assist reaches"><i>AIM</i> {figure(sim.aim, 'm')}</span>{/if}
</div>

<style>
  .modes {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  button {
    padding: 1px 9px;
    font-size: 12px;
    color: var(--grey);
    border-color: var(--line);
    background: transparent;
  }
  button.on {
    color: #000;
    background: var(--orange);
  }
  .auto.on {
    background: var(--green);
    border-color: var(--green);
  }
  .left {
    margin: 0 auto;
    color: var(--green);
    font-size: 13px;
  }
  .left.bad {
    color: var(--red);
  }
  i {
    font-style: normal;
    color: var(--grey);
  }
  .columns {
    display: flex;
    align-items: flex-end;
    gap: 5px;
    margin: 8px 0 6px;
  }
  .column {
    flex: 1 1 0;
    min-width: 0;
    max-width: 52px;
    text-align: center;
    font-size: 10px;
    color: var(--orange);
  }
  .column b {
    font-size: 14px;
    color: var(--white);
  }
  .column > span {
    white-space: nowrap;
  }
  .pips {
    display: flex;
    flex-direction: column-reverse;
    gap: 2px;
    margin: 2px 0;
  }
  .pip {
    height: 9px;
    padding: 0;
    border: none;
    background: var(--off);
    clip-path: polygon(4px 0, 100% 0, calc(100% - 4px) 100%, 0 100%);
  }
  .pip.lit {
    background: var(--orange);
  }
  /* The first block is all or nothing: its pips touch. */
  .pip.joined {
    margin-top: -2px;
  }
  .pip:hover:not(:disabled) {
    background: var(--amber);
  }
  .off {
    color: var(--grey);
    opacity: 0.45;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--orange);
  }
  .track {
    flex: 1;
    height: 6px;
    background: var(--off);
  }
  .track div {
    height: 100%;
    background: var(--cyan);
    transform-origin: left;
  }
  .bar b {
    color: var(--white);
  }
  .bar.bad .track div {
    background: var(--red);
  }
  .bar.bad b {
    color: var(--red);
  }
  .signs {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
    margin-top: 4px;
    font-size: 13px;
  }
  .signs i {
    color: var(--orange);
    font-size: 11px;
  }
</style>
