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

if (new URLSearchParams(location.search).has('timers')) {
  localStorage.setItem('hangarMark', JSON.stringify({ opened: Date.now() - 100 * 60_000 }));
  localStorage.setItem('timers', JSON.stringify([{ id: 'r', name: 'Refinery: Quantanium', ends: Date.now() + 5_000_000 }, { id: 'c', name: 'Gladius claim', ends: Date.now() - 100_000 }]));
}

// `?fly`: you and Kilo out over Hurston, some way from Lorville.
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
      name: 'zeOreo',
      organizations: [{ orgId: 'o1', memberId: 'me', name: 'Raven Corp.', role: 'admin', wingId: 'w1', wingName: 'Helldivers' }],
    },
    activeOrg: { orgId: 'o1', memberId: 'me', name: 'Raven Corp.', role: 'admin', wingId: 'w1', wingName: 'Helldivers' },
    ownId: 'me',
    org: {
      you: { discordId: 'd-me', role: 'admin', wingId: 'w1' },
      wings: [
        { id: 'w1', name: 'Helldivers', color: '#B45CFF' },
        { id: 'w2', name: 'Night Owls', color: null },
      ],
      members: [
        { memberId: 'me', discordId: 'd-me', displayName: 'zeOreo', wingId: 'w1', role: 'admin' },
        { memberId: 'kilo', discordId: 'd-kilo', displayName: 'Kilo', wingId: 'w1', role: 'ops' },
        { memberId: 'gunner', discordId: 'd-gunner', displayName: 'Remlco', wingId: 'w1', role: 'member' },
        { memberId: 'walker', discordId: 'd-walker', displayName: 'MichaelVital', wingId: 'w2', role: 'commander' },
        { memberId: 'idle', discordId: 'd-idle', displayName: 'Meistermind', wingId: null, role: 'member' },
      ],
    },
    orgLoading: false,
    wing: {
      connection: 'connected',
      orgView: true,
      members: [
        member('me', 'zeOreo', ship({ crewHealth: 100 }), 'Crusader', { presence: presence('Crusader', { qt: 'Mission beacon' }) }),
        member('kilo', 'Kilo', ship({ model: 'Drake Corsair', hull: 18, shieldFaces: [60, 15], shields: 38, ...fly(65_000, 55_000, { heading: 215 }), ...(new URLSearchParams(location.search).has('jump') && { jump: { to: 'Stanton1_Lorville', eta: 102, left: 1.1e10 } }), annunciators: [['PWR', 1], ['THR', 5], ['COOL', 4]], powerOff: [], mode: 'NAV', speed: 1203, gear: null }), 'Orison', { presence: presence('Orison', { placeCode: flying ? 'Stanton1_Lorville' : 'Orison_LOC', shard: flying ? 'pub_use1b_13165946_110' : 'pub_euw1b_13165946_052', armistice: true, ping: 38, shardSince: new Date(Date.now() - 47 * 60_000).toISOString() }), missions: hauling('h1', 'Junior | <EM3>DIRECT</EM3> Small Haul | Port Tressler > Everus Harbor <EM4>[BP]*', 'Deliver 2/8 SCU of Waste to Everus Harbor'), stale: new URLSearchParams(location.search).has('stale') }),
        member('gunner', 'Remlco', new URLSearchParams(location.search).has('miner') ? ship({ model: 'MISC Prospector', shieldFaces: [72], shields: 72 }) : actor({ activity: 'On foot', health: 64 }), 'Crusader', { presence: presence('Crusader', { placeCode: 'Stanton1_Lorville' }) }),
        member('walker', 'MichaelVital', actor({ activity: 'EVA' }), 'Port Olisar', { wingId: 'w2', missions: hauling('h2', 'Member | Medium Haul | Seraphim Station > Everus Harbor [200 Rep]', null), presence: presence('Port Olisar', { placeCode: 'Stanton1_Lorville', ping: 245 }) }),
        member('idle', 'Meistermind', null, null, { wingId: null }),
      ],
      feed: [
        event('qt_arrived', 'Arrived at Crusader', 14),
        event('ship_kill', 'Destroyed Cutlass Black', 9),
        event('ship_lost', 'Drake Corsair destroyed by Raider', 4, 'Raider'),
        event('down', 'Incapacitated', 1),
      ].map((event, index) => ({ memberId: ['me', 'kilo', 'kilo', 'walker'][index], also: index ? [] : ['gunner', 'walker'], event })),
      comms: true,
      clockOffset: 0,
      chronos: {
        org: { mode: 'countdown', running: false, anchor: 0, base: 0, target: 600_000, by: 'me' },
        w1: { mode: 'countdown', running: true, anchor: Date.now(), base: 0, target: 95_000, by: 'kilo' },
        w2: { mode: 'stopwatch', running: true, anchor: Date.now() - 754_000, base: 0, target: null, by: 'walker' },
      },
      chat: [
        { channel: 'wing', memberId: 'kilo', name: 'Kilo', wingId: 'w1', text: 'Corsair is toast, need a pickup at Orison', at: Date.now() - 4000 },
        { channel: 'org', memberId: 'walker', name: 'MichaelVital', wingId: 'w2', text: '@zeOreo Night Owls holding at Port Olisar, @Kilo too', at: Date.now() - 2000 },
        { channel: 'wing', memberId: 'me', name: 'zeOreo', wingId: 'w1', text: 'on my way in the [Aegis Gladius], bring a [P4-AR Rifle]', at: Date.now() - 500 },
      ],
      ready: {
        w1: { id: 'r1', by: 'me', deadline: Date.now() + 25_000, answers: { me: true, kilo: false } },
      },
    },
    local: {
      // `?foot` on foot, `?nogame` without the game.
      hud: new URLSearchParams(location.search).has('nogame') ? null : new URLSearchParams(location.search).has('foot') ? actor({ activity: 'On foot', health: 64 }) : ship({ crewHealth: 100, ...fly(12_000, 30_000, { altitude: 2400 }), ...(new URLSearchParams(location.search).get('jump') === 'own' && { jump: { to: 'Stanton1_Lorville', eta: 64, left: 2e10 } }) }),
      receiving: true,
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
        alerts: { on: true, x: 0.5, y: 0.72, scale: 1 },
        materials: { on: new URLSearchParams(location.search).has('materials'), x: 0.98, y: 0.5, scale: 1 },
        notes: { on: new URLSearchParams(location.search).has('notes'), x: 0.98, y: 0.25, scale: 1 },
        radio: { on: true, x: 0.98, y: 0.75, scale: 1 },
        timers: { on: new URLSearchParams(location.search).has('timers'), x: 0.98, y: 0.98, scale: 1 },
      },
      hotkeys: { interact: 'Ctrl+Shift+Space', chat: 'Ctrl+Shift+Enter', chronoToggle: 'Ctrl+Shift+T', readyYes: 'Ctrl+Shift+Y', readyNo: 'Ctrl+Shift+N', locate: 'F3', radio: 'CapsLock', radioKeys: {} },
      hudBackgroundTransparency: Number(new URLSearchParams(location.search).get('clear') ?? 0.2),
      passphrase: new URLSearchParams(location.search).has('setup') ? '' : 'preview',
      visorCurve: Number(new URLSearchParams(location.search).get('curve') ?? 0.12),
      overlayDetailed: new URLSearchParams(location.search).has('detailed'),
      overlayHideOthers: new URLSearchParams(location.search).has('hide'),
      exactSpot: false,
      gameLog: '',
      uiZoom: 1,
      intelOpen: true,
      intelBottom: new URLSearchParams(location.search).has('intelBottom'),
      showOverlay: true,
      closeToTray: true,
      fleet: new URLSearchParams(location.search).has('fleet') // `?fleet`: a hangar with something in it
        ? { 'aegs-gladius': 'pledge', 'aegs-gladius--2': 'auec', 'drak-cutlass-black': 'pledge', 'misc-prospector': 'pledge', 'anvl-carrack': 'pledge', 'argo-mole': 'auec', 'rsi-polaris': 'pledge', 'matrix-genesis': 'pledge' }
        : {},
      blueprints: {},
      flaggedServers: [],
      speakers: '',
      alerts: new URLSearchParams(location.search).has('alerts') ? { quantum: 95, hydrogen: 95, hull: 95 } : {}, // `#overlay` with `?alerts`
    },
    // `#overlay?mode=layout` previews the overlay's other modes.
    overlayMode: new URLSearchParams(location.search).get('mode') ?? 'passive',
    chatFocus: 0,
    telemetrySetup: new URLSearchParams(location.search).has('setup'),
    wayland: false,
    linux: false,
    dataBuild: 'sc-alpha-4.10.0.13220821',
    dataVersion: 1,
    dataSyncing: false,
    // `?update` (downloading) or `?update=ready`: the title bar's UPDATE pill.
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
  // `?member`: a plain member still waiting for a wing (no roster, no live link).
  if (new URLSearchParams(location.search).has('signedout')) Object.assign(view, { session: null, activeOrg: null, org: null, wing: null });
  if (new URLSearchParams(location.search).has('member')) {
    const waiting = { ...view.activeOrg, role: 'member', wingId: null, wingName: null };
    Object.assign(view, { activeOrg: waiting, org: null, wing: null });
    view.session.organizations = [waiting];
  }
  return view;
}
