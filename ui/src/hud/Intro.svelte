<script>
  import Tag from './Tag.svelte';

  /** The first-launch card: sign in (step 1) and game telemetry (step 2), or without a `step` the code for remote access. */
  let { step = 0, title, id, children } = $props();
  const STEPS = ['DISCORD', 'TELEMETRY'];
</script>

<div class="intro">
  <div class="stripes"></div>
  <div class="inner">
    <div class="name">STARWING</div>
    <div class="rule"></div>
    <div class="sub">WING TELEMETRY LINK <span>CLOSED BETA</span></div>

    {#if step}<ol class="steps" aria-label="Step {step} of {STEPS.length}">
      {#each STEPS as name, i (name)}
        <li aria-current={i + 1 === step ? 'step' : undefined}>
          <Tag text="{i + 1} {name}" color={i + 1 < step ? 'var(--green)' : i + 1 === step ? 'var(--orange)' : 'var(--grey)'} size={14} />
        </li>
      {/each}
    </ol>{/if}

    <h2 {id}>{title}</h2>
    {@render children()}
  </div>
  <div class="stripes"></div>
</div>

<style>
  .intro {
    width: min(560px, 100%);
    max-height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--background);
    border: 1px solid var(--orange);
    animation: open 350ms cubic-bezier(0.6, 0, 0.2, 1) both;
  }
  @keyframes open {
    from {
      clip-path: inset(50% 0);
    }
    to {
      clip-path: inset(0);
    }
  }
  /* The tape itself slides, not its background: a shifted background wraps at the box's edge and
     leaves a broken stripe travelling along it. */
  .stripes {
    flex: none;
    height: 10px;
    overflow: hidden;
  }
  .stripes::before {
    content: '';
    display: block;
    height: 100%;
    margin-left: -28.284px; /* one stripe period sideways (20px * √2), so the loop has no seam */
    background: repeating-linear-gradient(-45deg, var(--orange) 0 10px, #000 10px 20px);
    animation: march 900ms linear infinite;
  }
  @keyframes march {
    to {
      transform: translateX(28.284px);
    }
  }
  .inner {
    min-height: 0;
    overflow-y: auto;
    padding: 14px 22px 18px;
  }
  .name {
    text-align: center;
    line-height: 0.95;
    font-size: 64px;
    letter-spacing: 0.06em;
    color: var(--white);
  }
  .rule {
    height: 3px;
    margin: 8px 0 4px;
    background: var(--red);
  }
  .sub {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    color: var(--orange);
    letter-spacing: 0.3em;
  }
  .sub span {
    color: var(--red);
    letter-spacing: 0.1em;
  }
  .steps {
    display: flex;
    justify-content: center;
    gap: 6px;
    margin: 16px 0 12px;
    padding: 0;
    list-style: none;
  }
  h2 {
    text-align: center;
    margin: 0 0 8px;
    font-size: 26px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--amber);
  }
</style>
