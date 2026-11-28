// Fake snapshot for `npm run vite` in a plain browser: a signed-in admin with a wing in flight.

const ship = (extra) => ({
  type: 'Ship',
  model: 'Constellation Mk5 Centaurus',
  shipId: 'RSI_Constellation_1',
  kind: null,
  role: 'Pilot',
  seat: null,
  life: null,
  crewHealth: 100,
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

const presence = (place, extra = {}) => ({ shard: 'pub_use1b_13165946_110', armistice: false, place, qt: null, ping: 165, ...extra });
const missions = [{ id: 'm1', title: 'Orange lvl. contract: protect fuel tanks', objective: 'Rendezvous with ship' }];
const event = (kind, text, minutes, who = null) => ({
  at: new Date(Date.now() - minutes * 60_000).toISOString(),
  key: `${kind}-${minutes}`,
  kind,
  text,
  who,
});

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
      discordGuild: { name: 'Raven Corp', opsRoleId: 'r1', commanderRoleId: null },
      discordRoles: [{ id: 'r1', name: 'Officers' }, { id: 'r2', name: 'Pilots' }],
      botInstallUrl: null,
    },
    orgLoading: false,
    wing: {
      connection: 'connected',
      orgView: true,
      members: [
        member('me', 'zeOreo', ship({ crewHealth: 100 }), 'Crusader', { presence: presence('Crusader', { qt: 'Mission beacon' }) }),
        member('kilo', 'Kilo', ship({ model: 'Drake Corsair', shipId: 'Drake_Corsair_2', hull: 18, shieldFaces: [], shields: null, shieldsOff: true, annunciators: [], mode: 'NAV', speed: 1203, gear: null }), 'Orison', { presence: presence('Orison', { shard: 'pub_euw1b_13165946_052', armistice: true, ping: 38 }) }),
        member('gunner', 'Remlco', ship({ role: 'Gunner', crewHealth: 64 }), 'Crusader'),
        member('walker', 'MichaelVital', actor({ activity: 'EVA' }), 'Port Olisar', { wingId: 'w2', presence: presence('Port Olisar', { ping: 245 }) }),
        member('idle', 'Meistermind', null, null, { wingId: null }),
      ],
      feed: [
        event('qt_arrived', 'Arrived at Crusader', 14),
        event('ship_kill', 'Destroyed Cutlass Black', 9),
        event('ship_lost', 'Drake Corsair destroyed by Raider', 4, 'Raider'),
        event('down', 'Incapacitated', 1),
      ].map((event, index) => ({ memberId: ['me', 'kilo', 'kilo', 'walker'][index], event })),
    },
    local: {
      hud: ship({ crewHealth: 100 }),
      receiving: true,
      presence: presence('Crusader', { qt: 'Mission beacon' }),
      missions,
      logSource: 'D:\\StarCitizen\\LIVE\\Game.log',
    },
    settings: {
      server: 'https://starwing.dev',
      overlayPosition: null,
      hudBackgroundTransparency: 0.2,
      telemetrySetupSeen: true,
      visorCurve: 0.12,
      overlayScale: 1,
      overlayDetailed: false,
      gameLog: '',
      uiZoom: 1,
      intelOpen: true,
      showOverlay: true,
      closeToTray: true,
    },
    adjustOverlay: false,
    telemetrySetup: false,
    telemetrySupported: true,
    wayland: false,
    linux: false,
  };
  // `?member`: a plain member still waiting for a wing (no roster, no live link).
  if (new URLSearchParams(location.search).has('member')) {
    const waiting = { ...view.activeOrg, role: 'member', wingId: null, wingName: null };
    Object.assign(view, { activeOrg: waiting, org: null, wing: null });
    view.session.organizations = [waiting];
  }
  return view;
}
