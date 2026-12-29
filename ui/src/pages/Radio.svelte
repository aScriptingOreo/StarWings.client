<script>
  import HotkeyInput from '../hud/HotkeyInput.svelte';
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import { newCode, readCode } from '../lib/radio.js';
  import { MOST, radio, supported } from '../lib/radio.svelte.js';
  import { app, setHotkey } from '../lib/store.svelte.js';

  /** RADIO: frequencies shared by code, heard next to Discord and across its channels. */
  let name = $state('');
  let code = $state('');
  let copied = $state(null);
  let ready = $derived(readCode(code) !== null);
  let known = $derived(ready && radio.channels.some((one) => readCode(one.code) === readCode(code)));

  function join(event) {
    event.preventDefault();
    if (radio.add(name, code)) name = code = '';
  }
  async function copy(channel) {
    await navigator.clipboard.writeText(channel.code);
    copied = channel.id;
    setTimeout(() => copied === channel.id && (copied = null), 1500);
  }

  // Device names only show once the microphone was allowed, hence `radio.mic`.
  let devices = $state([]);
  $effect(() => {
    void radio.mic;
    const read = () => navigator.mediaDevices?.enumerateDevices().then((list) => (devices = list.filter((one) => one.deviceId && one.deviceId !== 'default' && one.deviceId !== 'communications')));
    read();
    navigator.mediaDevices?.addEventListener('devicechange', read);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', read);
  });
  const lamp = (link) => (link?.state === 'on' ? ['ON FREQUENCY', 'var(--green)'] : link?.state === 'lost' ? [link.why, 'var(--amber)'] : link ? ['TUNING IN', 'var(--amber)'] : ['OFF', 'var(--grey)']);
</script>

{#snippet device(label, kind, value, set)}
  <label class="field">
    <span>{label}</span>
    <select {value} onchange={(event) => set(event.currentTarget.value)}>
      <option value="">System default</option>
      {#each devices.filter((one) => one.kind === kind) as one (one.deviceId)}<option value={one.deviceId}>{one.label || 'Unnamed device'}</option>{/each}
    </select>
  </label>
{/snippet}

{#if !supported}
  <Section title="RADIO" accent="var(--amber)"><p>The radio needs the Windows app: this system's web view can't record voice.</p></Section>
{:else}
  <Section title="FREQUENCIES">
    {#each radio.channels as channel (channel.id)}
      {@const link = radio.links[channel.id]}
      {@const [text, color] = lamp(link)}
      <article class:talk={radio.talk === channel.id}>
        <div class="wrap head">
          <label class="check" title="Your key talks on this one">
            <input type="radio" name="talk" checked={radio.talk === channel.id} disabled={!channel.on} onchange={() => radio.talkOn(channel.id)} /> TALK
          </label>
          <b>{channel.name}</b>
          <button title="Copy the code: whoever has it can listen and talk" onclick={() => copy(channel)}>{copied === channel.id ? 'COPIED' : channel.code}</button>
          <Status label="" value={radio.sending === channel.id ? 'YOU ARE ON AIR' : text} color={radio.sending === channel.id ? 'var(--amber)' : color} />
          <span class="gap"></span>
          <label class="check">VOLUME
            <input type="range" min="0" max="2" step="0.05" value={channel.volume} oninput={(event) => radio.set(channel.id, { volume: +event.currentTarget.value })} />
          </label>
          <button onclick={() => radio.set(channel.id, { on: !channel.on })}>{channel.on ? 'TURN OFF' : 'TURN ON'}</button>
          <button onclick={() => radio.drop(channel.id)}>REMOVE</button>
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
    {#if radio.channels.length < MOST}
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

  <Section title="PUSH TO TALK">
    <div class="field">
      <span>Hold to talk</span>
      <HotkeyInput value={app.view.settings.hotkeys.radio} onchange={(value) => setHotkey('radio', value)} />
      <button class="hold" class:live={radio.sending} disabled={!radio.talk} onpointerdown={(event) => (event.currentTarget.setPointerCapture(event.pointerId), radio.key(true))}
        onpointerup={() => radio.key(false)} onpointercancel={() => radio.key(false)} onlostpointercapture={() => radio.key(false)}>{radio.sending ? 'ON AIR' : 'HOLD THIS'}</button>
    </div>
    {#if !app.view.settings.hotkeys.radio}<p class="notice">Pick a key first. It works while the game is in front, and the game sees it too, so choose one it doesn't use.</p>{/if}
    {@render device('Microphone', 'audioinput', radio.input, radio.setInput)}
    {@render device('Speakers', 'audiooutput', radio.output, radio.setOutput)}
    <label class="check">
      <input type="checkbox" checked={radio.tones} onchange={(event) => radio.setTones(event.currentTarget.checked)} />
      Short tones when you go on and off air (only you hear them)
    </label>
    {#if radio.channels.some((one) => one.on)}
      <Status label="MICROPHONE" value={radio.mic === 'on' ? 'READY' : radio.mic.toUpperCase()} color={radio.mic === 'on' ? 'var(--green)' : 'var(--amber)'} />
    {/if}
    <p class="dim">Your voice only leaves this PC while the key is down. Discord still hears you too: set its Push to Mute to the same key if you don't want that.</p>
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
  .people {
    margin-top: 6px;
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
