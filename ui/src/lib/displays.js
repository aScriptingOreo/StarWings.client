// DISPLAYS: the player's own pages of buttons, readouts and widgets. What the game says (`readout`), which of its actions
// has a lamp (`lamp`), and where tiles go. Checked by `node ui/src/lib/displays.check.js`.

import { JOBS, jobsOf } from './garage.js';

/*
 * Readouts by group: id -> [label, path in the frame (core/proto/panel.proto) or a function of it, kind, options].
 * Kinds: `share` (0-1, shown in %), `gauge` ({ current, max }), `number`, `flag` (true or false), `setting`
 * ({ enabled: there is one, active }), `word` (a number with a name), `lamp` (the ship's own warning lights), `text`.
 * Options: `unit`, `digits`, `max` (a full bar), `low` / `high` ([amber, red] at or past it), `words`.
 */
const FLIGHT = 'vehicle.state.flight.instruments.';
const STATE = 'vehicle.state.flight.state.';
const SET = 'vehicle.state.flight.settings.';
const POWER = 'vehicle.state.power.';
const GUNS = 'weapons.settings.';
const VITALS = 'actor.vitals.';
const QUANTUM = 'vehicle.state.quantum.';
const DEBUG = 'game.debug.';
const MOVING = ['', 'RETRACTED', 'DEPLOYING', 'DEPLOYED', 'RETRACTING'];
const FUEL = { low: [50, 20] };
const BODY = { low: [50, 25] };
const face = (index) => ({ vehicle }) => {
  const faces = vehicle?.state?.shields?.faces ?? [];
  // One face covers all sides; two are front and back.
  return faces.length === 1 ? faces[0] : faces.length === 2 && index > 1 ? null : faces[index];
};
const charges = (kind) => ({ weapons }) => {
  const pods = weapons?.countermeasures.filter((pod) => pod.kind === kind) ?? [];
  return pods.length ? pods.reduce((sum, { amount }) => sum + amount, 0) : null;
};
const place = (at) => ({ actor }) => actor?.state?.location?.hierarchy.at(at)?.display_name;
const powered = ({ vehicle }) => vehicle?.state?.power && Object.values(vehicle.state.power).every(Boolean);

export const FIELDS = {
  FLIGHT: {
    speed: ['SPEED', `${FLIGHT}speed`, 'number', { unit: 'M/S', max: 1200 }],
    altitude: ['ALTITUDE', `${FLIGHT}altitude`, 'number', { unit: 'M', max: 50_000 }],
    radarAltitude: ['ABOVE GROUND', ({ vehicle }) => under(vehicle?.state?.flight?.instruments?.radar_altitude), 'number', { unit: 'M', max: 5000 }],
    climb: ['CLIMB', `${FLIGHT}vertical_speed`, 'number', { unit: 'M/S', digits: 1, max: 200 }],
    heading: ['HEADING', `${FLIGHT}heading`, 'number', { unit: '°', max: 360 }],
    g: ['G LOAD', `${FLIGHT}g_meter.current`, 'number', { unit: 'G', digits: 1, max: 12, high: [6, 9] }],
    gPeak: ['PEAK G', `${FLIGHT}g_meter.max`, 'number', { unit: 'G', digits: 1, max: 12 }],
    air: ['AIR DENSITY', `${FLIGHT}atmospheric_density`, 'number', { unit: 'KG/M³', digits: 2, max: 2 }],
    hydrogen: ['HYDROGEN', `${FLIGHT}hydrogen_fuel`, 'share', FUEL],
    boost: ['BOOST', `${FLIGHT}boost.reserves`, 'share', { low: [40, 15] }],
    boostOutput: ['BOOST OUTPUT', `${FLIGHT}boost.output`, 'share'],
    boosting: ['BOOSTING', `${FLIGHT}boost.engaged`, 'flag'],
    boostCritical: ['BOOST LOW', `${FLIGHT}boost.critical`, 'flag', { bad: true }],
    mode: ['MASTER MODE', 'vehicle.state.master_mode.mode', 'word', { words: ['', 'NAV', 'SCM', 'STEALTH'] }],
    spooled: ['MODE READY', 'vehicle.state.master_mode.spooled', 'flag', { words: ['SPOOLING', 'READY'] }],
    landed: ['LANDED', `${STATE}landed`, 'flag'],
    gear: ['LANDING GEAR', `${STATE}gear`, 'word', { words: MOVING }],
    vtol: ['VTOL', `${STATE}vtol`, 'word', { words: MOVING }],
    wings: ['CONFIGURATION', `${STATE}transformation`, 'word', { words: MOVING }],
  },
  'FLIGHT ASSISTS': {
    coupled: ['COUPLED', `${SET}coupled`, 'setting'],
    gSafe: ['G-SAFE', `${SET}g_safe`, 'setting'],
    esp: ['E.S.P.', `${SET}esp`, 'setting'],
    cruise: ['CRUISE', `${SET}cruise`, 'setting'],
    limiter: ['SPEED LIMITER', `${SET}speed_limiter`, 'setting'],
    proximity: ['PROXIMITY', `${SET}proximity_assist`, 'setting'],
    proximityLanding: ['PROXIMITY, LANDING', `${SET}proximity_assist_landing`, 'setting'],
    gravityComp: ['GRAVITY COMP', `${SET}gravity_compensation`, 'setting'],
    windComp: ['WIND COMP', `${SET}wind_compensation`, 'setting'],
    stability: ['STABILITY', `${SET}stability`, 'setting'],
    ifcs: ['IFCS CORE', `${SET}core`, 'setting'],
    surfaces: ['AERO SURFACES', `${SET}command_behaviour`, 'setting'],
    brakeBoost: ['BRAKE BOOSTS', `${SET}brake_boosts`, 'flag'],
    boostGSafe: ['BOOST DROPS G-SAFE', `${SET}boost_drops_g_safe`, 'flag'],
    hudScm: ['ADVANCED HUD, SCM', `${SET}advanced_hud_scm`, 'flag'],
    hudNav: ['ADVANCED HUD, NAV', `${SET}advanced_hud_nav`, 'flag'],
    hudLabels: ['HUD LABELS', `${SET}hud_labels`, 'flag'],
    course: ['COURSE PREDICTION', `${SET}course_prediction`, 'flag'],
  },
  SHIP: {
    ship: ['SHIP', 'vehicle.state.name', 'text'],
    maker: ['MANUFACTURER', 'vehicle.state.manufacturer', 'text'],
    hull: ['HULL', 'vehicle.state.health', 'share', { low: [60, 25] }],
    shields: ['SHIELDS', 'vehicle.state.shields.level', 'share', { low: [50, 20] }],
    shieldFront: ['SHIELD, FRONT', face(0), 'share', { low: [50, 20] }],
    shieldBack: ['SHIELD, BACK', face(1), 'share', { low: [50, 20] }],
    shieldLeft: ['SHIELD, LEFT', face(2), 'share', { low: [50, 20] }],
    shieldRight: ['SHIELD, RIGHT', face(3), 'share', { low: [50, 20] }],
    lights: ['LIGHTS', 'vehicle.state.lights', 'flag'],
    doors: ['DOORS', 'vehicle.state.doors.open', 'word', { words: ['', 'OPEN', 'CLOSED'] }],
    locks: ['DOOR LOCKS', 'vehicle.state.doors.lock', 'word', { words: ['', 'UNLOCKED', 'LOCKED'] }],
    nightVision: ['LIGHT AMPLIFIER', ({ turret, vehicle }) => turret?.light_amplification ?? vehicle?.state?.flight?.settings?.light_amplification, 'flag'],
  },
  POWER: {
    powerAll: ['ALL POWER', powered, 'flag'],
    plants: ['POWER PLANTS', `${POWER}powerplants`, 'flag'],
    engines: ['ENGINES', `${POWER}engines`, 'flag'],
    guns: ['WEAPON POWER', `${POWER}weapons`, 'flag'],
    shieldPower: ['SHIELD POWER', `${POWER}shield_generators`, 'flag'],
    emitters: ['SHIELD EMITTERS', `${POWER}shield_emitters`, 'flag'],
    coolers: ['COOLERS', `${POWER}coolers`, 'flag'],
    lifeSupport: ['LIFE SUPPORT', `${POWER}life_support`, 'flag'],
    gravityGen: ['GRAVITY GENERATOR', `${POWER}gravity_generators`, 'flag'],
    sensors: ['SENSORS', `${POWER}sensors`, 'flag'],
  },
  'WARNING LIGHTS': Object.fromEntries(
    Object.entries({ pwr: 'PWR', wpn: 'WPN', thr: 'THR', shld: 'SHLD', cool: 'COOL', qdrv: 'QDRV', radr: 'RADR', prox: 'PROX', hit: 'HIT', misl: 'MISL' }).map(([id, name]) => [
      `warn_${id}`,
      [name, `vehicle.state.annunciators.${id}`, 'lamp'],
    ]),
  ),
  WEAPONS: {
    preset: ['WEAPON GROUP', 'weapons.preset_name', 'text'],
    gunsReady: ['GUNS READY', ({ weapons }) => weapons?.weapons.length ? `${weapons.weapons.filter(({ ready }) => ready).length} / ${weapons.weapons.length}` : null, 'text'],
    decoys: ['DECOYS', charges(1), 'number', { max: 48, low: [8, 0] }],
    noise: ['NOISE', charges(2), 'number', { max: 10, low: [2, 0] }],
    gimbals: ['GIMBALS LOCKED', `${GUNS}gimbals_locked`, 'flag'],
    staggered: ['STAGGERED FIRE', `${GUNS}staggered`, 'flag'],
    precision: ['PRECISION LINES', `${GUNS}precision_lines`, 'flag'],
    singlePip: ['SINGLE PIP', `${GUNS}single_pip`, 'flag'],
    lagPip: ['LAG PIPS', `${GUNS}lag_pips`, 'flag'],
    fadingPip: ['FADING PIPS', `${GUNS}fading_pips`, 'flag'],
    magnified: ['GUNNERY ZOOM', `${GUNS}magnified`, 'flag'],
    convergence: ['FIXED CONVERGENCE', `${GUNS}fallback_convergence`, 'flag'],
  },
  QUANTUM: {
    quantumFuel: ['QUANTUM FUEL', `${FLIGHT}quantum_fuel`, 'share', FUEL],
    quantum: ['QUANTUM DRIVE', `${QUANTUM}state`, 'word', { words: ['', 'OFF', 'IDLE', 'ALIGNING', 'TRAVELING', 'COOLDOWN'] }],
    spool: ['SPOOL', `${QUANTUM}spool`, 'share'],
    calibration: ['CALIBRATION', `${QUANTUM}calibration`, 'share'],
    destination: ['DESTINATION', `${QUANTUM}destination.display_name`, 'text'],
    eta: ['ARRIVAL IN', ({ vehicle }) => clock(vehicle?.state?.quantum?.eta_seconds), 'text'],
    left: ['DISTANCE LEFT', ({ vehicle }) => far(vehicle?.state?.quantum?.remaining_distance_m), 'text'],
  },
  YOU: {
    health: ['HEALTH', `${VITALS}health`, 'gauge', BODY],
    oxygen: ['OXYGEN', `${VITALS}oxygen`, 'gauge', BODY],
    food: ['FOOD', `${VITALS}hunger`, 'gauge', BODY],
    water: ['WATER', `${VITALS}thirst`, 'gauge', BODY],
    temperature: ['BODY TEMPERATURE', `${VITALS}body_temperature.current`, 'number', { unit: '°C', digits: 1, max: 42, low: [35.5, 34], high: [38, 40] }],
    pulse: ['HEART RATE', `${VITALS}heart_rate`, 'number', { unit: 'BPM', max: 200, high: [140, 180] }],
    gravity: ['GRAVITY', `${VITALS}gravity`, 'number', { unit: 'G', digits: 2, max: 2 }],
    pressure: ['PRESSURE', `${VITALS}pressure`, 'number', { unit: 'ATM', digits: 2, max: 2 }],
    drunk: ['INTOXICATION', `${VITALS}intoxication`, 'word', { words: ['SOBER', 'MILD', 'INTOXICATED', 'OVERDOSED'] }],
    outside: ['OUTSIDE', 'actor.environment.temperature', 'number', { unit: '°C', max: 100 }],
    radiation: ['RADIATION', 'actor.environment.radiation', 'number', { digits: 2, max: 2, high: [0.3, 0.7] }],
    breathable: ['BREATHABLE AIR', 'actor.environment.breathable', 'flag'],
    moving: ['MOVING', 'actor.state.locomotion', 'word', { words: ['', 'ON FOOT', 'EVA', 'SEATED'] }],
    role: ['CREW ROLE', 'actor.state.crew_role', 'word', { words: ['', 'PILOT', 'GUNNER', 'CREW'] }],
    seat: ['SEAT', 'actor.state.seat_name', 'text'],
    operator: ['OPERATOR MODE', 'actor.state.operator_mode', 'word', { words: ['', 'INACTIVE', 'FLIGHT', 'COMBAT', 'TURRET', 'MISSILE', 'SCANNING', 'MINING', 'QUANTUM', 'REFUEL', '', 'SALVAGE'] }],
    handle: ['HANDLE', 'actor.state.player_name', 'text'],
    money: ['AUEC', 'actor.state.uec_balance', 'number', { max: 1_000_000 }],
    crime: ['CRIMESTAT', 'actor.state.crime_stat', 'number', { max: 5, high: [1, 3] }],
  },
  PLACE: {
    place: ['PLACE', place(-1), 'text'],
    system: ['SYSTEM', place(0), 'text'],
    law: ['JURISDICTION', 'actor.state.location.jurisdiction.display_name', 'text'],
    armistice: ['ARMISTICE', 'actor.state.location.armistice', 'flag'],
  },
  'GAME AND SERVER': {
    ping: ['PING', `${DEBUG}network.ping_ms`, 'number', { unit: 'MS', max: 300, high: [150, 250] }],
    serverFps: ['SERVER FPS', `${DEBUG}server.fps`, 'number', { max: 30, low: [15, 8] }],
    loss: ['PACKET LOSS', `${DEBUG}network.packet_loss_percent`, 'number', { unit: '%', digits: 1, max: 10, high: [1, 5] }],
    shard: ['SHARD', `${DEBUG}shard_name`, 'text'],
    fps: ['FPS', `${DEBUG}fps`, 'number', { max: 120, low: [40, 25] }],
    frameTime: ['FRAME TIME', `${DEBUG}frame_time_ms`, 'number', { unit: 'MS', digits: 1, max: 50 }],
    cpu: ['MAIN THREAD', `${DEBUG}main_thread_ms`, 'number', { unit: 'MS', digits: 1, max: 50 }],
    render: ['RENDER THREAD', `${DEBUG}render_thread_ms`, 'number', { unit: 'MS', digits: 1, max: 50 }],
    gpu: ['GPU', `${DEBUG}gpu_ms`, 'number', { unit: 'MS', digits: 1, max: 50 }],
    vram: ['VIDEO MEMORY', ({ game }) => game?.debug?.vram && { current: game.debug.vram.used_mb, max: game.debug.vram.budget_mb }, 'gauge', { high: [85, 95] }],
    session: ['GAME', 'game.state', 'word', { words: ['', 'MENU', 'LOADING', 'IN GAME'] }],
  },
};
const FIELD = Object.fromEntries(Object.values(FIELDS).flatMap(Object.entries));

/** The game says "a million metres up" where there is no ground. */
const under = (metres) => (metres < 1e6 ? metres : null);
const clock = (seconds) => (seconds == null ? null : `${Math.floor(Math.ceil(seconds) / 60)}:${String(Math.ceil(seconds) % 60).padStart(2, '0')}`);
const far = (metres) => {
  if (metres == null) return null;
  for (const [size, unit] of [[1e9, 'GM'], [1e6, 'MM'], [1e3, 'KM']]) if (metres >= size) return `${(metres / size).toFixed(1)} ${unit}`;
  return `${metres.toFixed(0)} M`;
};

const at = (frame, from) => (typeof from === 'function' ? from(frame) : from.split('.').reduce((value, key) => value?.[key], frame)) ?? null;

export const labelOf = (id) => FIELD[id]?.[0] ?? id;
/** Has a scale, so it can be a bar or a dial. */
export const scaled = (id) => ['share', 'gauge', 'number'].includes(FIELD[id]?.[2]);

/**
 * A readout as it shows now: `{ text, unit, share, tone }`. `share` is how full a bar is (0-1, null without one), `tone`
 * is `none` (the game says nothing), `off`, `on`, `amber`, `red` or `` for a plain value. `max` = the player's own full scale.
 */
export function readout(frame, id, max = null) {
  const [, from, kind, { unit = '', digits = 0, max: usual = null, low, high, words, bad } = {}] = FIELD[id] ?? ['', () => null, 'text'];
  const raw = frame && at(frame, from);
  const nothing = { text: '--', unit: '', share: null, tone: 'none' };
  if (raw == null || raw === '') return nothing;
  if (kind === 'text') return { ...nothing, text: String(raw), tone: '' };
  if (kind === 'flag') return { ...nothing, text: (words ?? ['OFF', 'ON'])[raw ? 1 : 0], tone: raw ? (bad ? 'red' : 'on') : 'off' };
  if (kind === 'setting') return raw.enabled || raw.active ? { ...nothing, text: raw.active ? 'ON' : 'OFF', tone: raw.active ? 'on' : 'off' } : nothing;
  if (kind === 'word') return words[raw] ? { ...nothing, text: words[raw], tone: '' } : nothing;
  if (kind === 'lamp') return raw ? { ...nothing, text: ['', 'OK', 'OFF', 'CAUTION', 'CAUTION', 'WARNING', 'WARNING'][raw] ?? '--', tone: ['none', 'on', 'off', 'amber', 'amber', 'red', 'red'][raw] ?? 'none' } : nothing;
  const value = kind === 'share' ? raw * 100 : kind === 'gauge' ? (raw.max > 0 ? (raw.current / raw.max) * 100 : NaN) : raw;
  if (!Number.isFinite(value)) return nothing;
  const past = (index) => (low && value <= low[index]) || (high && value >= high[index]);
  const full = kind === 'number' ? max || usual : 100;
  return {
    text: (Object.is(Number(value.toFixed(digits)), -0) ? 0 : Number(value.toFixed(digits))).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    unit: kind === 'number' ? unit : '%',
    share: full ? Math.min(1, Math.max(0, value / full)) : null,
    tone: past(1) ? 'red' : past(0) ? 'amber' : '',
  };
}

/** Actions the game reports the state of: what they do to which readout. `[short name, field, the value that lights it]`. */
const LAMPS = {
  v_toggle_landing_system: ['LANDING GEAR', 'gear', 3],
  v_vtol_toggle: ['VTOL', 'vtol', 3],
  v_transform_deploy: ['EXPAND', 'wings', 3],
  v_transform_retract: ['RETRACT', 'wings', 1],
  v_ifcs_vector_decoupling_toggle: ['DECOUPLED', 'coupled', false],
  v_ifcs_toggle_esp: ['E.S.P.', 'esp', true],
  v_ifcs_toggle_gforce_safety: ['G-SAFE', 'gSafe', true],
  v_ifcs_throttle_swap_mode: ['CRUISE', 'cruise', true],
  v_ifcs_speed_limiter_toggle: ['SPEED LIMITER', 'limiter', true],
  v_ifcs_proximity_assist_toggle: ['PROXIMITY', 'proximity', true],
  v_ifcs_gravity_compensation_toggle: ['GRAVITY COMP', 'gravityComp', true],
  v_ifcs_wind_compensation_toggle: ['WIND COMP', 'windComp', true],
  v_ifcs_stability_toggle: ['STABILITY', 'stability', true],
  v_ifcs_core_toggle: ['IFCS CORE', 'ifcs', true],
  v_ifcs_command_toggle: ['AERO SURFACES', 'surfaces', true],
  v_master_mode_set_nav: ['NAV MODE', 'mode', 1],
  v_master_mode_set_scm: ['SCM MODE', 'mode', 2],
  v_master_mode_set_stealth: ['STEALTH MODE', 'mode', 3],
  v_power_toggle: ['ALL POWER', 'powerAll', true],
  v_power_toggle_thrusters: ['ENGINES', 'engines', true],
  v_power_toggle_weapons: ['WEAPONS', 'guns', true],
  v_power_toggle_shields: ['SHIELDS', 'shieldPower', true],
  v_lights: ['LIGHTS', 'lights', true],
  v_toggle_all_doors: ['DOORS', 'doors', 1],
  v_toggle_all_doorlocks: ['DOOR LOCKS', 'locks', 2],
  v_light_amplification_toggle: ['LIGHT AMP', 'nightVision', true],
  v_weapon_gimbals_state_toggle: ['GIMBAL LOCK', 'gimbals', true],
  v_weapon_staggered_fire_toggle: ['STAGGERED', 'staggered', true],
  v_weapon_pip_prec_line_toggle: ['PRECISION LINES', 'precision', true],
  v_weapon_pip_combination_type_toggle: ['SINGLE PIP', 'singlePip', true],
  v_weapon_pip_toggle_lead_lag: ['LAG PIPS', 'lagPip', true],
  v_weapon_pip_fade_toggle: ['FADING PIPS', 'fadingPip', true],
  v_weapon_ui_scale_toggle: ['GUNNERY ZOOM', 'magnified', true],
};
export const KNOWN = Object.keys(LAMPS);
/** Actions with a short name of ours (`SHORT`). */
export const shortened = () => Object.keys(SHORT);
/** Short names for a few whose name in the game's menu is too long for a key. */
const SHORT = {
  emote_cs_forward: 'SIGNAL FORWARD',
  emote_cs_left: 'SIGNAL LEFT',
  emote_cs_right: 'SIGNAL RIGHT',
  emote_cs_stop: 'SIGNAL STOP',
  emote_cs_yes: 'SIGNAL YES',
  emote_cs_no: 'SIGNAL NO',
  toggleEquipHelmet: 'HELMET',
  toggle_flashlight: 'FLASHLIGHT',
  visor_wipe: 'WIPE VISOR',
  mobiglas: 'MOBIGLAS',
  v_starmap: 'STAR MAP',
  pc_personal_thought: 'INNER THOUGHT',
  pc_pit_inventory: 'INVENTORY',
  ship_recall: 'LAST VEHICLE',
  thirdperson: 'THIRD PERSON',
  select_primary_pit: 'PRIMARY',
  select_secondary_pit: 'SECONDARY',
  select_sidearm_pit: 'SIDEARM',
  select_meleeweapon_pit: 'MELEE',
  select_gadget_pit: 'GADGET',
  selectUnarmedCombat: 'FISTS',
  holster: 'HOLSTER',
  weapon_change_firemode: 'FIRE MODE',
  ammoRepool: 'REPOOL AMMO',
  notification_accept: 'ACCEPT',
  notification_decline: 'DECLINE',
  toggle_contact: 'COMMLINK',
  v_weapon_countermeasure_decoy_launch: 'DECOY',
  v_weapon_countermeasure_noise_launch: 'NOISE',
  v_target_cycle_hostile_fwd: 'NEXT HOSTILE',
  v_target_cycle_attacker_fwd: 'NEXT ATTACKER',
  v_shield_raise_level_forward: 'MORE FRONT SHIELD',
  v_shield_raise_level_back: 'MORE BACK SHIELD',
  v_shield_reset_level: 'EVEN SHIELDS',
  v_toggle_quantum_mode: 'QUANTUM MODE',
  v_invoke_ping: 'PING',
  v_toggle_mining_mode: 'MINING MODE',
  v_toggle_salvage_mode: 'SALVAGE MODE',
  v_toggle_scan_mode: 'SCAN MODE',
  v_toggle_missile_mode: 'MISSILE MODE',
  v_toggle_mining_laser_fire: 'FIRE LASER',
  v_toggle_mining_laser_type: 'SWITCH LASER',
  v_increase_mining_throttle: 'LASER +',
  v_decrease_mining_throttle: 'LASER -',
  v_mining_use_consumable1: 'MODULE 1',
  v_mining_use_consumable2: 'MODULE 2',
  v_mining_use_consumable3: 'MODULE 3',
  v_salvage_toggle_fire_focused: 'FIRE',
  v_salvage_toggle_fire_left: 'FIRE LEFT',
  v_salvage_toggle_fire_right: 'FIRE RIGHT',
  v_salvage_toggle_fire_fracture: 'FRACTURE',
  v_salvage_toggle_fire_disintegrate: 'DISINTEGRATE',
  v_salvage_focus_all_heads: 'ALL HEADS',
  v_salvage_focus_left: 'LEFT HEAD',
  v_salvage_focus_right: 'RIGHT HEAD',
  v_salvage_increase_beam_spacing: 'BEAMS WIDER',
  v_salvage_decrease_beam_spacing: 'BEAMS CLOSER',
  v_salvage_toggle_beam_spacing_axis: 'BEAM AXIS',
  v_salvage_cycle_modifiers_focused: 'NEXT MODIFIER',
  v_salvage_toggle_gimbal_mode: 'GIMBAL',
  v_engineering_assignment_weapons_increase: 'WEAPONS +',
  v_engineering_assignment_weapons_decrease: 'WEAPONS -',
  v_engineering_assignment_engine_increase: 'ENGINES +',
  v_engineering_assignment_engine_decrease: 'ENGINES -',
  v_engineering_assignment_shields_increase: 'SHIELDS +',
  v_engineering_assignment_shields_decrease: 'SHIELDS -',
  v_engineering_assignment_reset: 'EVEN POWER',
  v_cooler_throttle_up: 'COOLERS +',
  v_cooler_throttle_down: 'COOLERS -',
  v_target_under_reticle: 'UNDER RETICLE',
  v_target_lock_selected: 'LOCK',
  v_target_unlock: 'UNLOCK',
  v_target_pin_selected: 'PIN',
  v_target_remove_all_pins: 'CLEAR PINS',
  v_target_toggle_lock_index_1: 'PIN 1',
  v_target_toggle_lock_index_2: 'PIN 2',
  v_target_toggle_lock_index_3: 'PIN 3',
  v_target_cycle_subitem_fwd: 'NEXT PART',
  v_target_cycle_friendly_fwd: 'NEXT FRIENDLY',
  v_target_cycle_all_fwd: 'NEXT TARGET',
  v_target_hail: 'HAIL',
  v_weapon_cycle_missile_fwd: 'NEXT MISSILE TYPE',
  v_weapon_increase_max_missiles: 'MISSILES +',
  v_weapon_decrease_max_missiles: 'MISSILES -',
  v_atc_loading_area_request: 'REQUEST LOADING',
};

/** An action's lamp: `on`, `off`, `moving` (gear on its way), `missing` (this ship has none), or null when the game doesn't say. */
export function lamp(frame, action) {
  const [, field, wanted] = LAMPS[action] ?? [];
  const raw = field && frame ? at(frame, FIELD[field][1]) : null;
  if (raw == null || raw === 0) return null;
  if (typeof raw === 'object') return raw.enabled || raw.active ? (raw.active === wanted ? 'on' : 'off') : 'missing';
  if (FIELD[field][3]?.words === MOVING && raw % 2 === 0) return 'moving';
  return raw === wanted ? 'on' : 'off';
}
/** What stands under a button's name: how far the gear is, whether the doors are open, else ON or OFF. */
export function lampSays(frame, action) {
  const lit = lamp(frame, action);
  const field = LAMPS[action]?.[1];
  if (!lit) return '';
  if (lit === 'missing') return 'NOT FITTED';
  return FIELD[field][2] === 'word' && field !== 'mode' ? readout(frame, field).text : lit.toUpperCase();
}

const words = (text) => text.replace(/^v_/, '').replaceAll('_', ' ').toUpperCase();
/** What a button for `action` is called: our short name, else the game's (`names`, from keybinds.json), else its id. */
export const actionName = (action, names) =>
  LAMPS[action]?.[0] ??
  SHORT[action] ??
  (names?.get(action) ?? words(action)).replace(/\s*\((?:toggle|tap|press|hold|short press|long press|[^)]*(?:tap|hold|press|toggle)[^)]*)\)/gi, '').trim().toUpperCase();
export const categoryName = (category) => words(category || 'other');
/** Pressing one of these by accident ends a flight: the button asks for a second press unless told otherwise. */
export const risky = (action) => /eject|self_destruct|emergency_exit|jettison/.test(action);

/** Action id (without its map) -> the name in the game's own menu, from keybinds.json. */
export const menuNames = (file) => new Map((file?.sections ?? []).flatMap(({ actions }) => actions.map(({ id, text }) => [id.split('/')[1], text.name])).reverse());

// Pages: `{ id, name, cols, rows, tiles }`; a tile is `{ id, kind, x, y, w, h }` in cells, plus by kind `action` (`action`, `label`,
// `hold` ms, `guard`), `value` (`field`, `style`, `label`, `max`), `widget` (`widget`) or `page` (`page`: goes there).
export const MOST = 16; // cells a side
const LONGEST = 10_000; // ms the game holds an action
export const STYLES = ['text', 'bar', 'dial'];
export const newId = () => crypto.randomUUID().slice(0, 8);

const over = (a, b) => a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const fits = (page, tile) => tile.x >= 0 && tile.y >= 0 && tile.x + tile.w <= page.cols && tile.y + tile.h <= page.rows && !page.tiles.some((other) => over(other, tile));
/** The page with `tile` in place of the one with its id, or as a new one; the same page when there's no room for it. */
export function put(page, tile) {
  if (!fits(page, tile)) return page;
  const known = page.tiles.some(({ id }) => id === tile.id);
  return { ...page, tiles: known ? page.tiles.map((one) => (one.id === tile.id ? tile : one)) : [...page.tiles, tile] };
}
/** Moves a tile to a cell. Onto another one of its size, they change places. */
export function move(page, id, x, y) {
  const tile = page.tiles.find((one) => one.id === id);
  const next = { ...tile, x: Math.max(0, Math.min(page.cols - tile.w, x)), y: Math.max(0, Math.min(page.rows - tile.h, y)) };
  const hit = page.tiles.filter((one) => over(one, next));
  if (hit.length === 1 && hit[0].w === tile.w && hit[0].h === tile.h && hit[0].x === next.x && hit[0].y === next.y)
    return { ...page, tiles: page.tiles.map((one) => (one.id === id ? next : one === hit[0] ? { ...one, x: tile.x, y: tile.y } : one)) };
  return put(page, next);
}
/** Cells nothing stands on. */
export function free(page) {
  const cells = [];
  for (let y = 0; y < page.rows; y++) for (let x = 0; x < page.cols; x++) if (fits(page, { x, y, w: 1, h: 1 })) cells.push({ x, y });
  return cells;
}
/** The page with another grid. Null when tiles would fall off it. */
export function regrid(page, cols, rows) {
  const next = { ...page, cols: Math.max(1, Math.min(MOST, cols)), rows: Math.max(1, Math.min(MOST, rows)) };
  return next.tiles.every((tile) => tile.x + tile.w <= next.cols && tile.y + tile.h <= next.rows) ? next : null;
}

const whole = (value, least, most, usual) => (Number.isInteger(value) ? Math.max(least, Math.min(most, value)) : usual);
const name = (value, most) => (typeof value === 'string' ? value.slice(0, most) : '');
const like = (pattern, value) => typeof value === 'string' && pattern.test(value);
/** The pages out of the settings file, whoever wrote it: only what this version can draw, nothing on top of each other. */
export function pagesOf(saved) {
  if (!Array.isArray(saved)) return [];
  return saved.slice(0, 40).filter((page) => page && like(/^[a-z0-9]{1,40}$/i, page.id)).map((page) => {
    const empty = { id: page.id, name: name(page.name, 24) || 'PAGE', cols: whole(page.cols, 1, MOST, 6), rows: whole(page.rows, 1, MOST, 4), tiles: [] };
    return (Array.isArray(page.tiles) ? page.tiles : []).reduce((sum, tile) => {
      const spot = { id: name(tile?.id, 40), kind: tile?.kind, x: whole(tile?.x, 0, MOST, 0), y: whole(tile?.y, 0, MOST, 0), w: whole(tile?.w, 1, MOST, 1), h: whole(tile?.h, 1, MOST, 1) };
      const label = name(tile?.label, 40);
      if (!spot.id || sum.tiles.some(({ id }) => id === spot.id)) return sum;
      if (tile.kind === 'action' && like(/^\w{1,100}$/, tile.action)) return put(sum, { ...spot, action: tile.action, label, hold: whole(tile.hold, 0, LONGEST, 0), guard: Boolean(tile.guard) });
      if (tile.kind === 'value' && FIELD[tile.field]) return put(sum, { ...spot, field: tile.field, label, style: STYLES.includes(tile.style) ? tile.style : 'text', max: tile.max > 0 && Number.isFinite(tile.max) ? tile.max : null });
      if (tile.kind === 'widget' && like(/^\w{1,40}$/, tile.widget)) return put(sum, { ...spot, widget: tile.widget });
      if (tile.kind === 'page' && like(/^[a-z0-9]{1,40}$/i, tile.page)) return put(sum, { ...spot, page: tile.page });
      return sum;
    }, empty);
  });
}

const seated = (frame) => frame.actor?.state?.locomotion;
const doing = (mode) => (frame) => seated(frame) === 3 && frame.actor.state.operator_mode === mode;
// While you climb in or out the game names modes the ship doesn't have (mining, in a fighter): only what its ports are made for counts.
const made = (mode, tool) => (frame, vehicle) => doing(mode)(frame) && Boolean(frame.vehicle?.state) && (!vehicle?.ports || tool.test(JSON.stringify(vehicle.ports)));
const master = (mode) => ({ vehicle }) => vehicle?.state?.master_mode?.mode === mode;
const aboard = (frame) => Boolean(frame.vehicle?.state) && ![1, 2].includes(seated(frame));
const wheels = (frame) => aboard(frame) && [2, 3].includes(frame.vehicle.state.type);
/** What a page can come up by itself for: id -> [name, how exact it is (the most exact page wins), whether it's so `(frame, vehicle)`]. */
export const WHEN = {
  foot: ['ON FOOT', 1, (frame) => seated(frame) === 1],
  eva: ['EVA', 1, (frame) => seated(frame) === 2],
  ship: ['IN A SHIP', 1, (frame) => aboard(frame) && !wheels(frame)],
  ground: ['GROUND VEHICLE', 1, wheels],
  gunner: ['GUNNER', 2, (frame) => frame.actor?.state?.crew_role === 2 || doing(4)(frame)],
  scm: ['SCM', 2, master(2)],
  nav: ['NAV', 2, master(1)],
  stealth: ['STEALTH', 2, master(3)],
  combat: ['COMBAT', 3, doing(3)],
  landing: ['GEAR DOWN', 5, ({ vehicle }) => [2, 3].includes(vehicle?.state?.flight?.state?.gear)],
  landed: ['LANDED', 5, ({ vehicle }) => Boolean(vehicle?.state?.flight?.state?.landed)],
  missile: ['MISSILES', 6, doing(5)],
  scan: ['SCANNING', 6, doing(6)],
  mining: ['MINING', 6, made(7, /mining/i)],
  salvage: ['SALVAGE', 6, made(11, /salvage/i)],
  refuel: ['REFUELING', 6, made(9, /refuel/i)],
  quantum: ['QUANTUM', 6, (frame) => doing(8)(frame) || frame.vehicle?.state?.quantum?.state === 4],
};
// A page for the vehicle you're in goes before one for any, by name before by kind; what you're doing in it still counts for more.
const SHIP = 1.5;
const KIND = 1.2;
/** The kinds of vehicle a page can be for (their classes in FLEET). */
export const KINDS = JOBS.map(([name]) => name);
/** What the pages to start from come up for until the player says otherwise. */
const USUAL = {
  FLIGHT: { modes: ['ship'] }, COMBAT: { modes: ['combat'] }, QUANTUM: { modes: ['quantum'] }, LANDING: { modes: ['landing', 'landed'] }, TARGETING: { modes: ['missile', 'gunner'] }, 'ON FOOT': { modes: ['foot', 'eva'] },
  FIGHTER: { modes: ['ship', 'combat'], kinds: ['FIGHTERS', 'BOMBERS'] }, MINING: { modes: ['ship', 'ground', 'mining'], kinds: ['MINING'] }, SALVAGE: { modes: ['ship', 'salvage'], kinds: ['SALVAGE'] },
};
/** A page's rule on this device: `{ modes, kinds, ships }`, any of the modes, in any vehicle of these kinds or names. */
export function ruleOf(page, rules) {
  const { modes = [], kinds = [], ships = [] } = rules?.[page.id] ?? USUAL[page.name] ?? {};
  return { modes: modes.filter((id) => WHEN[id]), kinds: kinds.filter((name) => KINDS.includes(name)), ships };
}
/** The id of the page to show for what the game says and the vehicle you're in (vehicles.json's, if known); null when none fits. */
export function pageFor(pages, rules, frame, vehicle) {
  let best = { id: null, score: 0 };
  const jobs = vehicle ? jobsOf(vehicle) : [];
  for (const page of frame ? pages : []) {
    const { modes, kinds, ships } = ruleOf(page, rules);
    const any = !ships.length && !kinds.length;
    if (any && !modes.length) continue;
    const fit = any ? 0 : ships.includes(vehicle?.id) ? SHIP : kinds.some((name) => jobs.includes(name)) ? KIND : null;
    const exact = modes.length ? Math.max(0, ...modes.filter((id) => WHEN[id][2](frame, vehicle)).map((id) => WHEN[id][1])) : 1;
    if (fit != null && exact && exact + fit > best.score) best = { id: page.id, score: exact + fit };
  }
  return best.id;
}

const button = (action, x, y, w = 1, h = 1) => ({ kind: 'action', action, x, y, w, h, label: '', hold: 0, guard: risky(action) });
const value = (field, style, x, y, w = 1, h = 1) => ({ kind: 'value', field, style, x, y, w, h, label: '', max: null });
const widget = (id, x, y, w, h) => ({ kind: 'widget', widget: id, x, y, w, h });
const row = (make, ids, x, y, ...rest) => ids.map((id, index) => make(id, ...rest.slice(0, rest.length - 2), x + index * (rest.at(-2) ?? 1), y, rest.at(-2) ?? 1, rest.at(-1) ?? 1));
const keys = (ids, x, y, w = 1, h = 1) => row(button, ids, x, y, w, h);
const reads = (style, ids, x, y, w = 1, h = 1) => row(value, ids, x, y, style, w, h);
const down = (ids, x, y) => ids.map((id, index) => button(id, x, y + index));

/** Pages to start from: name -> [what it is for, columns, rows, tiles]. */
export const STARTERS = {
  FLIGHT: ['Speed, height, gear and the flight assists', 8, 5, [
    value('speed', 'dial', 0, 0, 2, 2), value('altitude', 'text', 2, 0, 2, 1), value('radarAltitude', 'text', 2, 1, 2, 1), value('heading', 'text', 4, 0, 2, 1), value('g', 'bar', 4, 1, 2, 1), value('hydrogen', 'dial', 6, 0, 1, 2), value('boost', 'dial', 7, 0, 1, 2),
    ...keys(['v_toggle_landing_system', 'v_vtol_toggle', 'v_lights', 'v_toggle_all_doors'], 0, 2, 2),
    ...keys(['v_ifcs_vector_decoupling_toggle', 'v_ifcs_toggle_gforce_safety', 'v_ifcs_toggle_esp', 'v_ifcs_throttle_swap_mode'], 0, 3, 2),
    ...keys(['v_ifcs_speed_limiter_toggle', 'v_ifcs_proximity_assist_toggle', 'v_atc_request', 'v_autoland'], 0, 4, 2),
  ]],
  COMBAT: ['Shields, hull, decoys and weapon settings', 8, 5, [
    widget('shield', 0, 0, 2, 2), value('hull', 'dial', 2, 0, 1, 2), value('shields', 'dial', 3, 0, 1, 2), value('gunsReady', 'text', 4, 0, 2, 1), value('preset', 'text', 4, 1, 2, 1), value('decoys', 'text', 6, 0), value('noise', 'text', 7, 0), value('warn_misl', 'text', 6, 1), value('warn_hit', 'text', 7, 1),
    ...keys(['v_master_mode_set_scm', 'v_master_mode_set_nav', 'v_weapon_gimbals_state_toggle', 'v_weapon_staggered_fire_toggle'], 0, 2, 2),
    ...keys(['v_weapon_countermeasure_decoy_launch', 'v_weapon_countermeasure_noise_launch', 'v_target_cycle_hostile_fwd', 'v_target_cycle_attacker_fwd'], 0, 3, 2),
    ...keys(['v_shield_raise_level_forward', 'v_shield_raise_level_back', 'v_shield_reset_level', 'v_eject'], 0, 4, 2),
  ]],
  POWER: ['What runs, what is on, and the warning lights', 6, 4, [
    ...keys(['v_power_toggle', 'v_power_toggle_thrusters', 'v_power_toggle_weapons'], 0, 0, 2), button('v_power_toggle_shields', 0, 1, 2),
    widget('lamps', 2, 1, 4, 1), ...reads('bar', ['hydrogen', 'quantumFuel', 'boost'], 0, 2, 2), ...reads('text', ['plants', 'coolers', 'lifeSupport', 'gravityGen', 'sensors', 'emitters'], 0, 3),
  ]],
  QUANTUM: ['The jump on a small map, the ship itself between jumps, fuel and spool', 6, 4, [
    widget('ship', 0, 0, 4, 3), value('quantumFuel', 'bar', 4, 0, 2, 1), value('spool', 'bar', 4, 1, 2, 1), value('calibration', 'bar', 4, 2, 2, 1),
    ...keys(['v_master_mode_set_nav', 'v_toggle_quantum_mode', 'v_invoke_ping'], 0, 3, 2),
  ]],
  LANDING: ['Down safely, and what the pad needs', 6, 4, [
    value('radarAltitude', 'dial', 0, 0, 2, 2), value('climb', 'text', 2, 0, 2, 1), value('speed', 'text', 2, 1, 2, 1), value('landed', 'text', 4, 0, 2, 1), value('place', 'text', 4, 1, 2, 1),
    ...keys(['v_atc_request', 'v_toggle_landing_system', 'v_autoland'], 0, 2, 2), ...keys(['v_vtol_toggle', 'v_lights', 'v_toggle_all_doors', 'v_toggle_all_doorlocks', 'v_atc_loading_area_request', 'v_power_toggle_thrusters'], 0, 3),
  ]],
  TARGETING: ['Pick, pin and lock targets, and arm missiles', 6, 4, [
    ...keys(['v_target_cycle_hostile_fwd', 'v_target_cycle_attacker_fwd', 'v_target_under_reticle'], 0, 0, 2), ...keys(['v_target_lock_selected', 'v_target_unlock', 'v_target_cycle_subitem_fwd', 'v_target_cycle_friendly_fwd', 'v_target_cycle_all_fwd', 'v_target_hail'], 0, 1),
    ...keys(['v_target_pin_selected', 'v_target_toggle_lock_index_1', 'v_target_toggle_lock_index_2', 'v_target_toggle_lock_index_3', 'v_target_remove_all_pins', 'v_invoke_ping'], 0, 2),
    ...keys(['v_toggle_missile_mode', 'v_weapon_cycle_missile_fwd', 'v_weapon_increase_max_missiles', 'v_weapon_decrease_max_missiles'], 0, 3), value('warn_misl', 'text', 4, 3, 2, 1),
  ]],
  ENGINEERING: ['Where the power goes, by hand', 6, 4, [
    ...keys(['v_engineering_assignment_weapons_increase', 'v_engineering_assignment_engine_increase', 'v_engineering_assignment_shields_increase', 'v_cooler_throttle_up'], 0, 0), ...keys(['v_engineering_assignment_weapons_decrease', 'v_engineering_assignment_engine_decrease', 'v_engineering_assignment_shields_decrease', 'v_cooler_throttle_down'], 0, 1),
    button('v_engineering_assignment_reset', 4, 0, 2, 1), button('v_power_toggle', 4, 1, 2, 1), widget('lamps', 0, 2, 4, 1), value('hull', 'bar', 4, 2, 2, 1),
    ...keys(['v_power_toggle_weapons', 'v_power_toggle_thrusters', 'v_power_toggle_shields'], 0, 3), value('shields', 'bar', 3, 3), value('coolers', 'text', 4, 3), value('plants', 'text', 5, 3),
  ]],
  FIGHTER: ['For a fighter: shields, guns, decoys and targets at once', 8, 5, [
    widget('shield', 0, 0, 2, 2), value('speed', 'dial', 2, 0, 2, 2), ...reads('text', ['decoys', 'noise'], 4, 0), value('preset', 'text', 6, 0, 2, 1), value('gunsReady', 'text', 4, 1), ...reads('bar', ['g', 'boost', 'hydrogen'], 5, 1),
    ...keys(['v_target_cycle_hostile_fwd', 'v_target_cycle_attacker_fwd', 'v_target_under_reticle', 'v_target_lock_selected'], 0, 2, 2),
    ...keys(['v_weapon_countermeasure_decoy_launch', 'v_weapon_countermeasure_noise_launch'], 0, 3, 2), ...keys(['v_weapon_gimbals_state_toggle', 'v_weapon_staggered_fire_toggle', 'v_toggle_missile_mode', 'v_weapon_cycle_missile_fwd'], 4, 3),
    ...keys(['v_master_mode_set_scm', 'v_master_mode_set_nav', 'v_ifcs_vector_decoupling_toggle', 'v_ifcs_toggle_gforce_safety', 'v_ifcs_toggle_esp', 'v_shield_reset_level', 'v_power_toggle_weapons', 'v_lights'], 0, 4),
  ]],
  MINING: ['For a mining ship: rock breaker, laser, modules and the ship', 8, 5, [
    widget('rock', 0, 0, 3, 3), button('v_toggle_mining_laser_fire', 3, 0, 2, 2), ...down(['v_increase_mining_throttle', 'v_decrease_mining_throttle'], 5, 0), button('v_toggle_mining_mode', 6, 0, 2, 1), button('v_toggle_mining_laser_type', 6, 1, 2, 1),
    ...keys(['v_mining_use_consumable1', 'v_mining_use_consumable2', 'v_mining_use_consumable3', 'v_toggle_scan_mode', 'v_invoke_ping'], 3, 2),
    ...reads('bar', ['hull', 'shields', 'hydrogen', 'quantumFuel'], 0, 3, 2),
    ...reads('text', ['radarAltitude', 'speed'], 0, 4, 2), ...keys(['v_lights', 'v_toggle_landing_system', 'v_toggle_quantum_mode', 'v_jettison_volatile_cargo'], 4, 4),
  ]],
  SALVAGE: ['Heads, beams and the big tools', 6, 4, [
    button('v_salvage_toggle_fire_focused', 0, 0, 2, 2), ...keys(['v_salvage_toggle_fire_left', 'v_salvage_toggle_fire_right'], 2, 0, 2), ...keys(['v_salvage_focus_left', 'v_salvage_focus_all_heads', 'v_salvage_focus_right', 'v_salvage_cycle_modifiers_focused'], 2, 1),
    ...keys(['v_salvage_decrease_beam_spacing', 'v_salvage_increase_beam_spacing', 'v_salvage_toggle_beam_spacing_axis'], 0, 2, 2), ...keys(['v_salvage_toggle_fire_fracture', 'v_salvage_toggle_fire_disintegrate', 'v_salvage_toggle_gimbal_mode', 'v_toggle_salvage_mode', 'v_lights', 'v_invoke_ping'], 0, 3),
  ]],
  'ON FOOT': ['Your body and the air around you', 6, 4, [
    ...reads('dial', ['health', 'oxygen', 'food', 'water'], 0, 0, 1, 2), value('pulse', 'text', 4, 0, 2, 1), value('temperature', 'text', 4, 1, 2, 1),
    ...reads('text', ['outside', 'breathable', 'armistice'], 0, 2, 2), value('place', 'text', 0, 3, 4, 1), value('money', 'text', 4, 3, 2, 1),
  ]],
  CHARACTER: ['Helmet, hands, pockets and prompts', 6, 4, [
    ...keys(['toggleEquipHelmet', 'toggle_flashlight', 'visor_wipe', 'mobiglas', 'v_starmap', 'pc_pit_inventory'], 0, 0),
    ...keys(['select_primary_pit', 'select_secondary_pit', 'select_sidearm_pit', 'select_meleeweapon_pit', 'select_gadget_pit', 'selectUnarmedCombat'], 0, 1),
    ...keys(['reload', 'ammoRepool', 'weapon_change_firemode', 'holster', 'inspect', 'pc_personal_thought'], 0, 2),
    ...keys(['crouch', 'prone', 'thirdperson', 'toggle_contact', 'notification_accept', 'notification_decline'], 0, 3),
  ]],
  EMOTES: ['Every emote and hand signal', 8, 5, [
    ...keys(['emote_greet', 'emote_wave', 'emote_salute', 'emote_bow', 'emote_attention', 'emote_atease', 'emote_agree', 'emote_disagree'], 0, 0),
    ...keys(['emote_dance', 'emote_cheer', 'emote_clap', 'emote_laugh', 'emote_flex', 'emote_gloat', 'emote_flirt', 'emote_whistle'], 0, 1),
    ...keys(['emote_angry', 'emote_rude', 'emote_taunt', 'emote_threaten', 'emote_chicken', 'emote_blah', 'emote_burp', 'emote_smell'], 0, 2),
    ...keys(['emote_cry', 'emote_gasp', 'emote_failure', 'emote_bored', 'emote_sleep', 'emote_sit', 'emote_wait', 'emote_launch'], 0, 3),
    ...keys(['emote_cs_forward', 'emote_cs_left', 'emote_cs_right', 'emote_cs_stop', 'emote_cs_yes', 'emote_cs_no', 'emote_come', 'emote_point'], 0, 4),
  ]],
  'SECOND SCREEN': ['StarWing beside the game: map, wing, radio, chat and intel', 8, 6, [
    widget('page_map', 0, 0, 5, 4), widget('radio', 5, 0, 3, 2), widget('chat', 5, 2, 3, 2), widget('wing', 0, 4, 3, 2), widget('feed', 3, 4, 3, 2), widget('chrono', 6, 4, 2, 1), widget('timers', 6, 5, 2, 1),
  ]],
  WING: ['Your wingmates, chat and the chronometer', 6, 4, [widget('wing', 0, 0, 3, 3), widget('chat', 3, 0, 3, 3), widget('chrono', 0, 3, 3, 1), widget('compass', 3, 3, 3, 1)]],
  MFD: ['A square screen: five keys on every side, readouts in the middle', 7, 7, [
    ...keys(['v_toggle_landing_system', 'v_lights', 'v_vtol_toggle', 'v_toggle_all_doors', 'v_toggle_all_doorlocks'], 1, 0), ...keys(['v_ifcs_vector_decoupling_toggle', 'v_ifcs_toggle_gforce_safety', 'v_ifcs_toggle_esp', 'v_ifcs_throttle_swap_mode', 'v_ifcs_speed_limiter_toggle'], 1, 6),
    ...down(['v_power_toggle', 'v_power_toggle_thrusters', 'v_power_toggle_weapons', 'v_power_toggle_shields', 'v_light_amplification_toggle'], 0, 1), ...down(['v_master_mode_set_scm', 'v_master_mode_set_nav', 'v_weapon_gimbals_state_toggle', 'v_weapon_staggered_fire_toggle', 'v_atc_request'], 6, 1),
    value('speed', 'dial', 1, 1, 2, 2), widget('shield', 3, 1, 3, 2), value('altitude', 'text', 1, 3, 2, 1), value('heading', 'text', 3, 3), value('g', 'text', 4, 3), value('mode', 'text', 5, 3), ...reads('bar', ['hydrogen', 'quantumFuel'], 1, 4, 2), value('boost', 'bar', 5, 4), widget('lamps', 1, 5, 5, 1),
  ]],
  BLANK: ['An empty grid', 6, 4, []],
};
export function starter(id) {
  const [, cols, rows, tiles] = STARTERS[id];
  return { id: newId(), name: id === 'BLANK' ? 'PAGE' : id, cols, rows, tiles: tiles.map((tile) => ({ ...tile, id: newId() })) };
}
/** Every action of one category as pages of buttons, 24 on each. */
export function everyAction(category, actions) {
  const pages = [];
  for (let from = 0; from < actions.length; from += 24)
    pages.push({ id: newId(), name: `${categoryName(category)}${actions.length > 24 ? ` ${from / 24 + 1}` : ''}`.slice(0, 24), cols: 6, rows: 4, tiles: actions.slice(from, from + 24).map(({ name }, index) => ({ ...button(name, index % 6, Math.floor(index / 6)), id: newId() })) });
  return pages;
}
/** A new tile for a free cell, as large as looks right there. */
export function tileFor(page, what, { x, y }) {
  const made = what.action ? button(what.action, x, y) : what.field ? value(what.field, 'text', x, y) : what.widget ? widget(what.widget, x, y, 1, 1) : { kind: 'page', page: what.page, x, y, w: 1, h: 1 };
  const sizes = what.widget ? [...(what.widget.startsWith('page_') ? [[4, 4], [4, 3]] : []), [3, 2], [2, 2], [2, 1]] : [];
  const [w, h] = sizes.find(([w, h]) => fits(page, { x, y, w, h })) ?? [1, 1];
  return { ...made, id: newId(), w, h };
}
