<script>
  import Section from '../hud/Section.svelte';
  import Tag from '../hud/Tag.svelte';
  import Grip from '../hud/Grip.svelte';
  import { orgBuilds, remember, remembered } from '../lib/store.svelte.js';
  import { decode, encode, usable } from '../lib/builds.js';

  /**
   * BUILDS: your saved builds (this PC), the org's library (ops and up publish), and share strings to copy
   * and paste. `current` is what BUILD shows now ({ vehicle, picks }); `onload(vehicleId, picks)` opens one there.
   */
  let { list, parts, current = null, org = null, onload } = $props();

  // Saved builds: [{ id, name, vehicle, picks }], newest first.
  let saved = $state(remembered('vehicleSaved', []));
  $effect(() => remember('vehicleSaved', saved));
  // Each panel folds away, so the ports below get the room.
  let folded = $state({ share: false, mine: false, org: false, ...remembered('buildsFolded', {}) });
  $effect(() => remember('buildsFolded', folded));

  // How tall the lists are.
  const TALL = 110;
  let tall = $state(remembered('buildsTall', TALL));
  $effect(() => remember('buildsTall', tall));

  let name = $state('');
  let pasted = $state('');
  let note = $state(''); // one line under the panels: what the last action did
  let bad = $state(false);
  const say = (text, error = false) => ((note = text), (bad = error));

  const vehicleOf = (id) => list.find((vehicle) => vehicle.id === id);
  const vehicleName = (id) => vehicleOf(id)?.text.name ?? id;

  // The org library: read when the page opens and after each change.
  let library = $state.raw(null);
  let missing = $state(false); // the server answered 404: it predates the library
  const refresh = (action) =>
    orgBuilds(action)
      .then((answer) => ((missing = false), (library = answer) ?? true))
      .catch((error) => {
        if (/not found/i.test(String(error))) missing = true;
        else say(String(error), true);
      });
  $effect(() => {
    library = null;
    missing = false;
    if (org?.orgId) refresh();
  });

  const load = (build) => {
    const vehicle = vehicleOf(build.vehicle);
    if (!vehicle?.ports) return say(`No ${vehicleName(build.vehicle)} loadout in this game build.`, true);
    const { picks, dropped } = usable(vehicle, parts, build.picks);
    onload(vehicle.id, picks);
    say(dropped ? `Loaded. ${dropped} slot${dropped > 1 ? 's' : ''} no longer exist in this patch and stayed stock.` : `Loaded ${build.name || 'build'}.`);
  };
  const copy = async (build) => {
    await navigator.clipboard.writeText(build.code ?? (await encode(build)));
    say('Build string copied. Paste it anywhere; anyone with StarWing can import it.');
  };
  const save = () => {
    const build = { id: crypto.randomUUID(), name: name.trim() || `${vehicleName(current.vehicle)} build`, vehicle: current.vehicle, picks: { ...current.picks } };
    saved = [build, ...saved];
    name = '';
    say(`Saved ${build.name}.`);
  };
  const keep = (build) => ((saved = [{ id: crypto.randomUUID(), name: build.name, vehicle: build.vehicle, picks: build.picks }, ...saved]), say(`Saved ${build.name} to your builds.`));
  const importIt = async () => {
    try {
      const build = await decode(pasted);
      if (!vehicleOf(build.vehicle)) return say(`That build is for a vehicle this game build doesn't have (${build.vehicle}).`, true);
      keep({ ...build, name: build.name || `${vehicleName(build.vehicle)} build` });
      pasted = '';
      load(build);
    } catch (error) {
      say(error.message, true);
    }
  };
  const publish = async (build) => refresh({ publish: { vehicle: build.vehicle, name: build.name, code: await encode(build) } }).then((ok) => ok && say(`Published ${build.name} for ${org.name}.`));

  // Org builds unpacked once per list, so LOAD and SAVE have their picks.
  let shared = $state.raw([]);
  $effect(() => {
    const rows = library?.builds ?? [];
    Promise.all(rows.map((row) => decode(row.code).then((build) => ({ ...row, picks: build.picks })).catch(() => null))).then((all) => (shared = all.filter(Boolean)));
  });
</script>

<div class="builds" style:--tall="{tall}px">
  <Section title="SAVE & SHARE" open={!folded.share} ontoggle={() => (folded.share = !folded.share)}>
    {#if current}
      <div class="line">
        <span class="label">BUILD</span>
        <span class="value">{vehicleName(current.vehicle)}</span>
        <span class="dim">{Object.keys(current.picks).length} change{Object.keys(current.picks).length === 1 ? '' : 's'} from stock</span>
      </div>
      <div class="line">
        <input bind:value={name} maxlength="60" placeholder="Name this build" onkeydown={(event) => event.key === 'Enter' && save()} />
        <button class="act" onclick={save}>SAVE</button>
        <button class="act" onclick={() => copy({ ...current, name: name.trim() })}>COPY STRING</button>
      </div>
    {:else}
      <p class="dim">Open a vehicle in BUILD to save or share it.</p>
    {/if}
    <div class="line">
      <input bind:value={pasted} placeholder="Paste a build string (SWB1.…)" onkeydown={(event) => event.key === 'Enter' && importIt()} />
      <button class="act" disabled={!pasted.trim()} onclick={importIt}>IMPORT</button>
    </div>
    {#if note}<p class="note" class:bad>{note}</p>{/if}
  </Section>

  <Section title="MY BUILDS" open={!folded.mine} ontoggle={() => (folded.mine = !folded.mine)}>
    <div class="list">{#each saved as build (build.id)}
      <div class="row">
        <span class="vehicle">{vehicleName(build.vehicle)}</span>
        <span class="name">{build.name}</span>
        <button onclick={() => load(build)}>LOAD</button>
        <button onclick={() => copy(build)}>COPY</button>
        {#if library?.publish}<button class="cyan" onclick={() => publish(build)} title="Every member of {org.name} sees it">PUBLISH</button>{/if}
        <button class="red" title="Delete from this PC" onclick={() => (saved = saved.filter((other) => other !== build))}>×</button>
      </div>
    {:else}
      <p class="dim">Nothing saved yet. Builds stay on this PC.</p>
    {/each}</div>
  </Section>

  {#if org}
    <Section title="{org.name.toUpperCase()} BUILDS" accent="var(--cyan)" open={!folded.org} ontoggle={() => (folded.org = !folded.org)}>
      <div class="list">{#each shared as build (build.id)}
        <div class="row">
          <span class="vehicle">{vehicleName(build.vehicle)}</span>
          <span class="name">{build.name} <i>{build.author}</i></span>
          <button onclick={() => load(build)}>LOAD</button>
          <button onclick={() => copy(build)}>COPY</button>
          <button onclick={() => keep(build)} title="Keep a copy in your builds">SAVE</button>
          {#if library?.publish}<button class="red" title="Take down for everyone" onclick={() => refresh({ remove: build.id })}>×</button>{/if}
        </div>
      {:else}
        <p class="dim">{missing ? "The StarWing server doesn't have org builds yet. They arrive with its next update." : library ? 'No org builds yet.' : 'Loading…'}{library && !library.publish ? ' Ops and admins publish them.' : ''}</p>
      {/each}</div>
    </Section>
  {/if}
</div>
{#if !folded.mine || (org && !folded.org)}
  <Grip flat label="Resize the lists" size={() => tall} onsize={(px) => (tall = Math.max(50, Math.min(600, Math.round(px))))} onreset={() => (tall = TALL)} />
{/if}

<style>
  .builds {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 6px;
    align-items: start;
  }
  .list {
    height: var(--tall);
    overflow-y: auto;
  }
  .list:not(:has(.row)) {
    height: auto;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 6px;
    font-size: 13px;
  }
  .line input {
    flex: 1;
    min-width: 0;
  }
  .label {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .value {
    color: var(--white);
  }
  .act {
    padding: 2px 12px;
    border: 1px solid var(--cyan);
    color: var(--cyan);
  }
  .act:disabled {
    opacity: 0.4;
  }
  .note {
    margin: 0;
    font-size: 12px;
    color: var(--green);
  }
  .note.bad {
    color: var(--red);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 2px 4px;
    font-size: 13px;
    border-left: 2px solid transparent;
  }
  .row:hover {
    background: rgba(255, 153, 0, 0.06);
    border-left-color: var(--orange);
  }
  .vehicle {
    width: 40%;
    color: var(--grey);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    flex: 1;
    min-width: 0;
    color: var(--white);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name i {
    font-style: normal;
    color: var(--grey);
    font-size: 11px;
  }
  .row button {
    padding: 0 8px;
    border: 1px solid var(--orange);
    color: var(--orange);
    font-size: 11px;
  }
  .row button.cyan {
    border-color: var(--cyan);
    color: var(--cyan);
  }
  .row button.red {
    border-color: var(--red);
    color: var(--red);
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
</style>
