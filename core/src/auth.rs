use reqwest::{Client, Method, StatusCode};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::{fmt, time::Duration};
use tokio::time::{Instant, sleep};
use url::{Host, Url};

#[derive(Clone)]
pub struct Api {
    origin: Url,
    client: Client,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub display_name: String,
    /// Includes orgs of linked Discord servers you're in: the server joins you on sign-in.
    pub organizations: Vec<Organization>,
    /// One of this account's devices has shared its telemetry lately (`profile_sharing`).
    #[serde(default)]
    pub sharing: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Organization {
    pub org_id: String,
    pub member_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub role: Role,
    pub wing_id: Option<String>,
    pub wing_name: Option<String>,
}

/// Admin owns the org, Ops sees every wing, Wing Commanders manage their own wing.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Admin,
    Ops,
    Commander,
    #[default]
    #[serde(other)]
    Member,
}

impl Role {
    pub fn label(self) -> &'static str {
        match self {
            Self::Admin => "ADMIN",
            Self::Ops => "OPS",
            Self::Commander => "WING COMMANDER",
            Self::Member => "MEMBER",
        }
    }

    pub fn sees_org(self) -> bool {
        matches!(self, Self::Admin | Self::Ops)
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrgDetails {
    pub you: You,
    pub wings: Vec<Wing>,
    pub members: Vec<RosterMember>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct You {
    pub discord_id: String,
    pub role: Role,
    pub wing_id: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Wing {
    pub id: String,
    pub name: String,
    /// `#RRGGBB`, or None for the default accent.
    #[serde(default)]
    pub color: Option<String>,
    /// Who calls its targets, as a member ID; see `WingView::painter`.
    #[serde(default)]
    pub painter: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RosterMember {
    pub member_id: String,
    pub discord_id: String,
    pub display_name: Option<String>,
    pub wing_id: Option<String>,
    pub role: Role,
}

/// Sent by the front end as `{ "type": "assign", ... }`.
/// One change to the org board. The server checks what an entry holds.
#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum BoardChange {
    Post {
        entries: Vec<serde_json::Value>,
    },
    /// `action`: take, drop or done.
    Move {
        id: String,
        action: String,
    },
    /// Your own need or stock with another quantity, quality, place or note.
    Edit {
        id: String,
        entry: serde_json::Value,
    },
    Remove {
        id: String,
    },
}

/// What to do to the org's operations before reading them.
#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum OpsChange {
    /// A new operation or another version of one; the client picks the id.
    Save {
        id: String,
        op: serde_json::Value,
    },
    Answer {
        id: String,
        answer: serde_json::Value,
    },
    Remove {
        id: String,
    },
}

/// Ids go into the address: hex and dashes only.
fn plain_id(id: &str) -> Result<&str, ApiError> {
    id.chars()
        .all(|c| c.is_ascii_hexdigit() || c == '-')
        .then_some(id)
        .ok_or_else(|| ApiError::new("That entry doesn't exist."))
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum OrgAction {
    CreateWing {
        name: String,
    },
    /// Rename, recolor and/or say who calls the targets; `color: Some(None)` resets to the default accent.
    EditWing {
        wing_id: String,
        #[serde(default)]
        name: Option<String>,
        #[serde(default, deserialize_with = "present")]
        color: Option<Option<String>>,
        #[serde(default, deserialize_with = "present")]
        painter: Option<Option<String>>,
    },
    DeleteWing {
        wing_id: String,
    },
    Assign {
        discord_id: String,
        wing_id: Option<String>,
    },
}

/// `color: null` means "reset", unlike a missing `color`.
fn present<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(deserializer).map(Some)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pairing {
    token: String,
    pub code: String,
    pub verification_url: Url,
}

#[derive(Deserialize)]
struct Approval {
    approved: bool,
}

#[derive(Debug)]
pub struct ApiError {
    pub status: Option<StatusCode>,
    message: String,
}

impl ApiError {
    pub(crate) fn new(message: &str) -> Self {
        Self {
            status: None,
            message: message.into(),
        }
    }
}

impl fmt::Display for ApiError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl Api {
    pub fn new(origin: &str) -> Result<Self, ApiError> {
        let origin = Url::parse(origin.trim())
            .map_err(|_| ApiError::new("Enter the StarWing server URL."))?;
        let loopback = match origin.host() {
            Some(Host::Ipv4(ip)) => ip.is_loopback(),
            Some(Host::Ipv6(ip)) => ip.is_loopback(),
            Some(Host::Domain("localhost")) => true,
            _ => false,
        };
        let secure = origin.scheme() == "https" || (loopback && origin.scheme() == "http");
        if !secure
            || origin.host().is_none()
            || !origin.username().is_empty()
            || origin.password().is_some()
            || origin.path() != "/"
            || origin.query().is_some()
            || origin.fragment().is_some()
        {
            return Err(ApiError::new(
                "Enter an HTTPS server URL without a path. Local development can use HTTP.",
            ));
        }
        let mut builder = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::none());
        if loopback {
            builder = builder.no_proxy();
        }
        let client = builder
            .build()
            .map_err(|_| ApiError::new("Could not initialize the connection."))?;
        Ok(Self { origin, client })
    }

    pub fn origin(&self) -> &str {
        self.origin.as_str()
    }

    pub fn live_url(&self, org_id: &str) -> Url {
        let mut url = self.origin.clone();
        let scheme = if url.scheme() == "https" { "wss" } else { "ws" };
        url.set_scheme(scheme).expect("valid WebSocket scheme");
        url.path_segments_mut()
            .expect("hierarchical origin")
            .clear()
            .extend(["api", "desktop", "organizations", org_id, "live"]);
        url
    }

    async fn request(
        &self,
        method: Method,
        path: &str,
        token: Option<&str>,
    ) -> Result<reqwest::Response, ApiError> {
        self.send(method, path, token, None).await
    }

    async fn send(
        &self,
        method: Method,
        path: &str,
        token: Option<&str>,
        body: Option<serde_json::Value>,
    ) -> Result<reqwest::Response, ApiError> {
        let url = self.origin.join(path).expect("absolute API path");
        let mut request = self.client.request(method, url);
        if let Some(token) = token {
            request = request.bearer_auth(token);
        }
        if let Some(body) = body {
            request = request.json(&body);
        }
        Self::checked(request).await
    }

    /// A signed-in GET's raw body and ETag; `None` when it still matches `etag` (304).
    pub async fn bytes(
        &self,
        path: &str,
        token: &str,
        etag: Option<&str>,
    ) -> Result<Option<(Vec<u8>, Option<String>)>, ApiError> {
        let url = self.origin.join(path).expect("absolute API path");
        // Files run to several MB: slow lines need longer than an answer does.
        let mut request = self
            .client
            .get(url)
            .bearer_auth(token)
            .timeout(Duration::from_secs(60));
        if let Some(etag) = etag {
            request = request.header(reqwest::header::IF_NONE_MATCH, etag);
        }
        let response = Self::checked(request).await?;
        if response.status() == StatusCode::NOT_MODIFIED {
            return Ok(None);
        }
        let etag = response
            .headers()
            .get(reqwest::header::ETAG)
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned);
        let body = response
            .bytes()
            .await
            .map_err(|_| ApiError::new("Could not reach the StarWing server."))?;
        Ok(Some((body.to_vec(), etag)))
    }

    /// Sends `request`; anything but success (or 304, for `bytes`) becomes the server's error message.
    async fn checked(request: reqwest::RequestBuilder) -> Result<reqwest::Response, ApiError> {
        let response = request
            .send()
            .await
            .map_err(|_| ApiError::new("Could not reach the StarWing server."))?;
        let status = response.status();
        if !status.is_success() && status != StatusCode::NOT_MODIFIED {
            #[derive(Deserialize)]
            struct Failure {
                error: String,
            }
            let message = match response.json::<Failure>().await {
                Ok(failure) => failure.error.chars().take(200).collect(),
                Err(_) => format!("StarWing server returned HTTP {status}."),
            };
            return Err(ApiError {
                status: Some(status),
                message,
            });
        }
        Ok(response)
    }

    /// Where to connect for the radio frequency `code` stands for; the address works once.
    pub async fn radio(&self, token: &str, code: &str) -> Result<Url, ApiError> {
        #[derive(Deserialize)]
        struct Tuned {
            path: String,
        }
        let body = serde_json::json!({ "code": code });
        let tuned: Tuned = self
            .send(Method::POST, "/api/desktop/radio", Some(token), Some(body))
            .await?
            .json()
            .await
            .map_err(|_| ApiError::new("The StarWing server sent an unreadable answer."))?;
        self.radio_url(&tuned.path)
            .ok_or_else(|| ApiError::new("The StarWing server sent an unreadable answer."))
    }

    /// How far the planets have turned (`{ body: { start, off, at } }`) as players measured it, after adding `own`.
    pub async fn days(
        &self,
        token: &str,
        own: serde_json::Value,
    ) -> Result<serde_json::Value, ApiError> {
        let body = serde_json::json!({ "days": own });
        self.send(Method::POST, "/api/desktop/days", Some(token), Some(body))
            .await?
            .json()
            .await
            .map_err(|_| ApiError::new("The StarWing server sent an unreadable answer."))
    }

    /// The frequencies the org's wings were given, after `change` (`{ wingId, code }`) when given.
    pub async fn wing_radio(
        &self,
        token: &str,
        org_id: &str,
        change: Option<serde_json::Value>,
    ) -> Result<serde_json::Value, ApiError> {
        let path = format!("/api/desktop/organizations/{org_id}/radio");
        let method = if change.is_some() {
            Method::PUT
        } else {
            Method::GET
        };
        self.send(method, &path, Some(token), change)
            .await?
            .json()
            .await
            .map_err(|_| ApiError::new("The StarWing server sent an unreadable answer."))
    }

    /// `path` on this server only, whatever the answer says.
    fn radio_url(&self, path: &str) -> Option<Url> {
        let mut url = self.origin.join(path).ok()?;
        if url.origin() != self.origin.origin() || !url.path().starts_with("/api/radio/") {
            return None;
        }
        let scheme = if url.scheme() == "https" { "wss" } else { "ws" };
        url.set_scheme(scheme).ok()?;
        Some(url)
    }

    /// What the org's members shared of one kind, `fleet` (`{ members: [{ discordId, name, vehicles }] }`)
    /// or `blueprints` (same shape, `blueprints`), after replacing your own share with `share` when
    /// given (`{}` withdraws it). `field` is the word the bodies use.
    pub async fn shares(
        &self,
        token: &str,
        org_id: &str,
        (kind, field): (&str, &str),
        share: Option<serde_json::Value>,
    ) -> Result<serde_json::Value, ApiError> {
        let path = format!("/api/desktop/organizations/{org_id}/{kind}");
        if let Some(marks) = share {
            let body = serde_json::json!({ field: marks });
            self.send(Method::PUT, &path, Some(token), Some(body))
                .await?;
        }
        self.request(Method::GET, &path, Some(token))
            .await?
            .json()
            .await
            .map_err(|_| ApiError::new("The StarWing server sent an unreadable list."))
    }

    /// The org's build library (`{ publish, builds: [{ id, vehicle, name, code, author, authorId, at }] }`),
    /// after publishing `publish` (`{ vehicle, name, code }`) or taking down build `remove` when given.
    pub async fn builds(
        &self,
        token: &str,
        org_id: &str,
        publish: Option<serde_json::Value>,
        remove: Option<String>,
    ) -> Result<serde_json::Value, ApiError> {
        let path = format!("/api/desktop/organizations/{org_id}/builds");
        if let Some(build) = publish {
            self.send(Method::POST, &path, Some(token), Some(build))
                .await?;
        }
        if let Some(id) = remove.filter(|id| id.chars().all(|c| c.is_ascii_hexdigit() || c == '-'))
        {
            self.request(Method::DELETE, &format!("{path}/{id}"), Some(token))
                .await?;
        }
        self.request(Method::GET, &path, Some(token))
            .await?
            .json()
            .await
            .map_err(|_| ApiError::new("The StarWing server sent an unreadable build list."))
    }

    /// The org board (`{ you, manage, entries: [...] }`), after `change` when given.
    pub async fn board(
        &self,
        token: &str,
        org_id: &str,
        change: Option<BoardChange>,
    ) -> Result<serde_json::Value, ApiError> {
        let path = format!("/api/desktop/organizations/{org_id}/board");
        let sent = match change {
            None => None,
            Some(BoardChange::Post { entries }) => Some((
                Method::POST,
                path.clone(),
                Some(serde_json::json!({ "entries": entries })),
            )),
            Some(BoardChange::Move { id, action }) => Some((
                Method::PUT,
                format!("{path}/{}", plain_id(&id)?),
                Some(serde_json::json!({ "action": action })),
            )),
            Some(BoardChange::Edit { id, entry }) => Some((
                Method::PUT,
                format!("{path}/{}", plain_id(&id)?),
                Some(serde_json::json!({ "entry": entry })),
            )),
            Some(BoardChange::Remove { id }) => {
                Some((Method::DELETE, format!("{path}/{}", plain_id(&id)?), None))
            }
        };
        self.change_then_read(token, &path, sent).await
    }

    /// The org's operations with everyone's answers, after `change` when given.
    pub async fn operations(
        &self,
        token: &str,
        org_id: &str,
        change: Option<OpsChange>,
    ) -> Result<serde_json::Value, ApiError> {
        let path = format!("/api/desktop/organizations/{org_id}/ops");
        let sent = match change {
            None => None,
            Some(OpsChange::Save { id, op }) => {
                Some((Method::PUT, format!("{path}/{}", plain_id(&id)?), Some(op)))
            }
            Some(OpsChange::Answer { id, answer }) => Some((
                Method::PUT,
                format!("{path}/{}/me", plain_id(&id)?),
                Some(answer),
            )),
            Some(OpsChange::Remove { id }) => {
                Some((Method::DELETE, format!("{path}/{}", plain_id(&id)?), None))
            }
        };
        self.change_then_read(token, &path, sent).await
    }

    async fn change_then_read(
        &self,
        token: &str,
        path: &str,
        sent: Option<(Method, String, Option<serde_json::Value>)>,
    ) -> Result<serde_json::Value, ApiError> {
        if let Some((method, path, body)) = sent {
            self.send(method, &path, Some(token), body).await?;
        }
        self.request(Method::GET, path, Some(token))
            .await?
            .json()
            .await
            .map_err(|_| ApiError::new("The StarWing server sent an unreadable answer."))
    }

    /// Loads an org's management view, applying `action` first when given.
    pub async fn organization(
        &self,
        token: &str,
        org_id: &str,
        action: Option<OrgAction>,
    ) -> Result<OrgDetails, ApiError> {
        let base = format!("/api/desktop/organizations/{org_id}");
        let (method, path, body) = match action {
            None => (Method::GET, base, None),
            Some(OrgAction::CreateWing { name }) => (
                Method::POST,
                base + "/wings",
                Some(serde_json::json!({ "name": name })),
            ),
            Some(OrgAction::EditWing {
                wing_id,
                name,
                color,
                painter,
            }) => {
                let mut body = serde_json::Map::new();
                if let Some(name) = name {
                    body.insert("name".into(), name.into());
                }
                if let Some(color) = color {
                    body.insert("color".into(), color.into());
                }
                if let Some(painter) = painter {
                    body.insert("painter".into(), painter.into());
                }
                (
                    Method::PUT,
                    format!("{base}/wings/{wing_id}"),
                    Some(body.into()),
                )
            }
            Some(OrgAction::DeleteWing { wing_id }) => {
                (Method::DELETE, format!("{base}/wings/{wing_id}"), None)
            }
            Some(OrgAction::Assign {
                discord_id,
                wing_id,
            }) => (
                Method::PUT,
                format!("{base}/members/{discord_id}"),
                Some(serde_json::json!({ "wingId": wing_id })),
            ),
        };
        self.send(method, &path, Some(token), body)
            .await?
            .json()
            .await
            .map_err(|_| ApiError::new("The StarWing server sent an invalid response."))
    }

    async fn json<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        token: Option<&str>,
    ) -> Result<T, ApiError> {
        self.request(method, path, token)
            .await?
            .json()
            .await
            .map_err(|_| ApiError::new("The StarWing server sent an invalid response."))
    }

    pub async fn start_pairing(&self) -> Result<Pairing, ApiError> {
        let link: Pairing = self.json(Method::POST, "/api/desktop/links", None).await?;
        if link.verification_url.origin() != self.origin.origin()
            || link.verification_url.path() != "/auth/link"
        {
            return Err(ApiError::new("The StarWing sign-in link is invalid."));
        }
        Ok(link)
    }

    pub async fn wait_for_pairing(&self, link: Pairing) -> Result<String, ApiError> {
        let end = Instant::now() + Duration::from_secs(10 * 60);
        while Instant::now() < end {
            sleep(Duration::from_secs(2)).await;
            match self
                .json::<Approval>(Method::GET, "/api/desktop/links/status", Some(&link.token))
                .await
            {
                Ok(Approval { approved: true }) => return Ok(link.token),
                Ok(_) => {}
                Err(error) if error.status.is_none() => {}
                Err(error) => return Err(error),
            }
        }
        Err(ApiError::new("This sign-in link has expired. Start again."))
    }

    pub async fn profile(&self, token: &str) -> Result<Profile, ApiError> {
        self.json(Method::GET, "/api/desktop/me", Some(token)).await
    }

    /// The profile, and whether any device of the account shares telemetry; `own`: this one does.
    pub async fn profile_sharing(&self, token: &str, own: bool) -> Result<Profile, ApiError> {
        let url = self
            .origin
            .join("/api/desktop/me")
            .expect("absolute API path");
        let request = self
            .client
            .get(url)
            .bearer_auth(token)
            .header("StarWing-Sharing", if own { "own" } else { "1" });
        Self::checked(request)
            .await?
            .json()
            .await
            .map_err(|_| ApiError::new("The StarWing server sent an invalid response."))
    }

    pub async fn sign_out(&self, token: &str) -> Result<(), ApiError> {
        self.request(Method::DELETE, "/api/desktop/session", Some(token))
            .await?;
        Ok(())
    }

    fn credentials(&self) -> Result<keyring::Entry, keyring::Error> {
        keyring::Entry::new("StarWing desktop", self.origin())
    }

    pub fn load_token(&self) -> Option<String> {
        self.credentials().ok()?.get_password().ok()
    }

    pub fn save_token(&self, token: &str) {
        if let Ok(entry) = self.credentials() {
            let _ = entry.set_password(token);
        }
    }

    pub fn forget_token(&self) {
        if let Ok(entry) = self.credentials() {
            let _ = entry.delete_credential();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_roles_fall_back_to_member() {
        let parse = |role: &str| serde_json::from_value::<Role>(serde_json::json!(role)).unwrap();
        assert_eq!(parse("ops"), Role::Ops);
        assert_eq!(parse("commander"), Role::Commander);
        assert_eq!(parse("quartermaster"), Role::Member);
        assert!(Role::Admin.sees_org() && !Role::Commander.sees_org());
    }

    #[test]
    fn radio_addresses_stay_on_the_server() {
        let url =
            |origin: &str, path: &str| Some(Api::new(origin).unwrap().radio_url(path)?.to_string());
        let path = "/api/radio/ab?ticket=t";
        assert_eq!(
            url("https://starwing.dev", path).unwrap(),
            "wss://starwing.dev/api/radio/ab?ticket=t"
        );
        assert_eq!(
            url("http://127.0.0.1:8787", path).unwrap(),
            "ws://127.0.0.1:8787/api/radio/ab?ticket=t"
        );
        for bad in [
            "https://evil.example/api/radio/ab",
            "//evil.example/api/radio/ab",
            "/api/me",
        ] {
            assert_eq!(url("https://starwing.dev", bad), None);
        }
    }

    #[test]
    fn front_end_actions_parse_and_null_color_means_reset() {
        let parse = |value| serde_json::from_value::<OrgAction>(value).unwrap();
        let edit = |value| match parse(value) {
            OrgAction::EditWing { name, color, .. } => (name, color),
            other => panic!("not an edit: {other:?}"),
        };
        use serde_json::json;
        assert_eq!(
            edit(json!({ "type": "editWing", "wingId": "w", "color": null })),
            (None, Some(None))
        );
        assert_eq!(
            edit(json!({ "type": "editWing", "wingId": "w", "name": "Owls" })),
            (Some("Owls".into()), None)
        );
        assert!(matches!(
            parse(json!({ "type": "editWing", "wingId": "w", "painter": null })),
            OrgAction::EditWing {
                painter: Some(None),
                color: None,
                ..
            }
        ));
        assert!(matches!(
            parse(json!({ "type": "assign", "discordId": "d", "wingId": null })),
            OrgAction::Assign { wing_id: None, .. }
        ));
        assert!(matches!(
            parse(json!({ "type": "deleteWing", "wingId": "w" })),
            OrgAction::DeleteWing { .. }
        ));
    }

    #[test]
    fn only_accepts_https_or_plain_loopback_origins() {
        for invalid in [
            "http://example.org",
            "https://test.example/setup",
            "https://secret@example.org",
            "file:///tmp",
        ] {
            assert!(Api::new(invalid).is_err());
        }
        let api = Api::new("http://127.0.0.1:8787").unwrap();
        assert_eq!(
            api.live_url("wing").as_str(),
            "ws://127.0.0.1:8787/api/desktop/organizations/wing/live"
        );
        assert_eq!(
            Api::new("https://example.org")
                .unwrap()
                .live_url("org")
                .scheme(),
            "wss"
        );
    }
}
