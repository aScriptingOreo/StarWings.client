use crate::{
    auth::{Api, Wing},
    game::{self, GameState, HudTelemetry, MAX_SNAPSHOT, Reading, Sections},
    gamelog::{LogEvent, LogIntel, Mission, Presence},
};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::{collections::VecDeque, sync::Arc, time::Duration};
use tokio::{
    net::TcpStream,
    sync::watch,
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
const GRACE: Duration = Duration::from_secs(3);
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
}

impl WingView {
    fn record(&mut self, entry: FeedEntry) {
        // Crew aboard one ship all log its destruction.
        if self
            .feed
            .iter()
            .any(|seen| seen.event.key == entry.event.key)
        {
            return;
        }
        if self.feed.len() == MAX_FEED {
            self.feed.pop_front();
        }
        self.feed.push_back(entry);
    }
}

impl WingView {
    /// The server never echoes your own reading, and you send none while alone,
    /// so fill your own row from local data.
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
            own.hud = hud.map(Arc::new);
            own.presence = Some(log.presence.clone());
            own.missions = Some(log.missions.clone());
        }
        self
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
        view.feed.retain(|entry| {
            kept.contains(&entry.member_id) || Some(entry.member_id.as_str()) == own_id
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
    /// `None` until the server says; `Some(0)` means nobody else is listening.
    watchers: Option<u32>,
    presence: Option<Presence>,
    missions: Option<Vec<Mission>>,
    /// Keys of Game.log events already relayed (or dropped while alone).
    events: VecDeque<String>,
    /// What wingmates last saw, rounded to display precision.
    hud: Option<HudTelemetry>,
}

#[derive(Default, PartialEq)]
struct Update {
    reading: Option<Reading>,
    snapshot: Sections,
}

pub async fn run(
    api: Api,
    org_id: String,
    token: String,
    game: watch::Receiver<GameState>,
    intel: watch::Receiver<LogIntel>,
    output: watch::Sender<WingView>,
) {
    let mut backoff = Duration::from_secs(1);
    // Blanks the wing once a dropped link has stayed down for GRACE.
    let mut blank: Option<tokio::task::JoinHandle<()>> = None;
    loop {
        let started = Instant::now();
        let state = match connect(&api, &org_id, &token).await {
            Ok(link) => {
                if let Some(timer) = blank.take() {
                    timer.abort();
                }
                drive(link, &game, &intel, &output).await
            }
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
            output.send_replace(gone);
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
}

async fn connect(api: &Api, org_id: &str, token: &str) -> Result<Link, Connection> {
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
        .insert("StarWing-Wings", "1".parse().expect("static header"));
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
) -> Connection {
    let Link {
        mut socket,
        session_deadline,
        snapshots,
        org_view,
        intel: speaks_intel,
        ping,
    } = link;
    let mut view = WingView {
        connection: Connection::Connected,
        org_view,
        ..Default::default()
    };
    let mut tick = interval(SEND_EVERY);
    tick.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut keepalive = interval(KEEPALIVE);
    keepalive.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut last_packet = Instant::now();
    let mut report = Report {
        intel: speaks_intel,
        ping,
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
    let shared = shared_presence(&log.presence, report.ping);
    let presence =
        (intel && (retry || report.presence.as_ref() != Some(&shared))).then_some(&shared);
    let missions = (intel && (retry || report.missions.as_deref() != Some(&log.missions[..])))
        .then_some(log.missions.as_slice());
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
fn shared_presence(presence: &Presence, ping: bool) -> Presence {
    Presence {
        ping_ms: presence.ping_ms.filter(|_| ping),
        ..presence.clone()
    }
}

/// Whether to send a full snapshot, and the sections to send.
fn changes(report: &Report, update: &Update) -> (bool, Sections) {
    // A section that disappeared can't be expressed as a delta, so send everything.
    let full = !report.intel
        || report.retry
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
    let incoming = incoming.map_err(|_| Connection::Offline)?;
    if incoming.v != VERSION {
        return Err(Connection::Offline);
    }
    match incoming.message {
        ServerMessage::Roster { mut members } => {
            for member in members.iter_mut().filter(|member| member.connected) {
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
                }
                if previous.is_none_or(|row| !row.connected) {
                    // Someone new is watching: give them the whole picture, not deltas.
                    report.retry = true;
                }
            }
            view.members = members;
        }
        ServerMessage::Reading { mut member, full } => {
            if let Some(row) = view
                .members
                .iter_mut()
                .find(|row| row.member_id == member.member_id)
            {
                let received = snapshot.as_deref().and_then(game::split);
                member.sections = match (received, full, &row.sections) {
                    (Some(mut delta), Some(false), Some(previous)) => {
                        for (tag, bytes) in previous.iter() {
                            delta.entry(*tag).or_insert_with(|| bytes.clone());
                        }
                        Some(Arc::new(delta))
                    }
                    // Only the summary changed.
                    (None, Some(false), previous) => previous.clone(),
                    // A delta with nothing to merge into waits for the next full snapshot.
                    (Some(_), Some(false), None) => None,
                    (received, _, _) => received.map(Arc::new),
                };
                member.hud = member
                    .sections
                    .as_deref()
                    .and_then(|sections| HudTelemetry::from_snapshot(&game::join(sections)))
                    .map(Arc::new);
                member.keep_intel(row);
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
        ServerMessage::Audience { watchers } => {
            if watchers > 0 && report.watchers != Some(watchers) {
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
    use tokio::{net::TcpListener, sync::mpsc};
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
        report.intel = false;
        assert!(
            changes(&report, &moved).0,
            "older servers only relay full snapshots"
        );
    }

    #[test]
    fn the_shard_ping_only_goes_to_servers_that_accept_it() {
        let presence = Presence {
            shard: Some("pub_use1b_1".into()),
            ping_ms: Some(165),
            ..Default::default()
        };
        let sent = |ping| serde_json::to_value(shared_presence(&presence, ping)).unwrap();
        assert_eq!(sent(true)["pingMs"], 165);
        assert!(
            sent(false).get("pingMs").is_none(),
            "intel v1 servers reject the key"
        );
        assert_eq!(sent(false)["shard"], "pub_use1b_1");
        let unmeasured = Presence::default();
        assert!(
            serde_json::to_value(shared_presence(&unmeasured, true))
                .unwrap()
                .get("pingMs")
                .is_none()
        );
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
        assert_eq!(hp(&view), None, "a delta needs a full snapshot first");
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
            game.apply(stream.message().await.unwrap().unwrap(), Instant::now());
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
            readings,
            watch::channel(LogIntel::default()).1,
            output,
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
        assert_eq!(packet["telemetry"]["hydrogenPct"], Value::Null);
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
