use prost::{
    Message,
    bytes::{Buf, Bytes},
    encoding::{decode_key, skip_field},
};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, time::Duration};
use tokio::{
    sync::watch,
    time::{Instant, sleep, timeout},
};

pub mod wire {
    tonic::include_proto!("sc.game.telemetry.v1");
}

/// All the game sends, for the player's own eyes (the DISPLAYS tab); `wire` is what others may get.
pub mod panel {
    tonic::include_proto!("starwing.panel");
}

use wire::{
    ActorFrame, EventsFrame, GameEvent, Gauge, Locomotion, TelemetryStreamRequest,
    TelemetryStreamResponse, VehicleState, WeaponsFrame,
};

/// The parts of the feed that aren't gauges: where you are, what you track, your connection.
#[derive(Clone, Debug, Default)]
pub struct Situation {
    pub(crate) location: Option<wire::ActorLocation>,
    pub(crate) contract: Option<wire::ContractDetails>,
    pub(crate) quantum: Option<wire::QuantumTravel>,
    pub(crate) crime_stat: u32,
    pub(crate) player_name: String,
    pub(crate) shard: Option<String>,
    pub(crate) ping_ms: Option<f32>,
    pub(crate) server_fps: Option<f32>,
    /// Name and class of the vehicle you control; none once you leave its seat.
    pub(crate) vehicle: Option<(String, String)>,
}

impl Situation {
    fn apply(&mut self, frame: &TelemetryStreamResponse) {
        if let Some(state) = frame.actor.as_ref().and_then(|actor| actor.state.as_ref()) {
            self.location.clone_from(&state.location);
            match &state.tracked_contract {
                // Details only come when they change.
                Some(contract) => {
                    if let Some(details) = &contract.details {
                        self.contract = Some(details.clone());
                    }
                }
                None => self.contract = None,
            }
            self.crime_stat = state.crime_stat;
            self.player_name.clone_from(&state.player_name);
        }
        self.quantum = frame
            .vehicle
            .as_ref()
            .and_then(|vehicle| vehicle.state.as_ref()?.quantum_travel.clone());
        let debug = frame.game.as_ref().and_then(|game| game.debug.as_ref());
        self.shard = debug.and_then(|debug| debug.shard_id.clone());
        self.ping_ms = debug.and_then(|debug| Some(debug.network.as_ref()?.ping_ms));
        self.server_fps = debug.and_then(|debug| Some(debug.server.as_ref()?.fps));
    }
}

const GAME_ENDPOINT: &str = "http://127.0.0.1:2942";
const STALE: Duration = Duration::from_secs(3);
const VEHICLE_SECTION: u32 = 3;
const WEAPONS_SECTION: u32 = 4;
const EVENTS_SECTION: u32 = 5;
const ACTOR_SECTION: u32 = 6;
/// `QuantumTravel.state` from ramp-up to arrival.
pub(crate) const TRAVELING: i32 = 4;
pub(crate) const SPAWN: i32 = 1;
pub(crate) const DEAD: i32 = 2;
const ENTER_SEAT: i32 = 3;
const LEAVE_SEAT: i32 = 4;
pub(crate) const RESPAWN: i32 = 5;
const DOWNED: i32 = 6;
pub const MAX_SNAPSHOT: usize = 256 * 1024;

/// Raw protobuf bytes per top-level field tag of a `TelemetryStreamResponse`.
pub type Sections = BTreeMap<u32, Bytes>;

/// Splits a relayed snapshot back into its sections; `None` if it isn't valid protobuf.
pub fn split(raw: &[u8]) -> Option<Sections> {
    let mut sections: BTreeMap<u32, Vec<u8>> = BTreeMap::new();
    let mut remaining = raw;
    // Preserve fields our display schema does not know how to decode.
    while !remaining.is_empty() {
        let start = remaining;
        let (tag, wire) = decode_key(&mut remaining).ok()?;
        skip_field(wire, tag, &mut remaining, Default::default()).ok()?;
        sections
            .entry(tag)
            .or_default()
            .extend_from_slice(&start[..start.len() - remaining.len()]);
    }
    Some(
        sections
            .into_iter()
            .map(|(tag, bytes)| (tag, bytes.into()))
            .collect(),
    )
}

/// This frame as the sections we relay. Re-encoded from our schema, so what it doesn't declare
/// (aUEC, player name, contract, location, debug stats) never leaves this PC.
fn sections(frame: &TelemetryStreamResponse) -> impl Iterator<Item = (u32, Vec<u8>)> {
    let only = TelemetryStreamResponse::default;
    [
        frame.vehicle.clone().map(|mut vehicle| {
            if let Some(state) = &mut vehicle.state {
                // Only a jump under way. Where it goes is in the presence too, by the same record name.
                state.quantum_travel = state
                    .quantum_travel
                    .take()
                    .filter(|jump| jump.state == TRAVELING);
                if let Some(to) = state
                    .quantum_travel
                    .as_mut()
                    .and_then(|jump| jump.destination.as_mut())
                {
                    to.display_name.clear();
                }
            }
            let part = TelemetryStreamResponse {
                vehicle: Some(vehicle),
                ..only()
            };
            (VEHICLE_SECTION, part.encode_to_vec())
        }),
        frame.weapons.clone().map(|weapons| {
            let part = TelemetryStreamResponse {
                weapons: Some(weapons),
                ..only()
            };
            (WEAPONS_SECTION, part.encode_to_vec())
        }),
        frame.actor.clone().map(|mut actor| {
            if let Some(state) = &mut actor.state {
                state.location = None;
                state.tracked_contract = None;
                state.crime_stat = 0;
                state.player_name.clear();
            }
            let part = TelemetryStreamResponse {
                actor: Some(actor),
                ..only()
            };
            (ACTOR_SECTION, part.encode_to_vec())
        }),
    ]
    .into_iter()
    .flatten()
}

pub fn join(sections: &Sections) -> Bytes {
    sections
        .values()
        .flat_map(|bytes| bytes.iter().copied())
        .collect::<Vec<_>>()
        .into()
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub ship_model: Option<String>,
    pub speed_mps: Option<f32>,
    pub hydrogen_pct: Option<f32>,
    pub quantum_pct: Option<f32>,
    pub health_pct: Option<f32>,
    pub oxygen_pct: Option<f32>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "type")]
// One per wing member, held in an Arc; boxing the ship variant buys nothing.
#[allow(clippy::large_enum_variant)]
pub enum HudTelemetry {
    Actor(ActorHud),
    Ship(ShipHud),
}

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActorHud {
    pub activity: &'static str,
    /// In a seat but the game sent no vehicle data.
    pub seated: bool,
    pub health: Option<f32>,
    pub oxygen: Option<f32>,
    pub hunger: Option<f32>,
    pub thirst: Option<f32>,
    pub temperature: Option<f32>,
    pub heart_rate: Option<f32>,
    pub life: Option<&'static str>,
    pub outside_temperature: Option<f32>,
    pub radiation: Option<f32>,
    pub breathable: Option<bool>,
    pub intoxication: Option<i32>,
    pub gravity: Option<f32>,
    pub pressure: Option<f32>,
    pub fix: Option<Fix>,
    pub goal: Option<Goal>,
}

/// An estimated spot on a planet (`track.rs`): metres north and east of `place`, after `flown` metres.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Fix {
    pub place: String,
    pub north: f32,
    pub east: f32,
    pub flown: f32,
}

/// Where a player says they're headed: picked by hand on the map, told to wingmates.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Goal {
    pub id: String,
    pub name: String,
}

fn goal(actor: &ActorFrame) -> Option<Goal> {
    let goal = actor.goal.as_ref()?;
    Some(Goal {
        id: goal.id.chars().take(100).collect(),
        name: goal.name.chars().take(60).collect(),
    })
}

fn fix(actor: &ActorFrame) -> Option<Fix> {
    let fix = actor.fix.as_ref()?;
    let metres = |value| within(Some(value), -1e8, 1e8);
    Some(Fix {
        place: fix.place.chars().take(120).collect(),
        north: metres(fix.north)?,
        east: metres(fix.east)?,
        flown: metres(fix.flown)?,
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub enum Deployment {
    Retracted,
    Moving,
    Deployed,
}

fn deployment(raw: Option<i32>) -> Option<Deployment> {
    match raw? {
        1 => Some(Deployment::Retracted),
        2 | 4 => Some(Deployment::Moving),
        3 => Some(Deployment::Deployed),
        _ => None,
    }
}

/// A quantum jump under way.
#[derive(Debug, PartialEq, Serialize)]
pub struct Jump {
    /// The destination's record name, as in `Presence::qt_destination`.
    pub to: Option<String>,
    /// Seconds to the planned arrival.
    pub eta: Option<f32>,
    /// Metres to go.
    pub left: Option<f64>,
}

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShipHud {
    pub model: Option<String>,
    pub kind: Option<&'static str>,
    pub role: Option<&'static str>,
    /// Kept for grouping/debugging, not displayed.
    pub seat: Option<String>,
    pub life: Option<&'static str>,
    pub crew_health: Option<f32>,
    pub oxygen: Option<f32>,
    pub hunger: Option<f32>,
    pub thirst: Option<f32>,
    pub breathable: Option<bool>,
    pub mode: Option<&'static str>,
    pub spooled: bool,
    pub landed: bool,
    pub gear: Option<Deployment>,
    pub vtol: Option<Deployment>,
    pub decoupled: bool,
    pub cruise: bool,
    pub g_safe_off: bool,
    pub esp_off: bool,
    pub lights: bool,
    pub doors_open: Option<bool>,
    pub doors_locked: Option<bool>,
    pub boost_engaged: bool,
    pub boost_critical: bool,
    /// Percent per face, in the game's order: front, back, left, right. Two are front and back, one is
    /// a bubble all around.
    pub shield_faces: Vec<f32>,
    /// (label, state) where state is 1 nominal … 6 major on.
    pub annunciators: Vec<(&'static str, i32)>,
    pub power_off: Vec<&'static str>,
    pub shields_off: bool,
    pub altitude: Option<f32>,
    pub vertical_speed: Option<f32>,
    pub g_load: Option<f32>,
    pub g_limit: Option<f32>,
    pub air_density: Option<f32>,
    pub speed: Option<f32>,
    pub hydrogen: Option<f32>,
    pub quantum: Option<f32>,
    pub hull: Option<f32>,
    pub shields: Option<f32>,
    pub boost: Option<f32>,
    pub heading: Option<f32>,
    pub radar_altitude: Option<f32>,
    pub preset: Option<String>,
    pub guns_ready: Option<(usize, usize)>,
    pub decoys: Option<u32>,
    pub noise: Option<u32>,
    pub jump: Option<Jump>,
    pub fix: Option<Fix>,
    pub goal: Option<Goal>,
}

impl HudTelemetry {
    pub fn from_snapshot(bytes: &[u8]) -> Option<Self> {
        let frame = TelemetryStreamResponse::decode(bytes).ok()?;
        let actor = frame.actor.as_ref();
        let activity = actor.and_then(locomotion);
        let life = frame.events.as_ref().and_then(life);
        let vehicle = frame
            .vehicle
            .as_ref()
            .and_then(|frame| frame.state.as_ref());
        if matches!(activity, Some(Locomotion::OnFoot | Locomotion::Eva)) {
            return Some(Self::Actor(ActorHud {
                life,
                ..actor_hud(actor?, activity)
            }));
        }
        // Some vehicles (an RSI Ursa, as reported) send no vehicle frame: show the
        // seated player's vitals instead of an empty ship card.
        if activity == Some(Locomotion::Seated)
            && vehicle.is_none()
            && let Some(actor) = actor.filter(|actor| actor.vitals.is_some())
        {
            return Some(Self::Actor(ActorHud {
                life,
                seated: true,
                activity: role(actor).unwrap_or("Seated"),
                ..actor_hud(actor, activity)
            }));
        }
        if activity == Some(Locomotion::Seated) || vehicle.is_some() {
            return Some(Self::Ship(ShipHud {
                life,
                ..ship_hud(actor, vehicle, frame.weapons.as_ref())
            }));
        }
        // The game sends an actor for as long as the character exists: always show them.
        actor.map(|actor| {
            Self::Actor(ActorHud {
                life,
                ..actor_hud(actor, activity)
            })
        })
    }

    /// Rounded to what a wingmate's card can show, so jitter nobody can see costs no message.
    pub fn coarse(mut self) -> Self {
        let round = |value: &mut Option<f32>, step: f32| {
            if let Some(value) = value {
                *value = (*value / step).round() * step;
            }
        };
        let (Self::Actor(ActorHud { fix, .. }) | Self::Ship(ShipHud { fix, .. })) = &mut self;
        if let Some(fix) = fix {
            for value in [&mut fix.north, &mut fix.east, &mut fix.flown] {
                *value = (*value / 100.).round() * 100.;
            }
        }
        match &mut self {
            Self::Actor(actor) => {
                for value in [
                    &mut actor.health,
                    &mut actor.oxygen,
                    &mut actor.hunger,
                    &mut actor.thirst,
                    &mut actor.heart_rate,
                    &mut actor.outside_temperature,
                ] {
                    round(value, 1.);
                }
                round(&mut actor.temperature, 0.1);
                for value in [
                    &mut actor.radiation,
                    &mut actor.gravity,
                    &mut actor.pressure,
                ] {
                    round(value, 0.01);
                }
            }
            Self::Ship(ship) => {
                for value in [
                    &mut ship.crew_health,
                    &mut ship.oxygen,
                    &mut ship.hunger,
                    &mut ship.thirst,
                    &mut ship.vertical_speed,
                    &mut ship.speed,
                    &mut ship.hydrogen,
                    &mut ship.quantum,
                    &mut ship.hull,
                    &mut ship.shields,
                    &mut ship.boost,
                    &mut ship.heading,
                ] {
                    round(value, 1.);
                }
                round(&mut ship.altitude, 10.);
                round(&mut ship.radar_altitude, 10.);
                round(&mut ship.g_load, 0.1);
                round(&mut ship.g_limit, 0.1);
                round(&mut ship.air_density, 0.01);
                for face in &mut ship.shield_faces {
                    *face = face.round();
                }
                // The map counts down by itself: every ten seconds is enough to stay in step.
                if let Some(jump) = &mut ship.jump {
                    round(&mut jump.eta, 10.);
                    jump.left = None;
                }
            }
        }
        self
    }

    pub fn from_reading(reading: &Reading) -> Self {
        if reading.ship_model.is_some()
            || reading.speed_mps.is_some()
            || reading.hydrogen_pct.is_some()
            || reading.quantum_pct.is_some()
        {
            Self::Ship(ShipHud {
                model: reading.ship_model.clone(),
                speed: reading.speed_mps,
                hydrogen: reading.hydrogen_pct,
                quantum: reading.quantum_pct,
                crew_health: reading.health_pct,
                oxygen: reading.oxygen_pct,
                ..Default::default()
            })
        } else {
            Self::Actor(ActorHud {
                activity: "Vitals",
                health: reading.health_pct,
                oxygen: reading.oxygen_pct,
                ..Default::default()
            })
        }
    }
}

fn ship_hud(
    actor: Option<&ActorFrame>,
    vehicle: Option<&VehicleState>,
    weapons: Option<&WeaponsFrame>,
) -> ShipHud {
    let flight = flight_instruments(vehicle);
    let weapons = weapons.filter(|_| vehicle.is_some());
    let vitals = actor.and_then(|actor| actor.vitals.as_ref());
    let mut ship = ShipHud {
        model: vehicle
            .and_then(|vehicle| model(&vehicle.class_name).or_else(|| model(&vehicle.name))),
        role: actor.and_then(role),
        fix: actor.and_then(fix),
        goal: actor.and_then(goal),
        seat: actor
            .and_then(|actor| short_label(&actor.state.as_ref()?.seat_name.replace('_', " "))),
        speed: speed(flight),
        hydrogen: tank(vehicle, flight.map(|flight| flight.hydrogen_fuel)),
        quantum: tank(vehicle, flight.and_then(|flight| flight.quantum_fuel)),
        hull: vehicle.and_then(|vehicle| fuel(vehicle.health)),
        shields: vehicle.and_then(|vehicle| fuel(Some(vehicle.shields.as_ref()?.level))),
        boost: flight.and_then(|flight| fuel(Some(flight.boost.as_ref()?.reserves))),
        heading: within(flight.and_then(|flight| flight.heading), 0., 360.)
            .map(|heading| heading.rem_euclid(360.)),
        radar_altitude: flight.and_then(|flight| within(flight.radar_altitude, 0., 100_000_000.)),
        // The game sends f32::MAX when it has no altitude.
        altitude: flight.and_then(|flight| within(flight.altitude, -1e7, 1e9)),
        vertical_speed: flight.and_then(|flight| within(flight.vertical_speed, -1e5, 1e5)),
        g_load: flight.and_then(|flight| {
            let gauge = flight.g_meter.as_ref()?;
            within(Some(gauge.current), -100., 100.)
        }),
        g_limit: flight.and_then(|flight| {
            let gauge = flight.g_meter.as_ref()?;
            within(Some(gauge.max), 0.1, 100.)
        }),
        air_density: flight.and_then(|flight| within(flight.atmospheric_density, 0., 1000.)),
        boost_engaged: flight
            .and_then(|flight| flight.boost.as_ref())
            .is_some_and(|boost| boost.engaged),
        boost_critical: flight
            .and_then(|flight| flight.boost.as_ref())
            .is_some_and(|boost| boost.critical),
        crew_health: health(actor),
        oxygen: vitals.and_then(|vitals| gauge(vitals.oxygen.as_ref())),
        hunger: vitals.and_then(|vitals| gauge(vitals.hunger.as_ref())),
        thirst: vitals.and_then(|vitals| gauge(vitals.thirst.as_ref())),
        breathable: actor
            .and_then(|actor| actor.environment.as_ref())
            .map(|environment| environment.breathable_atmosphere),
        ..Default::default()
    };
    if let Some(vehicle) = vehicle {
        ship.kind = match vehicle.r#type {
            2 => Some("Ground"),
            3 => Some("Gravlev"),
            4 => Some("Boat"),
            _ => None,
        };
        ship.lights = vehicle.lights_enabled;
        ship.jump = vehicle
            .quantum_travel
            .as_ref()
            .filter(|jump| jump.state == TRAVELING)
            .map(|jump| Jump {
                to: jump
                    .destination
                    .as_ref()
                    .map(|to| to.id.chars().take(120).collect())
                    .filter(|to: &String| !to.is_empty()),
                eta: within(jump.eta_seconds, 0., 86_400.),
                left: jump
                    .remaining_distance_m
                    .filter(|left| (0. ..=1e13).contains(left)),
            });
        if let Some(doors) = &vehicle.doors {
            ship.doors_open = match doors.open {
                1 => Some(true),
                2 => Some(false),
                _ => None,
            };
            ship.doors_locked = match doors.lock {
                1 => Some(false),
                2 => Some(true),
                _ => None,
            };
        }
        if let Some(mode) = &vehicle.master_mode {
            ship.mode = match mode.mode {
                1 => Some("NAV"),
                2 => Some("SCM"),
                3 => Some("Stealth"),
                _ => None,
            };
            ship.spooled = mode.spooled;
        }
        if let Some(shields) = &vehicle.shields {
            ship.shield_faces = shields
                .faces
                .iter()
                // Never drop one: the place in the list says which face it is.
                .map(|face| fuel(Some(face.clamp(0., 1.))).unwrap_or(0.))
                .collect();
        }
        if let Some(lights) = &vehicle.annunciators {
            ship.annunciators = [
                ("PWR", lights.pwr),
                ("WPN", lights.wpn),
                ("THR", lights.thr),
                ("SHLD", lights.shld),
                ("COOL", lights.cool),
                ("QDRV", lights.qdrv),
                ("RADR", lights.radr),
                ("PROX", lights.prox),
                ("HIT", lights.hit),
                ("MISL", lights.misl),
            ]
            .into_iter()
            .filter(|(_, state)| (1..=6).contains(state))
            .collect();
        }
        if let Some(power) = &vehicle.power {
            ship.shields_off = !power.shield_generators;
            ship.power_off = [
                ("PLANT", power.powerplants),
                ("ENG", power.engines),
                ("WPN", power.weapons),
                ("COOL", power.coolers),
                ("LIFE", power.life_support),
                ("SENS", power.sensors),
                ("SHLD", power.shield_generators),
            ]
            .into_iter()
            .filter(|(_, on)| !on)
            .map(|(name, _)| name)
            .collect();
        }
        if let Some(flight) = &vehicle.flight {
            if let Some(state) = &flight.state {
                ship.landed = state.landed;
                ship.gear = deployment(state.gear);
                ship.vtol = deployment(state.vtol);
            }
            if let Some(settings) = &flight.settings {
                let off = |toggle: &Option<wire::Toggle>| {
                    toggle
                        .as_ref()
                        .is_some_and(|toggle| toggle.enabled && !toggle.active)
                };
                ship.decoupled = off(&settings.coupled);
                ship.g_safe_off = off(&settings.g_safe);
                ship.esp_off = off(&settings.esp);
                ship.cruise = settings.cruise.as_ref().is_some_and(|toggle| toggle.active);
            }
        }
    }
    if let Some(weapons) = weapons {
        ship.preset = short_label(&weapons.preset_name);
        let active = weapons.weapons.iter().filter(|weapon| weapon.in_preset);
        let total = active.clone().count();
        ship.guns_ready =
            (total > 0).then(|| (active.filter(|weapon| weapon.ready).count(), total));
        // One entry per launcher: a ship may have several of a kind.
        let remaining = |kind| {
            let pods = weapons.countermeasures.iter();
            pods.filter(|item| item.kind == kind)
                .map(|item| item.remaining)
                .reduce(u32::saturating_add)
        };
        ship.decoys = remaining(1);
        ship.noise = remaining(2);
    }
    ship
}

fn actor_hud(actor: &ActorFrame, activity: Option<Locomotion>) -> ActorHud {
    let gravity = actor
        .vitals
        .as_ref()
        .and_then(|vitals| within(Some(vitals.gravity), 0., 100.));
    let pressure = actor
        .vitals
        .as_ref()
        .and_then(|vitals| within(Some(vitals.pressure), 0., 1000.));
    ActorHud {
        gravity,
        pressure,
        fix: fix(actor),
        goal: goal(actor),
        ..actor_hud_base(actor, activity)
    }
}

fn actor_hud_base(actor: &ActorFrame, activity: Option<Locomotion>) -> ActorHud {
    let vitals = actor.vitals.as_ref();
    let environment = actor.environment.as_ref();
    ActorHud {
        activity: match activity {
            Some(Locomotion::OnFoot) => "On foot",
            Some(Locomotion::Eva) => "EVA",
            _ => "Vitals",
        },
        health: vitals.and_then(|vitals| gauge(vitals.health.as_ref())),
        oxygen: vitals.and_then(|vitals| gauge(vitals.oxygen.as_ref())),
        hunger: vitals.and_then(|vitals| gauge(vitals.hunger.as_ref())),
        thirst: vitals.and_then(|vitals| gauge(vitals.thirst.as_ref())),
        temperature: vitals
            .and_then(|vitals| within(Some(vitals.body_temperature.as_ref()?.current), 0., 100.)),
        heart_rate: vitals.and_then(|vitals| within(vitals.heart_rate, 1., 300.)),
        outside_temperature: environment
            .and_then(|environment| within(Some(environment.external_temperature), -275., 5000.)),
        radiation: environment.and_then(|environment| {
            within(Some(environment.ambient_radiation_rate), 0., 1e9).filter(|rate| *rate > 0.)
        }),
        breathable: environment.map(|environment| environment.breathable_atmosphere),
        intoxication: vitals
            .map(|vitals| vitals.intoxication_level)
            .filter(|level| *level > 0),
        ..Default::default()
    }
}

fn life(events: &EventsFrame) -> Option<&'static str> {
    match events
        .events
        .iter()
        .rev()
        .map(|event| event.r#type)
        .find(|kind| [SPAWN, DEAD, RESPAWN, DOWNED].contains(kind))?
    {
        DEAD => Some("Dead"),
        DOWNED => Some("Downed"),
        _ => None,
    }
}

fn health(actor: Option<&ActorFrame>) -> Option<f32> {
    gauge(actor?.vitals.as_ref()?.health.as_ref())
}

fn role(actor: &ActorFrame) -> Option<&'static str> {
    match actor.state.as_ref()?.crew_role {
        1 => Some("Pilot"),
        2 => Some("Gunner"),
        3 => Some("Crew"),
        _ => None,
    }
}

fn locomotion(actor: &ActorFrame) -> Option<Locomotion> {
    let state = actor.state.as_ref()?.locomotion();
    (state != Locomotion::Unspecified).then_some(state)
}

fn flight_instruments(vehicle: Option<&VehicleState>) -> Option<&wire::FlightInstruments> {
    vehicle?.flight.as_ref()?.instruments.as_ref()
}

fn within(value: Option<f32>, min: f32, max: f32) -> Option<f32> {
    value.filter(|value| (min..=max).contains(value))
}

fn speed(flight: Option<&wire::FlightInstruments>) -> Option<f32> {
    within(flight.map(|flight| flight.speed), 0., 100_000.).map(f32::round)
}

#[derive(Clone, Default)]
pub struct GameState {
    actor: Option<(ActorFrame, Instant)>,
    vehicle: Option<(VehicleState, Instant)>,
    sections: BTreeMap<u32, (Bytes, Instant)>,
    /// The newest frame as it came, only ever read by `panel`.
    raw: Option<(Bytes, Instant)>,
    /// Last DOWNED/DEAD event and the health it happened at. Events fire once, so this sticks.
    life: Option<(i32, Option<f32>)>,
    /// The game refused the passphrase.
    pub denied: bool,
    /// The game took the passphrase, whether or not it has anything to send yet (it hasn't in the main menu).
    pub accepted: bool,
    pub(crate) situation: Situation,
    track: crate::track::Track,
    goal: Option<Goal>,
}

impl GameState {
    pub(crate) fn downed(&self) -> bool {
        self.life.is_some_and(|(kind, _)| kind == DOWNED)
    }

    pub(crate) fn apply(&mut self, mut frame: TelemetryStreamResponse, now: Instant) {
        let fix = self.track.update(&frame, now);
        if let Some(actor) = &mut frame.actor {
            actor.fix = fix;
            actor.goal = self
                .goal
                .clone()
                .map(|Goal { id, name }| wire::Goal { id, name });
        }
        let health_now = health(frame.actor.as_ref())
            .or_else(|| health(self.actor.as_ref().map(|(actor, _)| actor)));
        let events = frame.events.iter().flat_map(|frame| &frame.events);
        let mut happened = false;
        for event in events {
            match event.r#type {
                DEAD | DOWNED => self.life = Some((event.r#type, health_now)),
                SPAWN | RESPAWN | ENTER_SEAT | LEAVE_SEAT => self.life = None,
                _ => continue,
            }
            happened = true;
        }
        // ponytail: the API has no "revived" event, so a health rise after DOWNED/DEAD clears it.
        // Unverified in game; swap for a real event if CIG adds one.
        if !happened
            && let Some((_, Some(at))) = self.life
            && health_now.is_some_and(|health| health > at)
        {
            self.life = None;
        }
        let previous = self.actor.as_ref().and_then(|(actor, _)| locomotion(actor));
        let next = frame.actor.as_ref().and_then(locomotion);
        let changed_seat = previous
            .zip(next)
            .is_some_and(|(old, new)| (old == Locomotion::Seated) != (new == Locomotion::Seated));
        if changed_seat {
            self.vehicle = None;
            self.sections.remove(&VEHICLE_SECTION);
            self.sections.remove(&WEAPONS_SECTION);
        }
        if let Some(vehicle) = frame.vehicle.as_ref() {
            let previous_model = self.vehicle.as_ref().map(|(state, _)| &state.class_name);
            let next_model = vehicle.state.as_ref().map(|state| &state.class_name);
            if previous_model != next_model {
                self.sections.remove(&WEAPONS_SECTION);
            }
        }
        self.situation.apply(&frame);
        self.sections.retain(|_, (_, at)| now - *at < STALE);
        self.sections
            .extend(sections(&frame).map(|(tag, bytes)| (tag, (Bytes::from(bytes), now))));
        if let Some(actor) = frame.actor {
            self.actor = Some((actor, now));
        }
        if let Some(vehicle) = frame.vehicle {
            self.vehicle = vehicle.state.map(|state| (state, now));
        }
        self.situation.vehicle = self
            .vehicle
            .as_ref()
            .map(|(state, _)| (state.name.clone(), state.class_name.clone()));
        if self
            .sections
            .values()
            .map(|(bytes, _)| bytes.len())
            .sum::<usize>()
            > MAX_SNAPSHOT
        {
            // shortcut: fall back to the display reading if a future game update exceeds the snapshot cap.
            self.sections.clear();
        }
    }

    /// Everything in the newest frame. Stays on this PC and the player's own devices.
    pub fn panel(&self, now: Instant) -> Option<panel::Frame> {
        let (raw, _) = self.raw.as_ref().filter(|(_, at)| now - *at < STALE)?;
        panel::Frame::decode(raw.clone()).ok()
    }

    /// The snapshot split by top-level field, so a sender can relay only what changed.
    pub fn raw_sections(&self, now: Instant) -> Sections {
        let mut sections: Sections = self
            .sections
            .iter()
            .filter(|(_, (_, at))| now - *at < STALE)
            .map(|(tag, (bytes, _))| (*tag, bytes.clone()))
            .collect();
        if sections.is_empty() {
            return sections;
        }
        if let Some((kind, _)) = self.life {
            // Wingmates decode the relayed snapshot, so the sticky state travels as a synthetic event.
            let event = wire::TelemetryStreamResponse {
                events: Some(EventsFrame {
                    events: vec![GameEvent { r#type: kind }],
                }),
                ..Default::default()
            };
            sections.insert(EVENTS_SECTION, event.encode_to_vec().into());
        }
        sections
    }

    pub fn raw_snapshot(&self, now: Instant) -> Option<Bytes> {
        let sections = self.raw_sections(now);
        (!sections.is_empty()).then(|| join(&sections))
    }

    pub fn has_telemetry(&self, now: Instant) -> bool {
        self.sections.values().any(|(_, at)| now - *at < STALE) || self.snapshot(now).is_some()
    }

    pub fn hud(&self, now: Instant) -> Option<HudTelemetry> {
        self.raw_snapshot(now)
            .and_then(|snapshot| HudTelemetry::from_snapshot(&snapshot))
            .or_else(|| self.snapshot(now).as_ref().map(HudTelemetry::from_reading))
    }

    pub fn snapshot(&self, now: Instant) -> Option<Reading> {
        let actor = self
            .actor
            .as_ref()
            .filter(|(_, at)| now - *at < STALE)
            .map(|(actor, _)| actor);
        let seated = !matches!(
            actor.and_then(locomotion),
            Some(Locomotion::OnFoot | Locomotion::Eva)
        );
        let vehicle = self
            .vehicle
            .as_ref()
            .filter(|(_, at)| seated && now - *at < STALE)
            .map(|(vehicle, _)| vehicle);
        let instruments = flight_instruments(vehicle);
        let vitals = actor.and_then(|actor| actor.vitals.as_ref());

        let reading = Reading {
            ship_model: vehicle.and_then(|vehicle| model(&vehicle.class_name)),
            speed_mps: speed(instruments),
            hydrogen_pct: tank(vehicle, instruments.map(|flight| flight.hydrogen_fuel)),
            quantum_pct: tank(vehicle, instruments.and_then(|flight| flight.quantum_fuel)),
            health_pct: vitals.and_then(|vitals| gauge(vitals.health.as_ref())),
            oxygen_pct: vitals.and_then(|vitals| gauge(vitals.oxygen.as_ref())),
        };
        (reading != Reading::default()).then_some(reading)
    }
}

fn model(raw: &str) -> Option<String> {
    if let Some(name) = crate::strings::class_name(raw) {
        return short_label(name);
    }
    let (_, name) = raw.split_once('_').unwrap_or(("", raw));
    short_label(&name.replace('_', " "))
}

fn short_label(raw: &str) -> Option<String> {
    let name: String = raw
        .trim()
        .chars()
        .filter(|character| !character.is_control())
        .take(40)
        .collect();
    (!name.is_empty()).then_some(name)
}

fn fuel(fraction: Option<f32>) -> Option<f32> {
    fraction
        .filter(|value| (0. ..=1.).contains(value))
        .map(|value| (value * 100.).round())
}

/// A fuel tank in percent. With the ship powered down the gauges read 0 whatever is in the tanks: that is no reading.
fn tank(vehicle: Option<&wire::VehicleState>, fraction: Option<f32>) -> Option<f32> {
    let power = vehicle.and_then(|vehicle| vehicle.power.as_ref());
    let off = power.is_some_and(|power| !power.powerplants || !power.engines);
    fuel(fraction).filter(|percent| *percent > 0. || !off)
}

fn gauge(gauge: Option<&Gauge>) -> Option<f32> {
    let gauge = gauge?;
    (gauge.max.is_finite() && gauge.max > 0. && gauge.current.is_finite())
        .then(|| (gauge.current / gauge.max * 100.).clamp(0., 100.).round())
}

/// Where the game listens. The override is for a preview server beside a live game.
pub fn endpoint() -> String {
    std::env::var("STARWING_GAME").unwrap_or(GAME_ENDPOINT.into())
}

/// Whether something answers on the game's telemetry port, which it opens with Game Telemetry on. Sends nothing.
pub fn listening() -> bool {
    let endpoint = endpoint();
    endpoint
        .trim_start_matches("http://")
        .parse()
        .is_ok_and(|address| {
            std::net::TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_ok()
        })
}

/// Reads the game's feed with the passphrase from the game's options, reconnecting when it changes.
/// `anchors`: exact places the player found out by hand; positions are worked out from the newest.
/// `goals`: where they say they're headed.
pub async fn collect(
    output: watch::Sender<GameState>,
    mut passphrase: watch::Receiver<String>,
    mut anchors: watch::Receiver<String>,
    goals: watch::Receiver<Option<Goal>>,
) {
    let endpoint = endpoint();
    loop {
        let key = passphrase.borrow_and_update().trim().to_owned();
        // The game refuses everything without one, and bursts of wrong ones lock out other tools.
        let changed = tokio::select! {
            changed = passphrase.changed() => changed,
            () = follow(&endpoint, &key, &output, &mut anchors, &goals), if !key.is_empty() => Ok(()),
        };
        if changed.is_err() {
            return;
        }
        output.send_replace(GameState::default());
    }
}

pub(crate) async fn follow(
    endpoint: &str,
    passphrase: &str,
    output: &watch::Sender<GameState>,
    anchors: &mut watch::Receiver<String>,
    goals: &watch::Receiver<Option<Goal>>,
) {
    let mut retry = Duration::from_secs(1);
    loop {
        let mut state = GameState::default();
        let error = match game_stream(endpoint, passphrase).await {
            Ok(mut stream) => loop {
                // An open stream proves nothing yet: a refusal may come right after it. A frame does, and so
                // does a stream that stays open without one (main menu).
                let wait = if state.accepted { 10 } else { 2 };
                match timeout(Duration::from_secs(wait), stream.message()).await {
                    Err(_) if !state.accepted => {
                        state.accepted = true;
                        output.send_replace(state.clone());
                    }
                    Ok(Ok(Some(Both(frame, raw)))) => {
                        state.accepted = true;
                        retry = Duration::from_secs(1);
                        if anchors.has_changed().unwrap_or(false) {
                            state.track.anchor(anchors.borrow_and_update().clone());
                        }
                        state.goal.clone_from(&goals.borrow());
                        state.apply(frame, Instant::now());
                        state.raw = Some((raw, Instant::now()));
                        output.send_replace(state.clone());
                    }
                    Ok(Err(status)) => break Some(status),
                    _ => break None,
                }
            },
            Err(error) => error.downcast::<tonic::Status>().ok().map(|status| *status),
        };
        // Regenerating the passphrase in game closes the stream with this too.
        output.send_replace(GameState {
            denied: error.is_some_and(|status| status.code() == tonic::Code::Unauthenticated),
            ..Default::default()
        });
        sleep(retry).await;
        retry = (retry * 2).min(Duration::from_secs(5));
    }
}

type Failure = Box<dyn std::error::Error + Send + Sync>;

pub(crate) async fn connect(
    endpoint: &str,
) -> Result<tonic::client::Grpc<tonic::transport::Channel>, Failure> {
    let channel = tonic::transport::Endpoint::from_shared(endpoint.to_owned())?
        .connect_timeout(Duration::from_secs(3))
        .connect()
        .await?;
    Ok(tonic::client::Grpc::new(channel).max_decoding_message_size(MAX_SNAPSHOT))
}

/// `message` with the passphrase every call has to carry.
pub(crate) fn request<T>(passphrase: &str, message: T) -> Result<tonic::Request<T>, Failure> {
    let mut request = tonic::Request::new(message);
    request
        .metadata_mut()
        .insert("authorization", format!("Bearer {passphrase}").parse()?);
    Ok(request)
}

/// One frame twice: the part others may get, and the bytes it came as.
pub(crate) struct Both(pub TelemetryStreamResponse, pub Bytes);

#[derive(Default)]
struct BothCodec;

impl tonic::codec::Codec for BothCodec {
    type Encode = TelemetryStreamRequest;
    type Decode = Both;
    type Encoder = tonic_prost::ProstEncoder<TelemetryStreamRequest>;
    type Decoder = Self;

    fn encoder(&mut self) -> Self::Encoder {
        Default::default()
    }

    fn decoder(&mut self) -> Self {
        Self
    }
}

impl tonic::codec::Decoder for BothCodec {
    type Item = Both;
    type Error = tonic::Status;

    fn decode(
        &mut self,
        buffer: &mut tonic::codec::DecodeBuf<'_>,
    ) -> Result<Option<Both>, tonic::Status> {
        let raw = buffer.copy_to_bytes(buffer.remaining());
        let frame = TelemetryStreamResponse::decode(raw.clone())
            .map_err(|error| tonic::Status::internal(error.to_string()))?;
        Ok(Some(Both(frame, raw)))
    }
}

async fn game_stream(endpoint: &str, passphrase: &str) -> Result<tonic::Streaming<Both>, Failure> {
    let mut client = connect(endpoint).await?;
    let request = request(passphrase, TelemetryStreamRequest {})?;
    let response = timeout(Duration::from_secs(5), async {
        client
            .ready()
            .await
            .map_err(|_| tonic::Status::unavailable("Game telemetry is unavailable"))?;
        client
            .server_streaming(
                request,
                tonic::codegen::http::uri::PathAndQuery::from_static(
                    "/sc.game.telemetry.v1.GameTelemetryService/TelemetryStream",
                ),
                BothCodec,
            )
            .await
    })
    .await??;
    Ok(response.into_inner())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    #[test]
    fn coarse_hides_jitter_a_wingmate_cannot_see() {
        let ship = |speed, altitude, heading| {
            HudTelemetry::Ship(ShipHud {
                speed: Some(speed),
                altitude: Some(altitude),
                heading: Some(heading),
                ..Default::default()
            })
            .coarse()
        };
        assert_eq!(ship(214.2, 1841., 47.3), ship(213.9, 1838., 46.8));
        assert_ne!(ship(214., 1840., 47.), ship(216., 1840., 47.));
        assert_ne!(ship(214., 1840., 47.), ship(214., 1860., 47.));
    }

    #[test]
    fn wingmates_get_the_goal_you_set() {
        let now = Instant::now();
        let mut state = GameState {
            goal: Some(Goal {
                id: "stanton1_lorville".into(),
                name: "Lorville".into(),
            }),
            ..Default::default()
        };
        let mut told = || {
            let frame = TelemetryStreamResponse {
                actor: Some(ActorFrame {
                    state: Some(ActorState {
                        locomotion: Locomotion::OnFoot as i32,
                        ..Default::default()
                    }),
                    ..Default::default()
                }),
                ..Default::default()
            };
            state.apply(frame, now);
            let sent = HudTelemetry::from_snapshot(&state.raw_snapshot(now).unwrap());
            state.goal = None;
            match sent {
                Some(HudTelemetry::Actor(actor)) => actor.goal.map(|goal| goal.name),
                _ => unreachable!(),
            }
        };
        assert_eq!(told().as_deref(), Some("Lorville"));
        assert_eq!(told(), None);
    }

    #[test]
    fn a_jump_is_relayed_only_while_under_way() {
        let hud = |state, eta| {
            let mut game = GameState::default();
            let now = Instant::now();
            game.apply(
                TelemetryStreamResponse {
                    vehicle: Some(wire::VehicleFrame {
                        state: Some(VehicleState {
                            class_name: "MISC_Prospector".into(),
                            quantum_travel: Some(wire::QuantumTravel {
                                state,
                                destination: Some(wire::LocationName {
                                    id: "Stanton1_Lorville".into(),
                                    display_name: "Lorville".into(),
                                }),
                                eta_seconds: Some(eta),
                                remaining_distance_m: Some(2e9),
                            }),
                            ..Default::default()
                        }),
                    }),
                    ..Default::default()
                },
                now,
            );
            let raw = game.raw_snapshot(now).unwrap();
            let sent = TelemetryStreamResponse::decode(raw.clone()).unwrap();
            let jump = sent.vehicle.unwrap().state.unwrap().quantum_travel;
            assert!(jump.is_none_or(|jump| jump.destination.unwrap().display_name.is_empty()));
            HudTelemetry::from_snapshot(&raw).unwrap()
        };
        let HudTelemetry::Ship(ship) = hud(TRAVELING, 93.) else {
            panic!("expected ship telemetry");
        };
        let jump = ship.jump.unwrap();
        assert_eq!(jump.to.as_deref(), Some("Stanton1_Lorville"));
        assert_eq!((jump.eta, jump.left), (Some(93.), Some(2e9)));
        assert!(matches!(hud(3, 93.), HudTelemetry::Ship(ship) if ship.jump.is_none()));
        assert_eq!(hud(TRAVELING, 93.).coarse(), hud(TRAVELING, 88.).coarse());
        assert_ne!(hud(TRAVELING, 93.).coarse(), hud(TRAVELING, 80.).coarse());
    }

    /// `cargo test raw_vehicle -- --ignored --nocapture` with the game running prints what it
    /// sends for hull and shields, before any clamping.
    #[tokio::test]
    #[ignore]
    async fn raw_vehicle() {
        let endpoint = std::env::var("STARWING_GAME").unwrap_or(GAME_ENDPOINT.into());
        let passphrase = std::env::var("STARWING_PASSPHRASE").expect("STARWING_PASSPHRASE");
        let mut stream = game_stream(&endpoint, &passphrase)
            .await
            .expect("game telemetry on :2942");
        for _ in 0..20 {
            let Ok(Some(Both(frame, _))) = stream.message().await else {
                break;
            };
            if let Some(state) = frame.vehicle.and_then(|vehicle| vehicle.state) {
                println!(
                    "{} health={:?} shields={:?}",
                    state.class_name, state.health, state.shields
                );
            }
        }
    }
    /// `STARWING_PASSPHRASE=… cargo test dump_frame -- --ignored --nocapture` prints where the
    /// game says you are, what you track and your shard, a few times over a minute.
    #[tokio::test]
    #[ignore]
    async fn dump_frame() {
        let endpoint = std::env::var("STARWING_GAME").unwrap_or(GAME_ENDPOINT.into());
        let passphrase = std::env::var("STARWING_PASSPHRASE").expect("STARWING_PASSPHRASE");
        let mut stream = game_stream(&endpoint, &passphrase)
            .await
            .expect("game telemetry on :2942");
        let mut last = String::new();
        for _ in 0..100 {
            let Ok(Some(Both(frame, _))) = stream.message().await else {
                break;
            };
            let mut situation = Situation::default();
            situation.apply(&frame);
            println!(
                "ping {:?} server fps {:?}",
                situation.ping_ms, situation.server_fps
            );
            let state = frame.actor.and_then(|actor| actor.state);
            let quantum = frame
                .vehicle
                .and_then(|vehicle| vehicle.state?.quantum_travel);
            let text = format!(
                "{:#?}\n{quantum:#?}\n{:#?}",
                state.map(|s| (
                    s.location,
                    s.tracked_contract.and_then(|c| c.details),
                    s.crime_stat
                )),
                frame.game.and_then(|game| game.debug?.shard_id),
            );
            if text != last {
                println!("{text}");
                last = text;
            }
        }
    }
    use tokio_stream::wrappers::TcpListenerStream;
    use wire::{
        ActorState, ActorVitals, Countermeasure, FlightInstruments, Shields, VehicleFlight,
        VehicleFrame, WeaponStatus, WeaponsFrame,
        game_telemetry_service_server::{GameTelemetryService, GameTelemetryServiceServer},
    };

    struct Fixture;

    #[tonic::async_trait]
    impl GameTelemetryService for Fixture {
        type TelemetryStreamStream =
            tokio_stream::Iter<std::vec::IntoIter<Result<TelemetryStreamResponse, tonic::Status>>>;

        async fn telemetry_stream(
            &self,
            request: tonic::Request<TelemetryStreamRequest>,
        ) -> Result<tonic::Response<Self::TelemetryStreamStream>, tonic::Status> {
            if request
                .metadata()
                .get("authorization")
                .map(|v| v.as_bytes())
                != Some(b"Bearer one-two-three")
            {
                return Err(tonic::Status::unauthenticated("passphrase"));
            }
            let actor = ActorFrame {
                vitals: Some(ActorVitals {
                    health: Some(Gauge {
                        current: 0.,
                        max: 100.,
                    }),
                    oxygen: None,
                    ..Default::default()
                }),
                state: Some(ActorState {
                    locomotion: Locomotion::Seated as i32,
                    crew_role: 1,
                    ..Default::default()
                }),
                ..Default::default()
            };
            let vehicle = VehicleFrame {
                state: Some(VehicleState {
                    class_name: "MISC_Prospector".into(),
                    flight: Some(VehicleFlight {
                        instruments: Some(FlightInstruments {
                            speed: 0.,
                            hydrogen_fuel: 0.71,
                            quantum_fuel: Some(0.5),
                            heading: Some(12.),
                            radar_altitude: Some(45.),
                            ..Default::default()
                        }),
                        ..Default::default()
                    }),
                    health: Some(0.84),
                    shields: Some(Shields {
                        level: 0.47,
                        faces: vec![1., 0.5, 0., 0.25],
                    }),
                    ..Default::default()
                }),
            };
            Ok(tonic::Response::new(tokio_stream::iter(vec![
                Ok(TelemetryStreamResponse {
                    actor: Some(actor),
                    ..Default::default()
                }),
                Ok(TelemetryStreamResponse {
                    vehicle: Some(vehicle),
                    weapons: Some(WeaponsFrame {
                        preset_name: "Group 1".into(),
                        weapons: vec![
                            WeaponStatus {
                                ready: true,
                                in_preset: true,
                            },
                            WeaponStatus {
                                ready: false,
                                in_preset: true,
                            },
                            WeaponStatus {
                                ready: true,
                                in_preset: false,
                            },
                        ],
                        countermeasures: vec![
                            Countermeasure {
                                kind: 1,
                                remaining: 0,
                            },
                            Countermeasure {
                                kind: 2,
                                remaining: 2,
                            },
                            Countermeasure {
                                kind: 2,
                                remaining: 3,
                            },
                        ],
                    }),
                    ..Default::default()
                }),
                Ok(TelemetryStreamResponse {
                    actor: Some(ActorFrame {
                        vitals: Some(ActorVitals {
                            hunger: Some(Gauge {
                                current: 70.,
                                max: 100.,
                            }),
                            thirst: Some(Gauge {
                                current: 0.,
                                max: 100.,
                            }),
                            heart_rate: Some(69.),
                            ..Default::default()
                        }),
                        state: Some(ActorState {
                            locomotion: Locomotion::OnFoot as i32,
                            crew_role: 0,
                            ..Default::default()
                        }),
                        ..Default::default()
                    }),
                    ..Default::default()
                }),
            ])))
        }

        async fn trigger_game_action(
            &self,
            _: tonic::Request<wire::TriggerGameActionRequest>,
        ) -> Result<tonic::Response<wire::TriggerGameActionResponse>, tonic::Status> {
            Err(tonic::Status::unimplemented("not here"))
        }

        async fn list_triggerable_actions(
            &self,
            _: tonic::Request<wire::ListTriggerableActionsRequest>,
        ) -> Result<tonic::Response<wire::ListTriggerableActionsResponse>, tonic::Status> {
            Err(tonic::Status::unimplemented("not here"))
        }
    }

    /// aUEC (4) is private: `panel` reads it, what goes to wingmates doesn't have it.
    #[test]
    fn the_panel_sees_what_wingmates_do_not() {
        let state = [&[8, 1, 32][..], &[0xD2, 9]].concat();
        let actor = [&[18, state.len() as u8][..], &state].concat();
        let raw = Bytes::from([&[50, actor.len() as u8][..], &actor].concat());
        let now = Instant::now();
        let mut game = GameState::default();
        game.apply(TelemetryStreamResponse::decode(raw.clone()).unwrap(), now);
        game.raw = Some((raw, now));
        let own = game.panel(now).unwrap().actor.unwrap().state.unwrap();
        assert_eq!((own.locomotion, own.uec_balance), (1, 1234));
        assert!(game.panel(now + STALE).is_none());
        let sent = panel::Frame::decode(game.raw_snapshot(now).unwrap()).unwrap();
        assert_eq!(sent.actor.unwrap().state.unwrap().uec_balance, 0);
    }

    pub(crate) async fn fixture() -> (
        tokio::task::JoinHandle<Result<(), tonic::transport::Error>>,
        tonic::Streaming<Both>,
    ) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(
            tonic::transport::Server::builder()
                .add_service(GameTelemetryServiceServer::new(Fixture))
                .serve_with_incoming(TcpListenerStream::new(listener)),
        );
        let url = format!("http://{address}");
        let wrong = game_stream(&url, "wrong").await.err().unwrap();
        assert_eq!(
            wrong.downcast::<tonic::Status>().unwrap().code(),
            tonic::Code::Unauthenticated
        );
        let stream = game_stream(&url, "one-two-three").await.unwrap();
        (server, stream)
    }

    #[test]
    fn anyone_the_game_sends_is_shown() {
        for locomotion in [
            Locomotion::OnFoot,
            Locomotion::Eva,
            Locomotion::Seated,
            Locomotion::Unspecified,
        ] {
            let frame = TelemetryStreamResponse {
                actor: Some(ActorFrame {
                    state: Some(wire::ActorState {
                        locomotion: locomotion.into(),
                        ..Default::default()
                    }),
                    ..Default::default()
                }),
                ..Default::default()
            };
            assert!(
                HudTelemetry::from_snapshot(&frame.encode_to_vec()).is_some(),
                "{locomotion:?} without vitals"
            );
        }
        assert_eq!(HudTelemetry::from_snapshot(&[]), None);
    }

    #[test]
    fn seated_without_vehicle_data_shows_vitals() {
        let frame = TelemetryStreamResponse {
            actor: Some(ActorFrame {
                vitals: Some(ActorVitals {
                    health: Some(Gauge {
                        current: 80.,
                        max: 100.,
                    }),
                    ..Default::default()
                }),
                state: Some(ActorState {
                    locomotion: Locomotion::Seated as i32,
                    crew_role: 1,
                    ..Default::default()
                }),
                ..Default::default()
            }),
            ..Default::default()
        };
        let Some(HudTelemetry::Actor(actor)) = HudTelemetry::from_snapshot(&frame.encode_to_vec())
        else {
            panic!("expected vitals for a seated player without vehicle data");
        };
        assert!(actor.seated);
        assert_eq!(actor.activity, "Pilot");
        assert_eq!(actor.health, Some(80.));
    }

    #[test]
    fn life_events_stick_until_healed_or_respawned() {
        let frame = |health: Option<f32>, event: Option<i32>| TelemetryStreamResponse {
            actor: health.map(|current| ActorFrame {
                vitals: Some(ActorVitals {
                    health: Some(Gauge { current, max: 100. }),
                    ..Default::default()
                }),
                state: Some(ActorState {
                    locomotion: Locomotion::OnFoot as i32,
                    ..Default::default()
                }),
                ..Default::default()
            }),
            events: event.map(|kind| EventsFrame {
                events: vec![GameEvent { r#type: kind }],
            }),
            ..Default::default()
        };
        let life = |state: &GameState| match state.raw_snapshot(Instant::now()) {
            Some(bytes) => match HudTelemetry::from_snapshot(&bytes) {
                Some(HudTelemetry::Actor(actor)) => actor.life,
                other => panic!("expected actor, got {other:?}"),
            },
            None => panic!("expected a snapshot"),
        };
        let mut state = GameState::default();
        state.apply(frame(Some(40.), None), Instant::now());
        state.apply(frame(None, Some(DOWNED)), Instant::now());
        assert_eq!(life(&state), Some("Downed"));
        state.apply(frame(Some(40.), Some(99)), Instant::now());
        assert_eq!(life(&state), Some("Downed"));
        state.apply(frame(Some(55.), None), Instant::now());
        assert_eq!(life(&state), None);
        state.apply(frame(Some(0.), Some(DEAD)), Instant::now());
        state.apply(frame(Some(0.), None), Instant::now());
        assert_eq!(life(&state), Some("Dead"));
        state.apply(frame(Some(0.), Some(RESPAWN)), Instant::now());
        assert_eq!(life(&state), None);
    }

    #[test]
    fn relays_only_declared_fields_and_expires_them() {
        let mut state = GameState::default();
        let now = Instant::now();
        let actor = [0x32, 0x04, 0x12, 0x02, 0x08, 0x01];
        // Same actor with an aUEC balance (field 4), plus a top-level section we don't declare.
        let private = [
            0x32, 0x06, 0x12, 0x04, 0x08, 0x01, 0x20, 0x7f, 0x7a, 0x01, 0x02,
        ];
        state.apply(
            TelemetryStreamResponse::decode(private.as_slice()).unwrap(),
            now,
        );
        assert_eq!(state.raw_snapshot(now).unwrap(), actor.as_slice());
        assert!(state.raw_snapshot(now + STALE).is_none());
    }

    #[tokio::test]
    async fn reads_game_stream_and_expires_partial_frames() {
        let (server, mut stream) = fixture().await;
        let mut state = GameState::default();
        let now = Instant::now();
        state.apply(stream.message().await.unwrap().unwrap().0, now);
        state.apply(
            stream.message().await.unwrap().unwrap().0,
            now + Duration::from_secs(1),
        );
        let reading = state.snapshot(now + Duration::from_secs(2)).unwrap();
        assert_eq!(reading.ship_model.as_deref(), Some("Prospector"));
        assert_eq!(reading.health_pct, Some(0.));
        assert_eq!(reading.speed_mps, Some(0.));
        assert_eq!(reading.hydrogen_pct, Some(71.));
        assert_eq!(reading.quantum_pct, Some(50.));
        let Some(HudTelemetry::Ship(ship)) = state.hud(now + Duration::from_secs(2)) else {
            panic!("expected ship telemetry");
        };
        assert_eq!(ship.hull, Some(84.));
        assert_eq!(ship.shields, Some(47.));
        assert_eq!(ship.guns_ready, Some((1, 2)));
        assert_eq!(ship.decoys, Some(0));
        assert_eq!(ship.noise, Some(5));
        assert_eq!(ship.shield_faces, vec![100., 50., 0., 25.]);
        assert_eq!(state.snapshot(now + STALE).unwrap().health_pct, None);
        state.apply(stream.message().await.unwrap().unwrap().0, now + STALE);
        assert_eq!(state.snapshot(now + STALE), None);
        assert_eq!(state.snapshot(now + Duration::from_secs(4)), None);
        let Some(HudTelemetry::Actor(actor)) = state.hud(now + STALE) else {
            panic!("expected on-foot telemetry");
        };
        assert_eq!(actor.activity, "On foot");
        assert_eq!(actor.hunger, Some(70.));
        assert_eq!(actor.thirst, Some(0.));
        assert_eq!(actor.heart_rate, Some(69.));
        let saved = state.raw_snapshot(now + STALE).unwrap();
        let saved = TelemetryStreamResponse::decode(saved).unwrap();
        assert!(saved.vehicle.is_none() && saved.weapons.is_none());
        assert!(state.hud(now + STALE * 2).is_none());
        server.abort();
    }

    #[test]
    fn a_ship_powered_down_has_no_fuel_reading() {
        let ship = |on| wire::VehicleState {
            power: Some(wire::Power {
                powerplants: on,
                engines: on,
                ..Default::default()
            }),
            ..Default::default()
        };
        assert_eq!(super::tank(Some(&ship(false)), Some(0.)), None);
        assert_eq!(super::tank(Some(&ship(true)), Some(0.)), Some(0.));
        assert_eq!(super::tank(Some(&ship(false)), Some(0.4)), Some(40.));
    }
}
