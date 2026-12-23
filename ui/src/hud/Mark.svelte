<script>
  import { cycle, marks } from '../lib/marks.svelte.js';

  /** A blueprint's mark, one small button: none → WANT → OWNED → none. */
  let { id } = $props();
  let mark = $derived(marks()[id]);
  const LOOK = {
    want: ['WANT', 'You want it. Click: you own it'],
    owned: ['OWNED', 'You own it. Click: clear the mark'],
  };
  let [text, title] = $derived(LOOK[mark] ?? ['+', 'Click: you want this blueprint. Again: you own it']);
</script>

<button class={mark} {title} aria-label={title} onclick={(event) => (event.stopPropagation(), cycle(id))}>{text}</button>

<style>
  button {
    flex: none;
    min-width: 18px;
    padding: 0 4px;
    border: 1px solid var(--line);
    background: transparent;
    color: var(--grey);
    font-size: 10px;
    line-height: 1.35;
  }
  button:hover {
    border-color: var(--amber);
    color: var(--white);
  }
  .want {
    border-color: var(--cyan);
    color: var(--cyan);
  }
  .owned {
    border-color: var(--green);
    color: var(--green);
  }
</style>
