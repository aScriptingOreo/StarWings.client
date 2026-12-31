<script>
  /** A quality, 0 to 1000 or none. `steps`: the ones this material really comes in, a click each; anything else can be typed. */
  let { value = $bindable(null), steps = [], label = 'Quality', placeholder = 'Quality', onpick } = $props();
  const set = (next) => {
    value = next == null || next === '' || Number.isNaN(+next) ? null : Math.max(0, Math.min(1000, Math.round(+next)));
    onpick?.(value);
  };
</script>

<span class="quality">
  <input type="number" min="0" max="1000" {placeholder} aria-label={label} {value} onchange={(event) => set(event.currentTarget.value)} />
  {#each steps as step (step)}<button type="button" class:on={value === step} title="Quality {step}" onclick={() => set(value === step ? null : step)}>{step}</button>{/each}
</span>

<style>
  .quality {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px;
  }
  input {
    width: 78px;
  }
  button {
    padding: 0 5px;
    font-size: 12px;
    color: var(--grey);
    border-color: var(--line);
  }
  button.on {
    color: #000;
    background: var(--orange);
  }
</style>
