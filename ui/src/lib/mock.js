// Fake snapshot for `npm run vite` in a plain browser: a signed-in admin with a wing in flight.

const ship = (extra) => ({
  type: 'Ship',
  model: 'Constellation Mk5 Centaurus',
  kind: null,
  role: 'Pilot',
  seat: null,
  life: null,
  crewHealth: 100,
  oxygen: 98,
  hunger: 71,
  thirst: 35,
  mode: 'SCM',
  spooled: true,
  landed: false,
  gear: 'Retracted',
  vtol: null,
  decoupled: false,
  cruise: false,
  gSafeOff: true,
  espOff: true,
  lights: false,
  doorsOpen: null,
  doorsLocked: null,
  boostEngaged: false,
  boostCritical: false,
  shieldFaces: [100, 80, 45, 10],
  annunciators: [['PWR', 1], ['WPN', 4], ['THR', 5], ['SHLD', 2], ['COOL', 2], ['QDRV', 1], ['RADR', 1], ['PROX', 1], ['HIT', 6], ['MISL', 1]],
  powerOff: ['SHLD'],
  shieldsOff: false,
  altitude: 522490,
  verticalSpeed: 0,
  gLoad: 0,
  gLimit: 9,
  airDensity: null,
  speed: 213,
  hydrogen: 93,
  quantum: 61,
  hull: 87,
  shields: 60,
  boost: 100,
  heading: 14,
  radarAltitude: null,
  preset: null,
  gunsReady: [4, 4],
  decoys: 48,
  noise: 5,
  ...extra,
});

const actor = (extra) => ({
  type: 'Actor',
  activity: 'On foot',
  seated: false,
  health: 82,
  oxygen: 100,
  hunger: 44,
  thirst: 18,
  temperature: 36.6,
  heartRate: 92,
  life: null,
  outsideTemperature: -12,
  radiation: null,
  breathable: true,
  intoxication: null,
  gravity: 1,
  pressure: 1,
  ...extra,
});

const presence = (place, extra = {}) => ({ shard: 'pub_use1b_13165946_110', armistice: false, place, qt: null, ping: 165, serverFps: 30, shardSince: new Date(Date.now() - 125 * 60_000).toISOString(), ...extra });
const missions = [{ id: 'm1', title: 'Yellow Level Contract: Routine Patrol <EM4>[100 Rep] [BP]*</EM4>', objective: 'Rendezvous with ship', acceptedAt: new Date(Date.now() - 25 * 60_000).toISOString() }];
const hauling = (id, title, objective) => [{ id, title, objective, acceptedAt: new Date(Date.now() - 12 * 60_000).toISOString() }];
const event = (kind, text, minutes, who = null) => ({
  at: new Date(Date.now() - minutes * 60_000).toISOString(),
  key: `${kind}-${minutes}`,
  kind,
  text,
  who,
});

// `?tab=ops&gilly`: a run under way with you as pilot, `=gunner` with Kestrel; `&gilly=new` before one, `&gilly=done` after, split by parts.
if (new URLSearchParams(location.search).has('gilly')) {
  const [start, asked] = [Date.now() - 95 * 60_000, new URLSearchParams(location.search).get('gilly')];
  const one = (id, title, by, holders, done, pay, crew = ['me', 'kestrel', 'gunner']) => [id, { id, title, by, at: start, held: Object.fromEntries(Object.entries(holders).map(([who, gone]) => [who, { at: start + 60_000, gone: gone && start + gone * 60_000 }])), done: done && start + done * 60_000, failed: false, crew: done ? crew : [], pay }];
  localStorage.setItem('gilly', JSON.stringify(asked === 'new' ? null : {
    pilot: asked === 'gunner' ? 'kestrel' : 'me', started: start, stopped: asked === 'done' ? Date.now() : null, last: null, spare: null,
    crew: { me: { name: 'Vesper', on: true, paid: 125_000, part: 1 }, kestrel: { name: 'Kestrel', on: true, paid: 0, part: asked === 'done' ? 2 : 1 }, gunner: { name: 'Lynx', on: true, paid: asked === 'done' ? 65_625 : 0, part: 1 } },
    missions: Object.fromEntries([
      one('g1', 'Combat Gauntlet - Scenario #5', 'me', { me: 3, kestrel: 20 }, 20, 250_000, ['me', 'kestrel']),
      one('g2', 'Combat Gauntlet - Scenario #6', 'gunner', { gunner: 22, kestrel: 51 }, 51, 262_500),
      one('g3', 'Combat Gauntlet - Scenario #7', 'me', { me: 50, kestrel: 88 }, 88, null),
      one('g4', 'Neutralize <EM3>High Value Target</EM3> [BP]*', 'gunner', { gunner: null, kestrel: null }, null, null),
      one('g5', 'Combat Gauntlet - Scenario #6', 'me', { me: null }, null, null),
      one('g6', 'Patrol the Aaron Halo', 'gunner', { gunner: 60 }, null, null),
    ]),
  }));
  dispatchEvent(new StorageEvent('storage', { key: 'gilly' })); // lib/gilly.svelte.js has read it by now
}

if (new URLSearchParams(location.search).has('timers')) {
  localStorage.setItem('hangarMark', JSON.stringify({ opened: Date.now() - 100 * 60_000 }));
  localStorage.setItem('timers', JSON.stringify([{ id: 'r', name: 'Refinery: Quantanium', ends: Date.now() + 5_000_000 }, { id: 'c', name: 'Gladius claim', ends: Date.now() - 100_000 }]));
}

// `?fly`: you and Kestrel out over Hurston, some way from Lorville.
const flying = new URLSearchParams(location.search).has('fly');
const fly = (north, east, more) => (flying ? { fix: { place: 'Stanton1_Lorville', north, east, flown: Math.hypot(north, east) }, ...more } : {});

export function mock() {
  const member = (memberId, displayName, hud, place, extra = {}) => ({
    memberId,
    displayName,
    wingId: 'w1',
    connected: Boolean(hud),
    hud,
    presence: hud ? presence(place) : null,
    missions: hud ? missions : [],
    ...extra,
  });
  const view = {
    server: 'https://starwing.dev',
    origin: 'https://starwing.dev/',
    busy: false,
    restoring: new URLSearchParams(location.search).has('restoring'),
    pairing: null,
    message: null,
    session: {
      name: 'Vesper',
      organizations: [{ orgId: 'o1', memberId: 'me', name: 'Legio Aquila', role: 'admin', wingId: 'w1', wingName: 'Lancers' }],
    },
    activeOrg: { orgId: 'o1', memberId: 'me', name: 'Legio Aquila', role: 'admin', wingId: 'w1', wingName: 'Lancers' },
    ownId: 'me',
    org: {
      you: { discordId: 'd-me', role: 'admin', wingId: 'w1' },
      wings: [
        // `?painter` or `?painter=me`: who calls the wing's targets.
        { id: 'w1', name: 'Lancers', color: '#B45CFF', painter: new URLSearchParams(location.search).has('painter') ? new URLSearchParams(location.search).get('painter') || 'kestrel' : null },
        { id: 'w2', name: 'Night Owls', color: null },
      ],
      members: [
        { memberId: 'me', discordId: 'd-me', displayName: 'Vesper', wingId: 'w1', role: 'admin' },
        { memberId: 'kestrel', discordId: 'd-kestrel', displayName: 'Kestrel', wingId: 'w1', role: 'ops' },
        { memberId: 'gunner', discordId: 'd-gunner', displayName: 'Lynx', wingId: 'w1', role: 'member' },
        { memberId: 'walker', discordId: 'd-walker', displayName: 'Halcyon', wingId: 'w2', role: 'commander' },
        { memberId: 'idle', discordId: 'd-idle', displayName: 'Corvus', wingId: null, role: 'member' },
      ],
    },
    orgLoading: false,
    wing: {
      connection: 'connected',
      orgView: true,
      members: [
        member('me', 'Vesper', ship({ crewHealth: 100 }), 'Crusader', { presence: presence('Crusader', { qt: 'Mission beacon' }) }),
        member('kestrel', 'Kestrel', ship({ model: 'Drake Corsair', hull: 18, shieldFaces: [60, 15], shields: 38, ...fly(65_000, 55_000, { heading: 215 }), ...(new URLSearchParams(location.search).has('jump') && { jump: { to: new URLSearchParams(location.search).get('jump') === 'beacon' ? null : 'Stanton1_Lorville', eta: 102, left: 1.1e10 } }), ...(new URLSearchParams(location.search).has('headed') && { goal: { id: 'stanton4_newbabbage', name: 'New Babbage' } }), annunciators: [['PWR', 1], ['THR', 5], ['COOL', 4]], powerOff: [], mode: 'NAV', speed: 1203, gear: null }), 'Orison', { presence: presence('Orison', { crew: 'corsair', placeCode: flying ? 'Stanton1_Lorville' : 'Orison_LOC', shard: flying || new URLSearchParams(location.search).has('crew') ? 'pub_use1b_13165946_110' : 'pub_euw1b_13165946_052', armistice: true, ping: 38, shardSince: new Date(Date.now() - 47 * 60_000).toISOString() }), missions: hauling('h1', 'Junior | <EM3>DIRECT</EM3> Small Haul | Port Tressler > Everus Harbor <EM4>[BP]*', 'Deliver 2/8 SCU of Waste to Everus Harbor'), stale: new URLSearchParams(location.search).has('stale') }),
        member('gunner', 'Lynx', new URLSearchParams(location.search).has('crew') ? ship({ model: 'Drake Corsair', role: 'Gunner' }) : new URLSearchParams(location.search).has('miner') ? ship({ model: 'MISC Prospector', shieldFaces: [72], shields: 72 }) : actor({ activity: 'On foot', health: 64 }), 'Crusader', { presence: presence('Crusader', { placeCode: 'Stanton1_Lorville', crew: 'corsair' }) }), // `?crew`: Kestrel's gunner
        member('walker', 'Halcyon', actor({ activity: 'EVA' }), 'Port Olisar', { wingId: 'w2', missions: hauling('h2', 'Member | Medium Haul | Seraphim Station > Everus Harbor [200 Rep]', null), presence: presence('Port Olisar', { placeCode: 'Stanton1_Lorville', ping: 245 }) }),
        member('idle', 'Corvus', null, null, { wingId: null }),
      ],
      feed: [
        event('qt_arrived', 'Arrived at Crusader', 14),
        event('ship_kill', 'Destroyed Cutlass Black', 9),
        event('ship_lost', 'Drake Corsair destroyed by Raider', 4, 'Raider'),
        event('down', 'Incapacitated', 1),
      ].map((event, index) => ({ memberId: ['me', 'kestrel', 'kestrel', 'walker'][index], also: index ? [] : ['gunner', 'walker'], event })),
      comms: true,
      clockOffset: 0,
      chronos: {
        org: { mode: 'countdown', running: false, anchor: 0, base: 0, target: 600_000, by: 'me' },
        w1: { mode: 'countdown', running: true, anchor: Date.now(), base: 0, target: 95_000, by: 'kestrel' },
        w2: { mode: 'stopwatch', running: true, anchor: Date.now() - 754_000, base: 0, target: null, by: 'walker' },
      },
      chat: [
        { channel: 'wing', memberId: 'kestrel', name: 'Kestrel', wingId: 'w1', text: 'Corsair is toast, need a pickup at Orison', at: Date.now() - 4000 },
        { channel: 'org', memberId: 'walker', name: 'Halcyon', wingId: 'w2', text: '@Vesper Night Owls holding at Port Olisar, @Kestrel too', at: Date.now() - 2000 },
        { channel: 'wing', memberId: 'me', name: 'Vesper', wingId: 'w1', text: 'on my way in the [Aegis Gladius], bring a [P4-AR Rifle]', at: Date.now() - 500 },
        ...(new URLSearchParams(location.search).has('target') ? [{ channel: 'wing', memberId: 'kestrel', name: 'Kestrel', wingId: 'w1', text: `Target: ${new URLSearchParams(location.search).get('target') || 'DM-3348-UD'}`, at: Date.now() }] : []),
      ],
      ready: {
        w1: { id: 'r1', by: 'me', deadline: Date.now() + 25_000, answers: { me: true, kestrel: false } },
      },
    },
    local: {
      // `?foot` on foot, `?nogame` without the game.
      hud: new URLSearchParams(location.search).has('nogame') ? null : new URLSearchParams(location.search).has('foot') ? actor({ activity: 'On foot', health: 64 }) : ship({ crewHealth: 100, ...fly(12_000, 30_000, { altitude: 2400 }), ...(new URLSearchParams(location.search).get('jump') === 'own' && { jump: { to: 'Stanton1_Lorville', eta: 64, left: 2e10 } }) }),
      // `?setup=0` to `2`: that many steps of the checklist done.
      gameSeen: { running: new URLSearchParams(location.search).get('setup') > 0, telemetry: new URLSearchParams(location.search).get('setup') > 1 },
      receiving: !['elsewhere', 'setup'].some((key) => new URLSearchParams(location.search).has(key)),
      elsewhere: new URLSearchParams(location.search).has('elsewhere'), // `?elsewhere`: playing on another device
      // `?at=Stanton1_Lorville&qt=GrimHEX_OC` place you on the map.
      presence: presence('Crusader', {
        qt: 'Mission beacon',
        placeCode: new URLSearchParams(location.search).get('at') ?? 'Crusader',
        qtCode: new URLSearchParams(location.search).get('qt'),
        jurisdiction: 'Crusader Industries',
      }),
      missions,
      spotSaid: new URLSearchParams(location.search).has('spot') ? { at: Date.now(), text: '/showlocation copied: paste it in chat, press Enter' } : null, // `#overlay` with `?spot`
      logSource: 'D:\\StarCitizen\\LIVE\\Game.log',
      tally: {
        started: new Date(Date.now() - 95 * 60_000).toISOString(), ended: null, accepted: 5, completed: ['Criminal Clear Out', 'Remove Hostile Forces', 'Remove Hostile Forces'],
        failed: 1, kills: ['Anvil Arrow', 'Anvil Arrow', 'Aegis Gladius', 'RSI Constellation Andromeda'], losses: ['Anvil F7C Hornet Mk II'], downs: 1, jumps: 4, spent: 46_950, sold: 211_300, shards: 1, blueprints: ['10-Series Greatsword Cannon'],
      },
    },
    settings: {
      server: 'https://starwing.dev',
      overlayMonitor: null,
      overlayWidgets: {
        compass: { on: true, x: 0.5, y: 0.15, scale: 1 },
        wing: { on: true, x: 0.02, y: 0.04, scale: 1 },
        feed: { on: true, x: 0.02, y: 0.6, scale: 1 },
        hostiles: { on: true, x: 0.98, y: 0.04, scale: 1 },
        chrono: { on: true, x: 0.5, y: 0.02, scale: 1 },
        chat: { on: true, x: 0.02, y: 0.98, scale: 1 },
        ready: { on: true, x: 0.5, y: 0.3, scale: 1 },
        target: { on: true, x: 0.5, y: 0.2, scale: 1 }, // `#overlay` with `?target` or `?target=<name>`
        alerts: { on: true, x: 0.5, y: 0.72, scale: 1 },
        materials: { on: new URLSearchParams(location.search).has('materials'), x: 0.98, y: 0.5, scale: 1 },
        gilly: { on: new URLSearchParams(location.search).has('gilly'), x: 0.98, y: 0.4, scale: 1 },
        notes: { on: new URLSearchParams(location.search).has('notes'), x: 0.98, y: 0.25, scale: 1 },
        radio: { on: true, x: 0.98, y: 0.75, scale: 1 },
        timers: { on: new URLSearchParams(location.search).has('timers'), x: 0.98, y: 0.98, scale: 1 },
      },
      hotkeys: { interact: 'Ctrl+Shift+Space', chat: 'Ctrl+Shift+Enter', chronoToggle: 'Ctrl+Shift+T', readyYes: 'Ctrl+Shift+Y', readyNo: 'Ctrl+Shift+N', locate: 'F3', callout: 'Ctrl+Shift+X', radio: 'CapsLock', radioKeys: {} },
      hudBackgroundTransparency: Number(new URLSearchParams(location.search).get('clear') ?? 0.2),
      passphrase: new URLSearchParams(location.search).has('setup') ? '' : 'preview',
      visorCurve: Number(new URLSearchParams(location.search).get('curve') ?? 0.12),
      overlayDetailed: new URLSearchParams(location.search).has('detailed'),
      overlayHideOthers: new URLSearchParams(location.search).has('hide'),
      exactSpot: false,
      autoTarget: new URLSearchParams(location.search).has('autotarget'),
      gameLog: '',
      uiZoom: 1,
      intelOpen: true,
      intelBottom: new URLSearchParams(location.search).has('intelBottom'),
      showOverlay: true,
      closeToTray: true,
      fleet: new URLSearchParams(location.search).has('fleet') // `?fleet`: a hangar with something in it
        ? { 'aegs-gladius': 'pledge', 'aegs-gladius--2': 'auec', 'drak-cutlass-black': 'pledge', 'misc-prospector': 'pledge', 'anvl-carrack': 'pledge', 'argo-mole': 'auec', 'rsi-polaris': 'pledge', 'matrix-genesis': 'pledge' }
        : {},
      wishlist: new URLSearchParams(location.search).has('fleet') ? ['aegs-idris-m', 'drak-cutter', 'anvl-asgard'] : [],
      blueprints: {},
      flaggedServers: [],
      speakers: '',
      remote: new URLSearchParams(location.search).has('remote'),
      alerts: new URLSearchParams(location.search).has('alerts') ? { quantum: 95, hydrogen: 95, hull: 95 } : {}, // `#overlay` with `?alerts`
    },
    // `#overlay?mode=layout` previews the overlay's other modes.
    overlayMode: new URLSearchParams(location.search).get('mode') ?? 'passive',
    chatFocus: 0,
    radio: { out: null, refused: false, channels: [
      { id: 'w', name: 'Lancer 1', on: true, state: 'on', people: [{ name: 'Kestrel', talking: true, muted: false }, { name: 'Lynx', talking: false, muted: false }, { name: 'Vex', talking: false, muted: true }] },
      { id: 'f', name: 'Hauling', on: true, state: 'on', people: [] },
    ] },
    telemetrySetup: new URLSearchParams(location.search).has('setup'),
    sharing: !new URLSearchParams(location.search).has('setup'),
    wayland: false,
    linux: false,
    dataBuild: 'sc-alpha-4.10.0.13220821',
    dataVersion: 1,
    dataSyncing: false,
    // `?update` (downloading) or `?update=ready`: the title bar's UPDATE pill.
    remote: { port: 2950, addresses: ['http://192.168.1.20:2950'], code: '042517', error: null },
    update: new URLSearchParams(location.search).has('update')
      ? { version: '9.9.9', ...(new URLSearchParams(location.search).get('update') === 'ready' ? { progress: 1, ready: true } : { progress: 0.6, ready: false }) }
      : null,
    strings: {
      build: 'SC LIVE Build (release-2026-11-12-2c6c06f)',
      pending: new URLSearchParams(location.search).has('stringsPending') ? 'SC LIVE Build (release-2026-11-28-0a1b2c3)' : null,
    },
  };
  // `?crowd` (or `?crowd=250`): a big org, most of it flying.
  if (new URLSearchParams(location.search).has('crowd')) {
    const names = ['Vanguard', 'Night Owls', 'Reapers', 'Logistics', 'Medical', 'Prospectors', 'Boarding', 'Recon'];
    view.org.wings = names.map((name, i) => ({ id: `w${i + 1}`, name, color: ['#B45CFF', null, '#FF3030', '#FFC400', '#00E6FF', null, '#2878FF', null][i] }));
    const models = ['Anvil F7C Hornet Mk II', 'Drake Cutlass Black', 'Aegis Gladius', 'RSI Constellation Andromeda', 'MISC Prospector'];
    const places = ['Crusader', 'Everus Harbor', 'Lorville', 'Port Tressler', 'Orison'];
    for (let i = 0; i < (Number(new URLSearchParams(location.search).get('crowd')) || 100); i++) {
      const wingId = i % 11 === 10 ? null : `w${1 + (Math.floor(i * 5.3) % 8)}`;
      const online = i % 4 !== 3;
      const hud = !online ? null : i % 3 ? ship({ model: models[i % 5], hull: i % 17 === 4 ? 12 : 60 + (i % 41), shields: (i * 37) % 101, crewHealth: 100 - (i % 23), annunciators: [['PWR', 1], ['THR', i % 29 === 7 ? 6 : 1]] }) : actor({ health: 40 + (i % 61), life: i % 31 === 9 ? 'Incapacitated' : null });
      const id = `c${i}`;
      const name = `${['Falcon', 'Mako', 'Juno', 'Bishop', 'Sable', 'Orbit', 'Tango'][i % 7]}_${i}`;
      view.org.members.push({ memberId: id, discordId: `d-${id}`, displayName: name, wingId, role: i % 12 === 1 && wingId ? 'commander' : 'member' });
      view.wing.members.push(member(id, name, hud, places[i % 5], { wingId, connected: online || i % 8 === 7, missions: i % 9 ? [] : missions, ...(hud && i % 13 === 5 && { presence: presence(places[i % 5], { shard: 'pub_euw1b_13165946_052' }) }) }));
    }
  }
  if (new URLSearchParams(location.search).has('signedout')) Object.assign(view, { session: null, activeOrg: null, org: null, wing: null });
  // `?member`: a plain member still waiting for a wing, linked for the org's chat only.
  if (new URLSearchParams(location.search).has('member')) {
    const waiting = { ...view.activeOrg, role: 'member', wingId: null, wingName: null };
    Object.assign(view, { activeOrg: waiting, org: null, wing: { ...view.wing, orgView: false, members: [], feed: [], chat: view.wing.chat.filter((line) => line.channel === 'org') } });
    view.session.organizations = [waiting];
  } else if (view.wing) {
    view.wing.wings = view.org.wings;
    for (const one of view.wing.members) one.role = view.org.members.find((row) => row.memberId === one.memberId)?.role ?? 'member';
  }
  return view;
}

// DISPLAYS: a Gladius under way, whose switches follow the buttons.
const on = (active) => ({ enabled: true, active });
const fake = {
  settings: { coupled: on(true), esp: on(true), g_safe: on(true), cruise: on(false), speed_limiter: on(false), proximity_assist: on(true), proximity_assist_landing: on(true), stability: on(true), core: on(true), gravity_compensation: on(true), wind_compensation: { enabled: false, active: false }, command_behaviour: on(true) },
  state: { gear: 1, vtol: null, transformation: null, landed: false },
  power: { powerplants: true, engines: true, weapons: true, coolers: true, life_support: true, gravity_generators: false, sensors: true, shield_generators: true, shield_emitters: true },
  guns: { gimbals_locked: false, staggered: true, precision_lines: true, lag_pips: false, single_pip: false, fading_pips: true, magnified: false, fallback_convergence: false },
  mode: 2, lights: true, doors: { open: 2, lock: 2 },
};
/** `?drive=idle`, `align` (then a jump), `beacon` (to a point without a name), else a jump; `&share=0.5` stands still there. */
function fakeDrive() {
  const params = new URLSearchParams(location.search);
  const kind = params.get('drive');
  const destination = kind === 'beacon' ? null : { id: 'Stanton1_Lorville', display_name: 'Lorville' };
  const [LINING, LASTS, WAY] = [kind === 'align' ? 5 : 0, 40, 3.17e10];
  const spent = ((Date.now() - performance.timeOrigin) / 1000) % (LINING + LASTS);
  if (kind === 'idle') return { state: 2, spool: 0, calibration: 0, destination: null };
  if (spent < LINING) return { state: 3, spool: Math.min(1, spent / 3), calibration: spent / LINING, destination };
  const share = params.has('share') ? +params.get('share') : (spent - LINING) / LASTS;
  return { state: 4, spool: 1, calibration: 1, destination, eta_seconds: (1 - share) * LASTS, remaining_distance_m: (1 - share) * WAY };
}
export function fakeFrame() {
  if (new URLSearchParams(location.search).has('nogame')) return null;
  const wave = (slow, from, to) => from + ((Math.sin(Date.now() / slow) + 1) / 2) * (to - from);
  const gauge = (current) => ({ current, max: 100 });
  return {
    vehicle: { state: {
      name: 'RSI Constellation Centaurus', manufacturer: 'Aegis Dynamics', type: 1, lights: fake.lights, doors: fake.doors, health: 0.87, power: fake.power, shields: { level: 0.55, faces: [0.9, 0.18] }, master_mode: { mode: fake.mode, spooled: true },
      annunciators: { pwr: 1, wpn: 1, thr: 4, shld: 2, cool: 1, qdrv: 1, radr: 1, prox: 1, hit: 6, misl: 1 }, quantum: fakeDrive(),
      flight: { state: fake.state, settings: fake.settings, instruments: { speed: wave(3000, 180, 420), hydrogen_fuel: 0.71, quantum_fuel: 0.44, altitude: wave(5000, 2300, 2500), radar_altitude: 412, vertical_speed: wave(2000, -8, 12), atmospheric_density: 1.12, heading: wave(9000, 10, 80), g_meter: { current: wave(1500, 0.8, 7), max: 8.2 }, boost: { engaged: false, output: 0, reserves: wave(4000, 0.3, 1), critical: false } } },
    } },
    weapons: { preset_name: 'All Weapons', settings: fake.guns, weapons: [{ ready: true }, { ready: true }, { ready: false }], countermeasures: [{ kind: 1, amount: 42 }, { kind: 2, amount: 3 }] },
    actor: { vitals: { health: gauge(82), oxygen: gauge(98), hunger: gauge(44), thirst: gauge(18), body_temperature: { current: 36.7, max: 42 }, heart_rate: wave(1200, 88, 96), gravity: 1, pressure: 0.98, intoxication: 0 }, state: { locomotion: 3, crew_role: 1, seat_name: 'Pilot Seat', operator_mode: 2, uec_balance: 4_218_500, crime_stat: 0, player_name: 'Vesper', location: { hierarchy: [{ display_name: 'Stanton' }, { display_name: 'Hurston' }, { display_name: 'Lorville' }], jurisdiction: { display_name: 'Hurston Dynamics' }, armistice: false } }, environment: { temperature: 31, radiation: 0, breathable: true } },
    turret: null,
    game: { state: 3, debug: { fps: 84, frame_time_ms: 11.9, main_thread_ms: 9.4, render_thread_ms: 7.7, gpu_ms: 11.2, vram: { used_mb: 9100, budget_mb: 11300 }, network: { ping_ms: 47, packet_loss_percent: 0 }, server: { fps: 27 }, shard_name: 'PUB US-EAST 110' } },
  };
}
const listed = (category, names, holdable = false) => names.map((name) => ({ name, category, holdable }));
export const fakeActions = [
  ...listed('player_emotes', ['emote_greet', 'emote_wave', 'emote_salute', 'emote_bow', 'emote_attention', 'emote_atease', 'emote_agree', 'emote_disagree', 'emote_dance', 'emote_cheer', 'emote_clap', 'emote_laugh', 'emote_flex', 'emote_gloat', 'emote_flirt', 'emote_whistle', 'emote_angry', 'emote_rude', 'emote_taunt', 'emote_threaten', 'emote_chicken', 'emote_blah', 'emote_burp', 'emote_smell', 'emote_cry', 'emote_gasp', 'emote_failure', 'emote_bored', 'emote_sleep', 'emote_sit', 'emote_wait', 'emote_launch', 'emote_cs_forward', 'emote_cs_left', 'emote_cs_right', 'emote_cs_stop', 'emote_cs_yes', 'emote_cs_no', 'emote_come', 'emote_point']),
  ...listed('player', ['toggleEquipHelmet', 'toggle_flashlight', 'visor_wipe', 'mobiglas', 'v_starmap', 'pc_pit_inventory', 'select_primary_pit', 'select_secondary_pit', 'select_sidearm_pit', 'select_meleeweapon_pit', 'select_gadget_pit', 'selectUnarmedCombat', 'reload', 'ammoRepool', 'weapon_change_firemode', 'holster', 'inspect', 'pc_personal_thought', 'crouch', 'prone', 'thirdperson', 'toggle_contact', 'notification_accept', 'notification_decline']),
  ...listed('spaceship_mining', ['v_decrease_mining_throttle', 'v_increase_mining_throttle', 'v_jettison_volatile_cargo', 'v_mining_use_consumable1', 'v_mining_use_consumable2', 'v_mining_use_consumable3', 'v_toggle_mining_laser_fire', 'v_toggle_mining_laser_type', 'v_toggle_mining_mode']),
  ...listed('spaceship_salvage', ['v_salvage_cycle_modifiers_focused', 'v_salvage_decrease_beam_spacing', 'v_salvage_focus_all_heads', 'v_salvage_focus_left', 'v_salvage_focus_right', 'v_salvage_increase_beam_spacing', 'v_salvage_toggle_beam_spacing_axis', 'v_salvage_toggle_fire_disintegrate', 'v_salvage_toggle_fire_focused', 'v_salvage_toggle_fire_fracture', 'v_salvage_toggle_fire_left', 'v_salvage_toggle_fire_right', 'v_salvage_toggle_gimbal_mode', 'v_toggle_salvage_mode']),
  ...listed('spaceship_engineering', ['v_cooler_throttle_down', 'v_cooler_throttle_up', 'v_engineering_assignment_engine_decrease', 'v_engineering_assignment_engine_increase', 'v_engineering_assignment_reset', 'v_engineering_assignment_shields_decrease', 'v_engineering_assignment_shields_increase', 'v_engineering_assignment_weapons_decrease', 'v_engineering_assignment_weapons_increase']),
  ...listed('spaceship_other', ['v_atc_loading_area_request', 'v_shield_raise_level_back', 'v_shield_raise_level_forward', 'v_shield_reset_level', 'v_target_cycle_all_fwd', 'v_target_cycle_friendly_fwd', 'v_target_cycle_subitem_fwd', 'v_target_hail', 'v_target_pin_selected', 'v_target_remove_all_pins', 'v_target_toggle_lock_index_1', 'v_target_toggle_lock_index_2', 'v_target_toggle_lock_index_3', 'v_target_under_reticle', 'v_target_unlock', 'v_toggle_missile_mode', 'v_toggle_scan_mode', 'v_weapon_decrease_max_missiles', 'v_weapon_increase_max_missiles']),
  ...listed('spaceship_movement', ['v_toggle_landing_system', 'v_vtol_toggle', 'v_ifcs_vector_decoupling_toggle', 'v_ifcs_toggle_esp', 'v_ifcs_toggle_gforce_safety', 'v_ifcs_throttle_swap_mode', 'v_ifcs_speed_limiter_toggle', 'v_ifcs_proximity_assist_toggle', 'v_ifcs_stability_toggle', 'v_ifcs_wind_compensation_toggle', 'v_master_mode_set_scm', 'v_master_mode_set_nav', 'v_master_mode_set_stealth', 'v_autoland', 'v_atc_request']),
  ...listed('spaceship_power', ['v_power_toggle', 'v_power_toggle_thrusters', 'v_power_toggle_weapons', 'v_power_toggle_shields']),
  ...listed('spaceship_weapons', ['v_weapon_gimbals_state_toggle', 'v_weapon_staggered_fire_toggle', 'v_weapon_countermeasure_decoy_launch', 'v_weapon_countermeasure_noise_launch', 'v_weapon_cycle_missile_fwd']),
  ...listed('spaceship_targeting', ['v_target_cycle_hostile_fwd', 'v_target_cycle_attacker_fwd', 'v_target_lock_selected']),
  ...listed('spaceship_radar', ['v_invoke_ping'], true),
  ...listed('seat_general', ['v_eject', 'v_emergency_exit', 'v_self_destruct', 'v_toggle_all_doors', 'v_toggle_all_doorlocks', 'v_lights', 'v_light_amplification_toggle', 'v_toggle_quantum_mode'], true),
];
export function fakePress(name) {
  const flip = (part, key) => (part[key] = !part[key]);
  const setting = { v_ifcs_vector_decoupling_toggle: 'coupled', v_ifcs_toggle_esp: 'esp', v_ifcs_toggle_gforce_safety: 'g_safe', v_ifcs_throttle_swap_mode: 'cruise', v_ifcs_speed_limiter_toggle: 'speed_limiter', v_ifcs_proximity_assist_toggle: 'proximity_assist', v_ifcs_stability_toggle: 'stability' }[name];
  const power = { v_power_toggle_thrusters: 'engines', v_power_toggle_weapons: 'weapons', v_power_toggle_shields: 'shield_generators' }[name];
  if (setting) flip(fake.settings[setting], 'active');
  else if (power) flip(fake.power, power);
  else if (name === 'v_lights') flip(fake, 'lights');
  else if (name === 'v_toggle_all_doors') fake.doors = { ...fake.doors, open: 3 - fake.doors.open };
  else if (name.startsWith('v_master_mode_set_')) fake.mode = { nav: 1, scm: 2, stealth: 3 }[name.slice(18)];
  else if (name === 'v_weapon_gimbals_state_toggle') flip(fake.guns, 'gimbals_locked');
  else if (name === 'v_toggle_landing_system') {
    const to = fake.state.gear === 3 ? 1 : 3;
    fake.state.gear = to === 3 ? 2 : 4;
    setTimeout(() => (fake.state.gear = to), 2000);
  } else if (name === 'v_autoland') return 'inactive';
  return 'ok';
}
