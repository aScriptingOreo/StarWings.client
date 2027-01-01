//! What we know about you, for the card and the wing: the game's telemetry wins, `Game.log` fills
//! what it doesn't carry (monitored space, other accepted contracts, ship losses
//! and kills, disconnects) and stands in for the shard while the game's debug info is off.
use crate::{
    game::{GameState, Situation, TRAVELING},
    gamelog::{LogEvent, LogIntel, Mission},
};
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{sync::watch, time::Instant};

/// Ping and server FPS jitter every second, and each change is a message to the wing.
const SAMPLE: Duration = Duration::from_secs(30);
const MAX_EVENTS: usize = 20;
const MAX_MISSIONS: usize = 8;
/// An arrival is a travel that ended this close to its planned time; anything else was cut short.
pub(crate) const ARRIVING: f32 = 5.;

/// What outlives a frame: the last known place, and the previous state to spot changes in.
#[derive(Default)]
struct Tracker {
    location: Option<String>,
    /// The last place more exact than a star system: where a jump starts.
    near: Option<String>,
    /// The star system you're in.
    system: Option<String>,
    jurisdiction: Option<String>,
    armistice: Option<bool>,
    events: VecDeque<LogEvent>,
    crime: Option<(Option<String>, u32)>,
    downed: bool,
    /// Destination and whether the planned arrival was close, while traveling.
    travel: Option<(Option<String>, bool)>,
    sample: Option<Sample>,
    /// The shard telemetry names, and when it first did: stands in for the log's join time.
    shard: Option<(String, String)>,
}

struct Sample {
    ping: Option<u32>,
    fps: Option<u32>,
    shard: Option<String>,
    at: Instant,
}

fn clip(text: &str, max: usize) -> String {
    text.chars()
        .filter(|character| !character.is_control())
        .take(max)
        .collect()
}

/// The ship you are seated in, the same text on every crew member's PC. The game gives ships no id,
/// but the log names ship and owner of each channel you join, and telemetry says when you're in a
/// seat: together they do. The owner may be a stranger, so only a digest leaves the PC.
fn crew_key(channels: &[(String, String)], vehicle: Option<&(String, String)>) -> Option<String> {
    let (name, class) = vehicle?;
    let (_, owner) = channels.iter().rfind(|(ship, _)| ship == name)?;
    let digest = Sha256::digest(format!("{class} : {owner}"));
    Some(
        digest[..12]
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect(),
    )
}

/// UTC now, `2026-12-19T10:50:12.000Z`, like the log's own timestamps.
fn now_iso() -> String {
    ago_iso(Duration::ZERO)
}

/// `time` before now, in the same form: such times compare as text.
pub fn ago_iso(time: Duration) -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    iso(now.saturating_sub(time).as_millis() as i64)
}

fn iso(millis: i64) -> String {
    let (seconds, millis) = (millis.div_euclid(1000), millis.rem_euclid(1000));
    let (days, time) = (seconds.div_euclid(86_400), seconds.rem_euclid(86_400));
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{millis:03}Z",
        time / 3600,
        time / 60 % 60,
        time % 60
    )
}

impl Tracker {
    fn event(&mut self, kind: &str, text: String) {
        let at = now_iso();
        if self.events.len() == MAX_EVENTS {
            self.events.pop_front();
        }
        self.events.push_back(LogEvent {
            key: format!("{kind}:{at}"),
            at,
            kind: kind.into(),
            text,
            who: None,
        });
    }

    fn update(&mut self, game: &Situation, downed: bool, now: Instant) {
        let jumping = game
            .quantum
            .as_ref()
            .is_some_and(|quantum| quantum.state == TRAVELING);
        if let Some(location) = &game.location {
            if let Some(system) = location.hierarchy.first() {
                self.system = Some(clip(&system.id, 120));
            }
            if let Some(place) = location.hierarchy.last() {
                self.location = Some(clip(&place.id, 120));
                if location.hierarchy.len() > 1 && !jumping {
                    self.near.clone_from(&self.location);
                }
            }
            self.jurisdiction = location
                .jurisdiction
                .as_ref()
                .map(|law| clip(&law.display_name, 120));
            self.armistice = Some(location.armistice_zone);
            // CrimeStat is per jurisdiction: a different number across a border is no news.
            let crime = (self.jurisdiction.clone(), game.crime_stat);
            if let Some((law, before)) = &self.crime
                && *law == crime.0
                && *before < crime.1
            {
                self.event("crime", "CrimeStat increased".into());
            }
            self.crime = Some(crime);
        }
        if downed && !self.downed {
            self.event("down", "Incapacitated".into());
        }
        self.downed = downed;

        if let Some(quantum) = &game.quantum {
            if jumping {
                // Under way the game only names the system: the map draws the jump from where it began.
                if self.near.is_some() {
                    self.location.clone_from(&self.near);
                }
                let known = self.travel.take().and_then(|(destination, _)| destination);
                let destination = quantum.destination.as_ref().map(|to| clip(&to.id, 120));
                let arriving = quantum.eta_seconds.is_some_and(|eta| eta <= ARRIVING);
                self.travel = Some((destination.or(known), arriving));
            } else if let Some((destination, arrived)) = self.travel.take() {
                let says = game.location.as_ref();
                if says.is_none_or(|location| location.hierarchy.is_empty()) {
                    // Not where the jump began, whatever the game leaves out.
                    self.location.clone_from(&self.system);
                }
                if arrived && destination.is_none() {
                    // At a marker without a name: the next jump doesn't begin where this one did.
                    self.near = None;
                }
                let place = destination
                    .or_else(|| self.location.clone())
                    .filter(|_| arrived);
                if let Some(place) = place {
                    let name = crate::gamelog::place_name(&place);
                    self.event("qt_arrived", format!("Arrived at {name}"));
                    self.location = Some(place);
                    if self.location != self.system {
                        self.near.clone_from(&self.location);
                    }
                }
            }
        }

        // Kept while the feed is away, so a blip doesn't restart the clock.
        if let Some(shard) = &game.shard {
            let shard = clip(shard, 120);
            if self.shard.as_ref().is_none_or(|(known, _)| *known != shard) {
                self.shard = Some((shard, now_iso()));
            }
        }

        if let Some(last) = &self.sample
            && last.shard == game.shard
            && last.ping.is_some()
            && last.fps.is_some()
            && now - last.at < SAMPLE
        {
            return;
        }
        let round = |value: f32| {
            (value.is_finite() && value > 0.)
                .then(|| ((value / 5.).round() * 5.).min(10_000.) as u32)
        };
        let ping = game.ping_ms.and_then(round);
        let fps = game.server_fps.and_then(round);
        self.sample = Some(Sample {
            ping,
            fps,
            shard: game.shard.clone(),
            at: now,
        });
    }

    fn overlay(&self, log: &LogIntel, game: &Situation) -> LogIntel {
        let mut intel = log.clone();
        let presence = &mut intel.presence;
        if !game.player_name.is_empty() {
            presence.handle = Some(clip(&game.player_name, 120));
        }
        presence.location = self.location.clone().or(presence.location.take());
        presence.jurisdiction = self.jurisdiction.clone().or(presence.jurisdiction.take());
        presence.armistice = self.armistice.or(presence.armistice);
        if game.shard.is_some()
            && let Some((shard, since)) = &self.shard
            && (presence.shard.as_ref() != Some(shard) || presence.shard_since.is_none())
        {
            presence.shard = Some(shard.clone());
            presence.shard_since = Some(since.clone());
        }
        presence.crew_channel = crew_key(&log.channels, game.vehicle.as_ref());
        let destination = game.quantum.as_ref().and_then(|q| q.destination.as_ref());
        if let Some(to) = destination {
            presence.qt_destination = Some(clip(&to.id, 120));
        }
        if let Some(sample) = &self.sample {
            (presence.ping_ms, presence.server_fps) = (sample.ping, sample.fps);
        }
        if let Some(contract) = &game.contract {
            track(&mut intel.missions, contract);
        }
        intel.events.extend(self.events.iter().cloned());
        intel
    }
}

/// Puts the tracked contract first, with the game's objective. The log may know it already
/// (under its instance id, with HUD markup in the title).
fn track(missions: &mut Vec<Mission>, contract: &crate::game::wire::ContractDetails) {
    let plain = |text: &str| {
        let mut depth = 0;
        let kept: String = text
            .chars()
            .filter(|&c| {
                depth += i32::from(c == '<' || c == '[');
                let keep = depth == 0;
                depth -= i32::from((c == '>' || c == ']') && depth > 0);
                keep
            })
            .collect();
        kept.trim().to_lowercase()
    };
    let title = plain(&contract.title);
    if title.is_empty() {
        return;
    }
    let mut mission = match missions.iter().position(|m| plain(&m.title) == title) {
        Some(found) => missions.remove(found),
        None => Mission {
            id: clip(&contract.contract_id, 40),
            title: clip(&contract.title, 160),
            objective: None,
            accepted_at: None,
        },
    };
    if let Some(objective) = &contract.current_objective {
        mission.objective = Some(clip(&objective.text, 160));
    }
    missions.insert(0, mission);
    missions.truncate(MAX_MISSIONS);
}

pub async fn merge(
    mut log: watch::Receiver<LogIntel>,
    mut game: watch::Receiver<GameState>,
    output: watch::Sender<LogIntel>,
) {
    let mut tracker = Tracker::default();
    loop {
        let (situation, downed) = {
            let game = game.borrow_and_update();
            (game.situation.clone(), game.downed())
        };
        tracker.update(&situation, downed, Instant::now());
        let merged = tracker.overlay(&log.borrow_and_update(), &situation);
        output.send_if_modified(|intel| {
            let differs = *intel != merged;
            if differs {
                *intel = merged;
            }
            differs
        });
        let changed = tokio::select! {
            changed = log.changed() => changed,
            changed = game.changed() => changed,
        };
        if changed.is_err() {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::wire::{
        ActorLocation, ContractDetails, ContractObjective, LocationName, QuantumTravel,
    };

    #[test]
    fn telemetry_wins_and_changes_become_events() {
        assert_eq!(iso(1_797_677_412_005), "2026-12-19T10:50:12.005Z");
        let place = |id: &str| LocationName {
            id: id.into(),
            display_name: id.into(),
        };
        let mut game = Situation {
            location: Some(ActorLocation {
                hierarchy: vec![place("StantonSolarSystem")],
                jurisdiction: Some(place("UEE")),
                armistice_zone: true,
            }),
            quantum: Some(QuantumTravel {
                state: TRAVELING,
                destination: Some(place("RR_JP_StantonMagnus")),
                eta_seconds: Some(3.),
                ..Default::default()
            }),
            contract: Some(ContractDetails {
                contract_id: "c1".into(),
                title: "Patrol".into(),
                current_objective: Some(ContractObjective {
                    text: "Go there".into(),
                }),
            }),
            ping_ms: Some(42.),
            server_fps: Some(29.4),
            ..Default::default()
        };
        let mut log = LogIntel::default();
        log.presence.location = Some("Old_Place".into());
        log.missions.push(Mission {
            id: "instance".into(),
            title: "Patrol <EM4>[BP]</EM4>".into(),
            objective: None,
            accepted_at: None,
        });
        let now = Instant::now();
        let mut tracker = Tracker::default();
        tracker.update(&game, false, now);
        let intel = tracker.overlay(&log, &game);
        assert_eq!(
            intel.presence.location.as_deref(),
            Some("StantonSolarSystem")
        );
        assert_eq!(intel.presence.ping_ms, Some(40));
        assert_eq!(intel.presence.server_fps, Some(30));
        assert_eq!(intel.missions.len(), 1);
        assert_eq!(intel.missions[0].id, "instance");
        assert_eq!(intel.missions[0].objective.as_deref(), Some("Go there"));
        assert!(intel.events.is_empty());

        // The log knows when you joined; for a shard it doesn't name, telemetry's first word counts.
        game.shard = Some("pub_use1b_1_010".into());
        log.presence.shard = game.shard.clone();
        log.presence.shard_since = Some("2026-12-19T10:00:00.000Z".into());
        tracker.update(&game, false, now);
        let since = |tracker: &Tracker, game: &Situation| {
            let presence = tracker.overlay(&log, game).presence;
            (presence.shard.unwrap(), presence.shard_since.unwrap())
        };
        assert_eq!(since(&tracker, &game).1, "2026-12-19T10:00:00.000Z");
        game.shard = Some("pub_use1b_1_020".into());
        tracker.update(&game, false, now);
        let seen = since(&tracker, &game);
        assert_eq!(seen.0, "pub_use1b_1_020");
        assert_ne!(seen.1, "2026-12-19T10:00:00.000Z");
        tracker.update(&Situation::default(), false, now);
        tracker.update(&game, false, now);
        assert_eq!(since(&tracker, &game), seen, "a blip keeps the clock");

        game.quantum = Some(QuantumTravel {
            state: 5,
            ..Default::default()
        });
        game.crime_stat = 1;
        tracker.update(&game, true, now);
        let intel = tracker.overlay(&log, &game);
        let kinds: Vec<_> = intel.events.iter().map(|e| e.kind.as_str()).collect();
        assert_eq!(kinds, ["crime", "down", "qt_arrived"]);
        assert_eq!(
            intel.presence.location.as_deref(),
            Some("RR_JP_StantonMagnus")
        );
    }

    #[test]
    fn a_crew_shares_a_key_only_while_seated() {
        let pair = |a: &str, b: &str| (a.to_owned(), b.to_owned());
        let hornet = pair("Anvil Hornet", "ANVL_Hornet");
        let ours = [pair("Anvil Hornet", "Bo"), pair("Drake Corsair", "Al")];
        let key = crew_key(&ours, Some(&hornet));
        assert!(key.is_some());
        // The same ship on another PC, which also joined others of that kind before.
        let theirs = [pair("Anvil Hornet", "Cy"), pair("Anvil Hornet", "Bo")];
        assert_eq!(crew_key(&theirs, Some(&hornet)), key);
        assert_ne!(crew_key(&theirs[..1], Some(&hornet)), key, "another's");
        assert_eq!(crew_key(&ours, None), None, "out of the seat");
        assert_eq!(crew_key(&ours[1..], Some(&hornet)), None, "no channel");
    }

    #[test]
    fn a_jump_keeps_the_place_it_began_at() {
        let at = |names: &[&str]| {
            Some(ActorLocation {
                hierarchy: names
                    .iter()
                    .map(|name| LocationName {
                        id: (*name).into(),
                        display_name: (*name).into(),
                    })
                    .collect(),
                ..Default::default()
            })
        };
        let mut tracker = Tracker::default();
        let mut tick = |names: &[&str], state: i32, eta: Option<f32>| {
            let game = Situation {
                location: at(names),
                quantum: Some(QuantumTravel {
                    state,
                    eta_seconds: eta,
                    ..Default::default()
                }),
                ..Default::default()
            };
            tracker.update(&game, false, Instant::now());
            tracker.location.clone().unwrap()
        };
        assert_eq!(tick(&["Stanton", "Stanton2", "Yela"], 2, None), "Yela");
        assert_eq!(tick(&["Stanton"], 3, None), "Stanton", "deep space");
        assert_eq!(tick(&["Stanton"], TRAVELING, Some(90.)), "Yela");
        assert_eq!(tick(&["Stanton", "Stanton3"], TRAVELING, Some(40.)), "Yela");
        // Ended early: the next jump is drawn from the last place there was, better than from nowhere.
        assert_eq!(tick(&["Stanton"], 5, None), "Stanton");
        assert_eq!(tick(&["Stanton"], TRAVELING, Some(60.)), "Yela");
        assert_eq!(tick(&["Stanton"], TRAVELING, Some(2.)), "Yela");
        // At a mission's marker: that's not Yela any more, neither now nor when the next jump begins.
        assert_eq!(tick(&[], 5, None), "Stanton");
        assert_eq!(tick(&["Stanton"], TRAVELING, Some(60.)), "Stanton");
    }
}
