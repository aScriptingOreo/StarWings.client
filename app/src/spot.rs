//! Exact positions, for players who switch them on: the game's own chat command `/showlocation` copies
//! `Coordinates: x:… y:… z:…` (metres in the star system). This waits for such a line on the clipboard and
//! ignores everything else. A hotkey can type the command (`ask`). The page turns it into a place (ui/src/lib/spot.svelte.js).
use serde::Serialize;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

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

/// Runs for good. Looks only while `on` says so, and only at what is copied from then on.
pub fn watch(on: impl Fn() -> bool, found: impl Fn(Spot)) {
    let mut seen = None;
    let mut clipboard = None;
    loop {
        std::thread::sleep(Duration::from_millis(100));
        if !on() {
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
            let at = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default();
            found(Spot {
                at: at.as_millis() as u64,
                point,
            });
        }
    }
}

/// Types `/showlocation` into the game's chat, for the hotkey. Blocks for about a second.
#[cfg(windows)]
pub fn ask() -> Result<(), &'static str> {
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows_sys::Win32::UI::{
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, INPUT, INPUT_KEYBOARD, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE,
            KEYEVENTF_UNICODE, SendInput, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
        },
        WindowsAndMessaging::{GetClassNameW, GetForegroundWindow},
    };
    const ENTER: u16 = 0x1C; // scan code
    static BUSY: AtomicBool = AtomicBool::new(false);

    // Never into another program.
    let in_front = || {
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
    };
    let tap = |code: u16, kind: u32| {
        for up in [0, KEYEVENTF_KEYUP] {
            // SAFETY: one zeroed keyboard INPUT with its code filled in.
            unsafe {
                let mut input: INPUT = std::mem::zeroed();
                input.r#type = INPUT_KEYBOARD;
                input.Anonymous.ki.wScan = code;
                input.Anonymous.ki.dwFlags = kind | up;
                SendInput(1, &input, size_of::<INPUT>() as i32);
            }
            // The game looks at its keys once a frame.
            std::thread::sleep(Duration::from_millis(if code == ENTER { 40 } else { 4 }));
        }
    };
    let held = || {
        [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN]
            // SAFETY: plain Win32 call.
            .into_iter()
            .any(|key| unsafe { GetAsyncKeyState(key as i32) } < 0)
    };

    if !in_front() {
        return Err("Exact position: the game has to be in front.");
    }
    if BUSY.swap(true, Ordering::Relaxed) {
        return Ok(());
    }
    // The hotkey's own Ctrl or Alt would turn what follows into something else.
    for _ in 0..50 {
        if !held() {
            break;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    if !held() {
        tap(ENTER, KEYEVENTF_SCANCODE);
        std::thread::sleep(Duration::from_millis(150));
        // As characters, not keys: any keyboard layout, and nothing in the ship reacts if the chat didn't open.
        for unit in "/showlocation".encode_utf16() {
            if in_front() {
                tap(unit, KEYEVENTF_UNICODE);
            }
        }
        std::thread::sleep(Duration::from_millis(60));
        if in_front() {
            tap(ENTER, KEYEVENTF_SCANCODE);
        }
    }
    BUSY.store(false, Ordering::Relaxed);
    Ok(())
}

#[cfg(not(windows))]
pub fn ask() -> Result<(), &'static str> {
    Err("Exact position: type /showlocation in the game's chat; the hotkey only works on Windows.")
}

#[cfg(test)]
mod tests {
    use super::parse;

    #[test]
    fn reads_only_the_games_own_line() {
        assert_eq!(
            parse("Coordinates: x:12792704755.98 y:-74801598.61 z:50267.09\r\n"),
            Some([12792704755.98, -74801598.61, 50267.09])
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
}
