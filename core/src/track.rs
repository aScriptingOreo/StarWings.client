//! Where you are on a planet or moon, worked out. The game's telemetry names places but gives no
//! coordinates, so this starts at the last named place and adds up the way flown since (heading and
//! speed over ground). An estimate that drifts until the game names the next place. A finished
//! quantum jump starts it over too: at its destination.
use crate::{
    game::{
        DEAD, RESPAWN, SPAWN, TRAVELING,
        wire::{GroundFix, Locomotion, TelemetryStreamResponse},
    },
    intel::ARRIVING,
};
use tokio::time::Instant;

/// Seconds without a frame while moving after which the way flown is unknown.
const GAP: f32 = 5.;

#[derive(Clone, Default)]
pub(crate) struct Track {
    /// The named places you're in, outermost first.
    path: Vec<String>,
    fix: Option<GroundFix>,
    at: Option<Instant>,
    /// Where the jump under way (or just over) goes, and whether it was about to arrive.
    bound: Option<(String, bool)>,
}

/// A spot with coordinates of its own (`groundCode`, `spaceCode` in ui/src/lib/map.js), not a named place.
fn exact(place: &str) -> bool {
    place.contains(['@', '~'])
}

impl Track {
    /// Starts over from an exact spot.
    pub(crate) fn anchor(&mut self, place: String) {
        if exact(&place) {
            self.fix = Some(GroundFix {
                place,
                ..Default::default()
            });
        }
    }

    /// Takes a frame in; the way since the last named place, once there is any.
    pub(crate) fn update(
        &mut self,
        frame: &TelemetryStreamResponse,
        now: Instant,
    ) -> Option<GroundFix> {
        let state = frame.actor.as_ref()?.state.as_ref()?;
        let seconds = self
            .at
            .replace(now)
            .map_or(0., |at| (now - at).as_secs_f32());
        let vehicle = frame
            .vehicle
            .as_ref()
            .and_then(|vehicle| vehicle.state.as_ref());

        let reborn = frame.events.iter().flat_map(|frame| &frame.events);
        let mut lost = reborn
            .into_iter()
            .any(|event| matches!(event.r#type, SPAWN | DEAD | RESPAWN));
        // Someone else is flying: the game says nothing about the way.
        lost |= state.locomotion == Locomotion::Seated as i32 && vehicle.is_none();
        if lost {
            self.bound = None;
        }
        let jump = vehicle
            .and_then(|vehicle| vehicle.quantum_travel.as_ref())
            .filter(|jump| jump.state == TRAVELING);
        if let Some(jump) = jump {
            let known = self.bound.take().map(|(place, _)| place);
            let place = jump
                .destination
                .as_ref()
                .map(|to| to.id.chars().take(120).collect());
            let arriving = jump.eta_seconds.is_some_and(|eta| eta <= ARRIVING);
            self.bound = place.or(known).map(|place| (place, arriving));
            lost = true;
        }
        if lost {
            // The next named place starts over, even if it's the one you were in.
            self.path.clear();
            self.fix = None;
            return None;
        }

        // Empty while the game doesn't know, which says nothing.
        let path: Vec<String> = state
            .location
            .iter()
            .flat_map(|location| &location.hierarchy)
            .map(|place| place.id.chars().take(120).collect())
            .collect();
        if let Some(place) = path.last() {
            // Fewer names than before: you left the place, and it's still what you came from.
            if self.path.is_empty() || !self.path.starts_with(&path) {
                // Out of a jump the game often names no more than the planet, but where it went is known.
                let arrived = self.bound.take().filter(|(_, arriving)| *arriving);
                self.fix = Some(GroundFix {
                    place: arrived.map_or_else(|| place.clone(), |(place, _)| place),
                    ..Default::default()
                });
            }
            self.path = path;
        }

        let fix = self.fix.as_mut()?;
        let flight = vehicle.and_then(|vehicle| vehicle.flight.as_ref());
        if let Some(instruments) = flight.and_then(|flight| flight.instruments.as_ref()) {
            let climb = instruments.vertical_speed.unwrap_or(0.);
            let speed = (instruments.speed.powi(2) - climb.powi(2)).max(0.).sqrt();
            let landed = flight
                .and_then(|flight| flight.state.as_ref())
                .is_some_and(|state| state.landed);
            if landed && self.path.last() == Some(&fix.place) {
                (fix.north, fix.east, fix.flown) = (0., 0., 0.);
            } else if !landed && speed.is_finite() && speed >= 1. {
                // Altitude only comes near a planet; away from one there's no ground to be over.
                let near = instruments
                    .altitude
                    .is_some_and(|altitude| altitude.abs() < 1e9);
                let heading = instruments.heading.filter(|heading| heading.is_finite());
                let Some(heading) = heading.filter(|_| near && seconds < GAP) else {
                    self.fix = None;
                    return None;
                };
                // ponytail: takes the nose for the direction of travel, and ground covered at altitude for
                // ground covered below. Strafing and long high flights drift; `flown` tells viewers how far to trust it.
                let way = speed * seconds;
                fix.north += way * heading.to_radians().cos();
                fix.east += way * heading.to_radians().sin();
                fix.flown += way;
            }
        }
        // At a named place there's nothing to add: that name travels anyway.
        let elsewhere = self.path.last() != Some(&fix.place);
        (fix.flown > 0. || elsewhere || exact(&fix.place)).then(|| fix.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::wire::*;
    use std::time::Duration;

    struct Flight {
        track: Track,
        now: Instant,
    }
    impl Flight {
        /// One second later: in these places, in a vehicle at this speed and heading.
        fn fly(&mut self, path: &[&str], speed: f32, heading: f32) -> Option<GroundFix> {
            self.step(path, Some((speed, heading, Some(500.))), 0)
        }
        fn step(
            &mut self,
            path: &[&str],
            flying: Option<(f32, f32, Option<f32>)>,
            state: i32,
        ) -> Option<GroundFix> {
            let jump = QuantumTravel {
                state,
                ..Default::default()
            };
            self.frame(path, flying, jump)
        }
        fn jump(&mut self, path: &[&str], jump: QuantumTravel) -> Option<GroundFix> {
            self.frame(path, Some((9e4, 0., None)), jump)
        }
        fn frame(
            &mut self,
            path: &[&str],
            flying: Option<(f32, f32, Option<f32>)>,
            jump: QuantumTravel,
        ) -> Option<GroundFix> {
            self.now += Duration::from_secs(1);
            let hierarchy = path
                .iter()
                .map(|id| LocationName {
                    id: (*id).into(),
                    ..Default::default()
                })
                .collect();
            let vehicle = flying.map(|(speed, heading, altitude)| VehicleState {
                flight: Some(VehicleFlight {
                    instruments: Some(FlightInstruments {
                        speed,
                        altitude,
                        heading: Some(heading),
                        ..Default::default()
                    }),
                    ..Default::default()
                }),
                quantum_travel: Some(jump),
                ..Default::default()
            });
            self.track.update(
                &TelemetryStreamResponse {
                    actor: Some(ActorFrame {
                        state: Some(ActorState {
                            locomotion: Locomotion::Seated as i32,
                            location: Some(ActorLocation {
                                hierarchy,
                                ..Default::default()
                            }),
                            ..Default::default()
                        }),
                        ..Default::default()
                    }),
                    vehicle: vehicle.map(|state| VehicleFrame { state: Some(state) }),
                    ..Default::default()
                },
                self.now,
            )
        }
    }

    #[test]
    fn adds_up_the_way_since_the_last_named_place() {
        const TOWN: &[&str] = &["Stanton", "Hurston", "Lorville"];
        const OPEN: &[&str] = &["Stanton", "Hurston"];
        let mut flight = Flight {
            track: Track::default(),
            now: Instant::now(),
        };
        assert_eq!(flight.fly(TOWN, 0., 0.), None);
        flight.fly(OPEN, 100., 0.);
        flight.fly(&[], 100., 90.); // the game doesn't know for a moment
        let fix = flight.fly(OPEN, 100., 90.).unwrap();
        assert_eq!(fix.place, "Lorville");
        assert!((fix.north - 100.).abs() < 0.1 && (fix.east - 200.).abs() < 0.1);
        assert_eq!(fix.flown, 300.);

        // The next named place starts over; coming back to one does too.
        let outpost: &[&str] = &["Stanton", "Hurston", "HDMS-Edmond"];
        let fix = flight.fly(outpost, 50., 180.).unwrap();
        assert_eq!((fix.place.as_str(), fix.flown), ("HDMS-Edmond", 50.));
        flight.fly(OPEN, 50., 180.);
        assert_eq!(flight.fly(outpost, 50., 180.).unwrap().flown, 50.);

        // An exact spot takes over, standing still too, until the game names another place.
        flight.track.anchor("stanton1@10.0000,20.0000".into());
        assert_eq!(flight.fly(outpost, 0., 0.).unwrap().flown, 0.);
        let fix = flight.fly(OPEN, 70., 0.).unwrap();
        assert_eq!(
            (fix.place.as_str(), fix.north),
            ("stanton1@10.0000,20.0000", 70.)
        );
        assert_eq!(flight.fly(outpost, 50., 0.).unwrap().place, "HDMS-Edmond");
        flight.track.anchor("Lorville".into());
        assert_eq!(flight.fly(outpost, 50., 0.).unwrap().place, "HDMS-Edmond");

        // Quantum travel, a passenger seat, deep space and a gap in the feed: unknown until the next place.
        assert_eq!(flight.step(OPEN, Some((9e4, 0., None)), TRAVELING), None);
        assert_eq!(flight.fly(OPEN, 100., 0.).unwrap().place, "Hurston");
        flight.fly(TOWN, 100., 0.);
        assert_eq!(flight.step(OPEN, None, 0), None);
        assert_eq!(flight.fly(OPEN, 100., 0.).unwrap().place, "Hurston");
        flight.fly(TOWN, 100., 0.);
        assert_eq!(flight.step(OPEN, Some((100., 0., None)), 0), None);
        flight.fly(outpost, 100., 0.);
        flight.now += Duration::from_secs(60);
        assert_eq!(flight.fly(OPEN, 100., 0.), None);
    }

    #[test]
    fn a_finished_jump_says_where_you_are() {
        const OPEN: &[&str] = &["Stanton", "Hurston"];
        let jump = |eta: f32| QuantumTravel {
            state: TRAVELING,
            destination: Some(LocationName {
                id: "HDMS-Edmond".into(),
                ..Default::default()
            }),
            eta_seconds: Some(eta),
            ..Default::default()
        };
        let after = |eta: f32| {
            let mut flight = Flight {
                track: Track::default(),
                now: Instant::now(),
            };
            flight.jump(OPEN, jump(90.));
            assert_eq!(flight.jump(OPEN, jump(eta)), None, "under way");
            let fix = flight.fly(OPEN, 0., 0.);
            (fix, flight.fly(OPEN, 100., 90.).unwrap())
        };
        let (fix, later) = after(1.);
        assert_eq!(fix.unwrap().place, "HDMS-Edmond");
        assert_eq!(
            (later.place.as_str(), later.east.round()),
            ("HDMS-Edmond", 100.)
        );
        let (fix, later) = after(40.);
        assert_eq!((fix, later.place.as_str()), (None, "Hurston"), "cut short");
    }
}
