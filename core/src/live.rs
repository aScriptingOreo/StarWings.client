use crate::{
    auth::{Api, Role, Wing},
    game::{self, GameState, HudTelemetry, MAX_SNAPSHOT, Reading, Sections},
    gamelog::{LogEvent, LogIntel, Mission, Presence},
};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, VecDeque},
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    net::TcpStream,
    sync::{mpsc, watch},
    time::{Instant, MissedTickBehavior, interval, sleep, timeout},
};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async_with_config,
    tungstenite::{
        self, Message, client::IntoClientRequest, http::header::AUTHORIZATION,
        protocol::WebSocketConfig,
    },
};

const VERSION: u8 = 1;
/// How long a dropped link keeps showing the last view before the wing goes offline.
const GRACE: Duration = Duration::from_secs(7);
const KEEPALIVE: Duration = Duration::from_secs(25);
const CONNECTION_TIMEOUT: Duration = Duration::from_secs(35);
/// Older servers answer this text ping; current ones also get protocol pings, which
/// Cloudflare answers for free without waking the Durable Object.
const PONG: &str = "starwing:pong";
/// The server's relay header carries a member's presence and contracts.
const MAX_HEADER: usize = 8 * 1024;
/// How often a reading may go out. Incoming messages are what Cloudflare bills.
const SEND_EVERY: Duration = Duration::from_secs(1);
/// Matches the server's per-reading cap; the rest wait for the next tick.
const MAX_EVENTS_PER_READING: usize = 5;
/// Wing events kept for display, newest last.
const MAX_FEED: usize = 50;
/// The same news from another pilot within this long is one line with both names.
const SAME_NEWS: Duration = Duration::from_secs(600);
/// Chat lines kept in memory (never stored anywhere), newest last.
const MAX_CHAT: usize = 50;
/// Matches the server's limit; longer lines are cut, not rejected.
const MAX_CHAT_CHARS: usize = 200;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Connection {
    #[default]
    Connecting,
    Connected,
    Offline,
    AssignmentChanged,
    SessionExpired,
    Replaced,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub member_id: String,
    pub display_name: String,
    #[serde(default)]
    pub wing_id: Option<String>,
    #[serde(default)]
    pub role: Role,
    connected: bool,
    telemetry: Option<Reading>,
    updated_at: Option<u64>,
    #[serde(default)]
    pub presence: Option<Presence>,
    /// None when the server doesn't know (it just woke up); keep what we had.
    #[serde(default)]
    missions: Option<Vec<Mission>>,
    #[serde(skip)]
    hud: Option<Arc<HudTelemetry>>,
    /// The last full snapshot, by section, that partial ones merge into.
    #[serde(skip)]
    sections: Option<Arc<Sections>>,
    /// Came in while this device had no game data of its own. In your own row: you're playing on another device.
    #[serde(skip)]
    elsewhere: bool,
}

impl Member {
    pub fn connected(&self) -> bool {
        self.connected
    }

    pub fn missions(&self) -> &[Mission] {
        self.missions.as_deref().unwrap_or_default()
    }

    /// Relayed readings and rosters omit what the server forgot; keep our copy then.
    fn keep_intel(&mut self, previous: &Member) {
        if self.presence.is_none() {
            self.presence.clone_from(&previous.presence);
        }
        if self.missions.is_none() {
            self.missions.clone_from(&previous.missions);
        }
    }

    /// Works a relayed snapshot into `previous`, the sections known so far.
    fn read(
        &mut self,
        previous: Option<Arc<Sections>>,
        snapshot: Option<&[u8]>,
        full: Option<bool>,
    ) {
        self.sections = match (snapshot.and_then(game::split), full, previous) {
            (Some(mut delta), Some(false), Some(previous)) => {
                for (tag, bytes) in previous.iter() {
                    delta.entry(*tag).or_insert_with(|| bytes.clone());
                }
                Some(Arc::new(delta))
            }
            // Only the summary changed.
            (None, Some(false), previous) => previous,
            // With nothing to merge into, a delta's own sections beat the bare summary.
            (received, _, _) => received.map(Arc::new),
        };
        self.hud = self
            .sections
            .as_deref()
            .and_then(|sections| HudTelemetry::from_snapshot(&game::join(sections)))
            .map(Arc::new);
    }

    pub fn hud(&self) -> Option<Arc<HudTelemetry>> {
        if !self.connected() {
            return None;
        }
        self.hud.clone().or_else(|| {
            Some(Arc::new(HudTelemetry::from_reading(
                self.telemetry.as_ref()?,
            )))
        })
    }
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedEntry {
    pub member_id: String,
    pub event: LogEvent,
    #[serde(skip, default = "Instant::now")]
    pub received: Instant,
    /// Who else reported the same news, and their event's key (each log stamps its own time).
    #[serde(skip)]
    pub also: Vec<(String, String)>,
}

/// A party shares its contracts and its jumps. Going down or losing a ship is each pilot's own news.
fn shared_news(kind: &str) -> bool {
    matches!(kind, "contract" | "qt_arrived")
}

/// Text to compare: players' game texts differ in markup (`<EM3>`) and notes (`[BP]*`).
fn bare(text: &str) -> String {
    let mut depth = 0u32;
    let kept: String = text
        .chars()
        .filter(|character| match character {
            '<' | '[' => {
                depth += 1;
                false
            }
            '>' | ']' => {
                depth = depth.saturating_sub(1);
                false
            }
            '*' => false,
            _ => depth == 0,
        })
        .collect();
    kept.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// A wing's shared chronometer, in server milliseconds: shown time is
/// `base + (running ? server_now - anchor : 0)`; a countdown shows `target` minus that.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Chrono {
    pub mode: String,
    pub running: bool,
    pub anchor: f64,
    pub base: f64,
    pub target: Option<f64>,
    /// Member who last started, stopped or reset it.
    pub by: Option<String>,
}

impl Chrono {
    pub fn idle() -> Self {
        Self {
            mode: "stopwatch".into(),
            running: false,
            anchor: 0.,
            base: 0.,
            target: None,
            by: None,
        }
    }

    /// The server's `chronoAction` (server/src/protocol.ts), for the local chrono used while
    /// no comms link is up. `set` arms a countdown, `countdown` arms and starts one, `reset`
    /// rewinds, `clear` forgets. Unknown actions change nothing.
    pub fn apply(&self, action: &str, ms: Option<u64>, now: f64, by: &str) -> Self {
        let elapsed = self.base + if self.running { now - self.anchor } else { 0. };
        let by = Some(by.to_string());
        match (action, ms) {
            ("start", _) if !self.running => {
                // A finished countdown starts over.
                let done = self.target.is_some_and(|target| elapsed >= target);
                Self {
                    running: true,
                    anchor: now,
                    base: if done { 0. } else { elapsed },
                    by,
                    ..self.clone()
                }
            }
            ("stop", _) if self.running => Self {
                running: false,
                anchor: 0.,
                base: elapsed,
                by,
                ..self.clone()
            },
            ("reset", _) => Self {
                running: false,
                anchor: 0.,
                base: 0.,
                by,
                ..self.clone()
            },
            ("clear", _) => Self { by, ..Self::idle() },
            ("set" | "countdown", Some(ms)) => Self {
                mode: "countdown".into(),
                running: action == "countdown",
                anchor: if action == "countdown" { now } else { 0. },
                base: 0.,
                target: Some(ms as f64),
                by,
            },
            _ => self.clone(),
        }
    }
}

/// One relayed chat line. Lives only in the clients' memory.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatLine {
    /// "wing" or "org".
    pub channel: String,
    pub member_id: String,
    /// The sender's name, for org-channel lines from wings this link doesn't see.
    pub name: Option<String>,
    pub wing_id: Option<String>,
    pub text: String,
    /// Server milliseconds.
    pub at: f64,
}

impl ChatLine {
    /// The target this line calls to a wing, `Some("clear")` when it takes the last one back. Chat lines, so older apps
    /// show them as text (`calledTarget` in ui/src/lib/target.js reads them too).
    pub fn target(&self) -> Option<&str> {
        self.text
            .strip_prefix(TARGET)
            .filter(|_| self.channel != "org")
    }
}

pub const TARGET: &str = "Target: ";

/// Adds a line, dropping the oldest. Of each pilot's target calls only the newest stays: they aren't shown as chat, and
/// would push out what is.
pub fn keep_line(chat: &mut VecDeque<ChatLine>, line: ChatLine) {
    if line.target().is_some() {
        chat.retain(|old| {
            old.target().is_none()
                || (&old.member_id, &old.wing_id) != (&line.member_id, &line.wing_id)
        });
    }
    if chat.len() == MAX_CHAT {
        chat.pop_front();
    }
    chat.push_back(line);
}

/// An open ready check: who called it, until when (server ms), and the answers so far.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadyCheck {
    pub id: String,
    pub by: String,
    pub deadline: f64,
    pub answers: BTreeMap<String, bool>,
}

/// What the app asks the wing link to say right away. Dropped unless the server speaks comms.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Command {
    /// "start", "stop", "reset", "clear", or "set" / "countdown" with `ms`.
    /// `scope` "org" is the org-wide chrono (ops and up); anything else is your wing's.
    Chrono {
        action: String,
        ms: Option<u64>,
        #[serde(default)]
        scope: Option<String>,
    },
    Chat {
        channel: String,
        text: String,
    },
    ReadyCall,
    ReadyAnswer {
        ready: bool,
    },
}

impl Command {
    fn message(&self) -> serde_json::Value {
        use serde_json::json;
        match self {
            Command::Chrono { action, ms, scope } => {
                let mut message = json!({ "v": VERSION, "type": "chrono", "action": action });
                if let (Some(ms), "countdown" | "set") = (ms, action.as_str()) {
                    message["ms"] = json!(ms);
                }
                if scope.as_deref() == Some("org") {
                    message["scope"] = json!("org");
                }
                message
            }
            Command::Chat { channel, text } => {
                let text: String = text.trim().chars().take(MAX_CHAT_CHARS).collect();
                json!({ "v": VERSION, "type": "chat", "channel": channel, "text": text })
            }
            Command::ReadyCall => json!({ "v": VERSION, "type": "ready", "action": "call" }),
            Command::ReadyAnswer { ready } => {
                json!({ "v": VERSION, "type": "ready", "action": "answer", "ready": ready })
            }
        }
    }
}

/// Wall-clock milliseconds, for the clock exchange and the local chrono.
pub fn wall_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0., |elapsed| elapsed.as_secs_f64() * 1000.)
}

#[derive(Clone, Default)]
pub struct WingView {
    pub connection: Connection,
    /// True when the server granted the whole-org view (admins and ops).
    pub org_view: bool,
    pub members: Vec<Member>,
    /// Game.log events from everyone visible, newest last.
    pub feed: VecDeque<FeedEntry>,
    /// Names and colors of the wings this link sees, pushed when they change.
    /// Empty from servers that don't send them.
    pub wings: Vec<Wing>,
    /// When the server last said the org board changed (local wall time, ms): read it again.
    pub board: f64,
    /// The server takes chrono, chat and ready messages (`StarWing-Comms: 1`).
    pub comms: bool,
    /// Server time minus local wall time, in ms, from the clock exchange on connect.
    pub clock_offset_ms: f64,
    /// Chronometer per wing id this link sees.
    pub chronos: BTreeMap<String, Chrono>,
    pub chat: VecDeque<ChatLine>,
    /// Latest ready check per wing id (expired ones linger until replaced).
    pub ready: BTreeMap<String, ReadyCheck>,
}

impl WingView {
    /// Who calls this wing's targets, if anybody was picked for it: counts while they are in the wing and linked.
    pub fn painter(&self, wing: &str) -> Option<&str> {
        let picked = self.wings.iter().find(|one| one.id == wing)?;
        let picked = picked.painter.as_deref()?;
        self.members
            .iter()
            .any(|one| {
                one.member_id == picked && one.connected && one.wing_id.as_deref() == Some(wing)
            })
            .then_some(picked)
    }

    fn record(&mut self, entry: FeedEntry) {
        // Crew aboard one ship all log its destruction.
        let key = &entry.event.key;
        if self.feed.iter().any(|seen| {
            seen.event.key == *key || seen.also.iter().any(|(_, repeated)| repeated == key)
        }) {
            return;
        }
        // A client sends its last events again after a reconnect: what the feed has dropped is no news.
        if self.feed.len() == MAX_FEED && entry.event.at < self.feed[0].event.at {
            return;
        }
        if shared_news(&entry.event.kind) {
            let text = bare(&entry.event.text);
            if let Some(seen) = self.feed.iter_mut().rev().find(|seen| {
                seen.event.kind == entry.event.kind
                    && seen.received.elapsed() < SAME_NEWS
                    && seen.member_id != entry.member_id
                    && seen
                        .also
                        .iter()
                        .all(|(member, _)| *member != entry.member_id)
                    && bare(&seen.event.text) == text
            }) {
                seen.also.push((entry.member_id, entry.event.key));
                return;
            }
        }
        if self.feed.len() == MAX_FEED {
            self.feed.pop_front();
        }
        self.feed.push_back(entry);
    }
}

impl WingView {
    /// The server never echoes your own reading, and you send none while alone,
    /// so fill your own row from local data; unless you're playing on another device: then it's what that one sent.
    pub fn with_own(
        mut self,
        own_id: Option<&str>,
        hud: Option<HudTelemetry>,
        log: &LogIntel,
    ) -> Self {
        let linked = self.connection == Connection::Connected;
        if let Some(own) =
            own_id.and_then(|id| self.members.iter_mut().find(|row| row.member_id == id))
        {
            own.connected |= linked;
            if hud.is_none() && own.elsewhere && own.hud().is_some() {
                return self;
            }
            own.elsewhere = false;
            own.hud = hud.map(Arc::new);
            own.presence = Some(log.presence.clone());
            own.missions = Some(log.missions.clone());
        }
        self
    }

    /// Your own row, when it's another device of yours that is in the game (after `with_own`).
    pub fn elsewhere(&self, own_id: Option<&str>) -> Option<&Member> {
        self.members
            .iter()
            .find(|row| row.elsewhere && Some(row.member_id.as_str()) == own_id)
    }

    /// The other members of one wing; an org view carries every wing.
    pub fn wingmates(&self, wing_id: Option<&str>, own_id: Option<&str>) -> Self {
        let mut view = self.clone();
        view.members.retain(|member| {
            Some(member.member_id.as_str()) != own_id
                && (!self.org_view || (wing_id.is_some() && member.wing_id.as_deref() == wing_id))
        });
        let kept: Vec<_> = view
            .members
            .iter()
            .map(|member| member.member_id.clone())
            .collect();
        let shown = |member: &String| kept.contains(member) || Some(member.as_str()) == own_id;
        view.feed.retain_mut(|entry| {
            entry.also.retain(|(member, _)| shown(member));
            if !shown(&entry.member_id) {
                if entry.also.is_empty() {
                    return false;
                }
                entry.member_id = entry.also.remove(0).0;
            }
            true
        });
        view
    }
}

#[derive(Deserialize)]
struct Incoming {
    v: u8,
    #[serde(flatten)]
    message: ServerMessage,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum ServerMessage {
    Roster {
        members: Vec<Member>,
    },
    Reading {
        member: Member,
        /// `Some(false)`: the snapshot only holds sections that changed.
        #[serde(default)]
        full: Option<bool>,
    },
    /// A reading for clients that asked with `StarWing-Lean: 1`: the rest of the row they have from the roster.
    #[serde(rename_all = "camelCase")]
    Delta {
        member_id: String,
        updated_at: Option<u64>,
        /// Only where no snapshot says more.
        #[serde(default)]
        telemetry: Option<Reading>,
        #[serde(default)]
        full: Option<bool>,
    },
    /// Roster rows that changed since the roster (`StarWing-Lean: 1`), and the ids of those who left.
    Members {
        members: Vec<Member>,
        gone: Vec<String>,
    },
    Retry,
    #[serde(rename_all = "camelCase")]
    Presence {
        member_id: String,
        presence: Option<Presence>,
    },
    #[serde(rename_all = "camelCase")]
    Missions {
        member_id: String,
        missions: Vec<Mission>,
    },
    Event(FeedEntry),
    Events {
        events: Vec<FeedEntry>,
    },
    /// How many other sockets see this one's updates.
    Audience {
        watchers: u32,
    },
    /// Wings this link sees (only sent to clients that ask with `StarWing-Wings: 1`).
    Wings {
        wings: Vec<Wing>,
    },
    /// The org board changed, or this link just opened (only sent when asked with `StarWing-Board: 1`).
    Board,
    /// The rest only go to clients that asked with `StarWing-Comms: 1`.
    Clock {
        t: f64,
        now: f64,
    },
    #[serde(rename_all = "camelCase")]
    Chrono {
        wing_id: String,
        chrono: Chrono,
    },
    Chat(ChatLine),
    #[serde(rename_all = "camelCase")]
    Ready {
        wing_id: String,
        check: ReadyCheck,
    },
}

/// Everything a client says in one tick, so it costs one billed message.
#[derive(Serialize)]
struct Outgoing<'a> {
    v: u8,
    #[serde(rename = "type")]
    kind: &'static str,
    telemetry: Option<&'a Reading>,
    #[serde(skip_serializing_if = "Option::is_none")]
    full: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    presence: Option<&'a Presence>,
    #[serde(skip_serializing_if = "Option::is_none")]
    missions: Option<&'a [Mission]>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    events: Vec<&'a LogEvent>,
}

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

#[derive(Default)]
struct Report {
    last: Update,
    /// Resend everything: the server dropped an update, or someone new is watching.
    retry: bool,
    /// The server speaks sections, deltas and audience.
    intel: bool,
    /// The server accepts `presence.pingMs` (`StarWing-Intel: 2`); older ones close the
    /// socket over unknown keys.
    ping: bool,
    /// The server accepts `presence.serverFps` (`StarWing-Perf: 1`).
    perf: bool,
    /// The server accepts `presence.shardSince` (`StarWing-Shard: 1`).
    shard: bool,
    /// The server accepts `acceptedAt` on missions (`StarWing-Contracts: 1`).
    contracts: bool,
    /// The server hands newcomers everyone's last state (`StarWing-Lean: 1`), so nobody resends theirs for them.
    lean: bool,
    /// `None` until the server says; `Some(0)` means nobody else is listening.
    watchers: Option<u32>,
    presence: Option<Presence>,
    missions: Option<Vec<Mission>>,
    /// Keys of Game.log events already relayed (or dropped while alone).
    events: VecDeque<String>,
    /// What wingmates last saw, rounded to display precision.
    hud: Option<HudTelemetry>,
    /// When the game last said anything on this device.
    played: Option<Instant>,
}

#[derive(Default, PartialEq)]
struct Update {
    reading: Option<Reading>,
    snapshot: Sections,
}

#[allow(clippy::too_many_arguments)]
pub async fn run(
    api: Api,
    org_id: String,
    token: String,
    // Without a wing: org chat only, and nothing about anybody.
    loose: bool,
    game: watch::Receiver<GameState>,
    intel: watch::Receiver<LogIntel>,
    output: watch::Sender<WingView>,
    mut commands: mpsc::UnboundedReceiver<Command>,
) {
    let mut backoff = Duration::from_secs(1);
    // Blanks the wing once a dropped link has stayed down for GRACE.
    let mut blank: Option<tokio::task::JoinHandle<()>> = None;
    loop {
        let started = Instant::now();
        let state = match connect(&api, &org_id, &token, loose).await {
            Ok(link) => {
                if let Some(timer) = blank.take() {
                    timer.abort();
                }
                drive(link, &game, &intel, &output, &mut commands).await
            }
            // An older server: there is no wing to look up again.
            Err(Connection::AssignmentChanged) if loose => Connection::Offline,
            Err(state) => state,
        };
        let gone = WingView {
            connection: state,
            ..Default::default()
        };
        if state != Connection::Offline {
            if let Some(timer) = blank.take() {
                timer.abort();
            }
            if state == Connection::AssignmentChanged {
                // Keep the wing on screen: the app shows it until the new link is up.
                output.send_modify(|view| view.connection = state);
            } else {
                output.send_replace(gone);
            }
            return;
        }
        // A blip shouldn't empty everyone's HUD: keep the last view while reconnecting.
        if blank.is_none() {
            let output = output.clone();
            blank = Some(tokio::spawn(async move {
                sleep(GRACE).await;
                output.send_replace(gone);
            }));
        }
        if started.elapsed() > KEEPALIVE {
            backoff = Duration::from_secs(1);
        }
        sleep(backoff).await;
        backoff = (backoff * 2).min(Duration::from_secs(10));
    }
}

struct Link {
    socket: Socket,
    session_deadline: Option<Instant>,
    snapshots: bool,
    org_view: bool,
    intel: bool,
    ping: bool,
    perf: bool,
    shard: bool,
    contracts: bool,
    comms: bool,
    lean: bool,
}

async fn connect(api: &Api, org_id: &str, token: &str, loose: bool) -> Result<Link, Connection> {
    let mut request = api
        .live_url(org_id)
        .as_str()
        .into_client_request()
        .map_err(|_| Connection::Offline)?;
    request.headers_mut().insert(
        AUTHORIZATION,
        format!("Bearer {token}")
            .parse()
            .map_err(|_| Connection::SessionExpired)?,
    );
    request
        .headers_mut()
        .insert("StarWing-Idle", "1".parse().expect("static header"));
    request
        .headers_mut()
        .insert("StarWing-Snapshots", "1".parse().expect("static header"));
    request
        .headers_mut()
        .insert("StarWing-Intel", "1".parse().expect("static header"));
    request
        .headers_mut()
        .insert("StarWing-Contracts", "1".parse().expect("static header"));
    request
        .headers_mut()
        .insert("StarWing-Wings", "1".parse().expect("static header"));
    request
        .headers_mut()
        .insert("StarWing-Perf", "1".parse().expect("static header"));
    request
        .headers_mut()
        .insert("StarWing-Shard", "1".parse().expect("static header"));
    request
        .headers_mut()
        .insert("StarWing-Board", "1".parse().expect("static header"));
    request
        .headers_mut()
        .insert("StarWing-Comms", "1".parse().expect("static header"));
    request
        .headers_mut()
        .insert("StarWing-Lean", "1".parse().expect("static header"));
    if loose {
        request
            .headers_mut()
            .insert("StarWing-Loose", "1".parse().expect("static header"));
    }
    // The server only grants the org view to admins and ops.
    request
        .headers_mut()
        .insert("StarWing-View", "org".parse().expect("static header"));
    let config = WebSocketConfig::default()
        .max_message_size(Some(512 * 1024))
        .max_frame_size(Some(512 * 1024));
    match timeout(
        Duration::from_secs(10),
        connect_async_with_config(request, Some(config), true),
    )
    .await
    {
        Ok(Ok((socket, response))) => {
            let deadline = response
                .headers()
                .get("StarWing-Session-Ms")
                .and_then(|value| value.to_str().ok()?.parse::<u64>().ok())
                .and_then(|milliseconds| {
                    Instant::now().checked_add(Duration::from_millis(milliseconds))
                });
            let header = |name: &str, value: &str| {
                response
                    .headers()
                    .get(name)
                    .is_some_and(|found| found == value)
            };
            Ok(Link {
                socket,
                session_deadline: deadline,
                snapshots: header("StarWing-Snapshots", "1"),
                org_view: header("StarWing-View", "org"),
                intel: header("StarWing-Intel", "1") || header("StarWing-Intel", "2"),
                ping: header("StarWing-Intel", "2"),
                perf: header("StarWing-Perf", "1"),
                shard: header("StarWing-Shard", "1"),
                contracts: header("StarWing-Contracts", "1"),
                comms: header("StarWing-Comms", "1"),
                lean: header("StarWing-Lean", "1"),
            })
        }
        Ok(Err(tungstenite::Error::Http(response))) => Err(match response.status().as_u16() {
            401 => Connection::SessionExpired,
            403 => Connection::AssignmentChanged,
            _ => Connection::Offline,
        }),
        _ => Err(Connection::Offline),
    }
}

async fn drive(
    link: Link,
    game: &watch::Receiver<GameState>,
    intel: &watch::Receiver<LogIntel>,
    output: &watch::Sender<WingView>,
    commands: &mut mpsc::UnboundedReceiver<Command>,
) -> Connection {
    let Link {
        mut socket,
        session_deadline,
        snapshots,
        org_view,
        intel: speaks_intel,
        ping,
        perf,
        shard,
        contracts,
        comms,
        lean,
    } = link;
    let mut view = WingView {
        connection: Connection::Connected,
        org_view,
        comms,
        ..Default::default()
    };
    if comms {
        let clock = serde_json::json!({ "v": VERSION, "type": "clock", "t": wall_ms() });
        if let Err(state) = send(&mut socket, Message::text(clock.to_string())).await {
            return state;
        }
    }
    // Asked for while the link was down: stale by now.
    while commands.try_recv().is_ok() {}
    let mut tick = interval(SEND_EVERY);
    tick.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut keepalive = interval(KEEPALIVE);
    keepalive.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut last_packet = Instant::now();
    let mut report = Report {
        intel: speaks_intel,
        ping,
        perf,
        shard,
        contracts,
        lean,
        ..Default::default()
    };
    output.send_replace(view.clone());

    loop {
        tokio::select! {
            message = socket.next() => {
                match receive(message, &mut view, &mut report) {
                    Ok(changed) => {
                        last_packet = Instant::now();
                        if changed {
                            output.send_replace(view.clone());
                        }
                    }
                    Err(state) => return state,
                }
            }
            _ = tick.tick() => {
                if session_deadline.is_some_and(|deadline| Instant::now() >= deadline) {
                    return Connection::SessionExpired;
                }
                if last_packet.elapsed() > CONNECTION_TIMEOUT {
                    return Connection::Offline;
                }
                let update = {
                    let now = Instant::now();
                    let game = game.borrow();
                    Update {
                        reading: game.snapshot(now),
                        snapshot: if snapshots { game.raw_sections(now) } else { Sections::new() },
                    }
                };
                if update != Update::default() {
                    report.played = Some(Instant::now());
                }
                let log = intel.borrow().clone();
                if let Err(state) = publish(&mut socket, &mut report, update, &log).await {
                    return state;
                }
            }
            _ = keepalive.tick() => {
                if let Err(state) = send(&mut socket, Message::Ping(Default::default())).await {
                    return state;
                }
            }
            Some(command) = commands.recv() => {
                // Older servers close the socket over anything but readings.
                if comms
                    && let Err(state) = send(&mut socket, Message::text(command.message().to_string())).await
                {
                    return state;
                }
            }
        }
    }
}

async fn publish(
    socket: &mut Socket,
    report: &mut Report,
    update: Update,
    log: &LogIntel,
) -> Result<(), Connection> {
    if report.watchers == Some(0) {
        // Alone: nobody to tell. Events that happen meanwhile are stale by the time anyone joins.
        for event in &log.events {
            remember(report, &event.key);
        }
        return Ok(());
    }
    let (retry, intel) = (report.retry, report.intel);
    let shared = shared_presence(&log.presence, report.ping, report.perf, report.shard);
    let presence =
        (intel && (retry || report.presence.as_ref() != Some(&shared))).then_some(&shared);
    let contracts = shared_missions(&log.missions, report.contracts);
    let missions = (intel && (retry || report.missions.as_ref() != Some(&contracts)))
        .then_some(contracts.as_slice());
    let events: Vec<&LogEvent> = log
        .events
        .iter()
        .filter(|event| intel && !report.events.contains(&event.key))
        .take(MAX_EVENTS_PER_READING)
        .collect();
    let hud = (!update.snapshot.is_empty())
        .then(|| HudTelemetry::from_snapshot(&game::join(&update.snapshot)))
        .flatten()
        .map(HudTelemetry::coarse);
    let removed = report
        .last
        .snapshot
        .keys()
        .any(|tag| !update.snapshot.contains_key(tag));
    let visible = retry || removed || update.reading != report.last.reading || hud != report.hud;
    if !visible && presence.is_none() && missions.is_none() && events.is_empty() {
        return Ok(());
    }
    let (full, snapshot) = if visible {
        changes(report, &update)
    } else {
        (false, Sections::new())
    };
    let packet = serde_json::to_string(&Outgoing {
        v: VERSION,
        kind: "reading",
        telemetry: update.reading.as_ref(),
        full: intel.then_some(full),
        presence,
        missions,
        events: events.clone(),
    })
    .expect("serialize game telemetry");
    let message = if snapshot.is_empty() {
        Message::Text(packet.into())
    } else {
        let snapshot = game::join(&snapshot);
        let mut frame = Vec::with_capacity(2 + packet.len() + snapshot.len());
        frame.extend_from_slice(&(packet.len() as u16).to_le_bytes());
        frame.extend_from_slice(packet.as_bytes());
        frame.extend_from_slice(&snapshot);
        Message::Binary(frame.into())
    };
    send(socket, message).await?;
    if let Some(presence) = presence {
        report.presence = Some(presence.clone());
    }
    if let Some(missions) = missions {
        report.missions = Some(missions.to_vec());
    }
    let keys: Vec<String> = events.iter().map(|event| event.key.clone()).collect();
    for key in keys {
        remember(report, &key);
    }
    if visible {
        report.last = update;
        report.hud = hud;
    }
    report.retry = false;
    Ok(())
}

/// Your presence as this server may see it: older servers close the socket over `pingMs`.
fn shared_presence(presence: &Presence, ping: bool, perf: bool, shard: bool) -> Presence {
    Presence {
        ping_ms: presence.ping_ms.filter(|_| ping),
        server_fps: presence.server_fps.filter(|_| perf),
        shard_since: presence.shard_since.clone().filter(|_| shard),
        ..presence.clone()
    }
}

/// Your contracts as this server may see them: older servers close the socket over `acceptedAt`.
fn shared_missions(missions: &[Mission], times: bool) -> Vec<Mission> {
    missions
        .iter()
        .map(|mission| Mission {
            accepted_at: mission.accepted_at.clone().filter(|_| times),
            ..mission.clone()
        })
        .collect()
}

/// Whether to send a full snapshot, and the sections to send.
fn changes(report: &Report, update: &Update) -> (bool, Sections) {
    // A section that disappeared can't be expressed as a delta, so send everything. After nothing at all (just
    // connected, back from a menu or loading screen) wingmates have nothing to apply a delta to.
    let full = !report.intel
        || report.retry
        || report.last.snapshot.is_empty()
        || report
            .last
            .snapshot
            .keys()
            .any(|tag| !update.snapshot.contains_key(tag));
    if full {
        return (true, update.snapshot.clone());
    }
    let changed = update
        .snapshot
        .iter()
        .filter(|(tag, bytes)| report.last.snapshot.get(tag) != Some(bytes))
        .map(|(tag, bytes)| (*tag, bytes.clone()))
        .collect();
    (false, changed)
}

fn remember(report: &mut Report, key: &str) {
    if !report.events.iter().any(|seen| seen == key) {
        if report.events.len() == MAX_FEED {
            report.events.pop_front();
        }
        report.events.push_back(key.into());
    }
}

async fn send(socket: &mut Socket, message: Message) -> Result<(), Connection> {
    timeout(Duration::from_secs(5), socket.send(message))
        .await
        .map_err(|_| Connection::Offline)?
        .map_err(|_| Connection::Offline)
}

/// Fits roster rows into the view: what they leave out or repeat stays as it was.
fn take_over(members: &mut [Member], view: &WingView, report: &mut Report, quiet: bool) {
    for member in members {
        member.elsewhere = quiet;
        if !member.connected {
            continue;
        }
        let previous = view
            .members
            .iter()
            .find(|row| row.member_id == member.member_id);
        if let Some(row) = previous {
            member.keep_intel(row);
        }
        if let Some(row) = previous.filter(|row| row.updated_at == member.updated_at) {
            member.hud.clone_from(&row.hud);
            member.sections.clone_from(&row.sections);
            member.elsewhere = row.elsewhere;
        }
        if !report.lean && previous.is_none_or(|row| !row.connected) {
            // Someone new is watching: give them the whole picture, not deltas.
            report.retry = true;
        }
    }
}

fn receive(
    message: Option<Result<Message, tungstenite::Error>>,
    view: &mut WingView,
    report: &mut Report,
) -> Result<bool, Connection> {
    let (incoming, snapshot) = match message {
        Some(Ok(Message::Text(text))) if text == PONG => return Ok(false),
        Some(Ok(Message::Text(text))) => (serde_json::from_str::<Incoming>(&text), None),
        Some(Ok(Message::Binary(bytes))) => {
            let size = bytes.get(..2).ok_or(Connection::Offline)?;
            let size = u16::from_le_bytes([size[0], size[1]]) as usize;
            let start = 2 + size;
            if size > MAX_HEADER || bytes.len() <= start || bytes.len() - start > MAX_SNAPSHOT {
                return Err(Connection::Offline);
            }
            (
                serde_json::from_slice(&bytes[2..start]),
                Some(bytes.slice(start..)),
            )
        }
        Some(Ok(Message::Ping(_) | Message::Pong(_))) => return Ok(false),
        Some(Ok(Message::Close(Some(frame)))) => {
            return Err(match u16::from(frame.code) {
                4003 => Connection::AssignmentChanged,
                4002 => Connection::SessionExpired,
                4009 => Connection::Replaced,
                _ => Connection::Offline,
            });
        }
        _ => return Err(Connection::Offline),
    };
    // Our own readings come back too, right after they went out.
    let quiet = report
        .played
        .is_none_or(|at| at.elapsed() > Duration::from_secs(2));
    let incoming = incoming.map_err(|_| Connection::Offline)?;
    if incoming.v != VERSION {
        return Err(Connection::Offline);
    }
    match incoming.message {
        ServerMessage::Roster { mut members } => {
            take_over(&mut members, view, report, quiet);
            view.members = members;
        }
        ServerMessage::Members { mut members, gone } => {
            take_over(&mut members, view, report, quiet);
            view.members.retain(|row| !gone.contains(&row.member_id));
            for member in members {
                match view
                    .members
                    .iter_mut()
                    .find(|row| row.member_id == member.member_id)
                {
                    Some(row) => *row = member,
                    None => view.members.push(member),
                }
            }
            // The server's order; stable, so equal names stay put.
            view.members
                .sort_by_cached_key(|row| row.display_name.to_ascii_lowercase());
        }
        ServerMessage::Delta {
            member_id,
            updated_at,
            telemetry,
            full,
        } => {
            if let Some(row) = view
                .members
                .iter_mut()
                .find(|row| row.member_id == member_id)
            {
                let previous = row.sections.take();
                row.read(previous, snapshot.as_deref(), full);
                row.connected = true;
                row.updated_at = updated_at;
                row.telemetry = telemetry;
                row.elsewhere = quiet;
            }
        }
        ServerMessage::Reading { mut member, full } => {
            if let Some(row) = view
                .members
                .iter_mut()
                .find(|row| row.member_id == member.member_id)
            {
                member.read(row.sections.take(), snapshot.as_deref(), full);
                member.keep_intel(row);
                member.elsewhere = quiet;
                *row = member;
            }
        }
        ServerMessage::Retry => {
            report.retry = true;
            return Ok(false);
        }
        ServerMessage::Presence {
            member_id,
            presence,
        } => {
            if let Some(row) = view
                .members
                .iter_mut()
                .find(|row| row.member_id == member_id)
            {
                row.presence = presence;
            }
        }
        ServerMessage::Missions {
            member_id,
            missions,
        } => {
            if let Some(row) = view
                .members
                .iter_mut()
                .find(|row| row.member_id == member_id)
            {
                row.missions = Some(missions);
            }
        }
        ServerMessage::Event(entry) => view.record(entry),
        ServerMessage::Events { events } => events.into_iter().for_each(|entry| view.record(entry)),
        ServerMessage::Wings { wings } => view.wings = wings,
        ServerMessage::Board => view.board = wall_ms(),
        ServerMessage::Clock { t, now } => {
            // NTP-style: the server stamped `now` about halfway through the round trip.
            view.clock_offset_ms = now - (t + wall_ms()) / 2.;
        }
        ServerMessage::Chrono { wing_id, chrono } => {
            view.chronos.insert(wing_id, chrono);
        }
        ServerMessage::Chat(line) => keep_line(&mut view.chat, line),
        ServerMessage::Ready { wing_id, check } => {
            view.ready.insert(wing_id, check);
        }
        ServerMessage::Audience { watchers } => {
            // Alone we sent nothing, so what the server has is old. Otherwise a lean one tells newcomers itself.
            if watchers > 0
                && report.watchers != Some(watchers)
                && !(report.lean && report.watchers > Some(0))
            {
                report.retry = true;
            }
            report.watchers = Some(watchers);
            return Ok(false);
        }
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use prost::bytes::Bytes;
    use serde_json::{Value, json};
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpListener,
        sync::mpsc,
    };
    use tokio_tungstenite::{
        accept_hdr_async,
        tungstenite::handshake::server::{Request, Response},
    };

    #[test]
    fn overlay_omits_the_local_member_by_id_in_both_live_views() {
        let member = |id, wing_id| {
            serde_json::from_value(json!({
                "memberId": id, "displayName": "Pilot", "wingId": wing_id, "connected": true
            }))
            .unwrap()
        };
        for org_view in [false, true] {
            let mut view = WingView {
                connection: Connection::Connected,
                org_view,
                members: vec![member("self", "blue"), member("wingmate", "blue")],
                ..Default::default()
            };
            if org_view {
                view.members.push(member("different-wing", "gold"));
            }
            let overlay = view.wingmates(Some("blue"), Some("self"));
            assert_eq!(overlay.members.len(), 1);
            assert_eq!(overlay.members[0].member_id, "wingmate");
            assert_eq!(view.members[0].member_id, "self");
        }
    }

    #[test]
    fn own_row_shows_local_telemetry() {
        let member = |id| {
            serde_json::from_value(json!({
                "memberId": id, "displayName": "Pilot", "connected": false
            }))
            .unwrap()
        };
        let view = WingView {
            connection: Connection::Connected,
            members: vec![member("self"), member("wingmate")],
            ..Default::default()
        };
        let local = HudTelemetry::Actor(Default::default());
        let view = view.with_own(Some("self"), Some(local), &LogIntel::default());
        assert!(view.members[0].hud().is_some());
        assert!(view.members[1].hud().is_none());
    }

    #[test]
    fn own_row_is_the_other_devices_while_this_one_has_no_game() {
        let own = |elsewhere| {
            let mut row: Member = serde_json::from_value(json!({
                "memberId": "self", "displayName": "Pilot", "connected": true
            }))
            .unwrap();
            row.hud = Some(Arc::new(HudTelemetry::Actor(Default::default())));
            row.elsewhere = elsewhere;
            WingView {
                members: vec![row],
                ..Default::default()
            }
        };
        let quiet = LogIntel::default();
        let tablet = own(true).with_own(Some("self"), None, &quiet);
        assert!(tablet.elsewhere(Some("self")).is_some());
        // Its own last reading, come back from the server after the game closed.
        let closed = own(false).with_own(Some("self"), None, &quiet);
        assert!(closed.members[0].hud().is_none() && closed.elsewhere(Some("self")).is_none());
        let playing = HudTelemetry::Actor(Default::default());
        let here = own(true).with_own(Some("self"), Some(playing), &quiet);
        assert!(here.elsewhere(Some("self")).is_none());
    }

    #[test]
    fn only_changed_sections_go_out_and_removals_force_a_full_snapshot() {
        let sections = |pairs: &[(u32, &'static [u8])]| -> Sections {
            pairs
                .iter()
                .map(|(tag, bytes)| (*tag, Bytes::from_static(bytes)))
                .collect()
        };
        let mut report = Report {
            intel: true,
            ..Default::default()
        };
        report.last.snapshot = sections(&[(2, b"actor"), (3, b"ship")]);
        let update = |snapshot| Update {
            reading: None,
            snapshot,
        };
        let moved = update(sections(&[(2, b"actor"), (3, b"ship moved")]));
        assert_eq!(
            changes(&report, &moved),
            (false, sections(&[(3, b"ship moved")]))
        );
        let left_ship = update(sections(&[(2, b"actor")]));
        assert_eq!(
            changes(&report, &left_ship),
            (true, sections(&[(2, b"actor")]))
        );
        report.retry = true;
        assert!(changes(&report, &moved).0);
        report.retry = false;
        // Back from a menu or a loading screen: wingmates have nothing left to apply a delta to.
        let known = std::mem::take(&mut report.last.snapshot);
        assert!(changes(&report, &moved).0);
        report.last.snapshot = known;
        report.intel = false;
        assert!(
            changes(&report, &moved).0,
            "older servers only relay full snapshots"
        );
    }

    #[test]
    fn a_lean_link_gets_everything_once_and_then_only_changes() {
        use crate::game::wire::{ActorFrame, ActorVitals, Gauge, TelemetryStreamResponse};
        use prost::Message as _;
        let text = |value: Value| Some(Ok(Message::Text(value.to_string().into())));
        let delta = |at: u64, full: bool, health: Option<f32>| {
            let mut header = json!({ "v": 1, "type": "delta", "memberId": "kestrel", "updatedAt": at, "full": full });
            let Some(current) = health else {
                header["telemetry"] = Value::Null;
                return Some(Ok(Message::Text(header.to_string().into())));
            };
            let snapshot = TelemetryStreamResponse {
                actor: Some(ActorFrame {
                    vitals: Some(ActorVitals {
                        health: Some(Gauge { current, max: 100. }),
                        ..Default::default()
                    }),
                    ..Default::default()
                }),
                ..Default::default()
            };
            let header = header.to_string();
            let mut bytes = (header.len() as u16).to_le_bytes().to_vec();
            bytes.extend_from_slice(header.as_bytes());
            bytes.extend_from_slice(&snapshot.encode_to_vec());
            Some(Ok(Message::Binary(bytes.into())))
        };
        let row = |id: &str, name: &str, connected: bool, at: Option<u64>| {
            json!({ "memberId": id, "displayName": name, "wingId": "w", "role": "member",
                "connected": connected, "telemetry": null, "updatedAt": at })
        };
        let presence = json!({ "handle": "Kestrel", "geid": null, "shard": "pub_1", "jurisdiction": null, "armistice": null,
            "monitored": null, "location": null, "qtDestination": null, "crewChannel": null });
        let mut view = WingView::default();
        let mut report = Report {
            lean: true,
            ..Default::default()
        };
        let mut get = |view: &mut WingView, message| receive(message, view, &mut report).unwrap();
        let hp = |view: &WingView, at: usize| match view.members[at].hud().as_deref() {
            Some(HudTelemetry::Actor(actor)) => actor.health,
            _ => None,
        };

        let mut kestrel = row("kestrel", "Kestrel", true, Some(5));
        kestrel["presence"] = presence;
        get(
            &mut view,
            text(
                json!({ "v": 1, "type": "roster", "members": [kestrel, row("vesper", "Vesper", true, None)] }),
            ),
        );
        get(&mut view, delta(5, true, Some(80.)));
        assert_eq!(hp(&view, 0), Some(80.));
        // A row that changed keeps what its last reading said, one who left goes, one who came is sorted in.
        get(
            &mut view,
            text(json!({ "v": 1, "type": "members", "gone": ["vesper"],
                "members": [row("kestrel", "Kestrel", true, Some(5)), row("corvus", "corvus", true, None)] })),
        );
        let names: Vec<_> = view.members.iter().map(|row| &*row.display_name).collect();
        assert_eq!(names, ["corvus", "Kestrel"]);
        assert_eq!(hp(&view, 1), Some(80.));
        get(&mut view, delta(6, false, Some(30.)));
        assert_eq!(hp(&view, 1), Some(30.));
        let shard = |view: &WingView| view.members[1].presence.clone().unwrap().shard;
        assert_eq!(shard(&view).as_deref(), Some("pub_1"));
        get(&mut view, delta(7, true, None));
        assert!(view.members[1].hud().is_none() && view.members[1].connected());

        // Newcomers get our state from the server; only after being alone it needs a fresh one.
        let mut heard = |watchers: u32| {
            let message = text(json!({ "v": 1, "type": "audience", "watchers": watchers }));
            receive(message, &mut view, &mut report).unwrap();
            std::mem::take(&mut report.retry)
        };
        assert_eq!(
            [heard(0), heard(1), heard(2), heard(1), heard(0), heard(3)],
            [false, true, false, false, false, true]
        );
    }

    #[test]
    fn contract_times_only_go_to_servers_that_accept_them() {
        let missions = [Mission {
            id: "m1".into(),
            title: "Deliver Cargo".into(),
            objective: None,
            accepted_at: Some("2026-11-28T00:33:02.939Z".into()),
        }];
        let sent = |times| serde_json::to_value(shared_missions(&missions, times)).unwrap();
        assert_eq!(sent(true)[0]["acceptedAt"], "2026-11-28T00:33:02.939Z");
        assert!(
            sent(false)[0].get("acceptedAt").is_none(),
            "older servers reject the key"
        );
    }

    #[test]
    fn the_shard_ping_only_goes_to_servers_that_accept_it() {
        let presence = Presence {
            shard: Some("pub_use1b_1".into()),
            ping_ms: Some(165),
            ..Default::default()
        };
        let sent =
            |ping| serde_json::to_value(shared_presence(&presence, ping, false, false)).unwrap();
        assert_eq!(sent(true)["pingMs"], 165);
        assert!(
            sent(false).get("pingMs").is_none(),
            "intel v1 servers reject the key"
        );
        assert_eq!(sent(false)["shard"], "pub_use1b_1");
        let joined = Presence {
            shard_since: Some("2026-12-23T21:01:57.240Z".into()),
            ..Default::default()
        };
        let sent =
            |shard| serde_json::to_value(shared_presence(&joined, true, true, shard)).unwrap();
        assert_eq!(sent(true)["shardSince"], "2026-12-23T21:01:57.240Z");
        assert!(sent(false).get("shardSince").is_none());
        let unmeasured = Presence::default();
        assert!(
            serde_json::to_value(shared_presence(&unmeasured, true, true, true))
                .unwrap()
                .get("pingMs")
                .is_none()
        );
    }

    #[test]
    fn a_board_change_moves_its_mark() {
        let mut view = WingView::default();
        let changed = receive(
            Some(Ok(Message::Text(r#"{"v":1,"type":"board"}"#.into()))),
            &mut view,
            &mut Report::default(),
        );
        assert_eq!(changed, Ok(true));
        assert!(view.board > 0.);
    }

    #[test]
    fn pushed_wings_replace_the_known_ones() {
        let text = |value: Value| Some(Ok(Message::Text(value.to_string().into())));
        let mut view = WingView::default();
        let mut report = Report::default();
        let changed = receive(
            text(json!({ "v": 1, "type": "wings", "wings": [
                { "id": "w1", "name": "Azure", "color": "#2878FF" }
            ] })),
            &mut view,
            &mut report,
        );
        assert_eq!(changed, Ok(true));
        assert_eq!(view.wings.len(), 1);
        assert_eq!(view.wings[0].name, "Azure");
        assert_eq!(view.wings[0].color.as_deref(), Some("#2878FF"));
    }

    #[test]
    fn deltas_merge_into_the_last_full_snapshot_and_audience_triggers_resync() {
        use crate::game::wire::{ActorFrame, ActorVitals, Gauge, TelemetryStreamResponse};
        use prost::Message as _;
        let health = |current| TelemetryStreamResponse {
            actor: Some(ActorFrame {
                vitals: Some(ActorVitals {
                    health: Some(Gauge { current, max: 100. }),
                    ..Default::default()
                }),
                ..Default::default()
            }),
            ..Default::default()
        };
        let frame = |full: bool, snapshot: Vec<u8>| {
            let header = json!({ "v": 1, "type": "reading", "full": full, "member":
                { "memberId": "pilot", "displayName": "Pilot", "connected": true, "telemetry": null, "updatedAt": 1 }
            })
            .to_string();
            let mut bytes = (header.len() as u16).to_le_bytes().to_vec();
            bytes.extend_from_slice(header.as_bytes());
            bytes.extend_from_slice(&snapshot);
            Some(Ok(Message::Binary(bytes.into())))
        };
        let text = |value: Value| Some(Ok(Message::Text(value.to_string().into())));
        let mut view = WingView::default();
        let mut report = Report::default();
        receive(
            text(json!({ "v": 1, "type": "roster", "members": [
                { "memberId": "pilot", "displayName": "Pilot", "connected": true, "telemetry": null }
            ] })),
            &mut view,
            &mut report,
        )
        .unwrap();
        assert!(report.retry, "a newly connected wingmate gets everything");
        report.retry = false;

        let hp = |view: &WingView| match view.members[0].hud().as_deref() {
            Some(HudTelemetry::Actor(actor)) => actor.health,
            _ => None,
        };
        receive(
            frame(false, health(40.).encode_to_vec()),
            &mut view,
            &mut report,
        )
        .unwrap();
        assert_eq!(hp(&view), Some(40.), "a delta alone shows what it has");
        receive(
            frame(true, health(80.).encode_to_vec()),
            &mut view,
            &mut report,
        )
        .unwrap();
        assert_eq!(hp(&view), Some(80.));
        receive(
            frame(false, health(30.).encode_to_vec()),
            &mut view,
            &mut report,
        )
        .unwrap();
        assert_eq!(hp(&view), Some(30.));

        receive(text(json!({ "v": 1, "type": "presence", "memberId": "pilot", "presence": {
            "handle": "PilotOne", "geid": null, "shard": "pub_euw1b_1", "jurisdiction": "UEE", "armistice": true,
            "monitored": null, "location": null, "qtDestination": null, "crewChannel": null, "pingMs": 120
        } })), &mut view, &mut report).unwrap();
        let presence = view.members[0].presence.as_ref().unwrap();
        assert_eq!(presence.shard.as_deref(), Some("pub_euw1b_1"));
        assert_eq!(presence.ping_ms, Some(120));
        let event = json!({ "at": "t", "key": "ship:1:2", "kind": "ship_lost", "text": "Lost", "who": "Raider" });
        receive(
            text(json!({ "v": 1, "type": "event", "memberId": "pilot", "event": event })),
            &mut view,
            &mut report,
        )
        .unwrap();
        receive(text(json!({ "v": 1, "type": "events", "events": [{ "memberId": "gunner", "event": event }] })), &mut view, &mut report).unwrap();
        assert_eq!(view.feed.len(), 1, "crewmates logging one wreck count once");

        let mut news = |member: &str, at: &str, kind: &str, words: &str| {
            let event = json!({ "at": at, "key": format!("{kind}:{at}"), "kind": kind, "text": words, "who": null });
            receive(
                text(json!({ "v": 1, "type": "event", "memberId": member, "event": event })),
                &mut view,
                &mut report,
            )
            .unwrap();
            view.feed
                .iter()
                .map(|entry| entry.also.len())
                .collect::<Vec<_>>()
        };
        assert_eq!(
            news("pilot", "u1", "contract", "Accepted <EM3>Haul</EM3> [BP]*"),
            [0, 0]
        );
        assert_eq!(
            news("gunner", "u2", "contract", "Accepted Haul"),
            [0, 1],
            "one line, two names"
        );
        assert_eq!(
            news("gunner", "u2", "contract", "Accepted Haul"),
            [0, 1],
            "sent again"
        );
        assert_eq!(
            news("pilot", "u3", "contract", "Accepted Haul"),
            [0, 1, 0],
            "the next one"
        );
        assert_eq!(news("pilot", "u4", "down", "Incapacitated"), [0, 1, 0, 0]);
        assert_eq!(
            news("gunner", "u5", "down", "Incapacitated"),
            [0, 1, 0, 0, 0],
            "each pilot's own"
        );
        for index in 0..MAX_FEED {
            news(
                "pilot",
                &format!("v{index:02}"),
                "crime",
                "CrimeStat increased",
            );
        }
        let newest = news("pilot", "u1", "contract", "Accepted Haul");
        assert_eq!(newest.len(), MAX_FEED);
        assert_eq!(
            view.feed.back().unwrap().event.kind,
            "crime",
            "old news stays gone"
        );

        receive(
            text(json!({ "v": 1, "type": "audience", "watchers": 0 })),
            &mut view,
            &mut report,
        )
        .unwrap();
        assert_eq!(report.watchers, Some(0));
        assert!(!report.retry);
        receive(
            text(json!({ "v": 1, "type": "audience", "watchers": 1 })),
            &mut view,
            &mut report,
        )
        .unwrap();
        assert!(report.retry);
    }

    #[test]
    fn comms_messages_fill_the_view_and_the_clock_offset() {
        let (mut view, mut report) = (WingView::default(), Report::default());
        let text = |value: Value| Some(Ok(Message::Text(value.to_string().into())));
        let local = wall_ms();
        // Sent 100 ms ago; the server clock runs 5 s ahead.
        receive(
            text(json!({ "v": 1, "type": "clock", "t": local - 100., "now": local + 4950. })),
            &mut view,
            &mut report,
        )
        .unwrap();
        assert!(
            (view.clock_offset_ms - 5000.).abs() < 50.,
            "{}",
            view.clock_offset_ms
        );
        let chrono = json!({ "mode": "countdown", "running": true, "anchor": 1000., "base": 0.,
            "target": 30000., "by": "pilot" });
        receive(
            text(
                json!({ "v": 1, "type": "chrono", "wingId": "blue", "chrono": chrono, "now": 1. }),
            ),
            &mut view,
            &mut report,
        )
        .unwrap();
        assert!(view.chronos["blue"].running);
        assert_eq!(view.chronos["blue"].target, Some(30000.));
        for line in 0..=MAX_CHAT {
            let chat = json!({ "v": 1, "type": "chat", "channel": "org", "memberId": "pilot",
                "name": null, "wingId": null, "text": format!("line {line}"), "at": 1. });
            receive(text(chat), &mut view, &mut report).unwrap();
        }
        assert_eq!(view.chat.len(), MAX_CHAT);
        assert_eq!(view.chat.front().unwrap().text, "line 1");
        // Target calls take one place in it, however many there are.
        for target in 0..9 {
            let chat = json!({ "v": 1, "type": "chat", "channel": "wing", "memberId": "lead",
                "name": null, "wingId": "blue", "text": format!("Target: {target}"), "at": 1. });
            receive(text(chat), &mut view, &mut report).unwrap();
        }
        assert_eq!(view.chat.front().unwrap().text, "line 2");
        assert_eq!(view.chat.back().unwrap().target(), Some("8"));
        let check =
            json!({ "id": "c1", "by": "lead", "deadline": 5., "answers": { "lead": true } });
        receive(
            text(json!({ "v": 1, "type": "ready", "wingId": "blue", "check": check })),
            &mut view,
            &mut report,
        )
        .unwrap();
        assert!(view.ready["blue"].answers["lead"]);
    }

    #[test]
    fn the_local_chrono_follows_the_server_rules() {
        let armed = Chrono::idle().apply("set", Some(90_000), 0., "me");
        assert_eq!(
            (armed.mode.as_str(), armed.running, armed.target),
            ("countdown", false, Some(90_000.))
        );
        let going = armed.apply("start", None, 1_000., "me");
        let paused = going.apply("stop", None, 4_000., "me");
        assert_eq!((paused.running, paused.base), (false, 3_000.));
        assert_eq!(paused.apply("reset", None, 5_000., "me").base, 0.);
        assert_eq!(
            paused.apply("reset", None, 5_000., "me").target,
            Some(90_000.)
        );
        assert_eq!(paused.apply("clear", None, 5_000., "me").mode, "stopwatch");
        let finished = Chrono {
            base: 90_000.,
            ..paused
        };
        assert_eq!(finished.apply("start", None, 9_000., "me").base, 0.);
    }

    #[test]
    fn commands_from_the_app_become_comms_messages() {
        let parse = |value: Value| serde_json::from_value::<Command>(value).unwrap().message();
        assert_eq!(
            parse(json!({ "type": "chrono", "action": "countdown", "ms": 30000 })),
            json!({ "v": 1, "type": "chrono", "action": "countdown", "ms": 30000 })
        );
        assert_eq!(
            parse(json!({ "type": "chrono", "action": "start", "ms": null })),
            json!({ "v": 1, "type": "chrono", "action": "start" })
        );
        assert_eq!(
            parse(json!({ "type": "chrono", "action": "set", "ms": 90000, "scope": "org" })),
            json!({ "v": 1, "type": "chrono", "action": "set", "ms": 90000, "scope": "org" })
        );
        assert_eq!(
            parse(json!({ "type": "chrono", "action": "clear", "ms": null, "scope": "wing" })),
            json!({ "v": 1, "type": "chrono", "action": "clear" })
        );
        let long = format!("  {}  ", "x".repeat(300));
        assert_eq!(
            parse(json!({ "type": "chat", "channel": "wing", "text": long }))["text"],
            "x".repeat(MAX_CHAT_CHARS)
        );
        assert_eq!(
            parse(json!({ "type": "readyCall" })),
            json!({ "v": 1, "type": "ready", "action": "call" })
        );
        assert_eq!(
            parse(json!({ "type": "readyAnswer", "ready": false })),
            json!({ "v": 1, "type": "ready", "action": "answer", "ready": false })
        );
    }

    /// A server that refuses links without a wing: with one, look the wing up again; without one, keep trying slowly.
    #[tokio::test]
    async fn a_refused_link_without_a_wing_waits_for_the_server() {
        for loose in [false, true] {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let api = Api::new(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
            let server = tokio::spawn(async move {
                loop {
                    let (mut tcp, _) = listener.accept().await.unwrap();
                    let mut asked = vec![0; 4096];
                    let length = tcp.read(&mut asked).await.unwrap();
                    let asked = String::from_utf8_lossy(&asked[..length]).to_lowercase();
                    assert_eq!(asked.contains("starwing-loose: 1"), loose);
                    let refusal = b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n";
                    tcp.write_all(refusal).await.unwrap();
                }
            });
            let (output, view) = watch::channel(WingView::default());
            let client = run(
                api,
                "org".into(),
                "fixture-token".into(),
                loose,
                watch::channel(GameState::default()).1,
                watch::channel(LogIntel::default()).1,
                output,
                mpsc::unbounded_channel().1,
            );
            let over = timeout(Duration::from_millis(1500), client).await.is_ok();
            assert_eq!(over, !loose);
            if over {
                assert_eq!(view.borrow().connection, Connection::AssignmentChanged);
            }
            assert!(!server.is_finished());
            server.abort();
        }
    }

    #[tokio::test]
    async fn comms_only_go_to_servers_that_answer_comms() {
        for answer in [false, true] {
            timeout(Duration::from_secs(10), exercise_comms(answer))
                .await
                .unwrap();
        }
    }

    async fn exercise_comms(answer: bool) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let api = Api::new(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let (packets, mut sent) = mpsc::channel(8);
        let server = tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            #[allow(clippy::result_large_err)]
            let accept = move |request: &Request, mut response: Response| {
                assert_eq!(request.headers()["StarWing-Comms"], "1");
                if answer {
                    response
                        .headers_mut()
                        .insert("StarWing-Comms", "1".parse().unwrap());
                }
                Ok(response)
            };
            let mut socket = accept_hdr_async(tcp, accept).await.unwrap();
            let roster = json!({ "v": 1, "type": "roster", "members": [] });
            socket
                .send(Message::Text(roster.to_string().into()))
                .await
                .unwrap();
            while let Some(Ok(packet)) = socket.next().await {
                if let Message::Text(text) = packet {
                    let json: Value = serde_json::from_str(&text).unwrap();
                    if json["type"] != "reading" {
                        packets.send(json).await.unwrap();
                    }
                }
            }
        });
        let (output, mut view) = watch::channel(WingView::default());
        let (commands, received) = mpsc::unbounded_channel();
        let client = tokio::spawn(run(
            api,
            "org".into(),
            "fixture-token".into(),
            false,
            watch::channel(GameState::default()).1,
            watch::channel(LogIntel::default()).1,
            output,
            received,
        ));
        view.wait_for(|view| view.connection == Connection::Connected)
            .await
            .unwrap();
        assert_eq!(view.borrow().comms, answer);
        commands
            .send(Command::Chat {
                channel: "wing".into(),
                text: "on me".into(),
            })
            .unwrap();
        let mut types = Vec::new();
        while let Ok(Some(packet)) = timeout(Duration::from_millis(800), sent.recv()).await {
            types.push(packet["type"].as_str().unwrap().to_string());
        }
        // Older servers close the socket over anything but readings: say nothing to them.
        let expected: &[&str] = if answer { &["clock", "chat"] } else { &[] };
        assert_eq!(types, expected);
        client.abort();
        server.abort();
    }

    #[tokio::test]
    async fn relays_fixture_and_recovers_after_disconnect() {
        timeout(Duration::from_secs(10), exercise_relay(false))
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn relays_complete_negotiated_snapshot_and_displays_instruments() {
        timeout(Duration::from_secs(10), exercise_relay(true))
            .await
            .unwrap();
    }

    async fn exercise_relay(snapshots: bool) {
        let (fixture, mut stream) = crate::game::tests::fixture().await;
        let mut game = GameState::default();
        for _ in 0..2 {
            game.apply(stream.message().await.unwrap().unwrap().0, Instant::now());
        }
        let expected = game.raw_snapshot(Instant::now()).unwrap();
        let (_game_source, readings) = watch::channel(game);
        let (output, mut view) = watch::channel(WingView::default());
        let (packets, mut sent) = mpsc::channel(4);

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let api = Api::new(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let server = tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            // Tungstenite's handshake callback fixes the error response type.
            #[allow(clippy::result_large_err)]
            let accept = |request: &Request, mut response: Response| {
                assert_eq!(request.uri().path(), "/api/desktop/organizations/org/live");
                assert_eq!(request.headers()[AUTHORIZATION], "Bearer fixture-token");
                assert_eq!(request.headers()["StarWing-Idle"], "1");
                assert_eq!(request.headers()["StarWing-Snapshots"], "1");
                assert_eq!(request.headers()["StarWing-View"], "org");
                if snapshots {
                    response
                        .headers_mut()
                        .insert("StarWing-Snapshots", "1".parse().unwrap());
                }
                Ok(response)
            };
            let mut socket = accept_hdr_async(tcp, accept).await.unwrap();
            let roster = json!({ "v": 1, "type": "roster", "members": [
                { "memberId": "pilot", "displayName": "Pilot", "connected": false, "telemetry": null }
            ] });
            socket
                .send(Message::Text(roster.to_string().into()))
                .await
                .unwrap();
            let mut count = 0;
            while count < 2 {
                let packet = socket.next().await.unwrap().unwrap();
                if matches!(&packet, Message::Ping(_) | Message::Pong(_)) {
                    continue;
                }
                let json = if snapshots && count < 2 {
                    let Message::Binary(bytes) = packet else {
                        panic!("expected a binary snapshot")
                    };
                    let start = 2 + u16::from_le_bytes([bytes[0], bytes[1]]) as usize;
                    assert_eq!(bytes.slice(start..), expected);
                    if count == 0 {
                        let header = json!({ "v": 1, "type": "reading", "member":
                            { "memberId": "pilot", "displayName": "Pilot", "connected": true, "telemetry": null }
                        }).to_string();
                        let mut frame = (header.len() as u16).to_le_bytes().to_vec();
                        frame.extend_from_slice(header.as_bytes());
                        frame.extend_from_slice(&expected);
                        socket.send(Message::Binary(frame.into())).await.unwrap();
                    }
                    serde_json::from_slice::<Value>(&bytes[2..start]).unwrap()
                } else {
                    serde_json::from_str::<Value>(&packet.into_text().unwrap()).unwrap()
                };
                packets.send(json).await.unwrap();
                if count == 0 {
                    socket
                        .send(Message::Text(r#"{"v":1,"type":"retry"}"#.into()))
                        .await
                        .unwrap();
                }
                count += 1;
            }
            socket.close(None).await.unwrap();
            let (tcp, _) = listener.accept().await.unwrap();
            let mut socket = accept_hdr_async(tcp, accept).await.unwrap();
            socket.send(Message::Text(json!({ "v": 1, "type": "roster", "members": [
                { "memberId": "new-pilot", "displayName": "New Pilot", "connected": false, "telemetry": null }
            ] }).to_string().into())).await.unwrap();
            sleep(Duration::from_secs(2)).await;
        });
        let client = tokio::spawn(run(
            api,
            "org".into(),
            "fixture-token".into(),
            false,
            readings,
            watch::channel(LogIntel::default()).1,
            output,
            mpsc::unbounded_channel().1,
        ));
        view.wait_for(|view| {
            view.members
                .iter()
                .any(|member| member.member_id == "pilot")
        })
        .await
        .unwrap();
        let packet = sent.recv().await.unwrap();
        assert_eq!(packet["telemetry"]["shipModel"], "Prospector");
        assert_eq!(packet["telemetry"]["healthPct"], 0.);
        assert_eq!(packet["telemetry"]["hydrogenPct"], 71.);
        if snapshots {
            view.wait_for(|view| {
                view.members.iter().any(|member| {
                    matches!(member.hud().as_deref(), Some(HudTelemetry::Ship(ship))
                        if ship.heading == Some(12.) && ship.radar_altitude == Some(45.))
                })
            })
            .await
            .unwrap();
        }
        assert_eq!(sent.recv().await.unwrap(), packet);
        assert!(
            timeout(Duration::from_millis(600), sent.recv())
                .await
                .is_err()
        );
        view.wait_for(|view| {
            view.members
                .iter()
                .any(|member| member.member_id == "new-pilot")
        })
        .await
        .unwrap();
        assert_eq!(view.borrow().members.len(), 1);
        client.abort();
        server.abort();
        fixture.abort();
    }
}
