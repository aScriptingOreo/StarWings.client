//! Tails Star Citizen's `Game.log` for what the telemetry API doesn't carry:
//! shard, jurisdiction, location, contracts and notable events.
//! Patterns checked against build 13220821 (Nov 2026). Unknown lines are ignored.
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    fs::File,
    io::{Read, Seek, SeekFrom},
    net::Ipv4Addr,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};
use tokio::sync::watch;

const POLL: Duration = Duration::from_secs(1);
/// Polls between looking for a newer Game.log (LIVE vs PTU, a reinstall).
const RESCAN: u32 = 30;
const MAX_EVENTS: usize = 20;
/// The server accepts at most this many contracts per member.
const MAX_MISSIONS: usize = 8;
/// A first read larger than this only replays the tail; sticky state comes back as it changes.
const MAX_REPLAY: u64 = 64 * 1024 * 1024;

/// Where you are and who you are. Sent to the wing whenever it changes.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Presence {
    pub handle: Option<String>,
    pub geid: Option<String>,
    pub shard: Option<String>,
    pub jurisdiction: Option<String>,
    pub armistice: Option<bool>,
    pub monitored: Option<bool>,
    pub location: Option<String>,
    pub qt_destination: Option<String>,
    pub crew_channel: Option<String>,
    /// Round trip to the shard's cloud region (`netprobe`), not from the log. Only sent to
    /// servers that accept it (`StarWing-Intel: 2`); older ones reject unknown keys.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ping_ms: Option<u32>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mission {
    pub id: String,
    pub title: String,
    pub objective: Option<String>,
    /// The log's own timestamp, ISO 8601 UTC. Only sent to servers that accept it
    /// (`StarWing-Contracts: 1`); older ones reject unknown keys.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accepted_at: Option<String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEvent {
    /// The log's own timestamp, ISO 8601 UTC.
    pub at: String,
    /// Crew aboard one ship log the same destruction; the key lets receivers drop repeats.
    pub key: String,
    pub kind: String,
    pub text: String,
    /// The other party: a killer's handle for a lost ship.
    pub who: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct LogIntel {
    /// The Game.log being read, for the Settings status line.
    pub source: Option<PathBuf>,
    pub presence: Presence,
    pub missions: Vec<Mission>,
    /// Newest last. Only lines written after StarWing started reading the file.
    pub events: VecDeque<LogEvent>,
    /// The shard server (the game's "replicant") this client is connected to. Stays local:
    /// only the ping measured toward its region is shared.
    pub server: Option<Ipv4Addr>,
}

#[derive(Default)]
struct Parser {
    intel: LogIntel,
    /// False while replaying history: rebuild state, emit no events.
    live: bool,
}

/// Keeps a log string within the server's field limits.
fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

fn field(text: Option<&str>) -> Option<String> {
    text.map(|text| clip(text, 120))
}

fn between<'a>(line: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let rest = &line[line.find(start)? + start.len()..];
    Some(&rest[..rest.find(end)?])
}

fn timestamp(line: &str) -> &str {
    line.strip_prefix('<')
        .and_then(|rest| rest.split_once('>'))
        .map_or("", |(at, _)| at)
}

/// Display name for a location code from the log.
pub fn place_name(code: &str) -> String {
    crate::places::name(code)
}

/// The shard server a channel line names: `hostType="Replicant" remoteAddr=136.70.187.74:64315`.
fn replicant(line: &str) -> Option<Ipv4Addr> {
    if !line.contains("hostType=\"Replicant\"") {
        return None;
    }
    let address = between(line, "remoteAddr=", " ")?;
    address.rsplit_once(':')?.0.parse().ok()
}

/// `ANVL_Hornet_F7A_Mk2` → `ANVL Hornet F7A Mk2`; numeric instance ids are dropped.
pub fn pretty(code: &str) -> String {
    code.split('_')
        .filter(|part| !(part.len() > 6 && part.bytes().all(|byte| byte.is_ascii_digit())))
        .collect::<Vec<_>>()
        .join(" ")
}

impl Parser {
    fn event(&mut self, line: &str, key: String, kind: &str, text: String, who: Option<&str>) {
        if !self.live || self.intel.events.iter().any(|event| event.key == key) {
            return;
        }
        if self.intel.events.len() == MAX_EVENTS {
            self.intel.events.pop_front();
        }
        self.intel.events.push_back(LogEvent {
            at: clip(timestamp(line), 32),
            key: clip(&key, 96),
            kind: kind.into(),
            text: clip(&text, 200),
            who: who.map(|who| clip(who, 64)),
        });
    }

    fn line(&mut self, line: &str) {
        if line.contains("<SHUDEvent_OnNotification> Added notification \"") {
            self.notification(line);
        } else if line.contains("<AccountLoginCharacterStatus_Character>")
            && line.contains("state STATE_CURRENT")
        {
            let presence = &mut self.intel.presence;
            presence.handle = field(between(line, " name ", " - "));
            presence.geid = field(between(line, " geid ", " - "));
        } else if line.contains("<Join PU>") {
            self.intel.presence.shard = field(between(line, "shard[", "]"));
        } else if line.contains("<RequestLocationInventory>") {
            self.intel.presence.location = field(between(line, "Location[", "]"));
        } else if line.contains("<Calculate Route>")
            && line.contains("Projected Start Location is ")
        {
            // Plotting a route names where you are, readably ("Everus Harbor", "Ita").
            self.intel.presence.location =
                field(between(line, "Projected Start Location is ", " for route"));
        } else if line.contains("<Player Selected Quantum Target") {
            self.intel.presence.qt_destination =
                field(between(line, "selected point ", " as their destination"));
        } else if line.contains("<Quantum Drive Arrived - Arrived at Final Destination>") {
            if let Some(destination) = self.intel.presence.qt_destination.take() {
                let text = format!("Arrived at {}", place_name(&destination));
                self.intel.presence.location = Some(destination);
                self.event(
                    line,
                    format!("qt:{}", timestamp(line)),
                    "qt_arrived",
                    text,
                    None,
                );
            }
        } else if line.contains("<MissionEnded>") {
            if let Some(id) = between(line, "mission_id ", " ") {
                self.intel.missions.retain(|mission| mission.id != id);
            }
        } else if line.contains("<Vehicle Destroyed>") {
            self.vehicle_destroyed(line);
        } else if line.contains("<Channel Connection Complete>") {
            // The frontend's channel is `<local>`; joining a shard names the server.
            if let Some(server) = replicant(line) {
                self.intel.server = Some(server);
            }
        } else if line.contains("<SystemQuit>") {
            self.intel.server = None;
        } else if line.contains("<Channel Disconnected>") {
            if replicant(line).is_some_and(|server| self.intel.server == Some(server)) {
                self.intel.server = None;
            }
            let reason = between(line, "reason=\"", "\"").unwrap_or("unknown");
            // The frontend→universe hop tears down a local channel too.
            if reason != "Nub destroyed" {
                let key = format!("dc:{}", timestamp(line));
                self.event(
                    line,
                    key,
                    "disconnect",
                    format!("Disconnected: {reason}"),
                    None,
                );
            }
        }
    }

    fn notification(&mut self, line: &str) {
        let start = line.find("Added notification \"").unwrap_or(0) + "Added notification \"".len();
        let rest = &line[start..];
        // Titles can hold quotes (`Earle "Maverick" Meade`), the closing one is followed by ` [n]`.
        let text = rest.find("\" [").map_or(rest, |end| &rest[..end]);
        let text = text.trim().trim_end_matches(':').trim();
        let mission = between(line, "MissionId: [", "]")
            .filter(|id| *id != "00000000-0000-0000-0000-000000000000");
        let (title, detail) = text
            .split_once(':')
            .map_or((text, ""), |(title, detail)| (title.trim(), detail.trim()));
        // Unfilled placeholders (`~mission(TargetName)`) read as noise.
        let detail = detail
            .split('~')
            .next()
            .unwrap_or_default()
            .trim_end_matches([' ', ':']);
        let key = |kind: &str| format!("{kind}:{}", timestamp(line));
        let presence = &mut self.intel.presence;
        match title {
            "Entering Armistice Zone - Combat Prohibited" => presence.armistice = Some(true),
            // The last known place stays: near it beats nothing when coordinating.
            "Leaving Armistice Zone - Caution Advised" => presence.armistice = Some(false),
            "Entered Monitored Space" => presence.monitored = Some(true),
            "Exited Monitored Space" => presence.monitored = Some(false),
            _ if title.starts_with("Entered ") && title.ends_with(" Jurisdiction") => {
                presence.jurisdiction = field(Some(&title[8..title.len() - 13]));
            }
            // Channel names hold a colon (`Ship : owner`), so match the whole text.
            _ if text.starts_with("You have joined channel '") => {
                presence.crew_channel = field(between(text, "'", "'"));
            }
            _ if text.starts_with("You have left the channel '") => {
                if presence.crew_channel == field(between(text, "'", "'")) {
                    presence.crew_channel = None;
                }
            }
            "Incapacitated" => {
                self.event(line, key("down"), "down", "Incapacitated".into(), None);
            }
            "Standby, Local Emergency Services Are En Route" => {
                let text = "Emergency services en route".into();
                self.event(line, key("rescue"), "rescue", text, None);
            }
            "CrimeStat Rating Increased" => {
                self.event(
                    line,
                    key("crime"),
                    "crime",
                    "CrimeStat increased".into(),
                    None,
                );
            }
            "Contract Accepted" => {
                if let Some(id) = mission.map(|id| clip(id, 40)) {
                    let missions = &mut self.intel.missions;
                    if !missions.iter().any(|mission| mission.id == id) {
                        if missions.len() == MAX_MISSIONS {
                            missions.remove(0);
                        }
                        missions.push(Mission {
                            id,
                            title: clip(detail, 160),
                            objective: None,
                            accepted_at: Some(clip(timestamp(line), 32)),
                        });
                    }
                }
                let text = format!("Accepted {detail}");
                self.event(line, key("accepted"), "contract", text, None);
            }
            "Contract Shared" => {
                let text = format!("Shared {detail}");
                self.event(line, key("shared"), "contract", text, None);
            }
            "Contract Complete" | "Contract Failed" | "Contract Abandoned" => {
                let text = format!("{} {detail}", &title[9..]);
                self.event(line, key("ended"), "contract", text, None);
            }
            "New Objective" => {
                let objective = Some(clip(detail, 160));
                if let Some(found) = mission.and_then(|id| {
                    self.intel
                        .missions
                        .iter_mut()
                        .find(|mission| mission.id == id)
                }) {
                    found.objective = objective;
                }
            }
            _ => {}
        }
    }

    fn vehicle_destroyed(&mut self, line: &str) {
        let (Some(id), Some(class), Some(owner), Some(killer)) = (
            between(line, "' [", "]"),
            between(line, " class '", "'"),
            between(line, "owner player [", "]"),
            between(line, "killer '", "'"),
        ) else {
            return;
        };
        let driver = between(line, "driver [", "]");
        let killer_id = between(line, &format!("killer '{killer}' ["), "]");
        let reason = between(line, "reason [", "]").unwrap_or("Unknown");
        let level = between(line, "-> [", "]").unwrap_or("2");
        let me = self.intel.presence.geid.clone();
        let me = me.as_deref();
        let mine = me.is_some() && (Some(owner) == me || driver == me);
        let ship = crate::strings::class_name(class).map_or_else(|| pretty(class), str::to_string);
        let wreck = if level == "1" {
            "disabled"
        } else {
            "destroyed"
        };
        let key = format!("ship:{id}:{level}");
        if mine {
            let (text, who) = if killer_id == me || killer_id == Some(owner) {
                (format!("{ship} {wreck} ({reason})"), None)
            } else {
                (format!("{ship} {wreck} by {killer}"), Some(killer))
            };
            self.event(line, key, "ship_lost", text, who);
        } else if me.is_some() && killer_id == me {
            let text = format!("{ship} {wreck}");
            self.event(line, key, "ship_kill", text, None);
        }
    }
}

/// Newest `Game.log` under the usual install folders, or `STARWING_GAME_LOG`.
pub fn find_log() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("STARWING_GAME_LOG") {
        return Some(path.into());
    }
    let roots = if cfg!(windows) {
        let drives = (b'A'..=b'Z').map(|drive| PathBuf::from(format!("{}:\\", drive as char)));
        let appdata = std::env::var_os("APPDATA").map(PathBuf::from);
        let launcher = appdata.map_or_else(Vec::new, |appdata| {
            launcher_roots(&appdata.join("rsilauncher"), |folder| PathBuf::from(folder))
        });
        launcher.into_iter().chain(install_roots(drives)).collect()
    } else {
        let home = std::env::var_os("HOME").map(PathBuf::from)?;
        let prefix = std::env::var_os("WINEPREFIX").map(PathBuf::from);
        let drives: Vec<PathBuf> = wine_drives(&home, prefix).collect();
        let mut roots = Vec::new();
        for drive_c in &drives {
            // The launcher logs Windows paths; `D:\x` is `<prefix>/dosdevices/d:/x`.
            let dosdevices = drive_c.with_file_name("dosdevices");
            let to_path = |folder: &str| {
                let (drive, rest) = folder.split_at(2);
                let rest = rest.trim_start_matches('\\').replace('\\', "/");
                dosdevices.join(drive.to_ascii_lowercase()).join(rest)
            };
            let users = std::fs::read_dir(drive_c.join("users"));
            for user in users.into_iter().flatten().flatten() {
                let launcher = user.path().join("AppData/Roaming/rsilauncher");
                roots.extend(launcher_roots(&launcher, to_path));
            }
        }
        roots.extend(install_roots(drives.into_iter()));
        roots
    };
    newest_log(&roots)
}

/// Install folders the RSI Launcher has used, from its own log. It names
/// `…\StarCitizen\LIVE\…` whenever it starts or updates a channel, wherever that is
/// (Steam libraries, custom drives).
fn launcher_roots(launcher: &Path, to_path: impl Fn(&str) -> PathBuf) -> Vec<PathBuf> {
    let Ok(bytes) = std::fs::read(launcher.join("logs/log.log")) else {
        return Vec::new();
    };
    install_folders(&String::from_utf8_lossy(&bytes))
        .iter()
        .map(|folder| to_path(folder))
        .collect()
}

/// Every distinct `X:\…\StarCitizen` named in `text`, JSON-escaped backslashes or not.
fn install_folders(text: &str) -> Vec<String> {
    let text = text.replace(r"\\", r"\");
    let mut folders: Vec<String> = Vec::new();
    for (end, _) in text.match_indices(r"\StarCitizen\") {
        // Keep the backslash: `D:\StarCitizen` has its drive right before the match.
        let head = &text[..=end];
        let Some(colon) = head.rfind(r":\") else {
            continue;
        };
        // A drive letter is one ASCII byte, so this slice starts on a char boundary.
        if colon == 0 || !head.as_bytes()[colon - 1].is_ascii_alphabetic() {
            continue;
        }
        let folder = &head[colon - 1..end];
        // That drive belonged to an earlier string.
        if folder.contains(['"', '\n']) {
            continue;
        }
        let folder = format!(r"{folder}\StarCitizen");
        if !folders.contains(&folder) {
            folders.push(folder);
        }
    }
    folders
}

/// Where the launcher installs, under each drive root.
fn install_roots(drives: impl Iterator<Item = PathBuf>) -> Vec<PathBuf> {
    drives
        .flat_map(|drive| {
            [
                "Roberts Space Industries/StarCitizen",
                "Program Files/Roberts Space Industries/StarCitizen",
                "StarCitizen",
                "SteamLibrary/steamapps/common/RSI/StarCitizen",
                "Program Files (x86)/Steam/steamapps/common/RSI/StarCitizen",
            ]
            .map(|base| drive.join(base))
        })
        .collect()
}

/// The `drive_c` of every likely Wine prefix: `$WINEPREFIX`, `~/.wine`, and each folder in
/// `~/Games` (Lutris and the LUG helper default to `~/Games/star-citizen`).
// ponytail: common layouts only; anything else sets STARWING_GAME_LOG.
fn wine_drives(home: &Path, prefix: Option<PathBuf>) -> impl Iterator<Item = PathBuf> {
    let games = std::fs::read_dir(home.join("Games"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path());
    prefix
        .into_iter()
        .chain([home.join(".wine")])
        .chain(games)
        .map(|prefix| prefix.join("drive_c"))
}

/// The most recently written `Game.log` among the channels (LIVE, PTU…) under `roots`.
fn newest_log(roots: &[PathBuf]) -> Option<PathBuf> {
    roots
        .iter()
        .filter_map(|root| std::fs::read_dir(root).ok())
        .flatten()
        .flatten()
        .map(|channel| channel.path().join("Game.log"))
        .filter_map(|path| Some((path.metadata().ok()?.modified().ok()?, path)))
        .max_by_key(|(modified, _): &(SystemTime, _)| *modified)
        .map(|(_, path)| path)
}

/// Reads new bytes since `position`, feeding whole lines to the parser.
struct Tail {
    path: PathBuf,
    position: u64,
    partial: Vec<u8>,
    parser: Parser,
}

impl Tail {
    fn new(path: PathBuf) -> Self {
        let mut parser = Parser::default();
        parser.intel.source = Some(path.clone());
        Self {
            path,
            position: 0,
            partial: Vec::new(),
            parser,
        }
    }

    fn poll(&mut self) -> std::io::Result<bool> {
        let parser = &mut self.parser;
        // Rust opens with FILE_SHARE_READ | WRITE | DELETE on Windows: the game keeps writing.
        let mut file = File::open(&self.path)?;
        let length = file.metadata()?.len();
        if length < self.position {
            // A new game session truncated the log: start over, and it's all new.
            self.position = 0;
            self.partial.clear();
            parser.intel = LogIntel {
                source: parser.intel.source.take(),
                ..LogIntel::default()
            };
        }
        if length == self.position {
            return Ok(false);
        }
        if self.position == 0 && !parser.live && length > MAX_REPLAY {
            self.position = length - MAX_REPLAY;
        }
        file.seek(SeekFrom::Start(self.position))?;
        let mut bytes = Vec::new();
        file.take(length - self.position).read_to_end(&mut bytes)?;
        self.position += bytes.len() as u64;
        self.partial.extend_from_slice(&bytes);
        let Some(end) = self.partial.iter().rposition(|byte| *byte == b'\n') else {
            return Ok(false);
        };
        let complete: Vec<u8> = self.partial.drain(..=end).collect();
        for line in String::from_utf8_lossy(&complete).lines() {
            parser.line(line);
        }
        parser.live = true;
        Ok(true)
    }
}

/// `chosen` is the path set in Settings (None: find it); it wins over everything else.
/// `ping` is the shard round trip from `netprobe`, folded into the presence it publishes.
pub async fn collect(
    output: watch::Sender<LogIntel>,
    mut chosen: watch::Receiver<Option<PathBuf>>,
    mut ping: watch::Receiver<Option<u32>>,
) {
    let mut tail: Option<Tail> = None;
    for polls in 0u32.. {
        let picked = chosen.has_changed().unwrap_or(false);
        if picked || polls % RESCAN == 0 {
            let setting = chosen.borrow_and_update().clone();
            let found = match setting {
                Some(path) => Some(path).filter(|path| path.is_file()),
                None => tokio::task::spawn_blocking(find_log).await.ok().flatten(),
            };
            if found.as_ref() != tail.as_ref().map(|tail| &tail.path) {
                // A different file (or none): replay its history quietly.
                tail = found.map(Tail::new);
                let fresh = tail.as_ref().map(|tail| tail.parser.intel.clone());
                output.send_replace(fresh.unwrap_or_default());
            }
        }
        if let Some(mut current) = tail.take() {
            let (mut current, changed) = tokio::task::spawn_blocking(move || {
                let changed = current.poll().unwrap_or(false);
                (current, changed)
            })
            .await
            .expect("log reader task");
            let pinged = ping.has_changed().unwrap_or(false);
            current.parser.intel.presence.ping_ms = *ping.borrow_and_update();
            if changed || pinged {
                output.send_if_modified(|intel| {
                    let differs = *intel != current.parser.intel;
                    if differs {
                        *intel = current.parser.intel.clone();
                    }
                    differs
                });
            }
            tail = Some(current);
        }
        tokio::time::sleep(POLL).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Real lines from build 13220821 with handles and ids changed.
    const HISTORY: &str = r#"<2026-11-26T05:18:30.776Z> [Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1794879283320 - updatedAt 1794879283705 - geid 1001 - accountId 42 - name PilotOne - state STATE_CURRENT [Team_GameServices][Login]
<2026-11-26T05:20:16.727Z> [Notice] <Join PU> address[10.0.0.1] port[64315] shard[pub_use1b_13165946_110] locationId[-281470681677823] [Team_GameServices][GIM][Matchmaking]
<2026-11-26T05:21:05.391Z> [Notice] <SHUDEvent_OnNotification> Added notification "Entered Ungoverned Jurisdiction: " [0] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T05:21:06.825Z> [Notice] <RequestLocationInventory> Player[PilotOne] requested inventory for Location[Nyx_Levski] [Team_CoreGameplayFeatures][Inventory]
<2026-11-26T05:23:13.816Z> [Notice] <SHUDEvent_OnNotification> Added notification "You have joined channel 'RSI Constellation Mk V Centaurus : PilotOne'.
<2026-11-26T05:25:07.484Z> [Notice] <SHUDEvent_OnNotification> Added notification "Entering Armistice Zone - Combat Prohibited: " [7] to queue. New queue size: 3, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T05:28:52.987Z> [Notice] <SHUDEvent_OnNotification> Added notification "Contract Accepted:  Neutralize UEE Threat: Earle "Maverick" Meade: " [8] to queue. New queue size: 1, MissionId: [c856b553-570a-4976-b74d-57e4c7d87aa5], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T05:28:52.987Z>    "Contract Accepted:  Neutralize UEE Threat: Earle "Maverick" Meade: " [8]
<2026-11-26T05:28:52.987Z> [Notice] <SHUDEvent_OnNotification> Added notification "New Objective: Go to Glaciem Ring Cluster: " [9] to queue. New queue size: 2, MissionId: [c856b553-570a-4976-b74d-57e4c7d87aa5], ObjectiveId: [8c5aa6a5-09f4-3042-9430-f5e7fd35c1c1] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T05:29:00.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "Contract Accepted:  Deliver Cargo: " [10] to queue. New queue size: 1, MissionId: [aaaaaaaa-0000-0000-0000-000000000001], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T05:36:51.131Z> [Notice] <MissionEnded> Received MissionEnded push message for: mission_id aaaaaaaa-0000-0000-0000-000000000001 - mission_state MISSION_STATE_COMPLETED [Team_GameServices][Missions]
"#;

    const LIVE: &str = r#"<2026-11-26T06:00:21.279Z> [Notice] <Calculate Route> [ItemNavigation][CL][9856] | NOT AUTH | RSI_Aurora_Mk2_955640931140[955640931140]|CSCItemNavigation::CalculateRoute|Projected Start Location is People's Service Station Theta for route to destination levski_all-001 [Team_CGP4][QuantumTravel]
<2026-11-26T06:00:21.279Z> [Notice] <Player Selected Quantum Target - Local> [ItemNavigation][CL][9856] | NOT AUTH | RSI_Constellation_Mk5_Centaurus_955063825827[955063825827]|CSCItemNavigation::OnPlayerSelectedQuantumTarget|Player has selected point levski_all-001 as their destination, routing locally [Team_CGP4][QuantumTravel]
<2026-11-26T06:02:27.233Z> [Notice] <Quantum Drive Arrived - Arrived at Final Destination> [ItemNavigation][CL][9856] | NOT AUTH | RSI_Constellation_Mk5_Centaurus_955063825827[955063825827]|CSCItemNavigation::OnQuantumDriveArrived|Quantum Drive has arrived at final destination [Team_CGP4][QuantumTravel]
<2026-11-26T06:03:00.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "Leaving Armistice Zone - Caution Advised: " [11] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T06:03:10.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "Entered UEE Jurisdiction: " [12] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T06:04:12.762Z> [Notice] <Vehicle Destroyed> Vehicle 'RSI_Constellation_Mk5_Centaurus_955063825827' [955063825827] class 'RSI_Constellation_Mk5_Centaurus' (owner player [1001], driver [0]) destroyed: reason [Combat] level [0] -> [2] flags [4066] killer 'Raider' [2002] authority [0] [Team_CGP4][Vehicle]
<2026-11-26T06:04:12.800Z> [Notice] <Vehicle Destroyed> Vehicle 'RSI_Constellation_Mk5_Centaurus_955063825827' [955063825827] class 'RSI_Constellation_Mk5_Centaurus' (owner player [1001], driver [0]) destroyed: reason [Combat] level [0] -> [2] flags [4066] killer 'Raider' [2002] authority [0] [Team_CGP4][Vehicle]
<2026-11-26T06:04:13.000Z> [Notice] <Vehicle Destroyed> Vehicle 'CRUS_Starlifter_A2_PU_AI_CRIM_956220896934' [956220896934] class 'CRUS_Starlifter_A2_PU_AI_CRIM' (owner player [0], driver [0]) destroyed: reason [Combat] level [0] -> [2] flags [4066] killer 'PilotOne' [1001] authority [0] [Team_CGP4][Vehicle]
<2026-11-26T06:04:13.500Z> [Notice] <Vehicle Destroyed> Vehicle 'ANVL_Hornet_F7A_Mk2_956210841300' [956210841300] class 'ANVL_Hornet_F7A_Mk2' (owner player [3003], driver [0]) destroyed: reason [Collision] level [0] -> [2] flags [4066] killer 'Stranger' [3003] authority [0] [Team_CGP4][Vehicle]
<2026-11-26T06:04:14.882Z> [Notice] <SHUDEvent_OnNotification> Added notification "Standby, Local Emergency Services Are En Route: " [34] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T06:04:22.806Z> [Notice] <SHUDEvent_OnNotification> Added notification "Incapacitated: While incapacitated, ask others in your party, in chat, or through rescue service beacons to revive you before the 'Time to Death' timer expires." [36] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T06:05:00.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "CrimeStat Rating Increased: " [40] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T06:05:01.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "Journal Entry Added: Fixing Your Little CrimeStat Problem: " [41] to queue. New queue size: 3, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T06:06:00.000Z> [Notice] <Channel Disconnected> cause=30010 reason="Nub destroyed" frame=6294 isRemote=0 [Team_Network][Network][Gateway][Disconnection]
<2026-11-26T06:07:00.000Z> [Notice] <Channel Disconnected> cause=30018 reason="Connection timed out" frame=9000 isRemote=1 [Team_Network][Network][Gateway][Disconnection]
"#;

    fn parse(parser: &mut Parser, text: &str) {
        text.lines().for_each(|line| parser.line(line));
    }

    #[test]
    fn replay_rebuilds_state_without_events() {
        let mut parser = Parser::default();
        parse(&mut parser, HISTORY);
        let intel = &parser.intel;
        assert_eq!(intel.presence.handle.as_deref(), Some("PilotOne"));
        assert_eq!(intel.presence.geid.as_deref(), Some("1001"));
        assert_eq!(
            intel.presence.shard.as_deref(),
            Some("pub_use1b_13165946_110")
        );
        assert_eq!(intel.presence.jurisdiction.as_deref(), Some("Ungoverned"));
        assert_eq!(intel.presence.location.as_deref(), Some("Nyx_Levski"));
        assert_eq!(intel.presence.armistice, Some(true));
        assert_eq!(
            intel.presence.crew_channel.as_deref(),
            Some("RSI Constellation Mk V Centaurus : PilotOne")
        );
        assert_eq!(
            intel.missions,
            [Mission {
                id: "c856b553-570a-4976-b74d-57e4c7d87aa5".into(),
                title: "Neutralize UEE Threat: Earle \"Maverick\" Meade".into(),
                objective: Some("Go to Glaciem Ring Cluster".into()),
                accepted_at: Some("2026-11-26T05:28:52.987Z".into()),
            }]
        );
        assert!(intel.events.is_empty());
    }

    #[test]
    fn the_shard_server_comes_and_goes_with_its_replicant_channel() {
        // Trimmed from a 4.x log: the frontend's local channel, then the shard's.
        const SESSION: &str = r#"<2026-11-27T22:54:50.700Z> [Notice] <Channel Connection Complete> map="megamap" gamerules="SC_Frontend" hostType="Replicant" remoteAddr=<local>:12300 localAddr=<local>:16 connection={1, 0} uptime_secs=0.019664 [Team_Network][Network][Gateway]
<2026-11-27T22:56:24.130Z> [Notice] <Channel Disconnected> cause=30010 reason="Nub destroyed" frame=5528 isRemote=0 viewState=eCVS_InGame map="megamap" gamerules="SC_Frontend" hostType="Replicant" remoteAddr=<local>:12300 localAddr=<local>:16 connection={1, 0} [Team_Network][Network][Gateway]
<2026-11-27T22:56:24.316Z> [Notice] <Channel Connection Complete> map="megamap" gamerules="SC_Frontend" hostType="Replicant" remoteAddr=136.70.187.74:64315 localAddr=0.0.0.0:64090 connection={3, 0} uptime_secs=0.178380 [Team_Network][Network][Gateway]"#;
        let mut parser = Parser::default();
        parse(&mut parser, SESSION);
        assert_eq!(parser.intel.server, Some(Ipv4Addr::new(136, 70, 187, 74)));
        parse(
            &mut parser,
            r#"<2026-11-27T23:40:44.804Z> [Notice] <SystemQuit> CSystem::Quit invoked with - cause=30016, reason=User closed the application, exitCode=0 [Team_Unknown][System]"#,
        );
        assert_eq!(parser.intel.server, None, "quitting leaves the shard");
        parse(&mut parser, SESSION);
        parse(
            &mut parser,
            r#"<2026-11-27T23:50:00.000Z> [Notice] <Channel Disconnected> cause=30000 reason="Timeout" frame=1 isRemote=1 viewState=eCVS_InGame map="megamap" gamerules="SC_Frontend" hostType="Replicant" remoteAddr=136.70.187.74:64315 localAddr=0.0.0.0:64090 connection={3, 0} [Team_Network][Network][Gateway]"#,
        );
        assert_eq!(parser.intel.server, None, "losing the shard's channel too");
    }

    #[test]
    fn live_lines_raise_events() {
        let mut parser = Parser::default();
        parse(&mut parser, HISTORY);
        parser.live = true;
        let mut lines = LIVE.lines();
        lines.by_ref().take(2).for_each(|line| parser.line(line));
        assert_eq!(
            parser.intel.presence.location.as_deref(),
            Some("People's Service Station Theta"),
            "plotting a route names the start"
        );
        lines.for_each(|line| parser.line(line));
        let intel = &parser.intel;
        assert_eq!(
            intel.presence.location.as_deref(),
            Some("levski_all-001"),
            "arrival, then leaving armistice keeps the last place"
        );
        assert_eq!(intel.presence.qt_destination, None);
        assert_eq!(intel.presence.armistice, Some(false));
        assert_eq!(intel.presence.jurisdiction.as_deref(), Some("UEE"));
        let events: Vec<_> = intel
            .events
            .iter()
            .map(|event| {
                (
                    event.kind.as_str(),
                    event.text.as_str(),
                    event.who.as_deref(),
                )
            })
            .collect();
        assert_eq!(
            events,
            [
                ("qt_arrived", "Arrived at Levski", None),
                (
                    "ship_lost",
                    "RSI Constellation Mk5 Centaurus destroyed by Raider",
                    Some("Raider")
                ),
                ("ship_kill", "CRUS Starlifter A2 PU AI CRIM destroyed", None),
                ("rescue", "Emergency services en route", None),
                ("down", "Incapacitated", None),
                ("crime", "CrimeStat increased", None),
                ("disconnect", "Disconnected: Connection timed out", None),
            ]
        );
    }

    #[test]
    fn tail_handles_partial_lines_and_truncation() {
        let dir = std::env::temp_dir().join(format!("starwing-log-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("Game.log");
        let half = HISTORY.find("<Join PU>").unwrap() + 20;
        std::fs::write(&path, &HISTORY[..half]).unwrap();
        let mut tail = Tail::new(path.clone());
        tail.poll().unwrap();
        assert_eq!(tail.parser.intel.presence.shard, None, "half a line waits");
        std::fs::write(&path, HISTORY).unwrap();
        tail.poll().unwrap();
        assert!(tail.parser.intel.presence.shard.is_some());
        std::fs::write(&path, "").unwrap();
        tail.poll().unwrap();
        let cleared = LogIntel {
            source: Some(path.clone()),
            ..LogIntel::default()
        };
        assert_eq!(
            tail.parser.intel, cleared,
            "a new session clears state, keeps the file"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn finds_the_newest_log_in_a_wine_prefix() {
        let home = std::env::temp_dir().join(format!("starwing-home-{}", std::process::id()));
        let install = home
            .join("Games/star-citizen/drive_c/Program Files/Roberts Space Industries/StarCitizen");
        for channel in ["PTU", "LIVE"] {
            std::fs::create_dir_all(install.join(channel)).unwrap();
            std::fs::write(install.join(channel).join("Game.log"), channel).unwrap();
            // Distinct modification times, LIVE written last.
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        let roots = install_roots(wine_drives(&home, None));
        assert_eq!(
            newest_log(&roots),
            Some(install.join("LIVE").join("Game.log"))
        );
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn launcher_log_names_install_folders() {
        let log = r#"{ "t": "[PsoCacheGen] started (pid 1): D:\\StarCitizen\\LIVE\\Bin64\\StarCitizen.exe" },
{ "t": "Launching Star Citizen LIVE from (D:\\SteamLibrary\\steamapps\\common\\RSI\\StarCitizen\\LIVE)" },
{ "t": "D:\\SteamLibrary\\steamapps\\common\\RSI,D:\\SteamLibrary\\steamapps\\common\\RSI\\StarCitizen\\HOTFIX" },
{ "t": "no drive \\StarCitizen\\PTU" }"#;
        assert_eq!(
            install_folders(log),
            [
                r"D:\StarCitizen",
                r"D:\SteamLibrary\steamapps\common\RSI\StarCitizen"
            ]
        );
    }

    /// `cargo test real_log -- --ignored --nocapture` prints what your own Game.log yields.
    #[test]
    #[ignore]
    fn real_log() {
        let path = find_log().expect("no Game.log found");
        let mut tail = Tail::new(path);
        tail.parser.live = true;
        tail.poll().unwrap();
        println!("{:#?}", tail.parser.intel);
    }
}
