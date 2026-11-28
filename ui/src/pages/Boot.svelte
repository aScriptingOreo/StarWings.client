<script>
  // Launch card: plays once per app run (sessionStorage survives Vite reloads), click to skip.
  import { tick } from 'svelte';
  import { app, recall, keep } from '../lib/store.svelte.js';

  /** `ondone`: the card is leaving (or never played), so the window can print in under its fade. */
  let { ondone } = $props();

  const SHOW_MS = 1750;
  const OUT_MS = 350;
  const HOLD_MS = 100; // on screen after NOMINAL lands
  const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/<>=+';

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const play = !recall('booted', false) && !reduced;
  let phase = $state('gone');
  // Playback speed relative to SHOW_MS; boot(ms) changes it for a replay.
  let rate = 1;
  let timer;
  // Shared timeline start: attachments re-run whenever the 4 Hz view push rebuilds
  // `checks`, so their delays count from here, not from when they last ran.
  let t0 = 0;

  // Ship power-on flavour; the last two lines are real (signed in, org picked).
  let view = $derived(app.view);
  let checks = $derived([
    ['POWER PLANT', 'ONLINE', true],
    ['COOLERS', 'NOMINAL', true],
    ['QUANTUM DRIVE', 'SPOOLED', true],
    ['PILOT AUTH', view?.session ? 'VERIFIED' : 'STANDBY', Boolean(view?.session)],
    ['WING UPLINK', view?.activeOrg?.name?.toUpperCase() ?? 'UNASSIGNED', Boolean(view?.activeOrg)],
  ]);

  /** Decrypt effect: random glyphs that settle left to right, starting after `delay` ms. */
  function scramble(text, delay = 0, ms = 300) {
    return (node) => {
      node.dataset.text = text; // reserves the final width, so nothing jitters
      let frame = requestAnimationFrame(function tick(now) {
        const k = ((now - t0) * rate - delay) / ms;
        const settled = Math.max(0, Math.floor(k * text.length));
        node.textContent =
          k >= 1
            ? text
            : text.slice(0, settled) +
              [...text.slice(settled)].map((c) => (c === ' ' ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join('');
        if (k < 1) frame = requestAnimationFrame(tick);
      });
      return () => cancelAnimationFrame(frame);
    };
  }

  // Black until the font is in (no fallback-font frames), then the card plays. It closes
  // when its last animation ends, not on a wall-clock timer: WebView2 can paint the
  // first frame late, and a timer would then cut the card off half drawn.
  async function start(ms) {
    rate = SHOW_MS / ms;
    phase = 'wait';
    clearTimeout(timer);
    await document.fonts.load('600 1em "Barlow Condensed"').catch(() => {});
    if (phase !== 'wait') return; // skipped meanwhile
    t0 = performance.now();
    phase = 'run';
    timer = setTimeout(close, ms * 3); // in case animationend never comes
  }

  function ended(event) {
    if (event.target.classList.contains('nominal')) {
      clearTimeout(timer);
      timer = setTimeout(close, HOLD_MS / rate);
    }
  }

  function close() {
    if (phase !== 'run' && phase !== 'wait') return;
    phase = 'out';
    keep('booted', true);
    ondone?.();
    clearTimeout(timer);
    timer = setTimeout(() => (phase = 'gone'), OUT_MS);
  }

  /** Every CSS animation in the card, sped up or slowed down to fit the requested length. */
  function scale(node) {
    for (const animation of node.getAnimations({ subtree: true })) animation.playbackRate = rate;
  }

  // DevTools console: `boot()` replays it, `boot(5000)` plays it over 5 s.
  window.boot = async (ms = SHOW_MS) => {
    phase = 'gone';
    await tick();
    start(Math.max(100, Number(ms) || SHOW_MS));
  };
  if (play) start(SHOW_MS);
  else queueMicrotask(() => ondone?.()); // after mount, so the window is set up first
</script>

{#if phase !== 'gone'}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="boot" class:out={phase === 'out'} onclick={close} onanimationend={ended} role="presentation">
    {#if phase !== 'wait'}
      <div class="stage" {@attach scale}>
        <div class="sweep"></div>
        <div class="card">
          <div class="title">
            <span class="name" {@attach scramble('STARWING', 120, 450)}></span>
            <span class="kanji">起動</span>
          </div>
          <div class="rule"></div>
          <div class="sub" {@attach scramble('WING TELEMETRY LINK', 350, 400)}></div>

          <div class="checks">
            <div class="head">PRE-FLIGHT · POWER ON <span>MFD · COMMS · QT</span></div>
            {#each checks as [label, result, ok], i (label)}
              <div class="check" style:--d="{520 + i * 110}ms">
                <i class:ok></i>
                <span {@attach scramble(label, 520 + i * 110, 200)}></span>
                <b></b>
                <em class:ok {@attach scramble(result, 600 + i * 110, 250)}></em>
              </div>
            {/each}
          </div>

          <div class="load">
            <div class="labels">
              <span>LOADING</span>
              <span class="nominal">NOMINAL</span>
              <span class="pct"></span>
            </div>
            <div class="bar"><div class="fill"></div></div>
          </div>
        </div>
        <div class="caution"></div>
      </div>
    {/if}
  </div>
{/if}

<style>
  @property --p {
    syntax: '<integer>';
    inherits: false;
    initial-value: 0;
  }

  .boot {
    position: fixed;
    inset: 0;
    z-index: 1000;
    background: #000;
    display: flex;
    flex-direction: column;
    justify-content: center;
    overflow: hidden;
    cursor: pointer;
  }
  /* CRT scanlines over everything */
  .boot::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.35) 0 1px, transparent 1px 3px);
  }
  .stage {
    display: contents;
  }
  /* Invisible copy of the final text under each scrambled line: holds its width. */
  .card :global([data-text])::after {
    content: attr(data-text);
    display: block;
    height: 0;
    overflow: hidden;
    visibility: hidden;
  }
  .boot.out {
    animation: crt 350ms ease-in forwards;
  }

  /* Orange hairline that opens across the screen, then drifts down as a scan */
  .sweep {
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: 2px;
    background: var(--orange);
    box-shadow: 0 0 18px 4px rgba(255, 153, 0, 0.6);
    transform-origin: center;
    animation:
      open 200ms cubic-bezier(0.2, 0.8, 0.2, 1) both,
      scan 700ms 200ms ease-in both;
  }

  .card {
    width: min(760px, 86vw);
    margin: 0 auto;
    position: relative;
  }

  .title {
    display: flex;
    align-items: baseline;
    gap: 18px;
    line-height: 0.9;
  }
  .name {
    font-size: clamp(64px, 12vw, 128px);
    letter-spacing: 0.04em;
    color: var(--white);
    text-shadow: 0 0 16px rgba(255, 255, 255, 0.35);
    animation:
      reveal 300ms 120ms steps(8) both,
      flicker 450ms 120ms linear both;
  }
  .kanji {
    font: 700 clamp(40px, 7vw, 76px) 'Yu Mincho', 'MS Mincho', serif;
    color: var(--red);
    text-shadow: 0 0 14px rgba(255, 48, 48, 0.55);
    animation: flicker 350ms 350ms linear both;
  }

  .rule {
    height: 3px;
    margin: 10px 0 8px;
    background: var(--red);
    transform-origin: left;
    animation: grow 350ms 250ms cubic-bezier(0.6, 0, 0.2, 1) both;
  }
  .sub {
    font-size: clamp(16px, 2.4vw, 26px);
    letter-spacing: 0.45em;
    color: var(--orange);
    animation: track 450ms 350ms ease-out both;
  }

  .checks {
    margin-top: 28px;
    font-size: 17px;
    letter-spacing: 0.08em;
  }
  .head {
    color: var(--red);
    margin-bottom: 6px;
    animation: show 1ms 450ms both;
  }
  .head span {
    margin-left: 14px;
    font-size: 12px;
    opacity: 0.7;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 24px;
    color: var(--orange);
    animation: show 1ms var(--d) both;
  }
  .check i {
    width: 12px;
    height: 12px;
    background: var(--amber);
    animation: blink 500ms steps(2) infinite;
  }
  .check i.ok {
    background: var(--green);
    box-shadow: 0 0 8px var(--green);
    animation: none;
  }
  .check b {
    flex: 1;
    height: 2px;
    background: repeating-linear-gradient(90deg, rgba(255, 153, 0, 0.45) 0 3px, transparent 3px 8px);
  }
  .check em {
    font-style: normal;
    color: var(--amber);
    min-width: 120px;
    text-align: right;
  }
  .check em.ok {
    color: var(--green);
  }

  .load {
    margin-top: 26px;
  }
  .labels {
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--orange);
    letter-spacing: 0.3em;
    margin-bottom: 5px;
  }
  .nominal {
    background: var(--green);
    color: #000;
    letter-spacing: 0.15em;
    padding: 0 12px;
    clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%);
    animation: flicker 200ms 1450ms linear both;
  }
  .pct {
    margin-left: auto;
    letter-spacing: 0;
    --p: 100;
    counter-reset: p var(--p);
    animation: count 1000ms 450ms cubic-bezier(0.5, 0, 0.3, 1) both;
  }
  .pct::after {
    content: counter(p) '%';
  }
  .bar,
  .fill {
    height: 18px;
    background: repeating-linear-gradient(90deg, var(--orange) 0 10px, transparent 10px 13px);
  }
  .bar {
    background-image: repeating-linear-gradient(90deg, rgba(255, 153, 0, 0.12) 0 10px, transparent 10px 13px);
  }
  .fill {
    box-shadow: 0 0 10px rgba(255, 153, 0, 0.35);
    animation: fill 1000ms 450ms cubic-bezier(0.5, 0, 0.3, 1) both;
  }

  .caution {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 22px;
    height: 14px;
    background: repeating-linear-gradient(-45deg, var(--orange) 0 10px, #000 10px 20px);
    opacity: 0.85;
    animation:
      grow 350ms 150ms ease-out both,
      march 600ms linear infinite;
  }

  @keyframes open {
    from {
      transform: scaleX(0);
    }
  }
  @keyframes scan {
    to {
      top: 100%;
      opacity: 0;
    }
  }
  @keyframes reveal {
    from {
      clip-path: inset(0 100% 0 0);
    }
    to {
      clip-path: inset(0 0 0 0);
    }
  }
  @keyframes flicker {
    0%,
    20%,
    45% {
      opacity: 0;
    }
    10%,
    30%,
    60%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.3;
    }
  }
  @keyframes grow {
    from {
      transform: scaleX(0);
    }
  }
  @keyframes track {
    from {
      opacity: 0;
      letter-spacing: 1.2em;
    }
  }
  @keyframes show {
    from {
      visibility: hidden;
    }
  }
  @keyframes blink {
    50% {
      opacity: 0.25;
    }
  }
  @keyframes count {
    from {
      --p: 0;
    }
  }
  @keyframes fill {
    from {
      width: 0;
    }
    to {
      width: 100%;
    }
  }
  @keyframes march {
    to {
      background-position: 28px 0;
    }
  }
  /* CRT power-off: squash to a bright line, then to a dot */
  @keyframes crt {
    0% {
      transform: none;
      filter: brightness(1);
    }
    55% {
      transform: scale(1, 0.004);
      filter: brightness(4);
    }
    100% {
      transform: scale(0, 0.004);
      filter: brightness(6);
      opacity: 0;
    }
  }
</style>
