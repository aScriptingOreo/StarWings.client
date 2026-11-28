//! Mouse hotkeys ("Alt+Mouse4"). RegisterHotKey, behind the global-shortcut plugin, only knows
//! keys. Middle/side buttons come from Raw Input on a hidden message-only window instead of a
//! global hook: tao already imports the Raw Input calls, so this adds nothing new to the exe's
//! import table that antivirus heuristics could single out (a SetWindowsHookEx mouse hook would).
//! Raw Input only observes: the game sees the click too, so bind a combination it doesn't use.

use crate::state::Hotkey;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Binding {
    /// 3 middle, 4 back, 5 forward.
    pub button: u8,
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub win: bool,
    pub which: Hotkey,
}

/// `Some` for "Mouse3/4/5" with optional modifiers; keyboard accelerators give `None`.
pub fn parse(accelerator: &str, which: Hotkey) -> Option<Binding> {
    let mut binding = Binding {
        button: 0,
        ctrl: false,
        alt: false,
        shift: false,
        win: false,
        which,
    };
    for part in accelerator
        .split('+')
        .map(|part| part.trim().to_ascii_lowercase())
    {
        match part.as_str() {
            "ctrl" | "control" => binding.ctrl = true,
            "alt" | "option" => binding.alt = true,
            "shift" => binding.shift = true,
            "super" | "win" | "meta" | "cmd" | "command" => binding.win = true,
            "mouse3" => binding.button = 3,
            "mouse4" => binding.button = 4,
            "mouse5" => binding.button = 5,
            _ => return None,
        }
    }
    (binding.button != 0).then_some(binding)
}

#[cfg(windows)]
pub use raw::{pause, set};

#[cfg(not(windows))]
pub fn set(bindings: Vec<Binding>, _on_press: fn(Hotkey)) -> Result<(), &'static str> {
    if bindings.is_empty() {
        Ok(())
    } else {
        Err("mouse hotkeys only work on Windows")
    }
}

#[cfg(not(windows))]
pub fn pause(_paused: bool) {}

#[cfg(windows)]
mod raw {
    use super::Binding;
    use crate::state::Hotkey;
    use std::sync::{
        Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
    };
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        System::LibraryLoader::GetModuleHandleW,
        UI::{
            Input::{
                GetRawInputData,
                KeyboardAndMouse::{
                    GetAsyncKeyState, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
                },
                RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RID_INPUT, RIDEV_INPUTSINK,
                RIM_TYPEMOUSE, RegisterRawInputDevices,
            },
            WindowsAndMessaging::{
                CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, HWND_MESSAGE, MSG,
                RegisterClassW, WM_INPUT, WNDCLASSW,
            },
        },
    };

    /// RAWMOUSE.usButtonFlags bits for the buttons we bind.
    const BUTTONS: [(u16, u8); 3] = [(0x0010, 3), (0x0040, 4), (0x0100, 5)];

    // ponytail: process-wide statics; a window procedure gets no context pointer.
    static BINDINGS: Mutex<Vec<Binding>> = Mutex::new(Vec::new());
    static ON_PRESS: OnceLock<fn(Hotkey)> = OnceLock::new();
    static PAUSED: AtomicBool = AtomicBool::new(false);
    static STARTED: OnceLock<()> = OnceLock::new();

    /// Replaces the bindings; starts listening the first time there are any.
    pub fn set(bindings: Vec<Binding>, on_press: fn(Hotkey)) -> Result<(), &'static str> {
        let any = !bindings.is_empty();
        *BINDINGS.lock().expect("mouse bindings") = bindings;
        let _ = ON_PRESS.set(on_press);
        if any {
            STARTED.get_or_init(|| {
                std::thread::spawn(run);
            });
        }
        Ok(())
    }

    /// Off while Settings records a hotkey, so the recorder's press doesn't also fire one.
    pub fn pause(paused: bool) {
        PAUSED.store(paused, Ordering::Relaxed);
    }

    fn run() {
        let class: Vec<u16> = "StarWingMouse\0".encode_utf16().collect();
        // SAFETY: a message-only window that receives mouse Raw Input from anywhere
        // (RIDEV_INPUTSINK), with its message loop on this thread.
        unsafe {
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
            let device = RAWINPUTDEVICE {
                usUsagePage: 0x01, // generic desktop
                usUsage: 0x02,     // mouse
                dwFlags: RIDEV_INPUTSINK,
                hwndTarget: window,
            };
            if window.is_null()
                || RegisterRawInputDevices(&device, 1, size_of::<RAWINPUTDEVICE>() as u32) == 0
            {
                eprintln!("mouse hotkeys: Raw Input registration failed");
                return;
            }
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
        if message == WM_INPUT && !PAUSED.load(Ordering::Relaxed) {
            let mut input: RAWINPUT = unsafe { std::mem::zeroed() };
            let mut size = size_of::<RAWINPUT>() as u32;
            // SAFETY: lparam is the HRAWINPUT of this WM_INPUT; mouse input fits RAWINPUT.
            let read = unsafe {
                GetRawInputData(
                    lparam as _,
                    RID_INPUT,
                    (&raw mut input).cast(),
                    &mut size,
                    size_of::<RAWINPUTHEADER>() as u32,
                )
            };
            if read != u32::MAX && input.header.dwType == RIM_TYPEMOUSE {
                // usButtonFlags is the low half of ulButtons.
                // SAFETY: dwType says the union holds mouse data.
                let flags = unsafe { input.data.mouse.Anonymous.ulButtons } as u16;
                for (bit, button) in BUTTONS {
                    if flags & bit != 0
                        && let Some(which) = matching(button)
                        && let Some(&on_press) = ON_PRESS.get()
                    {
                        std::thread::spawn(move || on_press(which));
                    }
                }
            }
        }
        // SAFETY: default handling for everything (WM_INPUT included, which frees its buffer).
        unsafe { DefWindowProcW(window, message, wparam, lparam) }
    }

    fn held(key: u16) -> bool {
        // SAFETY: plain Win32 query.
        let state = unsafe { GetAsyncKeyState(key as i32) };
        state as u16 & 0x8000 != 0
    }

    fn matching(button: u8) -> Option<Hotkey> {
        let (ctrl, alt, shift) = (held(VK_CONTROL), held(VK_MENU), held(VK_SHIFT));
        let win = held(VK_LWIN) || held(VK_RWIN);
        BINDINGS
            .lock()
            .ok()?
            .iter()
            .find(|binding| {
                binding.button == button
                    && (binding.ctrl, binding.alt, binding.shift, binding.win)
                        == (ctrl, alt, shift, win)
            })
            .map(|binding| binding.which)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mouse_accelerators_parse_and_keyboard_ones_do_not() {
        let binding = parse("Alt+Mouse4", Hotkey::Chat).unwrap();
        assert_eq!(
            (binding.button, binding.alt, binding.ctrl),
            (4, true, false)
        );
        assert_eq!(
            parse("ctrl+shift+mouse5", Hotkey::Interact).unwrap().button,
            5
        );
        assert_eq!(parse("Mouse3", Hotkey::ReadyYes).unwrap().button, 3);
        assert!(parse("Ctrl+Shift+Space", Hotkey::Interact).is_none());
        assert!(parse("Alt", Hotkey::Interact).is_none());
        assert!(parse("Mouse1", Hotkey::Interact).is_none());
    }
}
