//! Game data for the TOOLS tab (built on the server side), served by the StarWing server to
//! signed-in clients and kept in `app_data_dir/data/` so it works offline after the first
//! sync. Each sync reads the small manifest and downloads only files whose SHA-256 changed.
//! Syncs run at startup (saved session), after a first sign-in and on Ctrl+R (`sync_data`).
//! Map files are the exception: there are hundreds, so each is fetched the first time it's opened
//! (`lazy`) and kept in `data/lazy/`. Every file names its children with their SHA-256, starting at
//! the manifest's `lazy` list, which older clients ignore. FINDER's prices (`live`) change on the
//! server's own schedule and are revalidated each time instead.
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
    /// Files fetched on demand, the same way.
    #[serde(default)]
    lazy: BTreeMap<String, String>,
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
    if !plain(file) {
        return None;
    }
    parse(&std::fs::read(DIR.get()?.join(format!("{file}.json"))).ok()?)
}

/// File names come from the window and from the files themselves: never a path.
fn plain(file: &str) -> bool {
    !file.is_empty()
        && file
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

fn parse(text: &[u8]) -> Option<Value> {
    let mut value = serde_json::from_slice(text).ok()?;
    localize(&mut value);
    Some(value)
}

/// The saved copy of a lazy file, and whether it is the version `hash` asks for.
fn saved(path: &Path, hash: &str) -> Option<(Vec<u8>, bool)> {
    let text = std::fs::read(path).ok()?;
    let current = hex(&Sha256::digest(&text)) == hash;
    Some((text, current))
}

/// A file fetched when it's first opened (`map`, `body-stanton1`, `site-…`), then kept. `hash` is
/// what the file naming it says; without one, the manifest's. Offline or signed out, an older copy
/// beats nothing.
pub async fn lazy(
    api: &Api,
    token: Option<&str>,
    file: &str,
    hash: Option<String>,
) -> Option<Value> {
    if !plain(file) {
        return None;
    }
    let dir = DIR.get()?;
    let manifest = manifest(dir)?;
    let name = format!("{file}.json");
    let hash = match hash {
        Some(hash) => hash,
        None => manifest.lazy.get(&name)?.clone(),
    };
    if hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }
    let path = dir.join("lazy").join(&name);
    let old = match saved(&path, &hash) {
        Some((text, true)) => return parse(&text),
        Some((text, false)) => Some(text),
        None => None,
    };
    if let Some(token) = token {
        let url = format!("/api/desktop/data/{}/{name}?v={hash}", manifest.build);
        if let Ok(Some((body, _))) = api.bytes(&url, token, None).await
            && hex(&Sha256::digest(&body)) == hash
        {
            // Not saved (disk full, read-only): still shown, fetched again next time.
            let _ = std::fs::create_dir_all(dir.join("lazy"));
            let _ = std::fs::write(&path, &body);
            return parse(&body);
        }
    }
    parse(&old?)
}

/// A file the server updates on its own schedule (`finder`): asked for every time with the saved
/// copy's ETag, so an unchanged one costs an empty 304. Offline or signed out, the saved copy.
pub async fn live(api: &Api, token: Option<&str>, file: &str) -> Option<Value> {
    if !plain(file) {
        return None;
    }
    let dir = DIR.get()?.join("lazy");
    let path = dir.join(format!("{file}.json"));
    let tag = dir.join(format!("{file}.etag"));
    let old = std::fs::read(&path).ok();
    let etag = old
        .as_ref()
        .and_then(|_| std::fs::read_to_string(&tag).ok());
    if let Some(token) = token {
        let url = format!("/api/desktop/data/{file}.json");
        if let Ok(Some((body, etag))) = api.bytes(&url, token, etag.as_deref()).await
            && let Some(value) = parse(&body)
        {
            // The tag goes first and comes back last: it must never vouch for another body.
            let _ = std::fs::create_dir_all(&dir);
            let _ = std::fs::remove_file(&tag);
            if std::fs::write(&path, &body).is_ok()
                && let Some(etag) = etag
            {
                let _ = std::fs::write(&tag, etag);
            }
            return Some(value);
        }
    }
    parse(&old?)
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

/// Brings the voice pack `id` in `folder` up to date with the server's zip. Offline, or on any error, what's there stays.
pub async fn voice(api: &Api, token: Option<&str>, id: &str, folder: &Path) {
    let (true, Some(token)) = (plain(id), token) else {
        return;
    };
    let tag = folder.join("etag");
    let etag = std::fs::read_to_string(&tag).ok();
    let url = format!("/api/desktop/data/voices/{id}.zip");
    if let Ok(Some((body, etag))) = api.bytes(&url, token, etag.as_deref()).await
        && unpack(&body, folder).is_some()
        && let Some(etag) = etag
    {
        let _ = std::fs::write(&tag, etag);
    }
}

/// A voice pack's zip into `folder`, in place of what was there. Only `pack.json` and `<words>.wav` at its top.
fn unpack(zip: &[u8], folder: &Path) -> Option<()> {
    const MOST: u64 = 50 << 20;
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(zip)).ok()?;
    let mut files = Vec::new();
    let mut size = 0;
    for index in 0..zip.len() {
        let file = zip.by_index(index).ok()?;
        let name = file.name().ok()?.into_owned();
        let word = |c: char| c.is_alphanumeric() || c == ' ' || c == '\'';
        let clip = name
            .strip_suffix(".wav")
            .is_some_and(|stem| !stem.is_empty() && stem.chars().all(word));
        if !clip && name != "pack.json" {
            return None;
        }
        // Read against the limit: the size a zip claims can lie.
        let mut data = Vec::new();
        std::io::Read::read_to_end(&mut std::io::Read::take(file, MOST - size + 1), &mut data)
            .ok()?;
        size += data.len() as u64;
        if size > MOST {
            return None;
        }
        files.push((name, data));
    }
    if !files.iter().any(|(name, _)| name == "pack.json") {
        return None;
    }
    let _ = std::fs::remove_dir_all(folder);
    std::fs::create_dir_all(folder).ok()?;
    for (name, data) in files {
        std::fs::write(folder.join(name), data).ok()?;
    }
    Some(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_voice_pack_unpacks_only_into_its_folder() {
        use std::io::Write;
        let zip = |names: &[&str]| {
            let mut out = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
            for name in names {
                out.start_file(*name, zip::write::SimpleFileOptions::default())
                    .unwrap();
                out.write_all(b"x").unwrap();
            }
            out.finish().unwrap().into_inner()
        };
        let folder = std::env::temp_dir().join(format!("starwing-voice-{}", std::process::id()));
        assert!(super::unpack(&zip(&["pack.json", "can't.wav"]), &folder).is_some());
        assert!(folder.join("can't.wav").exists());
        for bad in [
            &["pack.json", "../out.wav"][..],
            &["pack.json", "a.exe"],
            &["a.wav"],
        ] {
            assert!(super::unpack(&zip(bad), &folder).is_none(), "{bad:?}");
        }
        // A refused one leaves the last good pack.
        assert!(folder.join("can't.wav").exists());
        std::fs::remove_dir_all(folder).unwrap();
    }

    use super::*;

    #[test]
    fn hashes_as_hex() {
        assert_eq!(
            hex(&Sha256::digest(b"abc")),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn lazy_names_and_versions() {
        assert!(plain("site-stanton2b-junksite-briosbreakeryard"));
        for bad in ["", "../manifest", "a/b", "Body", "a.json", "a_b"] {
            assert!(!plain(bad), "{bad}");
        }
        let path = std::env::temp_dir().join(format!("starwing-lazy-{}.json", std::process::id()));
        assert!(saved(&path, "x").is_none());
        std::fs::write(&path, b"abc").unwrap();
        let hash = hex(&Sha256::digest(b"abc"));
        assert_eq!(saved(&path, &hash), Some((b"abc".to_vec(), true)));
        assert_eq!(saved(&path, "other"), Some((b"abc".to_vec(), false)));
        std::fs::remove_file(&path).unwrap();
        // Manifests without the list (saved by an older build) still read.
        let manifest: Manifest = serde_json::from_str(r#"{"build":"b","files":{}}"#).unwrap();
        assert!(manifest.lazy.is_empty());
    }

    #[test]
    fn localize_keeps_names_without_strings() {
        let mut value = serde_json::json!([{ "text": { "key": "nope", "name": "Copper" } }]);
        localize(&mut value);
        assert_eq!(value[0]["text"]["name"], "Copper");
    }
}
