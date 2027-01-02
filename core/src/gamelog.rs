//! Tails Star Citizen's `Game.log` for what the telemetry API doesn't carry (see `intel.rs`):
//! monitored space, accepted contracts and ship losses, kills and disconnects.
//! Patterns checked against build 13220821 (Nov 2026). Unknown lines are ignored.
use crate::{places, strings};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    fs::File,
    io::{Read, Seek, SeekFrom},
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
    /// Which ship you are seated in, the same for everyone in it: `intel::crew_key`. The log alone
    /// can't say: it often misses people leaving one.
    pub crew_channel: Option<String>,
    /// Round trip to the game server, from telemetry. Only sent to servers that accept it
    /// (`StarWing-Intel: 2`); older ones reject unknown keys.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ping_ms: Option<u32>,
    /// Game server frames per second, from telemetry. Only sent with `StarWing-Perf: 1`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub server_fps: Option<u32>,
    /// When you joined `shard`, ISO 8601 UTC. Only sent with `StarWing-Shard: 1`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shard_since: Option<String>,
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
    /// This game session so far. Stays on this PC.
    pub tally: Tally,
    /// Ships whose channel you joined and, as far as the log says, didn't leave: name and owner,
    /// newest last. Stays on this PC.
    pub channels: Vec<(String, String)>,
}

/// What happened in one game session (one Game.log), for the recap on ME and for blueprint marks.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tally {
    /// The log's first timestamp, ISO 8601 UTC.
    pub started: String,
    /// The log's last one; only set for past sessions (`history`).
    pub ended: Option<String>,
    pub accepted: u32,
    /// Titles of the contracts completed, in order.
    pub completed: Vec<String>,
    pub failed: u32,
    /// Every contract that ended: its id, and whether it failed.
    pub endings: Vec<(String, bool)>,
    pub kills: Vec<String>,
    pub losses: Vec<String>,
    pub downs: u32,
    /// Quantum jumps that reached the picked destination.
    pub jumps: u32,
    pub shards: u32,
    /// Blueprints received, by the game's name.
    pub blueprints: Vec<String>,
    /// aUEC paid and taken at shop and commodity terminals.
    pub spent: u64,
    pub sold: u64,
}

#[derive(Default)]
struct Parser {
    intel: LogIntel,
    /// Ships already in the tally: one is logged disabled, then destroyed.
    wrecks: HashSet<String>,
    /// Accepted contracts by id, for the name of one that ends.
    titles: HashMap<String, String>,
    /// The last terminal deal (buying, aUEC): counted when sent, taken back if the shop refuses.
    deal: Option<(bool, u64)>,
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

/// The connection to a shard ended. The menu runs on a local channel, which closes on every join.
fn leaves_shard(line: &str) -> bool {
    line.contains("<SystemQuit>")
        || line.contains("<Channel Disconnected>")
            && !line.contains("remoteAddr=<local>")
            && !line.contains("reason=\"Nub destroyed\"")
}

/// Display name for a location code from the log.
pub fn place_name(code: &str) -> String {
    crate::places::name(code)
}

/// `ANVL_Hornet_F7A_Mk2` → `ANVL Hornet F7A Mk2`; numeric instance ids are dropped.
pub fn pretty(code: &str) -> String {
    code.split('_')
        .filter(|part| !(part.len() > 6 && part.bytes().all(|byte| byte.is_ascii_digit())))
        .collect::<Vec<_>>()
        .join(" ")
}

/// `AEGS_Gladius_PU_AI_CRIM_IK` → `AEGS_Gladius`: which AI flies it is no news, and only the bare ship has a name.
fn airframe(class: &str) -> &str {
    ["_PU_AI", "_AI_", "_GS_", "_Unmanned"]
        .iter()
        .filter_map(|mark| class.find(mark))
        .min()
        .map_or(class, |end| &class[..end])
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
        if self.intel.tally.started.is_empty() {
            self.intel.tally.started = clip(timestamp(line), 32);
        }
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
            self.intel.presence.shard_since = Some(clip(timestamp(line), 32));
            self.intel.tally.shards += 1;
            self.intel.missions.clear();
            self.intel.channels.clear();
        } else if line.contains("<RequestLocationInventory>") {
            self.intel.presence.location = field(between(line, "Location[", "]"));
        } else if line.contains("<Calculate Route>")
            && line.contains("Projected Start Location is ")
        {
            // Plotting a route names where you are, readably ("Everus Harbor", "Ita").
            self.intel.presence.location =
                field(between(line, "Projected Start Location is ", " for route"));
        } else if line.contains("<Player Selected Quantum Target") {
            // A bare number is a mission's beacon or another unnamed point.
            self.intel.presence.qt_destination =
                field(between(line, "selected point ", " as their destination"))
                    .filter(|point| !point.bytes().all(|byte| byte.is_ascii_digit()));
        } else if line.contains("<Quantum Drive Arrived - Arrived at Final Destination>") {
            if let Some(destination) = self.intel.presence.qt_destination.take() {
                self.intel.presence.location = Some(destination);
            }
            self.intel.tally.jumps += 1;
        } else if line.contains("<MissionEnded>") {
            if let Some(id) = between(line, "mission_id ", " ") {
                self.intel.missions.retain(|mission| mission.id != id);
                let state = line.split("MISSION_STATE_").nth(1).unwrap_or_default();
                let state = state.split(' ').next().unwrap_or_default();
                self.mission_ended(line, id, state);
            }
        } else if line.contains("<EndMission>") {
            // The only line an abandoned contract leaves; a finished or failed one gets both.
            if let Some(id) = between(line, "MissionId[", "]") {
                self.intel.missions.retain(|mission| mission.id != id);
            }
        } else if line.contains("> Sending SShop") {
            // Prices are for the whole deal: 100 bottles at 7 read `client_price[700.000000]`.
            let price = ["price[", "amount["]
                .iter()
                .find_map(|start| between(line, start, "]")?.parse::<f64>().ok());
            if let Some(price) = price.filter(|price| (0. ..1e12).contains(price)) {
                let buying = line.contains("BuyRequest");
                self.deal = Some((buying, price as u64));
                self.settle(|total, price| total + price);
            }
        } else if (line.contains("ShopFlowResponse") || line.contains("TransactionResponse"))
            && !line.contains("result[Success]")
        {
            self.settle(u64::saturating_sub);
            self.deal = None;
        } else if line.contains("<Vehicle Destroyed>") {
            self.vehicle_destroyed(line);
        } else if leaves_shard(line) {
            self.intel.presence.shard = None;
            self.intel.presence.shard_since = None;
            // They stay behind without a word; the few that outlive a crash are announced again.
            self.intel.missions.clear();
            if line.contains("<Channel Disconnected>") {
                let reason = between(line, "reason=\"", "\"").unwrap_or("unknown");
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
        for (said, joined) in [
            ("You have joined channel '", true),
            ("You have left the channel '", false),
        ] {
            let Some((ship, owner)) = text
                .strip_prefix(said)
                .and_then(|rest| rest.trim_end_matches(['.', '\'']).rsplit_once(" : "))
            else {
                continue;
            };
            let channel = (clip(ship, 120), clip(owner, 120));
            let channels = &mut self.intel.channels;
            channels.retain(|known| *known != channel);
            if joined {
                channels.push(channel);
            }
            return;
        }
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
        let tally = &mut self.intel.tally;
        match title {
            "Incapacitated" => tally.downs += 1,
            "Received Blueprint" => tally.blueprints.push(clip(detail, 160)),
            "Entering Armistice Zone - Combat Prohibited" => presence.armistice = Some(true),
            // The last known place stays: near it beats nothing when coordinating.
            "Leaving Armistice Zone - Caution Advised" => presence.armistice = Some(false),
            "Entered Monitored Space" => presence.monitored = Some(true),
            "Exited Monitored Space" => presence.monitored = Some(false),
            _ if title.starts_with("Entered ") && title.ends_with(" Jurisdiction") => {
                presence.jurisdiction = field(Some(&title[8..title.len() - 13]));
            }
            "Standby, Local Emergency Services Are En Route" => {
                let text = "Emergency services en route".into();
                self.event(line, key("rescue"), "rescue", text, None);
            }
            "Contract Accepted" => {
                tally.accepted += 1;
                if let Some(id) = mission.map(|id| clip(id, 40)) {
                    self.titles.insert(id.clone(), clip(detail, 160));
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

    fn settle(&mut self, count: impl Fn(u64, u64) -> u64) {
        if let Some((buying, price)) = self.deal {
            let tally = &mut self.intel.tally;
            let total = if buying {
                &mut tally.spent
            } else {
                &mut tally.sold
            };
            *total = count(*total, price);
        }
    }

    /// Alpha 5.0 shows no "Contract Complete" notification, but every version logs this.
    fn mission_ended(&mut self, line: &str, id: &str, state: &str) {
        // Each ends once; one never accepted here is a stage of another or someone else's.
        let Some(title) = self.titles.remove(id) else {
            return;
        };
        let tally = &mut self.intel.tally;
        let word = match state {
            "COMPLETED" => {
                tally.completed.push(title.clone());
                "Complete"
            }
            "FAILED" => {
                tally.failed += 1;
                "Failed"
            }
            _ => return,
        };
        tally.endings.push((clip(id, 40), word == "Failed"));
        let key = format!("ended:{id}");
        self.event(line, key, "contract", format!("{word} {title}"), None);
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
        let class = airframe(class);
        let ship = crate::strings::class_name(class).map_or_else(|| pretty(class), str::to_string);
        let wreck = if level == "1" {
            "disabled"
        } else {
            "destroyed"
        };
        let key = format!("ship:{id}:{level}");
        let killed = !mine && me.is_some() && killer_id == me;
        if (mine || killed) && self.wrecks.insert(id.to_string()) {
            let tally = &mut self.intel.tally;
            let list = if mine {
                &mut tally.losses
            } else {
                &mut tally.kills
            };
            list.push(clip(&ship, 120));
        }
        if mine {
            let (text, who) = if killer_id == me || killer_id == Some(owner) {
                (format!("{ship} {wreck} ({reason})"), None)
            } else {
                (format!("{ship} {wreck} by {killer}"), Some(killer))
            };
            self.event(line, key, "ship_lost", text, who);
        } else if killed {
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

/// Past game sessions, newest first: the game keeps the old logs in `logbackups` next to `Game.log`.
pub fn history(log: Option<PathBuf>) -> Vec<Tally> {
    let folder = log
        .or_else(find_log)
        .and_then(|log| Some(log.parent()?.join("logbackups")));
    let files = folder.and_then(|folder| std::fs::read_dir(folder).ok());
    let mut sessions: Vec<Tally> = files
        .into_iter()
        .flatten()
        .flatten()
        .filter(|file| file.file_name().to_string_lossy().starts_with("Game"))
        .filter_map(|file| session(&file.path()))
        .collect();
    sessions.sort_by(|a, b| b.started.cmp(&a.started));
    sessions
}

/// The finished logs the game still keeps next to `log`, oldest first.
fn old_logs(log: &Path) -> Vec<PathBuf> {
    let folder = log.parent().map(|parent| parent.join("logbackups"));
    let mut files: Vec<_> = folder
        .and_then(|folder| std::fs::read_dir(folder).ok())
        .into_iter()
        .flatten()
        .flatten()
        .filter(|file| file.file_name().to_string_lossy().starts_with("Game"))
        .filter_map(|file| Some((file.metadata().ok()?.modified().ok()?, file.path())))
        .collect();
    files.sort();
    files.into_iter().map(|(_, path)| path).collect()
}

/// What the finished logs of one install said, so each is read once and nothing is lost when the game deletes it.
#[derive(Clone, Default, Deserialize, Serialize)]
struct Book {
    /// File names of the logs already in here.
    read: HashSet<String>,
    stays: Vec<Stay>,
    stash: Stash,
}

/// The saved books by log folder. Add fields with a default: a file that doesn't parse is started over from the
/// logs that are left.
type Books = HashMap<String, Book>;

/// The book of `log`'s install with every log not in it yet added, saved to `cache`, and then `log` itself, which
/// is still being written and so never saved.
fn book(log: PathBuf, cache: Option<&Path>) -> Book {
    // One at a time: two lists opened together would both read everything and share the temp file.
    static READING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _reading = READING
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let saved = cache.map(std::fs::read);
    // There, but not readable right now: don't replace it with less.
    let blocked =
        matches!(&saved, Some(Err(error)) if error.kind() != std::io::ErrorKind::NotFound);
    let mut books: Books = saved
        .and_then(Result::ok)
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let folder = log.parent().unwrap_or(&log).to_string_lossy().into_owned();
    let book = books.entry(folder).or_default();
    let mut added = false;
    for path in old_logs(&log) {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        if book.read.contains(name.as_ref()) {
            continue;
        }
        if let Ok(bytes) = std::fs::read(&path) {
            book.add(&String::from_utf8_lossy(&bytes), false);
            book.read.insert(name.into_owned());
            added = true;
        }
    }
    let mut now = book.clone();
    if let Some(cache) = cache.filter(|_| added && !blocked) {
        let temp = cache.with_extension("json.tmp");
        let written = serde_json::to_vec(&books)
            .map_err(std::io::Error::from)
            .and_then(|json| std::fs::write(&temp, json))
            .and_then(|()| std::fs::rename(&temp, cache));
        if let Err(error) = written {
            eprintln!("log book not saved: {error}");
        }
    }
    if let Ok(bytes) = std::fs::read(&log) {
        now.add(&String::from_utf8_lossy(&bytes), !game_closed(&log));
    }
    now
}

impl Book {
    fn add(&mut self, text: &str, running: bool) {
        self.stays.extend(stays(text, running));
        self.stash.read(text);
    }
}

/// One stay on a game server (shard). Times are the log's, ISO 8601 UTC.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Stay {
    pub shard: String,
    pub joined: String,
    /// `None`: you are still on it.
    pub left: Option<String>,
}

/// Every server you were on, over every log seen so far (kept in the file `cache`), newest first.
pub fn shards(log: Option<PathBuf>, cache: Option<&Path>) -> Vec<Stay> {
    let Some(log) = log.or_else(find_log) else {
        return Vec::new();
    };
    let mut all = book(log, cache).stays;
    all.sort_by(|a, b| b.joined.cmp(&a.joined));
    all.dedup_by(|a, b| a.joined == b.joined);
    all
}

/// The stays in one log. A crash logs no leaving: unless the game is still `running`, the last
/// line's time ends that stay.
fn stays(text: &str, running: bool) -> Vec<Stay> {
    let mut stays: Vec<Stay> = Vec::new();
    let mut last = "";
    // Some server changes log no leaving either: the next join ends the stay.
    let end = |stays: &mut Vec<Stay>, at: &str| {
        if let Some(stay) = stays.last_mut().filter(|stay| stay.left.is_none()) {
            stay.left = Some(clip(at, 32));
        }
    };
    for line in text.lines() {
        // Continued lines can start with `<` too.
        if timestamp(line).ends_with('Z') {
            last = timestamp(line);
        }
        if line.contains("<Join PU>") {
            end(&mut stays, last);
            if let Some(shard) = field(between(line, "shard[", "]")) {
                stays.push(Stay {
                    shard,
                    joined: clip(last, 32),
                    left: None,
                });
            }
        } else if leaves_shard(line) {
            end(&mut stays, last);
        }
    }
    if !running {
        end(&mut stays, last);
    }
    stays
}

/// An item last put into the storage of a landing zone or station, from the log's inventory moves.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Left {
    /// The game's class code, and its name when the game text knows it.
    pub item: String,
    pub name: Option<String>,
    pub place: String,
    /// Moves in minus moves out: whole stacks count once, so it's a hint, not a stock.
    pub count: u32,
    /// The last move, ISO 8601 UTC.
    pub at: String,
}

/// Where items were left, over every log seen so far (kept in the file `cache`), last moved first.
pub fn stash(log: Option<PathBuf>, cache: Option<&Path>) -> Vec<Left> {
    log.or_else(find_log)
        .map(|log| book(log, cache).stash.rows())
        .unwrap_or_default()
}

#[derive(Clone, Default, Deserialize, Serialize)]
struct Stash {
    /// Storage id -> place code: the moves only name the id, the request before them the place.
    places: HashMap<String, String>,
    /// Storage id -> item class -> moves in minus moves out, and when last.
    items: HashMap<String, HashMap<String, (i32, String)>>,
}

impl Stash {
    fn read(&mut self, text: &str) {
        let mut asked = None;
        for line in text.lines() {
            if line.contains("<RequestLocationInventory>") {
                asked = between(line, "Location[", "]");
            } else if line.contains("<Add Inventory Management Move>") {
                self.moved(line, asked);
            }
        }
    }

    fn moved(&mut self, line: &str, asked: Option<&str>) -> Option<()> {
        let kind = between(line, "Type[", "]")?;
        let storage = |field: &str| {
            let (_, id) = between(line, field, "]")?.split_once(":Location:")?;
            Some(id.to_string())
        };
        let (source, target) = (storage("SourceInventory["), storage("TargetInventory["));
        for id in [&source, &target].into_iter().flatten() {
            if let Some(place) = asked {
                self.places.insert(id.clone(), place.to_string());
            }
        }
        // "Store" names the storage an item from your hands goes into as its source.
        let (id, step) = match (kind, source, target) {
            ("Store", Some(id), _) => (id, 1),
            ("Move" | "Stack", None, Some(id)) => (id, 1),
            ("Move" | "Stack" | "Interaction" | "Drop", Some(id), None) => (id, -1),
            _ => return None,
        };
        // One class, or several as `[[a] [b] ]`.
        let classes = between(line, "ItemClass[", "] StoredEntity")?;
        for class in classes
            .split(['[', ']', ' '])
            .filter(|class| !class.is_empty() && *class != "Default")
        {
            let row = self
                .items
                .entry(id.clone())
                .or_default()
                .entry(class.to_string())
                .or_default();
            // What was there before the oldest log can be taken out too: never below none.
            *row = ((row.0 + step).max(0), clip(timestamp(line), 32));
        }
        Some(())
    }

    fn rows(self) -> Vec<Left> {
        let mut rows: Vec<Left> = self
            .items
            .into_iter()
            .flat_map(|(id, items)| {
                items
                    .into_iter()
                    .map(move |(item, row)| (id.clone(), item, row))
            })
            .filter(|(_, _, (count, _))| *count > 0)
            .filter_map(|(id, item, (count, at))| {
                Some(Left {
                    name: strings::class_name(&item).map(str::to_string),
                    place: places::name(self.places.get(&id)?),
                    count: count as u32,
                    item,
                    at,
                })
            })
            .collect();
        rows.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.item.cmp(&b.item)));
        rows
    }
}

/// One finished Game.log. None when nobody entered the universe in it.
fn session(path: &Path) -> Option<Tally> {
    let bytes = std::fs::read(path).ok()?;
    let mut parser = Parser::default();
    let mut ended = "";
    let text = String::from_utf8_lossy(&bytes);
    for line in text.lines() {
        parser.line(line);
        // Continued lines can start with `<` too.
        if timestamp(line).ends_with('Z') {
            ended = timestamp(line);
        }
    }
    let mut tally = parser.intel.tally;
    tally.ended = Some(clip(ended, 32));
    (tally.shards > 0).then_some(tally)
}

/// The player's rebinds (`actionmaps.xml`) of the install `log` belongs to, else the one
/// `find_log` picks.
pub fn own_keybinds(log: Option<PathBuf>) -> Option<String> {
    let bytes = std::fs::read(keybinds_file(&log.or_else(find_log)?)?).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn keybinds_file(log: &Path) -> Option<PathBuf> {
    // Linux: the game's folders come in either case.
    ["user/client", "USER/Client", "USER/client"]
        .iter()
        .find_map(|user| {
            let file = format!("{user}/0/Profiles/default/actionmaps.xml");
            Some(log.parent()?.join(file)).filter(|file| file.is_file())
        })
}

/// Saves the player's rebinds, only ever because they pressed SAVE. The game keeps its own copy while it
/// runs and writes that back, so `actionmaps.xml` (`edited`, made from `seen`) is only replaced while the
/// game is closed, with the old one kept as `actionmaps.before-starwing.xml`: true. Otherwise `profile`
/// goes where the game's menu lists control profiles to load: false.
pub fn save_keybinds(
    log: Option<PathBuf>,
    seen: &str,
    edited: &str,
    profile: &str,
) -> Result<bool, String> {
    let log = log.or_else(find_log).ok_or("No game install found.")?;
    let file = keybinds_file(&log).ok_or("The game has no keybinds file yet: start it once.")?;
    let text = |error: std::io::Error| format!("Could not save: {error}");
    if std::fs::read_to_string(&file).map_err(text)? != seen {
        return Err("The game changed your keybinds meanwhile. Check them and save again.".into());
    }
    if game_closed(&log) {
        std::fs::copy(&file, file.with_file_name("actionmaps.before-starwing.xml"))
            .map_err(text)?;
        let new = file.with_file_name("actionmaps.starwing-new.xml");
        std::fs::write(&new, edited).map_err(text)?;
        std::fs::rename(&new, &file).map_err(text)?;
        return Ok(true);
    }
    // <user>/0/Profiles/default/actionmaps.xml -> <user>/0
    let user = file.ancestors().nth(3).ok_or("No game install found.")?;
    let folder = ["controls/mappings", "Controls/Mappings"]
        .map(|folder| user.join(folder))
        .into_iter()
        .find(|folder| folder.is_dir())
        .unwrap_or_else(|| user.join("controls/mappings"));
    std::fs::create_dir_all(&folder).map_err(text)?;
    std::fs::write(folder.join("StarWing.xml"), profile).map_err(text)?;
    Ok(false)
}

/// Windows lets nobody open a running program for writing. Anything but a clear yes counts as running,
/// which is also all Linux (Wine) can tell.
fn game_closed(log: &Path) -> bool {
    let exe = log.with_file_name("Bin64").join("StarCitizen.exe");
    cfg!(windows) && std::fs::OpenOptions::new().write(true).open(exe).is_ok()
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
            parser.wrecks.clear();
            parser.titles.clear();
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
pub async fn collect(
    output: watch::Sender<LogIntel>,
    mut chosen: watch::Receiver<Option<PathBuf>>,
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
            let (current, changed) = tokio::task::spawn_blocking(move || {
                let changed = current.poll().unwrap_or(false);
                (current, changed)
            })
            .await
            .expect("log reader task");
            if changed {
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

    #[test]
    fn keybinds_go_to_the_file_only_while_the_game_is_closed() {
        let root = std::env::temp_dir().join(format!("starwing-binds-{}", std::process::id()));
        let user = root.join("user/client/0");
        let file = user.join("Profiles/default/actionmaps.xml");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "old").unwrap();
        let save = |seen| save_keybinds(Some(root.join("Game.log")), seen, "new", "profile");
        // Changed since it was read: nothing is written.
        assert!(save("older").is_err());
        // No program to ask about counts as running.
        assert_eq!(save("old"), Ok(false));
        let profile = user.join("controls/mappings/StarWing.xml");
        assert_eq!(std::fs::read_to_string(profile).unwrap(), "profile");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "old");
        if cfg!(windows) {
            std::fs::create_dir_all(root.join("Bin64")).unwrap();
            std::fs::write(root.join("Bin64/StarCitizen.exe"), "").unwrap();
            assert_eq!(save("old"), Ok(true));
            assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
            let kept = file.with_file_name("actionmaps.before-starwing.xml");
            assert_eq!(std::fs::read_to_string(kept).unwrap(), "old");
        }
        std::fs::remove_dir_all(root).unwrap();
    }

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
    fn tally_counts_a_session() {
        const BLUEPRINT: &str = r#"<2026-11-26T06:34:12.044Z> [Notice] <SHUDEvent_OnNotification> Added notification "Received Blueprint: Skarnov "Raider Camo" Rifle: " [82] to queue. New queue size: 4, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]
<2026-11-26T06:35:00.000Z> [Notice] <CEntityComponentShopUIProvider::SendShopBuyRequest> Sending SShopBuyRequest - playerId[1001] shopId[2] shopName[SCShop_Cargo_Office] kioskId[3] client_price[700.000000] itemClassGUID[72b91153-5a3e-4d71-af5c-f6c57ea2891a] itemName[Drink_bottle_cruz_01_lux_a] quantity[100]  [Team_CoreGameplayFeatures][Shops][UI]
<2026-11-26T06:35:01.000Z> [Notice] <CEntityComponentShopUIProvider::RmShopFlowResponse> Received ShopFlowResponse - playerId[1001] shopId[2] shopName[SCShop_Cargo_Office] kioskId[3] kioskState[BuyRequestProcessing] result[Success] type[Buying] [Team_CoreGameplayFeatures][Shops][UI]
<2026-11-26T06:36:00.000Z> [Notice] <CEntityComponentCommodityUIProvider::SendCommodityBuyRequest> Sending SShopCommodityBuyRequest - playerId[1001] shopId[4] shopName[SCShop_Admin_lt_base_g] kioskId[5] price[22200.000000] shopPricePerCentiSCU[2.312420] resourceGUID[b999ef65-35be-45bf-908a-5eac6e06ba12] autoLoading[1] quantity[9600.000000 cSCU] Cargo Box Data: boxSize[24.000000] | unitAmount[4] [Team_CoreGameplayFeatures][Shops][UI]
<2026-11-26T06:36:09.000Z> [Error] <CEntityComponentCommodityUIProvider::RmToken_CommodityTransactionResponse> Commodity Transaction Response Error - playerId[1001] result[CargoCreationFailed] type[Buying] [Team_CoreGameplayFeatures][Shops]
<2026-11-26T06:37:00.000Z> [Notice] <CEntityComponentCommodityUIProvider::SendCommoditySellRequest> Sending SShopCommoditySellRequest - playerId[1001] shopId[6] shopName[SCShop_Admin_lt_base_g] kioskId[7] amount[29248.000000] resourceGUID[b999ef65-35be-45bf-908a-5eac6e06ba12] autoLoading[1] quantity[160] transactionMode[CargoGrid] Cargo Box Data:  [boxSize[16] | unitAmount[4]] [Team_CoreGameplayFeatures][Shops][UI]
"#;
        let mut parser = Parser::default();
        for text in [HISTORY, LIVE, BLUEPRINT] {
            parse(&mut parser, text);
        }
        let tally = &parser.intel.tally;
        assert_eq!(tally.started, "2026-11-26T05:18:30.776Z");
        assert_eq!((tally.accepted, tally.shards, tally.downs), (2, 1, 1));
        assert_eq!(tally.jumps, 1);
        // The refused commodity deal doesn't count.
        assert_eq!((tally.spent, tally.sold), (700, 29_248));
        assert_eq!(tally.completed, ["Deliver Cargo"]);
        // Each wreck once, however many lines it gets.
        assert_eq!((tally.kills.len(), tally.losses.len()), (1, 1));
        assert_eq!(tally.blueprints, ["Skarnov \"Raider Camo\" Rifle"]);
    }

    #[test]
    fn stays_run_from_join_to_leave() {
        const JOIN: &str = r#"<2026-12-23T21:01:57.240Z> [Notice] <Join PU> address[10.0.0.1] port[64363] shard[pub_euw1b_1_100] locationId[-1] [Team_GameServices][GIM][Matchmaking]
<2026-12-23T21:01:57.257Z> [Notice] <Channel Disconnected> cause=30076 reason="DisconnectLight" frame=4277 isRemote=0 viewState=eCVS_InGame map="megamap" gamerules="SC_Frontend" hostType="Replicant" remoteAddr=<local>:12300
"#;
        const LEAVE: &str = r#"<2026-12-23T21:21:37.416Z> [Notice] <Channel Disconnected> cause=30016 reason="Remote Disconnect - Player requested disconnect" frame=42529 isRemote=1 viewState=eCVS_InGame map="megamap" gamerules="SC_Default" hostType="Replicant" remoteAddr=10.0.0.1:64363
"#;
        const AGAIN: &str = r#"<2026-12-23T21:30:00.000Z> [Notice] <Join PU> address[10.0.0.1] port[1] shard[pub_euw1b_1_100] locationId[-1]
<2026-12-23T22:00:00.000Z> [Notice] <Join PU> address[10.0.0.1] port[1] shard[pub_euw1b_1_050] locationId[-1]
<2026-12-23T22:10:00.000Z> [Notice] <Anything>
"#;
        let mut parser = Parser {
            live: true,
            ..Default::default()
        };
        parse(&mut parser, JOIN);
        let presence = &parser.intel.presence;
        assert_eq!(presence.shard.as_deref(), Some("pub_euw1b_1_100"));
        assert_eq!(
            presence.shard_since.as_deref(),
            Some("2026-12-23T21:01:57.240Z")
        );
        assert!(
            parser.intel.events.is_empty(),
            "closing the menu is no disconnect"
        );
        parse(&mut parser, LEAVE);
        assert_eq!(parser.intel.presence.shard, None);
        assert_eq!(parser.intel.presence.shard_since, None);

        let text = [JOIN, LEAVE, AGAIN].concat();
        let times = |running| -> Vec<_> {
            stays(&text, running)
                .into_iter()
                .map(|stay| (stay.joined[11..16].to_string(), stay.left))
                .collect()
        };
        let at = |time: &str| Some(format!("2026-12-23T{time}Z"));
        let row = |joined: &str, left| (joined.to_string(), left);
        let mut expected = vec![
            row("21:01", at("21:21:37.416")),
            row("21:30", at("22:00:00.000")),
            row("22:00", None),
        ];
        assert_eq!(times(true), expected);
        expected[2].1 = at("22:10:00.000");
        assert_eq!(times(false), expected, "a crash ends with the log");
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
            intel.presence.crew_channel, None,
            "joining a ship's channel doesn't put you in it"
        );
        let own = ("RSI Constellation Mk V Centaurus".into(), "PilotOne".into());
        assert_eq!(intel.channels, [own]);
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
    fn contracts_go_when_abandoned_or_left_behind() {
        let accept = |id: &str| {
            format!(
                r#"<2026-12-29T00:17:43.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "Contract Accepted:  Haul {id}: " [8] to queue. New queue size: 1, MissionId: [{id}], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]"#
            )
        };
        let held = |parser: &Parser| -> Vec<String> {
            let missions = parser.intel.missions.iter();
            missions.map(|mission| mission.id.clone()).collect()
        };
        let mut parser = Parser::default();
        for id in ["a1", "b2", "c3"] {
            parser.line(&accept(id));
        }
        parser.line("<2026-12-29T00:20:00.000Z> [Notice] <EndMission> Ending mission for player. MissionId[a1] Player[me] PlayerId[1] CompletionType[Abandon] Reason[Player left] [Team_MissionFeatures][Missions]");
        assert_eq!(held(&parser), ["b2", "c3"]);
        // A finished one still counts, whichever of its two lines comes first.
        parser.line("<2026-12-29T00:21:00.000Z> [Notice] <EndMission> Ending mission for player. MissionId[b2] Player[me] PlayerId[1] CompletionType[Complete] Reason[Mission Ended] [Team_MissionFeatures][Missions]");
        parser.line("<2026-12-29T00:21:00.000Z> [Notice] <MissionEnded> Received MissionEnded push message for: mission_id b2 - mission_state MISSION_STATE_COMPLETED [Team_GameServices][Missions]");
        assert_eq!(parser.intel.tally.completed, ["Haul b2"]);
        assert_eq!(parser.intel.tally.endings, [("b2".to_string(), false)]);
        parser.line("<2026-12-29T00:30:00.000Z> [Notice] <SystemQuit> ");
        assert!(held(&parser).is_empty());
        // After a crash the game announces the ones that lived on.
        parser.line(&accept("c3"));
        assert_eq!(held(&parser), ["c3"]);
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
                (
                    "ship_lost",
                    "RSI Constellation Mk5 Centaurus destroyed by Raider",
                    Some("Raider")
                ),
                ("ship_kill", "CRUS Starlifter A2 destroyed", None),
                ("rescue", "Emergency services en route", None),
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

    #[test]
    fn stash_follows_items_in_and_out_of_storage() {
        let line = |minute: u32, kind: &str, from: &str, to: &str, class: &str| {
            format!(
                "<2026-12-02T17:{minute:02}:00.000Z> [Notice] <Add Inventory Management Move> New Request[1] Player[me] Type[{kind}] SourceInventory[{from}] TargetInventory[{to}] ItemClass[{class}] StoredEntity[NULL] LocallyDetached[No] [Team_CoreGameplayFeatures][Inventory]\n"
            )
        };
        let (bag, base) = ("961184888919:Container:0", "204771962663:Location:17");
        let mut text = String::from(
            "<2026-12-02T17:00:00.000Z> [Notice] <RequestLocationInventory> Player[me] requested inventory for Location[Stanton1_Lorville] [Inventory]\n",
        );
        text += &line(1, "Move", bag, base, "[gun_a] [mag_b] [mag_b] ");
        text += &line(2, "Store", base, "INVALID", "helmet_c");
        text += &line(3, "Interaction", base, "INVALID", "gun_a");
        text += &line(4, "Drop", base, "INVALID", "never_seen");
        text += &line(5, "Move", base, base, "helmet_c");
        text += &line(6, "Move", bag, bag, "helmet_c");
        let mut stash = Stash::default();
        stash.read(&text);
        let rows: Vec<_> = stash
            .rows()
            .into_iter()
            .map(|row| (row.item, row.count, row.place, row.at))
            .collect();
        let place = places::name("Stanton1_Lorville");
        let at = |minute| format!("2026-12-02T17:0{minute}:00.000Z");
        assert_eq!(
            rows,
            [
                ("helmet_c".into(), 1, place.clone(), at(2)),
                ("mag_b".into(), 2, place, at(1)),
            ]
        );
    }

    /// `cargo test -p starwing-core real_stash -- --ignored --nocapture`: what your own logs yield.
    #[test]
    #[ignore]
    fn real_stash() {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            strings::init(&PathBuf::from(appdata).join("dev.starwing.desktop/strings"));
        }
        for row in stash(None, None) {
            println!("{row:?}");
        }
    }

    /// `cargo test real_shards -- --ignored --nocapture` lists the servers your own logs name.
    #[test]
    #[ignore]
    fn real_shards() {
        let cache = std::env::temp_dir().join(format!("starwing-real-{}.json", std::process::id()));
        for _ in 0..2 {
            let start = std::time::Instant::now();
            let rows = shards(None, Some(&cache));
            println!("{} stays in {:?}", rows.len(), start.elapsed());
        }
        println!("{} bytes kept", std::fs::metadata(&cache).unwrap().len());
        for stay in shards(None, Some(&cache)) {
            println!("{stay:?}");
        }
        std::fs::remove_file(cache).unwrap();
    }

    #[test]
    fn logs_are_read_once_and_kept_when_the_game_deletes_them() {
        let dir = std::env::temp_dir().join(format!("starwing-book-{}", std::process::id()));
        let backups = dir.join("logbackups");
        std::fs::create_dir_all(&backups).unwrap();
        let (log, cache) = (dir.join("Game.log"), dir.join("logbook.json"));
        let text = |day: u32, item: &str| {
            format!(
                "<2026-12-{day:02}T10:00:00.000Z> [Notice] <Join PU> address[1] port[2] shard[pub_use1b_1_0{day}] locationId[1]\n\
                 <2026-12-{day:02}T10:01:00.000Z> [Notice] <RequestLocationInventory> Player[me] requested inventory for Location[Stanton1_Lorville] [Inventory]\n\
                 <2026-12-{day:02}T10:02:00.000Z> [Notice] <Add Inventory Management Move> New Request[1] Player[me] Type[Move] SourceInventory[9:Container:0] TargetInventory[8:Location:17] ItemClass[{item}] StoredEntity[NULL]\n\
                 <2026-12-{day:02}T11:00:00.000Z> [Notice] <SystemQuit> bye\n"
            )
        };
        let old = backups.join("Game Build(1) 10 Dec 26 (10 00 00).log");
        std::fs::write(&old, text(10, "gun_a")).unwrap();
        std::fs::write(&log, text(11, "gun_a")).unwrap();
        let days = || -> Vec<String> {
            let rows = shards(Some(log.clone()), Some(&cache));
            rows.iter().map(|stay| stay.joined[8..10].into()).collect()
        };
        let guns = || stash(Some(log.clone()), Some(&cache))[0].count;
        assert_eq!((days(), guns()), (vec!["11".into(), "10".into()], 2));

        // The next start of the game: its log becomes an old one, and the oldest goes.
        std::fs::rename(&log, backups.join("Game Build(1) 11 Dec 26 (10 00 00).log")).unwrap();
        std::fs::remove_file(&old).unwrap();
        std::fs::write(&log, text(12, "gun_a")).unwrap();
        for _ in 0..2 {
            assert_eq!(days(), ["12", "11", "10"]);
            assert_eq!(guns(), 3, "each log counts once");
        }

        // A damaged file starts over from what is left.
        std::fs::write(&cache, "{").unwrap();
        assert_eq!(days(), ["12", "11"]);
        std::fs::remove_dir_all(dir).unwrap();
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
        let past = history(None);
        println!("{} past sessions", past.len());
        for tally in past.iter().take(8) {
            println!("{tally:?}");
        }
    }
}
