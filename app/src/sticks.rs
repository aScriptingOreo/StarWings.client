//! Joysticks, throttles, button boxes and gamepads as Raw Input reports them (Windows): which of their
//! buttons and hat directions just went down or up. `hotkeys.rs` owns the window that hears them.

use crate::hotkeys::{Control, Stick};
use std::{
    cell::{Cell, RefCell},
    collections::HashMap,
    ptr::{null, null_mut},
};
use windows_sys::Win32::{
    Devices::HumanInterfaceDevice::{
        HIDP_CAPS, HIDP_STATUS_SUCCESS, HIDP_VALUE_CAPS, HidD_GetProductString, HidP_GetCaps,
        HidP_GetUsageValue, HidP_GetUsages, HidP_GetValueCaps, HidP_Input,
    },
    Foundation::{CloseHandle, HANDLE, HWND, INVALID_HANDLE_VALUE},
    Storage::FileSystem::{CreateFileW, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING},
    UI::Input::{
        GetRawInputDeviceInfoW, GetRawInputDeviceList, RAWHID, RAWINPUT, RAWINPUTDEVICE,
        RAWINPUTDEVICELIST, RAWINPUTHEADER, RID_DEVICE_INFO, RIDEV_DEVNOTIFY, RIDEV_INPUTSINK,
        RIDEV_REMOVE, RIDI_DEVICEINFO, RIDI_DEVICENAME, RIDI_PREPARSEDDATA, RIM_TYPEHID,
        RegisterRawInputDevices,
    },
};

const DESKTOP: u16 = 0x01;
const BUTTONS: u16 = 0x09;
const HAT: u16 = 0x39;
/// Joystick, gamepad, multi-axis controller.
const KINDS: [u16; 3] = [0x04, 0x05, 0x08];

struct Hat {
    collection: u16,
    /// The value for "up", and how many values there are to a full turn.
    up: i32,
    steps: i32,
}

struct Device {
    vendor: u16,
    product: u16,
    nth: u8,
    /// Windows' description of its reports, for the HidP calls (u64 for its alignment).
    preparsed: Vec<u64>,
    hats: Vec<Hat>,
    /// What is held, by report ID: a device may spread its buttons over several reports.
    held: HashMap<u8, Vec<Control>>,
}

thread_local! {
    // Only the hotkeys thread gets here. `None`: Windows couldn't tell us about it.
    static DEVICES: RefCell<HashMap<usize, Option<Device>>> = RefCell::default();
    static LISTENING: Cell<bool> = const { Cell::new(false) };
}

pub struct Change {
    pub stick: Stick,
    pub down: bool,
    /// From the first report heard: maybe a switch that has been on all along.
    pub first: bool,
}

/// Starts or stops hearing sticks: one that is moved reports hundreds of times a second, so only
/// while something needs it.
pub fn listen(window: HWND, on: bool) {
    if LISTENING.replace(on) == on {
        return;
    }
    let devices = KINDS.map(|usage| RAWINPUTDEVICE {
        usUsagePage: DESKTOP,
        usUsage: usage,
        dwFlags: if on {
            RIDEV_INPUTSINK | RIDEV_DEVNOTIFY
        } else {
            RIDEV_REMOVE
        },
        hwndTarget: if on { window } else { null_mut() },
    });
    // SAFETY: a valid array; the window belongs to this thread.
    let done = unsafe {
        RegisterRawInputDevices(
            devices.as_ptr(),
            devices.len() as u32,
            size_of::<RAWINPUTDEVICE>() as u32,
        )
    };
    if done == 0 {
        LISTENING.set(false);
        eprintln!("hotkeys: Raw Input registration for sticks failed");
    }
    if !on {
        DEVICES.take();
    }
}

/// One was plugged in: of several alike, which is which may have changed.
pub fn arrived() {
    DEVICES.with_borrow_mut(|devices| {
        devices.retain(|_, device| device.is_some()); // ask again
        for (handle, device) in devices {
            if let Some(device) = device {
                device.nth = nth(*handle, device.vendor, device.product);
            }
        }
    });
}

/// One was unplugged: what it still held is let go.
pub fn gone(handle: usize) -> Vec<Stick> {
    let device = DEVICES
        .with_borrow_mut(|devices| devices.remove(&handle))
        .flatten();
    device.map_or_else(Vec::new, |device| {
        let held = device.held.values().flatten();
        held.map(|&control| device.stick(control)).collect()
    })
}

/// What changed with this WM_INPUT; `buffer` is all GetRawInputData gave.
pub fn read(buffer: &[u64], len: usize) -> Vec<Change> {
    let bytes = len.min(size_of_val(buffer));
    let start = size_of::<RAWINPUTHEADER>() + std::mem::offset_of!(RAWHID, bRawData);
    if bytes < size_of::<RAWINPUTHEADER>() + size_of::<RAWHID>() {
        return Vec::new();
    }
    // SAFETY: at least a header and a RAWHID, checked above, and aligned.
    let (header, hid) = unsafe {
        let input = buffer.as_ptr().cast::<RAWINPUT>();
        ((*input).header, (*input).data.hid)
    };
    let size = hid.dwSizeHid as usize;
    if header.dwType != RIM_TYPEHID || size == 0 {
        return Vec::new();
    }
    // SAFETY: the same memory, as bytes.
    let raw = unsafe { std::slice::from_raw_parts(buffer.as_ptr().cast::<u8>(), bytes) };
    let handle = header.hDevice as usize;
    DEVICES.with_borrow_mut(|devices| {
        let Some(device) = devices.entry(handle).or_insert_with(|| describe(handle)) else {
            return Vec::new();
        };
        let reports = raw[start..].chunks_exact(size).take(hid.dwCount as usize);
        reports.flat_map(|report| device.take(report)).collect()
    })
}

impl Device {
    fn stick(&self, control: Control) -> Stick {
        Stick {
            vendor: self.vendor,
            product: self.product,
            nth: self.nth,
            control,
        }
    }

    fn take(&mut self, report: &[u8]) -> Vec<Change> {
        let now = self.pressed(report);
        let before = self.held.insert(report[0], now.clone());
        let first = before.is_none();
        difference(&before.unwrap_or_default(), &now)
            .into_iter()
            .map(|(control, down)| Change {
                stick: self.stick(control),
                down,
                first,
            })
            .collect()
    }

    fn pressed(&self, report: &[u8]) -> Vec<Control> {
        let mut report = report.to_vec(); // HidP wants it writable
        let preparsed = self.preparsed.as_ptr() as isize;
        let (mut usages, mut count) = ([0u16; 256], 256u32);
        // SAFETY: the device's own description and a report of its, lists with their true sizes.
        let read = unsafe {
            HidP_GetUsages(
                HidP_Input,
                BUTTONS,
                0,
                usages.as_mut_ptr(),
                &mut count,
                preparsed,
                report.as_mut_ptr(),
                report.len() as u32,
            )
        };
        let mut held = Vec::new();
        if read == HIDP_STATUS_SUCCESS {
            held.extend(
                usages
                    .iter()
                    .take(count as usize)
                    .map(|&usage| Control::Button(usage)),
            );
        }
        for (at, hat) in self.hats.iter().enumerate() {
            let mut value = 0u32;
            // SAFETY: as above.
            let read = unsafe {
                HidP_GetUsageValue(
                    HidP_Input,
                    DESKTOP,
                    hat.collection,
                    HAT,
                    &mut value,
                    preparsed,
                    report.as_ptr(),
                    report.len() as u32,
                )
            };
            if read == HIDP_STATUS_SUCCESS {
                let hat_number = at as u8 + 1;
                held.extend(
                    ways(value as i32 - hat.up, hat.steps).map(|way| Control::Hat(hat_number, way)),
                );
            }
        }
        held
    }
}

fn difference(before: &[Control], now: &[Control]) -> Vec<(Control, bool)> {
    let up = before
        .iter()
        .filter(|control| !now.contains(control))
        .map(|&control| (control, false));
    let down = now
        .iter()
        .filter(|control| !before.contains(control))
        .map(|&control| (control, true));
    up.chain(down).collect()
}

/// The directions (0 up, 1 right, 2 down, 3 left) a hat is pushed in: two on a diagonal, none in the middle
/// (which it reports as a value outside its range).
fn ways(value: i32, steps: i32) -> impl Iterator<Item = u8> {
    let eighth = (steps > 0 && (0..steps).contains(&value))
        .then(|| i64::from(value) * 8 / i64::from(steps.max(1)));
    (0..4u8).filter(move |&way| {
        eighth.is_some_and(|eighth| {
            let off = (eighth - i64::from(way) * 2).rem_euclid(8);
            matches!(off, 0 | 1 | 7)
        })
    })
}

/// One of `GetRawInputDeviceInfo`'s answers, as it came.
fn info(handle: usize, what: u32, unit: usize) -> Option<Vec<u64>> {
    let mut size = 0u32;
    // SAFETY: asks for the size alone, then fills a buffer of at least that size.
    unsafe {
        if GetRawInputDeviceInfoW(handle as HANDLE, what, null_mut(), &mut size) != 0 || size == 0 {
            return None;
        }
        let mut data = vec![0u64; (size as usize * unit).div_ceil(8)];
        let got =
            GetRawInputDeviceInfoW(handle as HANDLE, what, data.as_mut_ptr().cast(), &mut size);
        (got != u32::MAX && got != 0).then_some(data)
    }
}

/// Vendor, product and kind, for anything that isn't a mouse or keyboard.
fn identity(handle: usize) -> Option<(u16, u16, u16)> {
    let mut found: RID_DEVICE_INFO = unsafe { std::mem::zeroed() };
    let mut size = size_of::<RID_DEVICE_INFO>() as u32;
    found.cbSize = size;
    // SAFETY: a RID_DEVICE_INFO of the size it says; dwType says which part of the union is filled.
    unsafe {
        let got = GetRawInputDeviceInfoW(
            handle as HANDLE,
            RIDI_DEVICEINFO,
            (&raw mut found).cast(),
            &mut size,
        );
        if got == u32::MAX || found.dwType != RIM_TYPEHID {
            return None;
        }
        let hid = found.Anonymous.hid;
        (hid.usUsagePage == DESKTOP).then_some((
            hid.dwVendorId as u16,
            hid.dwProductId as u16,
            hid.usUsage,
        ))
    }
}

/// Its device path, zero-terminated.
fn path(handle: usize) -> Option<Vec<u16>> {
    let data = info(handle, RIDI_DEVICENAME, 2)?;
    let units = data
        .iter()
        .flat_map(|part| part.to_ne_bytes())
        .collect::<Vec<u8>>();
    let units = units
        .chunks_exact(2)
        .map(|pair| u16::from_ne_bytes([pair[0], pair[1]]));
    Some(units.take_while(|&unit| unit != 0).chain([0]).collect())
}

fn attached() -> Vec<usize> {
    let size = size_of::<RAWINPUTDEVICELIST>() as u32;
    let mut count = 0u32;
    // SAFETY: asks how many, then fills a list of that length.
    unsafe {
        GetRawInputDeviceList(null_mut(), &mut count, size);
        let mut list = vec![std::mem::zeroed::<RAWINPUTDEVICELIST>(); count as usize];
        let got = GetRawInputDeviceList(list.as_mut_ptr(), &mut count, size);
        if got == u32::MAX {
            return Vec::new();
        }
        list.iter()
            .take(got as usize)
            .map(|device| device.hDevice as usize)
            .collect()
    }
}

/// Which of several of a model this one is, from 1: two sticks alike keep their numbers while they
/// stay in the same USB ports.
fn nth(handle: usize, vendor: u16, product: u16) -> u8 {
    let own = path(handle);
    let alike = attached().into_iter().filter(|&other| {
        identity(other)
            .is_some_and(|(v, p, kind)| (v, p) == (vendor, product) && KINDS.contains(&kind))
            && path(other) < own
    });
    alike.count().min(98) as u8 + 1
}

fn describe(handle: usize) -> Option<Device> {
    let (vendor, product, _) = identity(handle)?;
    let preparsed = info(handle, RIDI_PREPARSEDDATA, 1)?;
    let hats = hats(&preparsed);
    Some(Device {
        vendor,
        product,
        nth: nth(handle, vendor, product),
        preparsed,
        hats,
        held: HashMap::new(),
    })
}

fn hats(preparsed: &[u64]) -> Vec<Hat> {
    let preparsed = preparsed.as_ptr() as isize;
    // SAFETY: the device's own description; as many value caps as it says it has.
    let values = unsafe {
        let mut caps: HIDP_CAPS = std::mem::zeroed();
        if HidP_GetCaps(preparsed, &mut caps) != HIDP_STATUS_SUCCESS {
            return Vec::new();
        }
        let mut count = caps.NumberInputValueCaps;
        let mut values = vec![std::mem::zeroed::<HIDP_VALUE_CAPS>(); count as usize];
        if count == 0
            || HidP_GetValueCaps(HidP_Input, values.as_mut_ptr(), &mut count, preparsed)
                != HIDP_STATUS_SUCCESS
        {
            return Vec::new();
        }
        values.truncate(count as usize);
        values
    };
    values
        .iter()
        // SAFETY: a single usage stands where a range has its first.
        .filter(|value| {
            value.UsagePage == DESKTOP && unsafe { value.Anonymous.Range.UsageMin } == HAT
        })
        .map(|value| Hat {
            collection: value.LinkCollection,
            up: value.LogicalMin,
            steps: value
                .LogicalMax
                .saturating_sub(value.LogicalMin)
                .saturating_add(1),
        })
        .collect()
}

/// What its maker calls it, without the characters hotkeys are written with.
pub fn called(stick: Stick) -> String {
    let same = |handle: &usize| {
        identity(*handle).is_some_and(|(v, p, kind)| {
            (v, p) == (stick.vendor, stick.product) && KINDS.contains(&kind)
        })
    };
    let name = attached().into_iter().find(same).and_then(product_name);
    let name = name.unwrap_or_default().replace(['+', ':'], " ");
    let words: Vec<&str> = name.split_whitespace().collect();
    let name: String = words
        .join(" ")
        .chars()
        .filter(|one| !one.is_control())
        .take(40)
        .collect();
    if name.is_empty() {
        "Joystick".into()
    } else {
        name
    }
}

fn product_name(handle: usize) -> Option<String> {
    let path = path(handle)?;
    let mut name = [0u16; 127];
    // SAFETY: a zero-terminated path, opened without asking for access, and closed again.
    let got = unsafe {
        let file = CreateFileW(
            path.as_ptr(),
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            null(),
            OPEN_EXISTING,
            0,
            null_mut(),
        );
        if file == INVALID_HANDLE_VALUE {
            return None;
        }
        let got = HidD_GetProductString(file, name.as_mut_ptr().cast(), size_of_val(&name) as u32);
        CloseHandle(file);
        got
    };
    let end = name
        .iter()
        .position(|&unit| unit == 0)
        .unwrap_or(name.len());
    (got != 0).then(|| String::from_utf16_lossy(&name[..end]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hats_point_where_they_are_pushed() {
        let pushed = |value, steps| ways(value, steps).collect::<Vec<_>>();
        assert_eq!(pushed(0, 8), [0]);
        assert_eq!(pushed(1, 8), [0, 1]);
        assert_eq!(pushed(4, 8), [2]);
        assert_eq!(pushed(7, 8), [0, 3]);
        assert_eq!(pushed(3, 4), [3], "one with four ways");
        assert_eq!(pushed(270, 360), [3], "one in degrees");
        for middle in [8, 15, -1] {
            assert!(pushed(middle, 8).is_empty());
        }
        assert!(pushed(0, 0).is_empty());
    }

    #[test]
    fn only_changes_count() {
        let (one, two, up) = (Control::Button(1), Control::Button(2), Control::Hat(1, 0));
        assert_eq!(
            difference(&[one, up], &[one, two]),
            [(up, false), (two, true)]
        );
        assert_eq!(difference(&[one], &[one]), []);
    }

    /// Lists what is plugged in, whatever it is: `cargo test -p starwing real_sticks -- --ignored --nocapture`.
    #[test]
    #[ignore = "reads this PC's devices"]
    fn real_sticks() {
        for handle in attached() {
            let Some((vendor, product, kind)) = identity(handle) else {
                continue;
            };
            let device = describe(handle).expect("described");
            println!(
                "{vendor:04X}:{product:04X} kind {kind:#x} #{} {:?} hats {} description {} bytes",
                device.nth,
                product_name(handle),
                device.hats.len(),
                device.preparsed.len() * 8,
            );
        }
    }
}
