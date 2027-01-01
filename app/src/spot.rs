//! Exact positions, for players who switch them on: the game's own chat command `/showlocation` copies
//! `Coordinates: x:… y:… z:…` (metres in the star system). This waits for such a line on the clipboard and
//! ignores everything else. A hotkey puts the command on the clipboard (`ask`). The page turns it into a place (ui/src/lib/spot.svelte.js).
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[cfg(windows)]
const COMMAND: &str = "/showlocation";
/// How long the player has to paste and send it.
#[cfg(windows)]
const PATIENCE: Duration = Duration::from_secs(60);
/// `ask` is using the clipboard: what passes over it isn't the player's.
static BUSY: AtomicBool = AtomicBool::new(false);
/// Unix ms of the hotkey's last press.
static ASKED: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Spot {
    /// Unix ms when it was copied: planets turn some hundred metres a second.
    pub at: u64,
    pub point: [f64; 3],
}

fn parse(text: &str) -> Option<[f64; 3]> {
    let mut parts = text.trim().strip_prefix("Coordinates:")?.split_whitespace();
    let mut axis = |name| {
        let value: f64 = parts.next()?.strip_prefix(name)?.parse().ok()?;
        (value.abs() < 1e13).then_some(value)
    };
    let point = [axis("x:")?, axis("y:")?, axis("z:")?];
    parts.next().is_none().then_some(point)
}

pub fn now() -> u64 {
    let at = SystemTime::now().duration_since(UNIX_EPOCH);
    at.unwrap_or_default().as_millis() as u64
}

/// Runs for good. Looks only while `on` says so, and only at what is copied from then on.
pub fn watch(on: impl Fn() -> bool, found: impl Fn(Spot)) {
    let mut seen = None;
    let mut clipboard = None;
    loop {
        std::thread::sleep(Duration::from_millis(100));
        if !on() || BUSY.load(Ordering::Relaxed) {
            (seen, clipboard) = (None, None);
            continue;
        }
        #[cfg(windows)]
        {
            // Counts up with every copy, so the text is read once per copy at most.
            let count =
                unsafe { windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber() };
            if seen.replace(count).is_none_or(|before| before == count) {
                continue;
            }
        }
        if clipboard.is_none() {
            clipboard = arboard::Clipboard::new().ok();
        }
        let Some(text) = clipboard.as_mut().and_then(|board| board.get_text().ok()) else {
            continue;
        };
        #[cfg(not(windows))]
        if seen
            .replace(text.clone())
            .is_none_or(|before| before == text)
        {
            continue;
        }
        if let Some(point) = parse(&text) {
            found(Spot { at: now(), point });
            // Typed without the hotkey: what was on there before nobody kept, so it ends up empty.
            #[cfg(windows)]
            clipboard::restore(&[], ours);
            #[cfg(not(windows))]
            if let Some(board) = &mut clipboard {
                let _ = board.clear();
            }
        }
    }
}

/// Whether that is on the clipboard for StarWing's sake only.
#[cfg(windows)]
fn ours(text: &str) -> bool {
    text == COMMAND || parse(text).is_some()
}

/// Whether the game has a window at all.
#[cfg(windows)]
pub fn game_open() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::FindWindowW;
    let class: Vec<u16> = "CryENGINE\0".encode_utf16().collect();
    // SAFETY: the class name ends in a null; a null title matches any.
    !unsafe { FindWindowW(class.as_ptr(), std::ptr::null()) }.is_null()
}
#[cfg(not(windows))]
pub fn game_open() -> bool {
    false
}

/// Whether the game's window is the one with focus.
#[cfg(windows)]
pub fn game_in_front() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow};
    let mut class = [0u16; 32];
    // SAFETY: the buffer and its length belong together; a null window makes the call fail.
    let length = unsafe {
        GetClassNameW(
            GetForegroundWindow(),
            class.as_mut_ptr(),
            class.len() as i32,
        )
    };
    String::from_utf16_lossy(&class[..length.max(0) as usize]) == "CryENGINE"
}

/// Whether the game runs as administrator and StarWing doesn't: Windows then keeps its key presses from us.
#[cfg(windows)]
pub fn game_hides_keys() -> bool {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, ERROR_ACCESS_DENIED, GetLastError, HANDLE},
        Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation},
        System::Threading::{
            GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
        },
        UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    };
    /// `None` when it can't be told.
    unsafe fn elevated(process: HANDLE) -> Option<bool> {
        let mut token = std::ptr::null_mut();
        let mut found = TOKEN_ELEVATION { TokenIsElevated: 0 };
        let mut size = 0;
        // SAFETY: `found` is as long as it says; the token is closed once.
        unsafe {
            if OpenProcessToken(process, TOKEN_QUERY, &mut token) == 0 {
                return (GetLastError() == ERROR_ACCESS_DENIED).then_some(true);
            }
            let told = GetTokenInformation(
                token,
                TokenElevation,
                (&raw mut found).cast(),
                size_of::<TOKEN_ELEVATION>() as u32,
                &mut size,
            );
            CloseHandle(token);
            (told != 0).then_some(found.TokenIsElevated != 0)
        }
    }
    let mut id = 0;
    // SAFETY: plain queries; the process handle is closed once.
    unsafe {
        GetWindowThreadProcessId(GetForegroundWindow(), &mut id);
        let game = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, id);
        if game.is_null() {
            return false;
        }
        let hides = elevated(game) == Some(true) && elevated(GetCurrentProcess()) == Some(false);
        CloseHandle(game);
        hides
    }
}

/// What was on the clipboard, format by format, to put back after `ask` has used it.
#[cfg(windows)]
mod clipboard {
    use clipboard_win::{Clipboard, EnumFormats, raw};
    use std::time::Duration;

    /// Clipboard histories, managers and cloud sync leave alone what carries this format.
    const PRIVATE: &str = "ExcludeClipboardContentFromMonitorProcessing";

    /// Another program may have it open for a moment.
    fn open() -> Option<Clipboard> {
        (0..100).find_map(|_| {
            let open = Clipboard::new().ok();
            if open.is_none() {
                std::thread::sleep(Duration::from_millis(10));
            }
            open
        })
    }

    fn read() -> Option<String> {
        let mut text = Vec::new();
        raw::get_string(&mut text).ok()?;
        String::from_utf8(text).ok()
    }

    pub fn text() -> Option<String> {
        let _open = open()?;
        read()
    }

    /// Whether a format is a plain block of memory. The rest are handles to pictures and the like, which Windows also
    /// offers as plain blocks, or belong to the program that copied (reading some of those starts it).
    fn plain(format: u32) -> bool {
        match format {
            2 | 3 | 9 | 14 | 0x80..0xC000 => false,
            0xC000.. => !raw::format_name_big(format).is_some_and(|name| {
                matches!(
                    name.as_str(),
                    "DataObject"
                        | "Ole Private Data"
                        | "Link Source"
                        | "ObjectLink"
                        | "OwnerLink"
                        | "Native"
                        | "Embed Source"
                )
            }),
            _ => true,
        }
    }

    /// `None` when it can't be read, so that nobody overwrites it.
    // shortcut: files dragged out of a program's own list (mail attachments) don't come back, needs OLE if anyone misses it.
    pub fn save() -> Option<Vec<(u32, Vec<u8>)>> {
        let _open = open()?;
        // Left over from an earlier time: never to come back.
        if read().is_some_and(|text| super::ours(&text)) {
            return Some(Vec::new());
        }
        let read = |format| {
            let mut data = Vec::new();
            raw::get_vec(format, &mut data).ok()?;
            Some((format, data))
        };
        Some(
            EnumFormats::new()
                .filter(|format| plain(*format))
                .filter_map(read)
                .collect(),
        )
    }

    fn put(formats: &[(u32, Vec<u8>)]) {
        let _ = raw::empty();
        if formats.is_empty() {
            return;
        }
        // Also on what goes back: it is in the history already, or was kept out of it (passwords).
        if let Some(private) = raw::register_format(PRIVATE) {
            let _ = raw::set_without_clear(private.get(), &[0]);
        }
        for (format, data) in formats {
            let _ = raw::set_without_clear(*format, data);
        }
    }

    pub fn write(text: &str) -> bool {
        let Some(_open) = open() else { return false };
        let units = text.encode_utf16().chain([0]);
        put(&[(
            clipboard_win::formats::CF_UNICODETEXT,
            units.flat_map(u16::to_le_bytes).collect(),
        )]);
        read().as_deref() == Some(text)
    }

    /// Clears the clipboard and puts `saved` back, unless something that isn't `ours` was copied meanwhile.
    pub fn restore(saved: &[(u32, Vec<u8>)], ours: impl Fn(&str) -> bool) {
        let Some(_open) = open() else { return };
        if read().is_some_and(|text| ours(&text)) {
            put(saved);
        }
    }

    /// Changes with every copy.
    pub fn count() -> u32 {
        raw::seq_num().map_or(0, |count| count.get())
    }
}

/// For the hotkey: puts `/showlocation` on the clipboard for the player to paste into the game's chat, takes the
/// answer off the clipboard and puts back what was on there. `ready` runs once it can be pasted. Blocks for up to
/// `PATIENCE`. `None`: already waiting for one, and the command is on there again, for as long again.
#[cfg(windows)]
pub fn ask(ready: impl Fn()) -> Result<Option<Spot>, &'static str> {
    if !game_in_front() {
        return Err("The game has to be in front.");
    }
    const HELD: &str = "Another program is holding the clipboard. Try again.";
    ASKED.store(now(), Ordering::Relaxed);
    let copied = || clipboard::write(COMMAND).then(&ready).ok_or(HELD);
    if BUSY.swap(true, Ordering::Relaxed) {
        return copied().map(|()| None);
    }
    let found = match clipboard::save() {
        Some(saved) => {
            let found =
                copied().and_then(|()| answer(PATIENCE).ok_or("No position came back. Try again."));
            clipboard::restore(&saved, ours);
            found
        }
        None => Err(HELD),
    };
    BUSY.store(false, Ordering::Relaxed);
    found.map(Some)
}

/// Waits for the game's line. `None` when it's `patience` since the last press, or once the player copies something else.
#[cfg(windows)]
fn answer(patience: Duration) -> Option<Spot> {
    let mut seen = None;
    while u128::from(now().saturating_sub(ASKED.load(Ordering::Relaxed))) < patience.as_millis() {
        // Opened only after a copy, so the game never finds it taken.
        if seen.replace(clipboard::count()) != Some(clipboard::count()) {
            match clipboard::text() {
                Some(text) if text == COMMAND => {}
                Some(text) => {
                    let point = parse(&text)?;
                    return Some(Spot { at: now(), point });
                }
                // A picture, or another program was quicker: the game's line may still come, and has to go again.
                None => {}
            }
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    None
}

#[cfg(not(windows))]
pub fn ask(_ready: impl Fn()) -> Result<Option<Spot>, &'static str> {
    Err("Switch exact position on in the MAP tab and type /showlocation: this hotkey needs Windows")
}

#[cfg(test)]
mod tests {
    use super::parse;
    #[cfg(windows)]
    use std::time::Duration;

    #[test]
    fn reads_only_the_games_own_line() {
        assert_eq!(
            parse("Coordinates: x:12792704755.98 y:-74801598.61 z:50267.09\r\n"),
            Some([12792704755.98, -74801598.61, 50267.09])
        );
        assert_eq!(
            parse("Coordinates: x:6470341463.196255 y:-3794496407.385052 z:-135690.597369"),
            Some([6470341463.196255, -3794496407.385052, -135690.597369])
        );
        for other in [
            "",
            "my password",
            "Coordinates: x:1 y:2",
            "Coordinates: x:1 y:2 z:NaN",
            "Coordinates: x:1 y:2 z:3 and more",
            "x:1 y:2 z:3",
        ] {
            assert_eq!(parse(other), None, "{other}");
        }
    }

    /// In a window station of its own, which has its own clipboard: yours isn't touched.
    #[cfg(windows)]
    #[test]
    fn clipboard_comes_back_as_it_was() {
        use super::clipboard::{restore, save, text, write};
        use super::{ASKED, COMMAND, Ordering, answer, now};
        use clipboard_win::{Clipboard, formats::CF_DIB, raw};
        use windows_sys::Win32::System::StationsAndDesktops::{
            CreateWindowStationW, SetProcessWindowStation,
        };
        // SAFETY: a nameless station with every right a window station has; null means default security.
        unsafe {
            let station = CreateWindowStationW(std::ptr::null(), 0, 0x37F, std::ptr::null());
            assert!(!station.is_null() && SetProcessWindowStation(station) != 0);
        }
        let own = raw::register_format("StarWing test").unwrap().get();
        let picture = [40u8, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 32, 0];
        let picture = [&picture[..], &[0; 28]].concat();
        let ours = |text: &str| text == "ours";

        assert!(write("mine, ünïcode"));
        {
            let _open = Clipboard::new_attempts(10).unwrap();
            raw::set_without_clear(own, b"rich").unwrap();
            raw::set_without_clear(CF_DIB, &picture).unwrap();
        }
        let saved = save().unwrap();
        assert!(write("ours"));
        restore(&saved, ours);
        assert_eq!(text().as_deref(), Some("mine, ünïcode"));
        let again = save().unwrap();
        for format in [own, CF_DIB] {
            let of = |list: &[(u32, Vec<u8>)]| list.iter().find(|(id, _)| *id == format).cloned();
            assert!(of(&saved).is_some());
            assert_eq!(of(&again), of(&saved));
        }

        // Copied by someone else meanwhile: that one stays.
        assert!(write("theirs"));
        restore(&saved, ours);
        assert_eq!(text().as_deref(), Some("theirs"));

        // The game's line from an earlier time isn't the player's.
        assert!(write("Coordinates: x:1 y:2 z:3"));
        assert_eq!(save().unwrap(), []);

        // Nothing on it before, nothing after.
        assert!(write("ours"));
        restore(&[], ours);
        assert_eq!(save().unwrap(), []);

        // The hotkey's wait: the game's line counts, nothing or something else doesn't.
        let wait = |copied: Option<&'static str>| {
            assert!(write(COMMAND));
            ASKED.store(now(), Ordering::Relaxed);
            let game = std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(150));
                // Two threads of one process can both have it open, unlike the game and StarWing.
                copied.is_none_or(|text| (0..3).any(|_| write(text)))
            });
            let found = answer(Duration::from_millis(600)).map(|spot| spot.point);
            assert!(game.join().unwrap());
            found
        };
        assert_eq!(
            wait(Some("Coordinates: x:1.5 y:-2 z:3")),
            Some([1.5, -2., 3.])
        );
        assert_eq!(wait(Some("my password")), None);
        assert_eq!(wait(None), None);
    }
}
