<script>
  /** Annunciator lamps three rows tall: 1 nominal, 2 off, 3/5 flashing, 4 minor, 6 major. */
  let { lamps } = $props();

  const ROWS = 3;
  let columns = $derived(
    Array.from({ length: Math.ceil(lamps.length / ROWS) }, (_, i) => lamps.slice(i * ROWS, i * ROWS + ROWS)),
  );
  const kind = (state) =>
    ({ 1: 'nominal', 3: 'amber flash', 4: 'amber', 5: 'red flash', 6: 'red' })[state] ?? 'off';
</script>

<div class="board">
  {#each columns as column}
    <div class="column">
      {#each column as [label, state]}<span class="lamp {kind(state)}">{label}</span>{/each}
    </div>
  {/each}
</div>

<style>
  .board,
  .column {
    display: flex;
    gap: 3px;
  }
  .column {
    flex-direction: column;
  }
  .lamp {
    width: 31px;
    height: 15px;
    font-size: 10px;
    line-height: 13px;
    text-align: center;
    border: 1px solid rgba(110, 110, 110, 0.6);
    color: rgba(110, 110, 110, 0.6);
  }
  .nominal {
    border-color: rgba(57, 255, 20, 0.55);
    color: rgba(57, 255, 20, 0.55);
  }
  .amber,
  .red {
    color: #000;
  }
  .amber {
    background: var(--amber);
    border-color: var(--amber);
  }
  .red {
    background: var(--red);
    border-color: var(--red);
  }
  .flash {
    animation: blink 0.8s steps(1) infinite;
  }
  @keyframes blink {
    50% {
      background: transparent;
      color: inherit;
    }
  }
</style>
