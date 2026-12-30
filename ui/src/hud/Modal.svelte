<script>
  /**
   * A window over the page: focus stays inside, Esc or a press beside it closes. `title`, a line under it (`sub`),
   * the body (scrolls), and `footer` for its buttons. `wide` for tables and two columns.
   */
  let { title, sub = '', color = 'var(--orange)', wide = false, onclose, children, footer } = $props();
  const modal = (node) => node.showModal();
</script>

<dialog class:wide style:--accent={color} aria-label={title} {@attach modal} {onclose} onpointerdown={(event) => event.target === event.currentTarget && event.currentTarget.close()}>
  <div class="inside">
    <header>
      <div>
        <h2>{title}</h2>
        {#if sub}<div class="sub">{sub}</div>{/if}
      </div>
      <button onclick={onclose}>CLOSE</button>
    </header>
    <div class="body">{@render children()}</div>
    {#if footer}<footer>{@render footer()}</footer>{/if}
  </div>
</dialog>

<style>
  dialog {
    width: min(560px, calc(100vw - 42px));
    max-width: none;
    height: fit-content;
    max-height: calc(100vh - 60px);
    padding: 0;
    overflow: hidden;
    color: var(--white);
    background: var(--background);
    border: 1px solid var(--accent);
    border-left-width: 3px;
  }
  .wide {
    width: min(1000px, calc(100vw - 42px));
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.7);
  }
  .inside {
    display: flex;
    flex-direction: column;
    max-height: calc(100vh - 62px);
    padding: 10px 14px;
  }
  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 600;
    text-transform: uppercase;
  }
  .sub {
    color: var(--orange);
    font-size: 13px;
  }
  .body {
    flex: 1;
    min-height: 0;
    padding: 10px 2px;
    overflow-y: auto;
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--line);
  }
</style>
