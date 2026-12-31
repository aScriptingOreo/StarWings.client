<script module>
  /** The speakers this run started with (Linux): a change waits for the next start. */
  const run = {};
</script>

<script>
  import Hint from '../hud/Hint.svelte';
  import HotkeyInput from '../hud/HotkeyInput.svelte';
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import Sure from '../hud/Sure.svelte';
  import Tag from '../hud/Tag.svelte';
  import { newCode, readCode, spoken } from '../lib/radio.js';
  import { MOST, radio, supported } from '../lib/radio.svelte.js';
  import { app, call, inTauri, remember, remembered, setHotkey, setSettings } from '../lib/store.svelte.js';

  /** RADIO: frequencies shared by code, heard next to Discord and across its channels. */
  let name = $state('');
  let code = $state('');
  let copied = $state(null);
  let open = $state(remembered('radioSetup', { on: true }));
  $effect(() => remember('radioSetup', $state.snapshot(open)));
  let keys = $derived(app.view.settings.hotkeys);
  let ready = $derived(readCode(code) !== null);
  let known = $derived(ready && radio.channels.some((one) => readCode(one.code) === readCode(code)));

  function join(event) {
    event.preventDefault();
    if (radio.add(name, code)) name = code = '';
  }
  async function copy(channel) {
    await navigator.clipboard.writeText(spoken(channel.code));
    copied = channel.id;
    setTimeout(() => copied === channel.id && (copied = null), 1500);
  }

  // Microphones come from Rust, which records them. Speakers come from the web view on Windows, and from Rust
  // on Linux, whose web view can't switch them: there the choice counts from the next start (app/src/mic.rs).
  let microphones = $state([]);
  let speakers = $state([]);
  let linux = $derived(app.view.linux);
  let startedOn = run.speakers ??= app.view.settings.speakers;
  async function read() {
    microphones = (inTauri && (await call('mic_devices'))) || [];
    if (linux) return void (speakers = (inTauri && (await call('speaker_devices'))) || []);
    const list = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
    speakers = list.filter((one) => one.kind === 'audiooutput' && one.label && !['default', 'communications'].includes(one.deviceId)).map((one) => ({ id: one.deviceId, name: one.label }));
  }
  /** An older WebView2 that doesn't take the permission from Rust (`name_speakers`) needs a microphone opened once. */
  async function unlock() {
    const stream = await navigator.mediaDevices?.getUserMedia({ audio: { echoCancellation: false } }).catch(() => null);
    stream?.getTracks().forEach((track) => track.stop());
    read();
  }
  $effect(() => {
    read();
    navigator.mediaDevices?.addEventListener('devicechange', read);
    return () => {
      navigator.mediaDevices?.removeEventListener('devicechange', read);
      radio.tryInput(false);
    };
  });
  const lamp = (link) => (link?.state === 'on' ? ['ON FREQUENCY', 'var(--green)'] : link?.state === 'lost' ? [link.why, 'var(--amber)'] : link ? ['TUNING IN', 'var(--amber)'] : ['OFF', 'var(--grey)']);
</script>

{#snippet device(label, list, value, set, test)}
  <div class="framed field">
    <span>{label}</span>
    <select aria-label={label} value={list.some((one) => one.id === value) ? value : ''} onchange={(event) => set(event.currentTarget.value)}>
      <option value="">System default</option>
      {#each list as one (one.id)}<option value={one.id}>{one.name}</option>{/each}
    </select>
    {@render test()}
  </div>
{/snippet}

{#snippet testMic()}<button aria-pressed={radio.heard !== null} onclick={() => radio.tryInput(radio.heard === null)}>{radio.heard === null ? 'TRY IT' : 'STOP'}</button>{/snippet}
{#snippet testSound()}<button title="Plays a tone" onclick={radio.tryOutput}>TRY IT</button>{/snippet}

{#snippet level(label, value, set)}
  <input type="range" min="0" max="2" step="0.05" aria-label={label} title={label} {value} oninput={(event) => set(+event.currentTarget.value)} />
  <span class="percent">{Math.round(value * 100)}%</span>
{/snippet}

{#if !supported}
  <Section title="RADIO" accent="var(--amber)"><p>This system's web view can't play voice, so the radio doesn't work here.</p></Section>
{:else}
  <Section title="RADIO" open={open.on} ontoggle={() => (open.on = !open.on)}>
    <div class="setup">
      <div>
        <h4><b>1</b> YOUR DEVICES</h4>
        {@render device('Microphone', microphones, radio.input, radio.setInput, testMic)}
        <div class="meter" role="meter" aria-label="Microphone level" aria-valuemin="0" aria-valuemax="1" aria-valuenow={radio.heard ?? 0}><i style:transform="scaleX({radio.heard ?? 0})"></i></div>
        {#if linux}
          {@render device('Speakers', speakers, app.view.settings.speakers, (id) => setSettings({ speakers: id }), testSound)}
          {#if app.view.settings.speakers !== startedOn}<p class="notice">Restart StarWing to hear it there.</p>{/if}
        {:else if speakers.length}
          {@render device('Speakers', speakers, radio.output, radio.setOutput, testSound)}
        {:else}
          <div class="framed field"><span>Speakers</span><button class="gap" onclick={unlock}>CHOOSE…</button>{@render testSound()}</div>
        {/if}
        <label>
          <input type="checkbox" checked={radio.denoise} onchange={(event) => radio.setDenoise(event.currentTarget.checked)} />
          Noise suppression <Hint text="Takes fans, keyboards and hiss off your voice. Turn it off if your headset or another app already does it." />
        </label>
        {#if radio.mic}<p class="notice">{radio.mic}</p>{/if}
      </div>
      <div>
        <h4><b>2</b> A KEY TO TALK <Hint text={"Your microphone is only open while a talk key is down: wait for the tone, then speak. A Bluetooth headset's own microphone lowers its sound quality while you talk, so pick another one if you can. Discord still hears you too: set its Push to Mute to the same key if you don't want that."} /></h4>
        <div class="framed field">
          <span>Main talk key</span>
          <HotkeyInput value={keys.radio} onchange={(value) => setHotkey('radio', value)} />
          <button class="hold" class:live={radio.sending} disabled={!radio.talk} onpointerdown={(event) => (event.currentTarget.setPointerCapture(event.pointerId), radio.key(true))}
            onpointerup={() => radio.key(false)} onpointercancel={() => radio.key(false)} onlostpointercapture={() => radio.key(false)}>{radio.sending ? 'ON AIR' : 'HOLD THIS'}</button>
        </div>
        {#if !keys.radio && !Object.keys(keys.radioKeys ?? {}).length}<p class="notice">Pick a key first, here or on a frequency. It works while the game is in front, and the game sees it too, so choose one it doesn't use.</p>{/if}
        <label>
          <input type="checkbox" checked={radio.tones} onchange={(event) => radio.setTones(event.currentTarget.checked)} />
          Tones on and off air <Hint text="Short ones, and only you hear them." />
        </label>
      </div>
      <div>
        <h4><b>3</b> A FREQUENCY <Hint text={"Everyone who enters the same code hears each other here, whichever Discord channel or org they are in. Whoever has a code can listen; to shut someone out, make a new one. Nothing is recorded."} /></h4>
        {#if radio.full}
          <p class="dim">That's the most you can have ({MOST}). Remove one to add another.</p>
        {:else}
          <form onsubmit={join}>
            <input placeholder="Name, e.g. Command" aria-label="Name" maxlength="30" bind:value={name} />
            <div class="wrap">
              <input class="gap" placeholder="Code" aria-label="Code" maxlength="50" bind:value={code} />
              <button type="button" onclick={() => (code = newCode())}>MAKE A CODE</button>
            </div>
            <button disabled={!ready || known}>TUNE IN</button>
            {#if !code && !radio.channels.length}<span class="hint">Type in a code you got, or make one and send it to the others.</span>{/if}
            {#if code && !ready}<span class="hint">8 letters and digits or more</span>{:else if known}<span class="hint">You already have this one</span>{/if}
          </form>
        {/if}
      </div>
    </div>
  </Section>

  {#if radio.org?.wings.length}
    <Section title="WING FREQUENCIES" hint={"Give a wing a frequency and its pilots are on it by themselves, as long as they are in that wing. Wings with the same code hear each other. Someone who left a wing may have written its code down. NEW CODE shuts them out."}>
      {#each radio.org.wings as wing (wing.id)}
        {@const heard = wing.code && radio.channels.some((one) => readCode(one.code) === wing.code)}
        <div class="wrap wing">
          <b>{wing.name}</b>
          <span class:dim={!wing.code}>{wing.code ? spoken(wing.code) : 'NONE'}</span>
          <button onclick={() => radio.give(wing.id, newCode())}>{wing.code ? 'NEW CODE' : 'GIVE IT ONE'}</button>
          <select aria-label="Use one of your frequencies for {wing.name}" value="" onchange={(event) => {
            if (event.currentTarget.value) radio.give(wing.id, event.currentTarget.value);
            event.currentTarget.value = '';
          }}>
            <option value="">USE ONE OF YOURS…</option>
            {#each radio.channels.filter((one) => readCode(one.code) !== wing.code) as one (one.id)}<option value={one.code}>{one.name}</option>{/each}
          </select>
          {#if wing.code}
            <button disabled={heard || radio.full} title={heard ? 'You are on it' : 'Listen in on this wing'} onclick={() => radio.add(wing.name, spoken(wing.code))}>{heard ? 'TUNED IN' : 'TUNE IN'}</button>
            <Sure title="Its pilots drop off the frequency" onsure={() => radio.give(wing.id, null)}>TAKE AWAY</Sure>
          {/if}
        </div>
      {/each}
      {#if radio.orgError}<p class="notice">{radio.orgError}</p>{/if}
    </Section>
  {/if}

  {#if !radio.channels.length}<p class="empty">Voice next to Discord: everyone on the same frequency hears each other, whatever channel or org they are in. Nothing here yet: take the three steps above.</p>{/if}
  <div class="cards">
    {#each radio.channels as channel (channel.id)}
      {@const link = radio.links[channel.id]}
      {@const [text, color] = lamp(link)}
      {@const talks = radio.talk === channel.id}
      <article class="tile" class:talks class:off={!channel.on}>
        <h3>{channel.name}</h3>
        <div class="wrap">
          <Status label="" value={radio.sending === channel.id ? 'YOU ARE ON AIR' : text} color={radio.sending === channel.id ? 'var(--amber)' : color} />
          <span class="gap"></span>
          {#if channel.wing}<Tag text="WING" color="var(--orange)" />{/if}
          <button class="main" class:talks disabled={!channel.on} aria-pressed={talks} title="Your main talk key talks on this one" onclick={() => radio.talkOn(channel.id)}>MAIN KEY</button>
        </div>
        <div class="fill people">
          {#each link?.members ?? [] as member (member.slot)}
            {@const you = member.slot === link.you}
            {@const muted = !you && radio.muted.includes(member.name)}
            <div class="person" class:muted class:talking={you ? radio.sending === channel.id : link.talking.includes(member.slot)}>
              <span class="who" title={member.name}>{member.name}</span>
              {#if you}<span class="dim">YOU</span>
              {:else}
                {@render level(`How loud you hear ${member.name}`, radio.level(member.name), (value) => radio.setLevel(member.name, value))}
                <button aria-pressed={muted} title={muted ? 'Hear them here again' : "Don't hear them here, e.g. when you're in the same Discord channel"} onclick={() => radio.mute(member.name)}>{muted ? 'MUTED' : 'MUTE'}</button>
              {/if}
            </div>
          {/each}
          {#if !channel.on}<p class="dim">Turned off.</p>
          {:else if link?.state === 'on' && link.members.length < 2}<p class="dim">Nobody else is on it.</p>{/if}
        </div>
        <div class="foot">
          <div class="framed field">
            <span>Volume</span>
            {@render level(`How loud you hear ${channel.name}`, channel.volume, (volume) => radio.set(channel.id, { volume }))}
          </div>
          <div class="framed field">
            <span>Own talk key</span>
            <HotkeyInput value={keys.radioKeys?.[channel.id] ?? ''} onchange={(value) => setHotkey('radioKeys', value, channel.id)} />
          </div>
          <div class="wrap">
            <button title="Copy the code: whoever has it can listen and talk" onclick={() => copy(channel)}>{copied === channel.id ? 'COPIED' : spoken(channel.code)}</button>
            <span class="gap"></span>
            <button onclick={() => radio.set(channel.id, { on: !channel.on })}>{channel.on ? 'TURN OFF' : 'TURN ON'}</button>
            {#if !channel.wing}<Sure title="You need its code to come back" onsure={() => radio.drop(channel.id)}>REMOVE</Sure>{/if}
          </div>
        </div>
      </article>
    {/each}
  </div>
{/if}

<style>
  /* One size for every frequency; who is on it scrolls. */
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(380px, 100%), 1fr));
    grid-auto-rows: 330px;
    gap: 6px;
    margin: 6px 0;
  }
  .setup {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(330px, 100%), 1fr));
    align-items: start;
    gap: 8px 20px;
  }
  .tile {
    padding-bottom: 8px;
  }
  .tile h3 {
    font-size: 18px;
  }
  .tile.off {
    border-left-color: var(--grey);
  }
  .tile.talks {
    border-color: var(--amber);
  }
  .main.talks {
    color: #000;
    background: var(--orange);
  }
  h4 {
    margin: 0 0 4px;
    font-size: 13px;
    color: var(--orange);
  }
  h4 b {
    display: inline-block;
    width: 18px;
    background: var(--orange);
    color: #000;
    text-align: center;
  }
  .empty {
    max-width: 760px;
    margin: 18px 12px;
    font-size: 17px;
    line-height: 1.35;
  }
  form {
    display: grid;
    justify-items: start;
    gap: 6px;
    margin-bottom: 8px;
  }
  form > input,
  form > .wrap {
    width: 100%;
  }
  .gap {
    flex: 1;
    min-width: 0;
  }
  .people {
    margin: 6px 0;
    border-block: 1px solid var(--line);
  }
  .person {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    padding: 0 4px 0 6px;
    border-left: 3px solid transparent;
  }
  .person + .person {
    border-top: 1px solid rgba(255, 153, 0, 0.15);
  }
  .person [aria-pressed='true'] {
    background: var(--orange);
    color: #000;
  }
  .person button {
    width: 62px;
    padding: 0 4px;
    font-size: 12px;
  }
  .who {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .person.talking {
    border-left-color: var(--green);
  }
  .person.talking .who {
    color: var(--green);
  }
  .person.muted .who,
  .person.muted .percent {
    color: var(--grey);
  }
  .percent {
    width: 38px;
    font-size: 12px;
    text-align: right;
    color: var(--amber);
  }
  .person input {
    width: 110px;
  }
  .foot {
    display: grid;
    gap: 4px;
  }
  .wing {
    margin: 4px 0;
  }
  .wing b {
    width: 160px;
  }
  .wing select {
    width: 190px;
  }
  .field {
    display: flex;
    margin: 4px 0;
  }
  .foot .field {
    margin: 0;
  }
  .field > span:first-child {
    width: 108px;
  }
  .field > input,
  .field > select {
    flex: 1;
    min-width: 0;
  }
  .meter {
    height: 4px;
    margin: -2px 0 8px;
    background: var(--off);
  }
  .meter i {
    display: block;
    height: 100%;
    background: var(--green);
    transform-origin: left;
  }
  .hold {
    touch-action: none;
  }
  .hold.live {
    color: #000;
    background: var(--amber);
  }
  p {
    margin: 4px 0;
  }
  .dim,
  .hint {
    color: var(--grey);
  }
  .notice {
    color: var(--amber);
  }
</style>
