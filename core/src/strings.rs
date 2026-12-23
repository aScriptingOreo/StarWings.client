//! The game's English text, from MrKraken's StarStrings (github.com/MrKraken/StarStrings):
//! a community `global.ini` with extra detail in item and contract names. Used only for
//! StarWing's own labels; the game folder is never touched. A new build downloads in the
//! background at startup and is used from the next start, so names never change mid-session.
use std::{
    collections::HashMap,
    io::{Cursor, Read},
    path::Path,
    sync::OnceLock,
    time::Duration,
};

const RELEASE: &str = "https://api.github.com/repos/MrKraken/StarStrings/releases/latest";
const ASSET_SUFFIX: &str = "-LIVE.zip";
/// A real global.ini has ~80k lines; anything this small is a broken download.
const MIN_ENTRIES: usize = 1000;

type Error = Box<dyn std::error::Error + Send + Sync>;

static STRINGS: OnceLock<HashMap<String, String>> = OnceLock::new();
/// The StarStrings release name of the loaded file.
static BUILD: OnceLock<String> = OnceLock::new();
/// A newer build already on disk, used after a restart.
static PENDING: OnceLock<String> = OnceLock::new();

/// `key,P=value` lines, keys lowercased (the game looks them up case-blind).
pub fn parse(text: &str) -> HashMap<String, String> {
    text.trim_start_matches('\u{feff}')
        .lines()
        .filter_map(|line| line.split_once('='))
        .map(|(key, value)| {
            let key = key.split(',').next().unwrap_or(key).trim().to_lowercase();
            (key, value.trim_end_matches('\r').to_string())
        })
        .filter(|(key, _)| !key.is_empty())
        .collect()
}

/// Text for a localization key (with or without the leading `@`), if strings are loaded.
pub fn get(key: &str) -> Option<&'static str> {
    let key = key.trim_start_matches('@').to_lowercase();
    STRINGS
        .get()?
        .get(&key)
        .map(String::as_str)
        .filter(|text| !text.is_empty() && !text.starts_with('@'))
}

/// Display name for a ship or item class code (`ANVL_Hornet_F7A_Mk2`, maybe with an
/// instance id on the end).
pub fn class_name(code: &str) -> Option<&'static str> {
    let code: Vec<_> = code
        .split('_')
        .filter(|part| !(part.len() > 6 && part.bytes().all(|byte| byte.is_ascii_digit())))
        .collect();
    let code = code.join("_");
    let known = |code: &str| {
        ["vehicle_Name", "item_Name", "item_Name_"]
            .iter()
            .find_map(|kind| get(&format!("{kind}{code}")))
    };
    // Some first colours are only named without their last numbers: `…_helmet_01_01_01` → `…_helmet_01`.
    known(&code).or_else(|| {
        let mut short = code.as_str();
        while let Some((rest, tail)) = short.rsplit_once('_')
            && tail.len() == 2
            && tail.bytes().all(|byte| byte.is_ascii_digit())
        {
            short = rest;
            if let Some(name) = known(short) {
                return Some(name);
            }
        }
        None
    })
}

pub fn build() -> Option<&'static str> {
    BUILD.get().map(String::as_str)
}

pub fn pending() -> Option<&'static str> {
    PENDING.get().map(String::as_str)
}

/// Loads the strings saved by an earlier `update`, if any.
pub fn init(dir: &Path) {
    let Ok(text) = std::fs::read_to_string(dir.join("global.ini")) else {
        return;
    };
    if STRINGS.set(parse(&text)).is_ok()
        && let Ok(version) = std::fs::read_to_string(dir.join("version.txt"))
    {
        let _ = BUILD.set(version.trim().to_string());
    }
}

/// Downloads the latest StarStrings LIVE build into `dir` when it differs from the saved one.
/// The first download is used at once; later ones wait for the next start (`pending`).
pub async fn update(dir: &Path) -> Result<(), Error> {
    #[derive(serde::Deserialize)]
    struct Release {
        name: String,
        assets: Vec<Asset>,
    }
    #[derive(serde::Deserialize)]
    struct Asset {
        name: String,
        browser_download_url: String,
    }
    let client = reqwest::Client::builder()
        .user_agent("StarWing")
        .timeout(Duration::from_secs(120))
        .build()?;
    let release: Release = client
        .get(RELEASE)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let saved = std::fs::read_to_string(dir.join("version.txt")).unwrap_or_default();
    if saved.trim() == release.name {
        return Ok(());
    }
    let asset = release
        .assets
        .iter()
        .find(|asset| asset.name.ends_with(ASSET_SUFFIX))
        .ok_or("StarStrings release has no LIVE zip")?;
    let zip = client
        .get(&asset.browser_download_url)
        .send()
        .await?
        .error_for_status()?
        .bytes()
        .await?;
    let text = global_ini(&zip)?;
    let strings = parse(&text);
    if strings.len() < MIN_ENTRIES {
        return Err("StarStrings global.ini looks empty".into());
    }
    std::fs::create_dir_all(dir)?;
    let temp = dir.join("global.ini.tmp");
    std::fs::write(&temp, &text)?;
    std::fs::rename(&temp, dir.join("global.ini"))?;
    std::fs::write(dir.join("version.txt"), &release.name)?;
    if STRINGS.set(strings).is_ok() {
        let _ = BUILD.set(release.name);
    } else {
        let _ = PENDING.set(release.name);
    }
    Ok(())
}

/// The English global.ini inside a StarStrings zip.
fn global_ini(zip: &[u8]) -> Result<String, Error> {
    let mut archive = zip::ZipArchive::new(Cursor::new(zip))?;
    let name = archive
        .file_names()
        .filter_map(Result::ok)
        .find(|name| {
            name.replace('\\', "/")
                .to_lowercase()
                .ends_with("localization/english/global.ini")
        })
        .ok_or("no english global.ini in the StarStrings zip")?
        .into_owned();
    let mut bytes = Vec::new();
    archive.by_name(&name)?.read_to_end(&mut bytes)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn parses_global_ini() {
        let strings = parse(
            "\u{feff}vehicle_NameAEGS_Gladius=Aegis Gladius\r\nitem_Desc,P=Two\nnot a line\n=x\n",
        );
        assert_eq!(strings["vehicle_nameaegs_gladius"], "Aegis Gladius");
        assert_eq!(strings["item_desc"], "Two");
        assert_eq!(strings.len(), 2);
    }

    /// `cargo test -p starwing-core real_strings -- --ignored --nocapture` downloads the real build.
    #[tokio::test]
    #[ignore]
    async fn real_strings() {
        let dir = std::env::temp_dir().join("starwing-strings-test");
        let _ = std::fs::remove_dir_all(&dir);
        update(&dir).await.unwrap();
        println!("{:?}: {} strings", build(), STRINGS.get().unwrap().len());
        println!("Gladius: {:?}", class_name("AEGS_Gladius"));
        println!("F7A: {:?}", class_name("ANVL_Hornet_F7A_Mk2_1234567890"));
    }

    #[test]
    fn finds_global_ini_in_zip() {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        zip.start_file("user.cfg", options).unwrap();
        zip.write_all(b"g_language = english").unwrap();
        zip.start_file("Data/Localization/english/global.ini", options)
            .unwrap();
        zip.write_all(b"a=b").unwrap();
        let bytes = zip.finish().unwrap().into_inner();
        assert_eq!(global_ini(&bytes).unwrap(), "a=b");
    }
}
