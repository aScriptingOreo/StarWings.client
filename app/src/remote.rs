//! Remote access: StarWing's front end on another device of the player's own network (SETTINGS > APP, off by default).
//! A small web server with the app's own pages: `/events` is the snapshot the windows get, `/call/<command>` a command.
//! Local networks only: the game's SDK licence keeps telemetry with the player's own devices.

use axum::{
    Router,
    body::{Body, Bytes},
    extract::{ConnectInfo, Request, State},
    http::{HeaderMap, Method, StatusCode, header},
    response::{
        IntoResponse, Response,
        sse::{Event, KeepAlive, Sse},
    },
};
use serde_json::Value;
use std::{
    collections::{BTreeSet, VecDeque},
    convert::Infallible,
    future::Future,
    net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket},
    pin::Pin,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::{net::TcpListener, sync::watch};

const PORTS: std::ops::Range<u16> = 2950..2960;
/// Wrong codes taken in `REST`; after that no code counts until it's over.
const TRIES: usize = 5;
const REST: Duration = Duration::from_secs(60);
const MOST: usize = 1 << 20; // bytes a request may carry

type File = Option<(Vec<u8>, String)>;
type Answer = Pin<Box<dyn Future<Output = Result<Value, String>> + Send>>;

/// What the server hands out; the app fills it in (`main.rs`), the tests with fakes.
pub struct Host {
    pub gate: Gate,
    /// The snapshot, sent on as it changes.
    pub views: watch::Sender<Value>,
    /// A file of the front end and its type.
    pub asset: Box<dyn Fn(&str) -> File + Send + Sync>,
    pub call: Box<dyn Fn(String, Value) -> Answer + Send + Sync>,
}

/// Who may come in: a device types the code shown in SETTINGS once, and gets the key as a cookie.
pub struct Gate {
    /// Empty: shut. A change ends every open page.
    key: watch::Sender<String>,
    code: Mutex<String>,
    wrong: Mutex<VecDeque<Instant>>,
}

impl Default for Gate {
    fn default() -> Self {
        Self {
            key: watch::Sender::new(String::new()),
            code: Mutex::default(),
            wrong: Mutex::default(),
        }
    }
}

impl Gate {
    /// Opens it for `key`, or shuts it (empty), with a new code.
    pub fn set(&self, key: &str) -> String {
        self.key.send_replace(key.into());
        let number = u32::from_le_bytes(random());
        let code = format!("{:06}", number % 1_000_000);
        self.code.lock().expect("code lock").clone_from(&code);
        code
    }

    fn holds(&self, headers: &HeaderMap) -> bool {
        let key = self.key.borrow();
        let cookies = headers.get_all(header::COOKIE).into_iter();
        !key.is_empty()
            && cookies
                .filter_map(|line| line.to_str().ok())
                .flat_map(|line| line.split(';'))
                .filter_map(|pair| pair.trim().strip_prefix("starwing="))
                .any(|has| same(has, &key))
    }

    /// The key for whoever knows the code.
    fn enter(&self, code: &str, now: Instant) -> Result<String, StatusCode> {
        let key = self.key.borrow().clone();
        let mut wrong = self.wrong.lock().expect("tries lock");
        wrong.retain(|at| now.duration_since(*at) < REST);
        if wrong.len() >= TRIES {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        let right = self.code.lock().expect("code lock").clone();
        if key.is_empty() || !same(code, &right) {
            wrong.push_back(now);
            return Err(StatusCode::FORBIDDEN);
        }
        Ok(key)
    }
}

/// Equal, taking as long whatever they share.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0, |sum, (a, b)| sum | (a ^ b))
            == 0
}

fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).expect("the system's random numbers");
    bytes
}

/// What devices that have been let in are known by.
pub fn new_key() -> String {
    random::<16>()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// This PC, a home network or an address without a router. Not 100.64/10: providers put strangers there.
fn near(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V4(ip) if ip.is_private() || ip.is_loopback() || ip.is_link_local())
}

/// The name in the address bar is this PC's: a page elsewhere that points its own name here (DNS rebinding) isn't us.
fn ours(host: &str) -> bool {
    let name = host.rsplit_once(':').map_or(host, |(name, _)| name);
    name.parse::<Ipv4Addr>().is_ok()
        || (!name.is_empty() && !name.contains(['.', '[']))
        || name.to_ascii_lowercase().ends_with(".local")
}

/// The first free one of `PORTS`, on every network the PC is in.
pub async fn open() -> std::io::Result<TcpListener> {
    let mut last = None;
    for port in PORTS {
        match TcpListener::bind((Ipv4Addr::UNSPECIFIED, port)).await {
            Ok(listener) => return Ok(listener),
            Err(error) => last = Some(error),
        }
    }
    Err(last.expect("some ports"))
}

/// Where other devices find it. Nothing is sent: a UDP socket only picks the network it would use.
pub fn addresses(port: u16) -> Vec<String> {
    let ways = ["1.1.1.1", "192.168.1.1", "10.0.0.1", "172.16.0.1"];
    let own = |way: &&str| {
        let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
        socket.connect((*way, 9)).ok()?;
        Some(socket.local_addr().ok()?.ip())
    };
    let found: BTreeSet<IpAddr> = ways.iter().filter_map(own).collect();
    let there = found
        .into_iter()
        .filter(|ip| near(*ip) && !ip.is_loopback());
    there.map(|ip| format!("http://{ip}:{port}")).collect()
}

pub async fn serve(listener: TcpListener, host: Arc<Host>) {
    let app = Router::new().fallback(answer).with_state(host);
    let app = app.into_make_service_with_connect_info::<SocketAddr>();
    if let Err(error) = axum::serve(listener, app).await {
        eprintln!("remote access stopped: {error}");
    }
}

/// Everything goes through here, so nothing gets past the checks.
async fn answer(
    State(host): State<Arc<Host>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
) -> Response {
    let headers = request.headers();
    let text = |name| headers.get(name).and_then(|value| value.to_str().ok());
    if !near(peer.ip()) || !text(header::HOST).is_some_and(ours) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let path = request.uri().path().to_owned();
    // A form on some other page can't send JSON without asking first, and nobody here says yes.
    let json = text(header::CONTENT_TYPE).is_some_and(|kind| kind.starts_with("application/json"));
    let inside = host.gate.holds(headers);
    match (request.method().clone(), path.as_str()) {
        (Method::GET, "/events") if inside => events(&host).await,
        (Method::GET, "/events") => StatusCode::UNAUTHORIZED.into_response(),
        (Method::GET, _) => asset(&host, &path),
        (Method::POST, _) if json => {
            let Ok(body) = axum::body::to_bytes(request.into_body(), MOST).await else {
                return StatusCode::PAYLOAD_TOO_LARGE.into_response();
            };
            post(&host, &path, &body, inside).await
        }
        _ => StatusCode::METHOD_NOT_ALLOWED.into_response(),
    }
}

async fn post(host: &Host, path: &str, body: &Bytes, inside: bool) -> Response {
    let Ok(args) = serde_json::from_slice::<Value>(body) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if path == "/enter" {
        let code = args["code"].as_str().unwrap_or_default();
        return match host.gate.enter(code, Instant::now()) {
            Ok(key) => {
                let cookie =
                    format!("starwing={key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000");
                ([(header::SET_COOKIE, cookie)], StatusCode::NO_CONTENT).into_response()
            }
            Err(status) => status.into_response(),
        };
    }
    if !inside {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let Some(command) = path.strip_prefix("/call/") else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let (status, value) = match (host.call)(command.into(), args).await {
        Ok(value) => (StatusCode::OK, value),
        Err(error) => (StatusCode::UNPROCESSABLE_ENTITY, Value::String(error)),
    };
    let kind = [
        (header::CONTENT_TYPE, "application/json"),
        (header::CACHE_CONTROL, "no-store"),
    ];
    (status, kind, value.to_string()).into_response()
}

fn asset(host: &Host, path: &str) -> Response {
    let path = if path == "/" { "/index.html" } else { path };
    let Some((bytes, kind)) = (host.asset)(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    // Files in there carry a hash of what's in them in their name.
    let keep = if path.starts_with("/assets/") {
        "max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    let headers = [
        (header::CONTENT_TYPE, kind.as_str()),
        (header::CACHE_CONTROL, keep),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::X_FRAME_OPTIONS, "DENY"),
    ];
    (headers, Body::from(bytes)).into_response()
}

/// The snapshot now and at every change, until the page goes or the gate shuts.
async fn events(host: &Host) -> Response {
    let (views, gate) = (host.views.subscribe(), host.gate.key.subscribe());
    let first = (host.call)("get_state".into(), Value::Null).await.ok();
    let stream = futures_util::stream::unfold(
        (first, views, gate),
        |(first, mut views, mut gate)| async move {
            let view = match first {
                Some(view) => view,
                None => tokio::select! {
                    biased;
                    _ = gate.changed() => return None,
                    news = views.changed() => {
                        news.ok()?;
                        views.borrow_and_update().clone()
                    }
                },
            };
            let event = Event::default().data(view.to_string());
            Some((Ok::<_, Infallible>(event), (None, views, gate)))
        },
    );
    Sse::new(stream)
        .keep_alive(KeepAlive::default())
        .into_response()
}

/// The snapshot as other devices get it: without the passphrase, the key and paths on this PC, and as if there were
/// nothing to set up or install, which is done at the PC.
pub fn outside(mut view: Value) -> Value {
    if let Some(settings) = view["settings"].as_object_mut() {
        for private in ["remoteKey", "gameLog", "mainWindow"] {
            settings.remove(private);
        }
        // The front end only looks whether there is one.
        if settings["passphrase"].as_str() != Some("") {
            settings["passphrase"] = "set".into();
        }
    }
    view["local"]["logSource"] = Value::Null;
    for only_here in ["remote", "pairing", "update"] {
        view[only_here] = Value::Null;
    }
    view["telemetrySetup"] = false.into();
    view
}

/// The settings another device may change; the rest is about this PC.
pub const SETTINGS: [&str; 6] = [
    "fleet",
    "wishlist",
    "blueprints",
    "flaggedServers",
    "displays",
    "autoTarget",
];

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn fake() -> Arc<Host> {
        Arc::new(Host {
            gate: Gate::default(),
            views: watch::Sender::new(Value::Null),
            asset: Box::new(|path| {
                (path == "/index.html").then(|| (b"<html>".to_vec(), "text/html".into()))
            }),
            call: Box::new(|command, args| {
                Box::pin(async move {
                    match command.as_str() {
                        "get_state" => Ok(json!({ "at": 1 })),
                        "echo" => Ok(args),
                        _ => Err("no such command".into()),
                    }
                })
            }),
        })
    }

    #[test]
    fn only_the_own_network_gets_in() {
        for (ip, in_reach) in [
            ("192.168.1.20", true),
            ("10.1.2.3", true),
            ("172.20.0.4", true),
            ("127.0.0.1", true),
            ("169.254.3.4", true),
            ("100.64.1.1", false),
            ("8.8.8.8", false),
            ("::1", false),
        ] {
            assert_eq!(near(ip.parse().unwrap()), in_reach, "{ip}");
        }
        for (host, is_ours) in [
            ("192.168.1.20:2950", true),
            ("localhost:2950", true),
            ("GAMING-PC:2950", true),
            ("gaming-pc.local", true),
            ("evil.example:2950", false),
            ("192.168.1.20.evil.example", false),
            ("", false),
        ] {
            assert_eq!(ours(host), is_ours, "{host}");
        }
    }

    #[test]
    fn a_code_opens_and_guessing_stops() {
        let gate = Gate::default();
        let start = Instant::now();
        let code = gate.set("");
        assert!(gate.enter(&code, start).is_err(), "shut");
        let code = gate.set("key");
        assert_eq!(code.len(), 6);
        assert_eq!(gate.enter(&code, start).as_deref(), Ok("key"));
        for _ in 0..TRIES {
            let _ = gate.enter("nope", start);
        }
        assert_eq!(gate.enter(&code, start), Err(StatusCode::TOO_MANY_REQUESTS));
        assert!(gate.enter(&code, start + REST).is_ok());

        let with = |cookie: &str| {
            let mut headers = HeaderMap::new();
            headers.insert(header::COOKIE, cookie.parse().unwrap());
            gate.holds(&headers)
        };
        assert!(with("a=b; starwing=key"));
        assert!(!with("starwing=other") && !with("starwing="));
        gate.set("");
        assert!(!with("starwing=key") && !with("starwing="));
    }

    #[test]
    fn nothing_private_leaves() {
        let view = outside(json!({
            "settings": { "passphrase": "hunter2", "remoteKey": "k", "gameLog": "C:/Users/me", "mainWindow": {}, "fleet": {} },
            "local": { "logSource": "C:/Users/me/Game.log", "receiving": true },
            "remote": { "code": "123456" },
            "pairing": { "code": "ABC" },
            "telemetrySetup": true,
        }));
        let text = view.to_string();
        for secret in ["hunter2", "remoteKey", "Users", "123456", "ABC"] {
            assert!(!text.contains(secret), "{secret} in {text}");
        }
        assert_eq!(view["settings"]["passphrase"], "set");
        assert_eq!(view["local"]["receiving"], true);
        let none = outside(json!({ "settings": { "passphrase": "" } }));
        assert_eq!(none["settings"]["passphrase"], "");
    }

    #[tokio::test]
    async fn the_way_in() {
        let host = fake();
        let code = host.gate.set("key");
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(serve(listener, host.clone()));
        let web = reqwest::Client::new();
        let post = |path: &str, body: Value| web.post(format!("{base}{path}")).json(&body);
        let status =
            async |request: reqwest::RequestBuilder| request.send().await.unwrap().status();

        assert_eq!(status(web.get(&base)).await, 200);
        assert_eq!(status(web.get(format!("{base}/other"))).await, 404);
        assert_eq!(status(web.get(format!("{base}/events"))).await, 401);
        assert_eq!(status(post("/call/echo", json!({}))).await, 401);
        assert_eq!(status(post("/enter", json!({ "code": "x" }))).await, 403);
        let strange = web.get(&base).header("Host", "evil.example");
        assert_eq!(status(strange).await, 403);

        let entered = post("/enter", json!({ "code": code }))
            .send()
            .await
            .unwrap();
        let cookie = entered.headers()["set-cookie"].to_str().unwrap().to_owned();
        assert!(cookie.contains("HttpOnly") && cookie.contains("SameSite=Strict"));
        let cookie = cookie.split(';').next().unwrap().to_owned();
        let inside = |request: reqwest::RequestBuilder| request.header("Cookie", cookie.clone());
        let echo = inside(post("/call/echo", json!({ "a": 1 }))).send().await;
        assert_eq!(
            echo.unwrap().json::<Value>().await.unwrap(),
            json!({ "a": 1 })
        );
        assert_eq!(status(inside(post("/call/nope", json!({})))).await, 422);
        // Another page's form: no JSON, no answer.
        let form = web.post(format!("{base}/call/echo")).body("{}");
        assert_eq!(status(inside(form)).await, 405);

        // The snapshot, its news, and the end once it's switched off.
        let events = web.get(format!("{base}/events"));
        let mut events = inside(events).send().await.unwrap();
        assert_eq!(
            events.chunk().await.unwrap().unwrap(),
            "data: {\"at\":1}\n\n"
        );
        // A second device, with the same code, beside the first.
        let again = post("/enter", json!({ "code": code }));
        let again = again.send().await.unwrap();
        let other = again.headers()["set-cookie"].to_str().unwrap().to_owned();
        let other = web.get(format!("{base}/events")).header("Cookie", other);
        let mut second = other.send().await.unwrap();
        assert_eq!(
            second.chunk().await.unwrap().unwrap(),
            "data: {\"at\":1}\n\n"
        );
        host.views.send(json!({ "at": 2 })).unwrap();
        for device in [&mut events, &mut second] {
            assert_eq!(
                device.chunk().await.unwrap().unwrap(),
                "data: {\"at\":2}\n\n"
            );
        }
        host.gate.set("");
        assert!(events.chunk().await.unwrap().is_none());
        assert_eq!(status(inside(post("/call/echo", json!({})))).await, 401);
    }

    /// The built front end for looking at in a browser, without the app: `REMOTE_DIST` = its folder, `REMOTE_VIEW` = a
    /// snapshot as JSON, `REMOTE_DATA` = a data pack's folder. The code is printed.
    #[tokio::test]
    #[ignore = "runs until stopped"]
    async fn preview_remote() {
        let folder = |name| std::path::PathBuf::from(std::env::var(name).expect(name));
        let (dist, data) = (folder("REMOTE_DIST"), folder("REMOTE_DATA"));
        let read =
            |path| -> Option<Value> { serde_json::from_slice(&std::fs::read(path).ok()?).ok() };
        let view = outside(read(folder("REMOTE_VIEW")).expect("a snapshot"));
        let host = Arc::new(Host {
            gate: Gate::default(),
            views: watch::Sender::new(Value::Null),
            asset: Box::new(move |path| {
                let kind = match path.rsplit('.').next()? {
                    "html" => "text/html",
                    "js" => "text/javascript",
                    "css" => "text/css",
                    _ => "application/octet-stream",
                };
                Some((std::fs::read(dist.join(&path[1..])).ok()?, kind.into()))
            }),
            call: Box::new(move |command, args| {
                let file = args["file"].as_str().unwrap_or_default();
                let answer = match command.as_str() {
                    "get_state" => view.clone(),
                    "app_version" => "preview".into(),
                    "game_data" | "map_file" | "live_file" => {
                        read(data.join(format!("{file}.json"))).unwrap_or_default()
                    }
                    _ => Value::Null,
                };
                Box::pin(async move { Ok(answer) })
            }),
        });
        let code = host.gate.set("preview");
        let listener = TcpListener::bind("127.0.0.1:2950").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        // Only this PC gets in, or Windows would ask about its firewall.
        println!("CODE {code} {:?} http://127.0.0.1:{port}", addresses(port));
        serve(listener, host).await;
    }
}
