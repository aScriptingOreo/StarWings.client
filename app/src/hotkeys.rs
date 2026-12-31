//! Hotkeys through Raw Input on Windows: keys ("Ctrl+Shift+Y") and middle/side mouse buttons
//! ("Alt+Mouse4"), seen on a hidden message-only window (RIDEV_INPUTSINK), and buttons and hats of
//! joysticks, throttles and gamepads ("Joy:231D:0200:1:B5:VKB Gladiator", `sticks.rs`).
//!
//! Not RegisterHotKey (the global-shortcut plugin, still used elsewhere): games commonly register
//! their own keyboard Raw Input with RIDEV_NOHOTKEYS, which turns every RegisterHotKey hotkey
//! off while the game is in front, so keys did nothing in game while mouse buttons worked.
//! Not a global hook either: tao already imports the Raw Input calls, so this adds nothing new
//! to the exe's import table that antivirus heuristics could single out (SetWindowsHookEx would).
//! Raw Input only observes: the game sees the press too, so bind a combination it doesn't use.
//! Keys match by scan code, i.e. the physical key, like the KeyboardEvent.code names Settings
//! records, whatever the keyboard layout.

use crate::state::Hotkey;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Input {
    /// 3 middle, 4 back, 5 forward.
    Mouse(u8),
    /// Set 1 scan code; `e0` for the extended keys (arrows, Insert, NumpadEnter, ...).
    Key {
        scan: u16,
        e0: bool,
    },
    Stick(Stick),
}

/// A button or hat direction of one controller.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stick {
    pub vendor: u16,
    pub product: u16,
    /// Of several of the same model, which one, from 1.
    pub nth: u8,
    pub control: Control,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Control {
    /// From 1, as Windows and the game count them.
    Button(u16),
    /// Which hat, from 1, and the direction: 0 up, 1 right, 2 down, 3 left.
    Hat(u8, u8),
}

const WAYS: [&str; 4] = ["u", "r", "d", "l"];

/// Lowercase "joy:231d:0200:1:b5:its name" or "…:h1u:…". The name is only for people.
fn stick(name: &str) -> Option<Stick> {
    let mut parts = name.strip_prefix("joy:")?.splitn(5, ':');
    let mut hex = || u16::from_str_radix(parts.next()?, 16).ok();
    let (vendor, product) = (hex()?, hex()?);
    let nth = parts.next()?.parse().ok()?;
    let control = parts.next()?;
    let control = if let Some(button) = control.strip_prefix('b') {
        Control::Button(button.parse().ok()?)
    } else {
        let hat = control.strip_prefix('h')?;
        let way = WAYS.iter().position(|way| hat.ends_with(way))?;
        Control::Hat(hat[..hat.len() - 1].parse().ok()?, way as u8)
    };
    Some(Stick {
        vendor,
        product,
        nth,
        control,
    })
}

/// The way `stick` reads it back.
#[cfg(windows)]
fn written(stick: Stick, name: &str) -> String {
    let Stick {
        vendor,
        product,
        nth,
        control,
    } = stick;
    let control = match control {
        Control::Button(button) => format!("B{button}"),
        Control::Hat(hat, way) => format!("H{hat}{}", WAYS[way as usize].to_uppercase()),
    };
    format!("Joy:{vendor:04X}:{product:04X}:{nth}:{control}:{name}")
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Binding {
    pub input: Input,
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub win: bool,
    pub which: Hotkey,
}

/// `Some` for a mouse button, or (Windows only) a key, with optional modifiers. `None` leaves
/// the accelerator to the global-shortcut plugin.
pub fn parse(accelerator: &str, which: Hotkey) -> Option<Binding> {
    let (mut ctrl, mut alt, mut shift, mut win) = (false, false, false, false);
    let mut input = None;
    for part in accelerator
        .split('+')
        .map(|part| part.trim().to_ascii_lowercase())
    {
        match part.as_str() {
            "ctrl" | "control" => ctrl = true,
            "alt" | "option" => alt = true,
            "shift" => shift = true,
            "super" | "win" | "meta" | "cmd" | "command" => win = true,
            name if input.is_none() => input = Some(named(name)?),
            _ => return None, // two keys
        }
    }
    Some(Binding {
        input: input?,
        ctrl,
        alt,
        shift,
        win,
        which,
    })
}

fn named(name: &str) -> Option<Input> {
    match name {
        "mouse3" => return Some(Input::Mouse(3)),
        "mouse4" => return Some(Input::Mouse(4)),
        "mouse5" => return Some(Input::Mouse(5)),
        _ if !cfg!(windows) => return None,
        _ if name.starts_with("joy:") => return stick(name).map(Input::Stick),
        _ => {}
    }
    // KeyboardEvent.code, with or without its Key/Digit prefix ("KeyY" and "Y" alike).
    let name = name
        .strip_prefix("key")
        .filter(|rest| rest.len() == 1)
        .or_else(|| name.strip_prefix("digit"))
        .unwrap_or(name);
    KEYS.iter()
        .find(|(key, ..)| *key == name)
        .map(|&(_, scan, e0)| Input::Key { scan, e0 })
}

/// KeyboardEvent.code names (lowercase, Key/Digit prefixes dropped) → Set 1 scan code, E0 flag.
// ponytail: US-physical table of the keys people bind; add rows if someone needs another.
const KEYS: &[(&str, u16, bool)] = &[
    ("escape", 0x01, false),
    ("1", 0x02, false),
    ("2", 0x03, false),
    ("3", 0x04, false),
    ("4", 0x05, false),
    ("5", 0x06, false),
    ("6", 0x07, false),
    ("7", 0x08, false),
    ("8", 0x09, false),
    ("9", 0x0A, false),
    ("0", 0x0B, false),
    ("minus", 0x0C, false),
    ("equal", 0x0D, false),
    ("backspace", 0x0E, false),
    ("tab", 0x0F, false),
    ("q", 0x10, false),
    ("w", 0x11, false),
    ("e", 0x12, false),
    ("r", 0x13, false),
    ("t", 0x14, false),
    ("y", 0x15, false),
    ("u", 0x16, false),
    ("i", 0x17, false),
    ("o", 0x18, false),
    ("p", 0x19, false),
    ("bracketleft", 0x1A, false),
    ("bracketright", 0x1B, false),
    ("enter", 0x1C, false),
    ("a", 0x1E, false),
    ("s", 0x1F, false),
    ("d", 0x20, false),
    ("f", 0x21, false),
    ("g", 0x22, false),
    ("h", 0x23, false),
    ("j", 0x24, false),
    ("k", 0x25, false),
    ("l", 0x26, false),
    ("semicolon", 0x27, false),
    ("quote", 0x28, false),
    ("backquote", 0x29, false),
    ("backslash", 0x2B, false),
    ("z", 0x2C, false),
    ("x", 0x2D, false),
    ("c", 0x2E, false),
    ("v", 0x2F, false),
    ("b", 0x30, false),
    ("n", 0x31, false),
    ("m", 0x32, false),
    ("comma", 0x33, false),
    ("period", 0x34, false),
    ("slash", 0x35, false),
    ("numpadmultiply", 0x37, false),
    ("space", 0x39, false),
    ("capslock", 0x3A, false),
    ("f1", 0x3B, false),
    ("f2", 0x3C, false),
    ("f3", 0x3D, false),
    ("f4", 0x3E, false),
    ("f5", 0x3F, false),
    ("f6", 0x40, false),
    ("f7", 0x41, false),
    ("f8", 0x42, false),
    ("f9", 0x43, false),
    ("f10", 0x44, false),
    ("scrolllock", 0x46, false),
    ("numpad7", 0x47, false),
    ("numpad8", 0x48, false),
    ("numpad9", 0x49, false),
    ("numpadsubtract", 0x4A, false),
    ("numpad4", 0x4B, false),
    ("numpad5", 0x4C, false),
    ("numpad6", 0x4D, false),
    ("numpadadd", 0x4E, false),
    ("numpad1", 0x4F, false),
    ("numpad2", 0x50, false),
    ("numpad3", 0x51, false),
    ("numpad0", 0x52, false),
    ("numpaddecimal", 0x53, false),
    ("intlbackslash", 0x56, false),
    ("f11", 0x57, false),
    ("f12", 0x58, false),
    ("f13", 0x64, false),
    ("f14", 0x65, false),
    ("f15", 0x66, false),
    ("f16", 0x67, false),
    ("f17", 0x68, false),
    ("f18", 0x69, false),
    ("f19", 0x6A, false),
    ("f20", 0x6B, false),
    ("f21", 0x6C, false),
    ("f22", 0x6D, false),
    ("f23", 0x6E, false),
    ("f24", 0x76, false),
    ("numpadenter", 0x1C, true),
    ("numpaddivide", 0x35, true),
    ("printscreen", 0x37, true),
    ("home", 0x47, true),
    ("arrowup", 0x48, true),
    ("pageup", 0x49, true),
    ("arrowleft", 0x4B, true),
    ("arrowright", 0x4D, true),
    ("end", 0x4F, true),
    ("arrowdown", 0x50, true),
    ("pagedown", 0x51, true),
    ("insert", 0x52, true),
    ("delete", 0x53, true),
    ("contextmenu", 0x5D, true),
];

#[cfg(windows)]
pub use raw::{pause, set};

#[cfg(not(windows))]
pub fn set(bindings: Vec<Binding>, _on_input: fn(Hotkey, bool)) -> Result<(), &'static str> {
    if bindings.is_empty() {
        Ok(())
    } else {
        Err("mouse and joystick hotkeys only work on Windows")
    }
}

#[cfg(not(windows))]
pub fn pause(_paused: bool, _on_stick: fn(String)) {}

#[cfg(windows)]
mod raw {
    use super::{Binding, Input, written};
    use crate::{state::Hotkey, sticks};
    use std::sync::{
        Mutex, OnceLock,
        atomic::{AtomicBool, AtomicIsize, Ordering},
    };
    use std::time::{Duration, Instant};
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        System::{
            LibraryLoader::GetModuleHandleW,
            Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_HIGHEST},
        },
        UI::{
            Input::{
                GetRawInputData,
                KeyboardAndMouse::{
                    GetAsyncKeyState, MAPVK_VK_TO_VSC_EX, MapVirtualKeyW, VK_CONTROL, VK_LWIN,
                    VK_MENU, VK_RWIN, VK_SHIFT,
                },
                RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RID_INPUT, RIDEV_INPUTSINK,
                RIM_TYPEKEYBOARD, RIM_TYPEMOUSE, RegisterRawInputDevices,
            },
            WindowsAndMessaging::{
                CreateWindowExW, DefWindowProcW, DispatchMessageW, GIDC_ARRIVAL, GIDC_REMOVAL,
                GetMessageW, HWND_MESSAGE, MSG, PostMessageW, RegisterClassW, WM_APP, WM_INPUT,
                WM_INPUT_DEVICE_CHANGE, WNDCLASSW,
            },
        },
    };

    /// RAWMOUSE.usButtonFlags bits for the buttons we bind going down; the next bit up is the release.
    const BUTTONS: [(u16, u8); 3] = [(0x0010, 3), (0x0040, 4), (0x0100, 5)];
    /// RAWKEYBOARD.Flags bits.
    const KEY_BREAK: u16 = 1;
    const KEY_E0: u16 = 2;

    // ponytail: process-wide statics; a window procedure gets no context pointer.
    static BINDINGS: Mutex<Vec<Binding>> = Mutex::new(Vec::new());
    static ON_INPUT: OnceLock<fn(Hotkey, bool)> = OnceLock::new();
    static PAUSED: AtomicBool = AtomicBool::new(false);
    static STARTED: OnceLock<()> = OnceLock::new();
    /// The window that hears it all, once it is there.
    static WINDOW: AtomicIsize = AtomicIsize::new(0);
    /// Hears the stick buttons pressed while Settings records: a page can't see those itself.
    static ON_STICK: OnceLock<fn(String)> = OnceLock::new();
    /// Keys held down and when each was last heard, so auto-repeat fires a hotkey once per press.
    static DOWN: Mutex<Vec<(Input, Instant)>> = Mutex::new(Vec::new());
    /// A held key repeats well within this (Windows' longest wait is 1 s). Silent for longer, its release went unheard
    /// (behind a UAC prompt, on the lock screen), and what comes next is a new press.
    const REPEATS: Duration = Duration::from_millis(1500);
    /// What is held down to talk on the radio.
    static TALKING: Mutex<Option<(Input, Hotkey)>> = Mutex::new(None);

    /// Replaces the bindings; starts listening the first time there are any. `on_input` hears every
    /// press (`true`), and for the radio its release too.
    pub fn set(bindings: Vec<Binding>, on_input: fn(Hotkey, bool)) -> Result<(), &'static str> {
        stop_talking(None);
        let any = !bindings.is_empty();
        *BINDINGS.lock().expect("hotkey bindings") = bindings;
        let _ = ON_INPUT.set(on_input);
        if any {
            start();
        }
        look_for_sticks();
        Ok(())
    }

    fn start() {
        STARTED.get_or_init(|| {
            std::thread::spawn(run);
        });
    }

    /// Has the input thread start or stop hearing sticks, as needed now.
    fn look_for_sticks() {
        let window = WINDOW.load(Ordering::Acquire);
        if window != 0 {
            // SAFETY: our own window, which lives as long as the app.
            unsafe { PostMessageW(window as HWND, WM_APP, 0, 0) };
        }
    }

    fn sticks_wanted() -> bool {
        let bound = |binding: &Binding| matches!(binding.input, Input::Stick(_));
        PAUSED.load(Ordering::Relaxed)
            || BINDINGS.lock().expect("hotkey bindings").iter().any(bound)
    }

    /// Off while Settings records a hotkey, so the recorder's press doesn't also fire one. Stick buttons
    /// pressed meanwhile go to `on_stick`, written as a hotkey.
    pub fn pause(paused: bool, on_stick: fn(String)) {
        let _ = ON_STICK.set(on_stick);
        PAUSED.store(paused, Ordering::Relaxed);
        if paused {
            stop_talking(None);
            start();
        }
        look_for_sticks();
    }

    /// Ends push-to-talk when `released` is what held it, or whatever did for `None`: an open
    /// microphone must never outlive its key.
    fn stop_talking(released: Option<Input>) {
        let mut talking = TALKING.lock().expect("radio key");
        if let Some((held, which)) = *talking
            && released.is_none_or(|released| released == held)
            && let Some(&on_input) = ON_INPUT.get()
        {
            *talking = None;
            on_input(which, false);
        }
    }

    fn run() {
        let class: Vec<u16> = "StarWingHotkeys\0".encode_utf16().collect();
        // SAFETY: a message-only window that receives mouse and keyboard Raw Input from
        // anywhere (RIDEV_INPUTSINK), with its message loop on this thread.
        unsafe {
            // A game busy on every core would otherwise have the keys wait for their turn.
            SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
            let module = GetModuleHandleW(std::ptr::null());
            let mut window_class: WNDCLASSW = std::mem::zeroed();
            window_class.lpfnWndProc = Some(procedure);
            window_class.hInstance = module;
            window_class.lpszClassName = class.as_ptr();
            RegisterClassW(&window_class);
            let window = CreateWindowExW(
                0,
                class.as_ptr(),
                std::ptr::null(),
                0,
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                std::ptr::null_mut(),
                module,
                std::ptr::null(),
            );
            let device = |usage| RAWINPUTDEVICE {
                usUsagePage: 0x01, // generic desktop
                usUsage: usage,
                dwFlags: RIDEV_INPUTSINK,
                hwndTarget: window,
            };
            let devices = [device(0x02), device(0x06)]; // mouse, keyboard
            if window.is_null()
                || RegisterRawInputDevices(
                    devices.as_ptr(),
                    devices.len() as u32,
                    size_of::<RAWINPUTDEVICE>() as u32,
                ) == 0
            {
                eprintln!("hotkeys: Raw Input registration failed");
                return;
            }
            WINDOW.store(window as isize, Ordering::Release);
            sticks::listen(window, sticks_wanted());
            let mut message: MSG = std::mem::zeroed();
            while GetMessageW(&mut message, std::ptr::null_mut(), 0, 0) > 0 {
                DispatchMessageW(&message);
            }
        }
    }

    unsafe extern "system" fn procedure(
        window: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if message == WM_APP {
            sticks::listen(window, sticks_wanted());
        } else if message == WM_INPUT_DEVICE_CHANGE {
            match wparam as u32 {
                GIDC_ARRIVAL => sticks::arrived(),
                GIDC_REMOVAL => {
                    for stick in sticks::gone(lparam as usize) {
                        stop_talking(Some(Input::Stick(stick)));
                    }
                }
                _ => {}
            }
        } else if message == WM_INPUT {
            // Room for a controller's report, which is longer than what mice and keyboards send.
            let mut buffer = [0u64; 128];
            const { assert!(size_of::<RAWINPUT>() <= 1024 && align_of::<RAWINPUT>() <= 8) };
            let mut size = size_of_val(&buffer) as u32;
            // SAFETY: lparam is the HRAWINPUT of this WM_INPUT; what doesn't fit isn't written.
            let read = unsafe {
                GetRawInputData(
                    lparam as _,
                    RID_INPUT,
                    buffer.as_mut_ptr().cast(),
                    &mut size,
                    size_of::<RAWINPUTHEADER>() as u32,
                )
            };
            if read != u32::MAX {
                // SAFETY: zeroed or filled by Windows, aligned and large enough (asserted above).
                let input = unsafe { &*buffer.as_ptr().cast::<RAWINPUT>() };
                let mut changes = changed(input);
                for change in sticks::read(&buffer, read as usize) {
                    changes.push((Input::Stick(change.stick), change.down));
                    // In the first report a button may have been on all along (a throttle's switch), so
                    // recording waits for it to change: a button box silent until now is heard on release.
                    if PAUSED.load(Ordering::Relaxed)
                        && !(change.first && change.down)
                        && let Some(&on_stick) = ON_STICK.get()
                    {
                        let name = sticks::called(change.stick);
                        on_stick(written(change.stick, &name));
                    }
                }
                for (input, down) in changes {
                    if !down {
                        stop_talking(Some(input));
                    } else if !PAUSED.load(Ordering::Relaxed)
                        && let Some(which) = matching(input)
                        && let Some(&on_input) = ON_INPUT.get()
                    {
                        if matches!(which, Hotkey::Radio(_)) {
                            // On this thread, so press and release arrive in order. A second talk key
                            // takes over from the first, whose release then means nothing.
                            *TALKING.lock().expect("radio key") = Some((input, which));
                            on_input(which, true);
                        } else {
                            std::thread::spawn(move || on_input(which, true));
                        }
                    }
                }
            }
        }
        // SAFETY: default handling for everything (WM_INPUT included, which frees its buffer).
        unsafe { DefWindowProcW(window, message, wparam, lparam) }
    }

    /// Buttons and keys that just went down (`true`) or up in this input (key auto-repeat left out).
    fn changed(input: &RAWINPUT) -> Vec<(Input, bool)> {
        if input.header.dwType == RIM_TYPEMOUSE {
            // usButtonFlags is the low half of ulButtons.
            // SAFETY: dwType says the union holds mouse data.
            let flags = unsafe { input.data.mouse.Anonymous.ulButtons } as u16;
            return BUTTONS
                .iter()
                .flat_map(|&(bit, button)| [(bit, button, true), (bit << 1, button, false)])
                .filter(|(bit, ..)| flags & bit != 0)
                .map(|(_, button, down)| (Input::Mouse(button), down))
                .collect();
        }
        if input.header.dwType != RIM_TYPEKEYBOARD {
            return Vec::new();
        }
        // SAFETY: dwType says the union holds keyboard data.
        let keyboard = unsafe { input.data.keyboard };
        let Some(key) = key(keyboard.MakeCode, keyboard.Flags, keyboard.VKey) else {
            return Vec::new();
        };
        let mut down = DOWN.lock().expect("keys down");
        pressed(
            &mut down,
            key,
            keyboard.Flags & KEY_BREAK == 0,
            Instant::now(),
        )
    }

    /// Macro software and key remappers may name the key (`virtual_key`) without its scan code. `None` for the fake keys
    /// some drivers send alongside real ones.
    pub(super) fn key(scan: u16, flags: u16, virtual_key: u16) -> Option<Input> {
        let (scan, e0) = if scan == 0 && (1..0xFF).contains(&virtual_key) {
            // SAFETY: plain Win32 query.
            let found = unsafe { MapVirtualKeyW(virtual_key.into(), MAPVK_VK_TO_VSC_EX) } as u16;
            (found & 0xFF, found >> 8 == 0xE0)
        } else {
            (scan, flags & KEY_E0 != 0)
        };
        (scan != 0 && scan != 0xFF).then_some(Input::Key { scan, e0 })
    }

    /// What `key` going `down` (or up) at `now` means: nothing while it only repeats.
    pub(super) fn pressed(
        held: &mut Vec<(Input, Instant)>,
        key: Input,
        down: bool,
        now: Instant,
    ) -> Vec<(Input, bool)> {
        let last = held.iter().find(|(own, _)| *own == key).map(|own| own.1);
        held.retain(|(own, _)| *own != key);
        if down {
            held.push((key, now));
        }
        let repeats = last.is_some_and(|last| now.duration_since(last) < REPEATS);
        if down && repeats {
            Vec::new()
        } else {
            vec![(key, down)]
        }
    }

    fn held(key: u16) -> bool {
        // SAFETY: plain Win32 query.
        let state = unsafe { GetAsyncKeyState(key as i32) };
        state as u16 & 0x8000 != 0
    }

    /// The hotkey for this, the one with the most modifiers first.
    fn matching(input: Input) -> Option<Hotkey> {
        let modifiers = [
            held(VK_CONTROL),
            held(VK_MENU),
            held(VK_SHIFT),
            held(VK_LWIN) || held(VK_RWIN),
        ];
        BINDINGS
            .lock()
            .ok()?
            .iter()
            .filter(|binding| binding.input == input && fits(binding, modifiers))
            .min_by_key(|own| {
                [own.ctrl, own.alt, own.shift, own.win]
                    .iter()
                    .filter(|on| !**on)
                    .count()
            })
            .map(|binding| binding.which)
    }

    /// More modifiers may be held than it asks for: players sprint and boost (Shift) or crouch (Ctrl) while they press it.
    pub(super) fn fits(binding: &Binding, held: [bool; 4]) -> bool {
        let wanted = [binding.ctrl, binding.alt, binding.shift, binding.win];
        wanted
            .iter()
            .zip(held)
            .all(|(wanted, held)| held || !wanted)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mouse_accelerators_parse() {
        let binding = parse("Alt+Mouse4", Hotkey::Chat).unwrap();
        assert_eq!(
            (binding.input, binding.alt, binding.ctrl),
            (Input::Mouse(4), true, false)
        );
        assert_eq!(
            parse("ctrl+shift+mouse5", Hotkey::Interact).unwrap().input,
            Input::Mouse(5)
        );
        assert_eq!(
            parse("Mouse3", Hotkey::ReadyYes).unwrap().input,
            Input::Mouse(3)
        );
        assert!(parse("Alt", Hotkey::Interact).is_none());
        assert!(parse("Mouse1", Hotkey::Interact).is_none());
    }

    #[test]
    #[cfg(windows)]
    fn stick_buttons_and_hats_read_back() {
        for control in [
            Control::Button(5),
            Control::Button(128),
            Control::Hat(1, 0),
            Control::Hat(2, 3),
        ] {
            let own = Stick {
                vendor: 0x231D,
                product: 0x0200,
                nth: 2,
                control,
            };
            let binding = parse(
                &format!("Shift+{}", written(own, "VKB Gladiator EVO")),
                Hotkey::Chat,
            )
            .unwrap();
            assert_eq!((binding.input, binding.shift), (Input::Stick(own), true));
            assert!(
                !raw::fits(&binding, [false; 4]) && raw::fits(&binding, [true, false, true, false])
            );
        }
        for broken in [
            "Joy:",
            "Joy:231D:0200:1",
            "Joy:231D:0200:1:X5:a",
            "Joy:231D:0200:1:H:a",
            "Joy:231D:0200:1:é:a",
        ] {
            assert!(parse(broken, Hotkey::Chat).is_none(), "{broken}");
        }
    }

    #[test]
    #[cfg(windows)]
    fn extra_modifiers_are_ignored() {
        let sprinting = [false, false, true, false];
        let bare = parse("V", Hotkey::Radio(0)).unwrap();
        assert!(raw::fits(&bare, [false; 4]) && raw::fits(&bare, sprinting));
        let alt = parse("Alt+V", Hotkey::Radio(0)).unwrap();
        assert!(!raw::fits(&alt, sprinting) && raw::fits(&alt, [false, true, true, false]));
        assert!(raw::fits(&parse("F3", Hotkey::Locate).unwrap(), sprinting));
    }

    #[test]
    #[cfg(windows)]
    fn a_missed_release_costs_no_press() {
        use std::time::{Duration, Instant};
        let f3 = raw::key(0x3D, 0, 0x72).unwrap();
        assert_eq!(f3, parse("F3", Hotkey::Locate).unwrap().input);
        assert_eq!(raw::key(0, 0, 0x72), Some(f3)); // only named, as macro software does
        assert_eq!(raw::key(0, 0, 0xFF), None);
        let mut held = Vec::new();
        let start = Instant::now();
        let mut at = |ms, down| {
            let now = start + Duration::from_millis(ms);
            raw::pressed(&mut held, f3, down, now) == [(f3, down)]
        };
        assert!(at(0, true) && !at(900, true) && !at(930, true)); // held down
        assert!(at(5000, true)); // its release went unheard
        assert!(at(5100, false) && at(5200, true));
    }

    /// Presses F24 for real (no keyboard has one): `cargo test -p starwing real_press -- --ignored`.
    #[test]
    #[ignore = "sends key presses to this PC"]
    #[cfg(windows)]
    fn real_press_and_release_reach_the_radio_in_order() {
        use std::{sync::Mutex, thread::sleep, time::Duration};
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
            INPUT, INPUT_KEYBOARD, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE, SendInput,
        };
        static HEARD: Mutex<Vec<(Hotkey, bool)>> = Mutex::new(Vec::new());
        let press = |down: bool| {
            // SAFETY: one zeroed keyboard INPUT with its scan code filled in.
            unsafe {
                let mut input: INPUT = std::mem::zeroed();
                input.r#type = INPUT_KEYBOARD;
                input.Anonymous.ki.wScan = 0x76;
                input.Anonymous.ki.dwFlags =
                    KEYEVENTF_SCANCODE | if down { 0 } else { KEYEVENTF_KEYUP };
                assert_eq!(SendInput(1, &input, size_of::<INPUT>() as i32), 1);
            }
            sleep(Duration::from_millis(100));
        };
        let heard = || std::mem::take(&mut *HEARD.lock().unwrap());
        let on_input = |which, down| HEARD.lock().unwrap().push((which, down));
        set(vec![parse("F24", Hotkey::Radio(0)).unwrap()], on_input).unwrap();
        sleep(Duration::from_millis(500));
        let (talk, off) = ((Hotkey::Radio(0), true), (Hotkey::Radio(0), false));
        for down in [true, true, false] {
            press(down); // the second one is what holding a key repeats
        }
        assert_eq!(heard(), [talk, off]);
        // Recording a hotkey ends it, and the release that follows says nothing more.
        press(true);
        pause(true, |_| {});
        press(false);
        assert_eq!(heard(), [talk, off]);
        pause(false, |_| {});
        press(true);
        press(false);
        assert_eq!(heard(), [talk, off]);
    }

    #[test]
    #[cfg(windows)]
    fn key_accelerators_parse_to_scan_codes() {
        let binding = parse("Ctrl+Shift+Space", Hotkey::Interact).unwrap();
        assert_eq!(
            (binding.input, binding.ctrl, binding.shift, binding.alt),
            (
                Input::Key {
                    scan: 0x39,
                    e0: false
                },
                true,
                true,
                false
            )
        );
        // Recorded names drop KeyboardEvent.code's Key/Digit prefixes; both forms work.
        assert_eq!(
            parse("Alt+Y", Hotkey::Chat),
            parse("Alt+KeyY", Hotkey::Chat)
        );
        assert_eq!(parse("F5", Hotkey::Chat), parse("f5", Hotkey::Chat));
        assert_eq!(
            parse("Ctrl+5", Hotkey::Chat).unwrap().input,
            parse("Ctrl+Digit5", Hotkey::Chat).unwrap().input
        );
        assert_eq!(
            parse("ArrowUp", Hotkey::Chat).unwrap().input,
            Input::Key {
                scan: 0x48,
                e0: true
            }
        );
        assert!(parse("Ctrl+Y+U", Hotkey::Chat).is_none());
        assert!(parse("Ctrl+NoSuchKey", Hotkey::Chat).is_none());
    }
}
