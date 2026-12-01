//! Display names for the location codes Game.log writes. The table comes from the game's
//! StarMapObject records and English localization (generated on the server side); the log uses
//! several other naming shapes, mapped onto those records here. Rows are
//! `code<TAB>name` or `code<TAB>key<TAB>name`; with a key, the downloaded game strings
//! (`strings`) win over the stored English name.
use std::{collections::HashMap, sync::OnceLock};

type Table = HashMap<&'static str, (&'static str, &'static str)>;

fn table() -> &'static Table {
    static TABLE: OnceLock<Table> = OnceLock::new();
    TABLE.get_or_init(|| {
        include_str!("../../assets/locations.tsv")
            .lines()
            .filter_map(|line| {
                let mut columns = line.split('\t');
                let code = columns.next()?;
                let (key, name) = match (columns.next()?, columns.next()) {
                    (key, Some(name)) => (key, name),
                    (name, None) => ("", name),
                };
                Some((code, (key, name)))
            })
            .collect()
    })
}

fn display(&(key, name): &(&str, &'static str)) -> String {
    crate::strings::get(key).unwrap_or(name).to_string()
}

/// Rest stop and jump point shorthands in station exterior names.
const SYSTEMS: [(&str, &str); 6] = [
    ("stan", "stanton"),
    ("pyro", "pyro"),
    ("nyx", "nyx"),
    ("castra", "castra"),
    ("magnus", "magnus"),
    ("terra", "terra"),
];
/// `RR_S3_L1` numbers Stanton's planets; the records use their names.
const STANTON: [(&str, &str); 4] = [("s1", "hur"), ("s2", "cru"), ("s3", "arc"), ("s4", "mic")];
/// Temporary or generic places with no record of their own.
const GENERIC: [(&str, &str); 5] = [
    ("mission_qt_", "Mission beacon"),
    ("navpoint_dynamic", "Nav point"),
    ("partymembermarker", "Party marker"),
    ("objectcontainer_reststop", "Rest stop"),
    ("ab_mine_", "Abandoned mine"),
];

fn lookup(from: &[(&str, &str)], key: &str) -> String {
    from.iter()
        .find(|(short, _)| *short == key)
        .map_or(key, |(_, long)| long)
        .to_string()
}

/// Record names the log's `code` may correspond to, most specific first.
fn candidates(code: &str) -> Vec<String> {
    let lower = code.to_lowercase();
    let base = lower.strip_suffix(".socpak").unwrap_or(&lower);
    let base = base
        .strip_prefix("loc_")
        .or_else(|| base.strip_prefix("ooc_"))
        .unwrap_or(base);
    let mut out = vec![base.to_string()];
    // Rest stop exteriors: rs_ext_pyro3_leo → rr_p3_leo, rs_ext_stan-pyro_jp1 → rr_jp_stantonpyro.
    if let Some(rest) = base.strip_prefix("rs_ext_") {
        if let Some((pair, _)) = rest.split_once("_jp")
            && let Some((from, to)) = pair.split_once('-')
        {
            let system = |short| lookup(&SYSTEMS, short);
            out.push(format!("rr_jp_{}{}", system(from), system(to)));
        } else if let Some((body, point)) = rest.split_once(['-', '_']) {
            let body = match body.strip_prefix("pyro") {
                Some(number) if !number.is_empty() => format!("p{number}"),
                _ => body.to_string(),
            };
            let point = if point.starts_with("leo") {
                "leo".to_string()
            } else if let Some(number) = point.strip_prefix('l') {
                format!("l{}", number.trim_start_matches('0'))
            } else {
                point.to_string()
            };
            out.push(format!("rr_{body}_{point}"));
        }
    }
    // RR_S3_L1 → rr_arc_l1.
    if let Some(rest) = base.strip_prefix("rr_")
        && let Some((planet, point)) = rest.split_once('_')
    {
        out.push(format!("rr_{}_{point}", lookup(&STANTON, planet)));
    }
    // OOC_Stanton_4a_Calliope → stanton4a.
    let parts: Vec<_> = base.split('_').collect();
    if let [system, body, _] = parts.as_slice()
        && body.starts_with(|first: char| first.is_ascii_digit())
    {
        out.push(format!("{system}{body}"));
    }
    // Area18_City_objectContainer, ObjectContainer_Lorville_City, GrimHEX_OC, Orison_LOC,
    // levski_all-001 → the bare place name, matched against record name endings.
    let mut bare = base.trim_start_matches("objectcontainer_");
    for suffix in ["_objectcontainer", "_oc", "_loc", "_city"] {
        bare = bare.strip_suffix(suffix).unwrap_or(bare);
    }
    if let Some((name, number)) = bare.rsplit_once("_all-")
        && number.bytes().all(|byte| byte.is_ascii_digit())
    {
        bare = name;
    }
    out.push(bare.to_string());
    out
}

/// English name for a Game.log location code; falls back to a tidied code.
pub fn name(code: &str) -> String {
    let table = table();
    for candidate in candidates(code) {
        if let Some(row) = table.get(candidate.as_str()) {
            return display(row);
        }
        // `nyx_levski` for `levski`: the shortest record ending in the name, so
        // `hospital_nyx_levski` doesn't win.
        let ending = format!("_{candidate}");
        if let Some((_, row)) = table
            .iter()
            .filter(|(code, _)| code.ends_with(&ending))
            .min_by_key(|(code, _)| code.len())
        {
            return display(row);
        }
    }
    let lower = code.to_lowercase();
    GENERIC
        .iter()
        .find(|(prefix, _)| lower.starts_with(prefix))
        .map_or_else(
            || crate::gamelog::pretty(code),
            |(_, label)| label.to_string(),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn log_codes_resolve_to_game_names() {
        for (code, expected) in [
            (
                "AsteroidClusterBase_Nyx_Social_Keeger_003",
                "People's Service Station Theta",
            ),
            ("Nyx_Levski", "Levski"),
            ("levski_all-001", "Levski"),
            ("rs_ext_pyro3_leo", "Orbituary"),
            ("LOC_rs_ext_stan-pyro_jp1", "Pyro Gateway"),
            ("rs_ext_nyx-castra_jp1", "Castra Gateway"),
            ("rs_ext_cru-leo1", "Seraphim Station"),
            ("LOC_RR_S3_L1", "ARC-L1 Wide Forest Station"),
            ("OOC_Stanton_3_ArcCorp", "ArcCorp"),
            ("OOC_Stanton_4a_Calliope", "Calliope"),
            ("Area18_City_objectContainer", "Area18"),
            ("ObjectContainer_Lorville_City", "Lorville"),
            ("GrimHEX_OC", "Grim HEX"),
            ("MISSION_QT_Quantum_Beacon_926192515227", "Mission beacon"),
            ("ObjectContainer_RestStop", "Rest stop"),
            ("Totally_Unknown_Place_1234567890", "Totally Unknown Place"),
        ] {
            assert_eq!(name(code), expected, "{code}");
        }
    }
}
