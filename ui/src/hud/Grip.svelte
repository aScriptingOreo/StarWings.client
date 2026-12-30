<script>
  /**
   * The divider between two panes: drag it, use the arrow keys, or double-click for the usual size.
   * `size()` is the pane's size now in px, `onsize(px)` sets it (the owner keeps it in bounds).
   * `flat`: the panes are stacked. `back`: the pane being sized comes after the divider.
   */
  let { size, onsize, onreset, flat = false, back = false, label = 'Resize' } = $props();
  let held = $state(null); // { at, from } while dragged

  const place = (event) => (flat ? event.clientY : event.clientX);
  const toward = (px) => (back ? -px : px);
  function grab(event) {
    if (event.button) return;
    event.preventDefault(); // no text selection
    event.currentTarget.focus({ preventScroll: true, focusVisible: false });
    event.currentTarget.setPointerCapture(event.pointerId);
    held = { at: place(event), from: size() };
  }
  function key(event) {
    const step = { [flat ? 'ArrowUp' : 'ArrowLeft']: -24, [flat ? 'ArrowDown' : 'ArrowRight']: 24 }[event.key];
    if (!step || event.altKey) return; // Alt+arrows go back and forward
    event.preventDefault();
    onsize(size() + toward(step));
  }
</script>

<button
  class="grip"
  class:flat
  class:held
  title="{label} (double-click: usual size)"
  aria-label={label}
  onpointerdown={grab}
  onpointermove={(event) => held && onsize(held.from + toward(place(event) - held.at))}
  onlostpointercapture={() => (held = null)}
  ondblclick={onreset}
  onkeydown={key}
>
  <svg viewBox="0 0 8 40" aria-hidden="true">{#each [0, 8, 16, 24] as y (y)}<polygon points="0,{y + 9} 8,{y + 4} 8,{y + 9} 0,{y + 14}" />{/each}</svg>
</button>

<style>
  .grip,
  .grip:hover:not(:disabled),
  .grip:active:not(:disabled) {
    --ink: color-mix(in srgb, var(--orange) 45%, var(--background));
    position: relative;
    flex: none;
    align-self: stretch;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    width: 14px;
    padding: 0;
    border: none;
    background: transparent;
    cursor: col-resize;
    touch-action: none;
  }
  .grip.flat:not(:disabled) {
    flex-direction: row;
    width: 100%;
    height: 14px;
    cursor: row-resize;
  }
  /* The rail it runs on. */
  .grip::before {
    content: '';
    position: absolute;
    inset: 0 6px;
    background: var(--line);
  }
  .grip.flat::before {
    inset: 6px 0;
  }
  /* Stays in sight on panes taller than the window. */
  svg {
    position: sticky;
    top: 40vh;
    bottom: 40vh;
    width: 8px;
    height: 40px;
    fill: var(--ink);
    background: var(--background);
    outline: 3px solid var(--background);
  }
  .flat svg {
    position: relative;
    top: auto;
    bottom: auto;
    rotate: 90deg;
  }
  .grip:hover:not(:disabled),
  .grip:focus-visible,
  .grip.held:not(:disabled) {
    --ink: var(--amber);
  }
  .grip:hover::before,
  .grip:focus-visible::before,
  .grip.held::before {
    background: var(--amber);
  }
</style>
