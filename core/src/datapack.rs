//! Game data for the TOOLS tab (`scripts/datapack.py`), served by the StarWing server to
//! signed-in clients and kept in `app_data_dir/data/` so it works offline after the first
//! sync. Each sync reads the small manifest and downloads only files whose SHA-256 changed.
//! Syncs run at startup (saved session), after a first sign-in and on Ctrl+R (`sync_data`).
use crate::auth::{Api, ApiError};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
};

static DIR: OnceLock<PathBuf> = OnceLock::new();
/// Game build of the files on disk, once there are any.
static BUILD: Mutex<Option<String>> = Mutex::new(None);
/// Bumped whenever a sync writes files, so pages reload even within one game build.
static VERSION: AtomicU64 = AtomicU64::new(0);
static SYNCING: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Deserialize)]
struct Manifest {
    build: String,
    /// File name → SHA-256 (hex).
    files: BTreeMap<String, String>,
    /// The server's ETag for this manifest (saved copy only), sent back as `If-None-Match`.
    #[serde(default)]
    etag: Option<String>,
}

fn manifest(dir: &Path) -> Option<Manifest> {
    serde_json::from_slice(&std::fs::read(dir.join("manifest.json")).ok()?).ok()
}

/// Uses what an earlier sync saved in `dir`.
pub fn init(dir: PathBuf) {
    *BUILD.lock().expect("datapack lock") = manifest(&dir).map(|manifest| manifest.build);
    let _ = DIR.set(dir);
}

/// The game build the TOOLS data comes from, if any is saved.
pub fn build() -> Option<String> {
    BUILD.lock().expect("datapack lock").clone()
}

/// Changes whenever a sync wrote new files.
pub fn version() -> u64 {
    VERSION.load(Ordering::Relaxed)
}

/// A sync is running.
pub fn syncing() -> bool {
    SYNCING.load(Ordering::Relaxed)
}

/// Brings the saved files up to the server's current pack. An unchanged manifest costs one
/// 304; files are fetched only when their hash changed. A sync already running wins.
pub async fn sync(api: &Api, token: &str) -> Result<(), ApiError> {
    if SYNCING.swap(true, Ordering::AcqRel) {
        return Ok(());
    }
    let result = fetch(api, token).await;
    SYNCING.store(false, Ordering::Release);
    result
}

async fn fetch(api: &Api, token: &str) -> Result<(), ApiError> {
    let Some(dir) = DIR.get() else { return Ok(()) };
    let local = manifest(dir);
    // A saved file gone missing: skip revalidation, or a 304 would leave the hole.
    let saved = |files: &BTreeMap<String, String>, name: &str, hash: &String| {
        files.get(name) == Some(hash) && dir.join(name).is_file()
    };
    let etag = local
        .as_ref()
        .filter(|local| {
            local
                .files
                .iter()
                .all(|(name, hash)| saved(&local.files, name, hash))
        })
        .and_then(|local| local.etag.as_deref());
    let Some((body, etag)) = api
        .bytes("/api/desktop/data/manifest.json", token, etag)
        .await?
    else {
        return Ok(());
    };
    let mut remote: Manifest = serde_json::from_slice(&body)
        .map_err(|_| ApiError::new("The StarWing server sent an invalid data manifest."))?;
    remote.etag = etag;
    let failed = |_| ApiError::new("Could not save game data.");
    for (name, hash) in &remote.files {
        if local
            .as_ref()
            .is_some_and(|local| saved(&local.files, name, hash))
        {
            continue;
        }
        // `?v=` (the hash) keys the server cache, so a re-uploaded file never comes back stale.
        let path = format!("/api/desktop/data/{}/{name}?v={hash}", remote.build);
        let Some((body, _)) = api.bytes(&path, token, None).await? else {
            continue;
        };
        if hex(&Sha256::digest(&body)) != *hash {
            return Err(ApiError::new(
                "Game data download was damaged. It will retry next start.",
            ));
        }
        std::fs::create_dir_all(dir).map_err(failed)?;
        std::fs::write(dir.join(name), &body).map_err(failed)?;
    }
    let text = serde_json::to_vec(&remote).expect("manifest serializes");
    std::fs::write(dir.join("manifest.json"), text).map_err(failed)?;
    *BUILD.lock().expect("datapack lock") = Some(remote.build);
    VERSION.fetch_add(1, Ordering::Relaxed);
    Ok(())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// A saved data file (`mining`), with names swapped for the game strings in use.
pub fn read(file: &str) -> Option<Value> {
    if !file
        .bytes()
        .all(|byte| byte.is_ascii_lowercase() || byte == b'-')
    {
        return None;
    }
    let text = std::fs::read(DIR.get()?.join(format!("{file}.json"))).ok()?;
    let mut value = serde_json::from_slice(&text).ok()?;
    localize(&mut value);
    Some(value)
}

/// `{key, name}` objects get `name` from `strings` when it knows the key.
fn localize(value: &mut Value) {
    match value {
        Value::Object(map) => {
            if let (Some(Value::String(key)), Some(Value::String(_))) =
                (map.get("key"), map.get("name"))
                && let Some(text) = crate::strings::get(key)
            {
                let text = text.replace("\\n", "\n").trim().to_string();
                map.insert("name".into(), Value::String(text));
            }
            map.values_mut().for_each(localize);
        }
        Value::Array(items) => items.iter_mut().for_each(localize),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes_as_hex() {
        assert_eq!(
            hex(&Sha256::digest(b"abc")),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn localize_keeps_names_without_strings() {
        let mut value = serde_json::json!([{ "text": { "key": "nope", "name": "Copper" } }]);
        localize(&mut value);
        assert_eq!(value[0]["text"]["name"], "Copper");
    }
}
