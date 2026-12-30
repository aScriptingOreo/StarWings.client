<script>
  import HotkeyInput from '../hud/HotkeyInput.svelte';
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import Tag from '../hud/Tag.svelte';
  import { newCode, readCode, spoken } from '../lib/radio.js';
  import { MOST, radio, supported } from '../lib/radio.svelte.js';
  import { app, call, inTauri, setHotkey } from '../lib/store.svelte.js';

  /** RADIO: frequencies shared by code, heard next to Discord and across its channels. */
  let name = $state('');
  let code = $state('');
  let copied = $state(null);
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

  // Microphones come from Rust, which records them. Speakers come from the web view, which only names them
  // to a page that has used a microphone: `unlock` does that for a moment, once per installation.
  let microphones = $state([]);
  let speakers = $state([]);
  async function read() {
    microphones = (inTauri && (await call('mic_devices'))) || [];
    const list = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
    speakers = list.filter((one) => one.kind === 'audiooutput' && one.label && !['default', 'communications'].includes(one.deviceId)).map((one) => ({ id: one.deviceId, name: one.label }));
  }
  async function unlock() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false } }).catch(() => null);
    stream?.getTracks().forEach((track) => track.stop());
    read();
  }
  $effect(() => {
    read();
    navigator.mediaDevices?.addEventListener('devicechange', read);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', read);
  });
  const lamp = (link) => (link?.state === 'on' ? ['ON FREQUENCY', 'var(--green)'] : link?.state === 'lost' ? [link.why, 'var(--amber)'] : link ? ['TUNING IN', 'var(--amber)'] : ['OFF', 'var(--grey)']);
</script>

{#snippet device(label, list, value, set)}
  <label class="field">
    <span>{label}</span>
    <select value={list.some((one) => one.id === value) ? value : ''} onchange={(event) => set(event.currentTarget.value)}>
      <option value="">System default</option>
      {#each list as one (one.id)}<option value={one.id}>{one.name}</option>{/each}
    </select>
  </label>
{/snippet}

{#if !supported}
  <Section title="RADIO" accent="var(--amber)"><p>The radio needs the Windows app: this system's web view can't play voice.</p></Section>
{:else}
  <Section title="FREQUENCIES">
    {#each radio.channels as channel (channel.id)}
      {@const link = radio.links[channel.id]}
      {@const [text, color] = lamp(link)}
      <article class:talk={radio.talk === channel.id}>
        <div class="wrap head">
          <label class="check" title="Your main talk key (below) talks on this one">
            <input type="radio" name="talk" checked={radio.talk === channel.id} disabled={!channel.on} onchange={() => radio.talkOn(channel.id)} /> MAIN KEY
          </label>
          <b>{channel.name}</b>
          {#if channel.wing}<Tag text="WING" color="var(--orange)" />{/if}
          <button title="Copy the code: whoever has it can listen and talk" onclick={() => copy(channel)}>{copied === channel.id ? 'COPIED' : spoken(channel.code)}</button>
          <Status label="" value={radio.sending === channel.id ? 'YOU ARE ON AIR' : text} color={radio.sending === channel.id ? 'var(--amber)' : color} />
          <span class="gap"></span>
          <label class="check">VOLUME
            <input type="range" min="0" max="2" step="0.05" value={channel.volume} oninput={(event) => radio.set(channel.id, { volume: +event.currentTarget.value })} />
          </label>
          <button onclick={() => radio.set(channel.id, { on: !channel.on })}>{channel.on ? 'TURN OFF' : 'TURN ON'}</button>
          {#if !channel.wing}<button onclick={() => radio.drop(channel.id)}>REMOVE</button>{/if}
        </div>
        <div class="wrap own">
          <span class="dim">Its own talk key</span>
          <HotkeyInput value={keys.radioKeys?.[channel.id] ?? ''} onchange={(value) => setHotkey('radioKeys', value, channel.id)} />
        </div>
        {#if link?.members.length}
          <div class="wrap people">
            {#each link.members as member (member.slot)}
              {@const you = member.slot === link.you}
              {@const muted = !you && radio.muted.includes(member.name)}
              <button class="person" class:muted class:talking={you ? radio.sending === channel.id : link.talking.includes(member.slot)} disabled={you}
                title={you ? 'You' : muted ? 'Click to hear them here again' : "Click to mute them here, e.g. when you're in the same Discord channel"}
                onclick={() => radio.mute(member.name)}>{member.name}{you ? ' (YOU)' : muted ? ' (MUTED)' : ''}</button>
            {/each}
          </div>
        {/if}
      </article>
    {:else}
      <p>A frequency is a code. Everyone who enters the same one hears each other here, whichever Discord channel or org they are in. Make one and send it to your people, or enter one you were given.</p>
    {/each}
    {#if !radio.full}
      <form class="wrap" onsubmit={join}>
        <input placeholder="Name, e.g. Command" aria-label="Name" maxlength="30" bind:value={name} />
        <input placeholder="Code" aria-label="Code" maxlength="50" bind:value={code} />
        <button type="button" onclick={() => (code = newCode())}>MAKE A CODE</button>
        <button disabled={!ready || known}>TUNE IN</button>
        {#if code && !ready}<span class="hint">8 letters and digits or more</span>{:else if known}<span class="hint">You already have this one</span>{/if}
      </form>
    {:else}
      <p class="dim">That's the most you can have ({MOST}). Remove one to add another.</p>
    {/if}
    <p class="dim">Whoever has a code can listen, and everyone on it is listed above. To shut someone out, make a new code. Nothing is recorded.</p>
  </Section>

  {#if radio.org?.wings.length}
    <Section title="WING FREQUENCIES">
      <p class="dim">Give a wing a frequency and its pilots are on it by themselves, as long as they are in that wing. Wings with the same code hear each other.</p>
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
            <button onclick={() => radio.give(wing.id, null)}>TAKE AWAY</button>
          {/if}
        </div>
      {/each}
      {#if radio.orgError}<p class="notice">{radio.orgError}</p>{/if}
      <p class="dim">Someone who left a wing may have written its code down. NEW CODE shuts them out.</p>
    </Section>
  {/if}

  <Section title="PUSH TO TALK">
    <div class="field">
      <span>Main talk key</span>
      <HotkeyInput value={keys.radio} onchange={(value) => setHotkey('radio', value)} />
      <button class="hold" class:live={radio.sending} disabled={!radio.talk} onpointerdown={(event) => (event.currentTarget.setPointerCapture(event.pointerId), radio.key(true))}
        onpointerup={() => radio.key(false)} onpointercancel={() => radio.key(false)} onlostpointercapture={() => radio.key(false)}>{radio.sending ? 'ON AIR' : 'HOLD THIS'}</button>
    </div>
    {#if !keys.radio && !Object.keys(keys.radioKeys ?? {}).length}<p class="notice">Pick a key first, here or on a frequency. It works while the game is in front, and the game sees it too, so choose one it doesn't use.</p>{/if}
    {@render device('Microphone', microphones, radio.input, radio.setInput)}
    {#if speakers.length}
      {@render device('Speakers', speakers, radio.output, radio.setOutput)}
    {:else}
      <div class="field"><span>Speakers</span><button onclick={unlock}>CHOOSE…</button></div>
    {/if}
    <label class="check">
      <input type="checkbox" checked={radio.denoise} onchange={(event) => radio.setDenoise(event.currentTarget.checked)} />
      Noise suppression (fans, keyboard, hiss). Turn off if your headset or another app already does it.
    </label>
    <label class="check">
      <input type="checkbox" checked={radio.tones} onchange={(event) => radio.setTones(event.currentTarget.checked)} />
      Short tones when you go on and off air (only you hear them)
    </label>
    {#if radio.mic}<p class="notice">{radio.mic}</p>{/if}
    <p class="dim">Your microphone is only open while a talk key is down: wait for the tone, then speak. A Bluetooth headset's own microphone lowers its sound quality while you talk, so pick another one if you can. Discord still hears you too: set its Push to Mute to the same key if you don't want that.</p>
  </Section>
{/if}

<style>
  article {
    padding: 6px 8px;
    margin-bottom: 4px;
    border: 1px solid var(--line);
  }
  article.talk {
    border-color: var(--orange);
  }
  .head b {
    font-size: 18px;
  }
  .gap {
    flex: 1;
  }
  .people,
  .own {
    margin-top: 6px;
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
  .person {
    padding: 1px 8px;
    color: var(--white);
    background: transparent;
    border-color: var(--line);
  }
  .person:disabled {
    opacity: 1;
  }
  .person.muted {
    color: var(--grey);
  }
  .person.talking {
    color: #000;
    background: var(--green);
    border-color: var(--green);
  }
  .check,
  .field {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .field {
    margin: 4px 0;
  }
  .field > span:first-child {
    width: 100px;
  }
  select {
    width: 320px;
    max-width: 100%;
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
