use crate::{
    auth::Api,
    game::{GameState, HudTelemetry, MAX_SNAPSHOT, Reading},
};
use futures_util::{SinkExt, StreamExt};
use prost::bytes::Bytes;
use serde::{Deserialize, Serialize};
use std::{sync::Arc, time::Duration};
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
const KEEPALIVE: Duration = Duration::from_secs(25);
const CONNECTION_TIMEOUT: Duration = Duration::from_secs(35);
const PING: &str = "starwing:ping";
const PONG: &str = "starwing:pong";
const MAX_HEADER: usize = 1024;

#[derive(Clone, Copy, Default, PartialEq, Eq)]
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
    #[serde(skip)]
    hud: Option<Arc<HudTelemetry>>,
}

impl Member {
    pub fn connected(&self) -> bool {
        self.connected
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

#[derive(Clone, Default)]
pub struct WingView {
    pub connection: Connection,
    /// True when the server granted the whole-org view (admins and ops).
    pub org_view: bool,
    pub members: Vec<Member>,
}

impl WingView {
    /// The other members of one wing; an org view carries every wing.
    pub fn wingmates(&self, wing_id: Option<&str>, own_id: Option<&str>) -> Self {
        let mut view = self.clone();
        view.members.retain(|member| {
            Some(member.member_id.as_str()) != own_id
                && (!self.org_view || (wing_id.is_some() && member.wing_id.as_deref() == wing_id))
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
    Roster { members: Vec<Member> },
    Reading { member: Member },
    Retry,
}

#[derive(Serialize)]
struct Outgoing<'a> {
    v: u8,
    #[serde(rename = "type")]
    kind: &'static str,
    telemetry: Option<&'a Reading>,
}

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

#[derive(Default)]
struct Report {
    last: Update,
    retry: bool,
}

#[derive(Default, PartialEq)]
struct Update {
    reading: Option<Reading>,
    snapshot: Option<Bytes>,
}

pub async fn run(
    api: Api,
    org_id: String,
    token: String,
    game: watch::Receiver<GameState>,
    output: watch::Sender<WingView>,
) {
    let mut backoff = Duration::from_secs(1);
    loop {
        let started = Instant::now();
        let state = match connect(&api, &org_id, &token).await {
            Ok((socket, session_deadline, snapshots, org_view)) => {
                drive(
                    socket,
                    session_deadline,
                    snapshots,
                    org_view,
                    &game,
                    &output,
                )
                .await
            }
            Err(state) => state,
        };
        output.send_replace(WingView {
            connection: state,
            ..Default::default()
        });
        if state != Connection::Offline {
            return;
        }
        if started.elapsed() > KEEPALIVE {
            backoff = Duration::from_secs(1);
        }
        sleep(backoff).await;
        backoff = (backoff * 2).min(Duration::from_secs(10));
    }
}

async fn connect(
    api: &Api,
    org_id: &str,
    token: &str,
) -> Result<(Socket, Option<Instant>, bool, bool), Connection> {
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
            Ok((
                socket,
                deadline,
                header("StarWing-Snapshots", "1"),
                header("StarWing-View", "org"),
            ))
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
    mut socket: Socket,
    session_deadline: Option<Instant>,
    snapshots: bool,
    org_view: bool,
    game: &watch::Receiver<GameState>,
    output: &watch::Sender<WingView>,
) -> Connection {
    let mut view = WingView {
        connection: Connection::Connected,
        org_view,
        members: Vec::new(),
    };
    let mut tick = interval(Duration::from_millis(500));
    tick.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut keepalive = interval(KEEPALIVE);
    keepalive.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut last_packet = Instant::now();
    let mut report = Report::default();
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
                        snapshot: snapshots.then(|| game.raw_snapshot(now)).flatten(),
                    }
                };
                if let Err(state) = publish(&mut socket, &mut report, update).await {
                    return state;
                }
            }
            _ = keepalive.tick() => {
                if let Err(state) = send(&mut socket, Message::Text(PING.into())).await {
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
) -> Result<(), Connection> {
    if !report.retry && report.last == update {
        return Ok(());
    }
    let packet = serde_json::to_string(&Outgoing {
        v: VERSION,
        kind: "reading",
        telemetry: update.reading.as_ref(),
    })
    .expect("serialize game telemetry");
    let message = if let Some(snapshot) = &update.snapshot {
        let mut frame = Vec::with_capacity(2 + packet.len() + snapshot.len());
        frame.extend_from_slice(&(packet.len() as u16).to_le_bytes());
        frame.extend_from_slice(packet.as_bytes());
        frame.extend_from_slice(snapshot);
        Message::Binary(frame.into())
    } else {
        Message::Text(packet.into())
    };
    send(socket, message).await?;
    report.last = update;
    report.retry = false;
    Ok(())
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
                if let Some(row) = previous.filter(|row| row.updated_at == member.updated_at) {
                    member.hud.clone_from(&row.hud);
                }
                if report.last.snapshot.is_some() && previous.is_none_or(|row| !row.connected) {
                    report.retry = true;
                }
            }
            view.members = members;
        }
        ServerMessage::Reading { mut member } => {
            if let Some(row) = view
                .members
                .iter_mut()
                .find(|row| row.member_id == member.member_id)
            {
                member.hud = snapshot
                    .as_deref()
                    .and_then(HudTelemetry::from_snapshot)
                    .map(Arc::new);
                *row = member;
            }
        }
        ServerMessage::Retry => {
            report.retry = true;
            return Ok(false);
        }
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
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
                if matches!(&packet, Message::Text(text) if text.as_str() == PING) {
                    socket.send(Message::Text(PONG.into())).await.unwrap();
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
