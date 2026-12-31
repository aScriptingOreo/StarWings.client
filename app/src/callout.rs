//! What the boxed target is called, read off the screen when the player presses the callout key: the game's telemetry doesn't say.
//! One press takes a few pictures of the game's window, keeps them in memory only and hands on nothing but the label.
//!
//! The label stands under the target's box, over a line with distance and closing speed (`2.4km [176m/s]`), and only the
//! active target has a speed. The box turns with the ship, the text never does: `marks` looks for the shape of `m/s]` as a
//! picture, in each colour the game gives a label, and only the name over it goes to Windows' own text recognition.
//! Reading the whole screen instead takes a second, and misses labels over anything busy.

/// A picture, 4 bytes a pixel (blue, green, red, unused), top row first.
pub struct Shot {
    pub width: usize,
    pub height: usize,
    pub pixels: Vec<u8>,
}

/// Grey values, a byte each.
struct Grey {
    width: usize,
    height: usize,
    values: Vec<u8>,
}

/// The height all sizes below are for; other pictures are looked at in this size.
const HEIGHT: usize = 1080;
/// `m/s]` as the game draws it.
const WIDE: usize = 28;
const HIGH: usize = 14;
#[rustfmt::skip]
const SPEED: [[u8; WIDE]; HIGH] = [
    [39, 15, 11, 9, 13, 10, 8, 11, 11, 9, 11, 11, 9, 10, 13, 38, 36, 9, 6, 6, 6, 3, 2, 21, 39, 36, 19, 0],
    [52, 17, 11, 10, 14, 10, 8, 13, 10, 8, 12, 11, 10, 13, 15, 61, 73, 13, 7, 7, 7, 4, 2, 29, 103, 137, 40, 0],
    [85, 18, 12, 13, 15, 11, 9, 14, 11, 8, 13, 12, 11, 14, 39, 141, 80, 13, 8, 8, 9, 7, 10, 92, 149, 140, 56, 0],
    [34, 24, 40, 64, 85, 77, 34, 71, 81, 62, 20, 14, 12, 17, 112, 181, 34, 16, 46, 78, 82, 62, 15, 15, 115, 156, 59, 0],
    [25, 55, 152, 206, 145, 113, 206, 171, 126, 109, 70, 16, 13, 36, 202, 106, 19, 75, 185, 145, 123, 108, 36, 15, 116, 157, 61, 1],
    [59, 120, 211, 139, 104, 176, 203, 96, 114, 127, 89, 16, 14, 105, 234, 19, 45, 184, 157, 84, 109, 46, 11, 17, 118, 158, 62, 2],
    [68, 111, 149, 72, 54, 146, 119, 35, 80, 142, 90, 16, 21, 240, 82, 16, 78, 125, 145, 105, 94, 64, 23, 16, 118, 158, 63, 2],
    [69, 108, 143, 72, 54, 138, 117, 34, 78, 144, 90, 18, 149, 196, 24, 17, 45, 135, 117, 131, 128, 127, 85, 18, 117, 159, 63, 2],
    [68, 105, 142, 71, 52, 137, 117, 32, 79, 143, 90, 51, 221, 76, 18, 16, 20, 55, 92, 79, 126, 148, 110, 19, 117, 159, 63, 2],
    [43, 103, 135, 61, 50, 136, 105, 30, 77, 140, 79, 136, 151, 29, 16, 15, 39, 64, 152, 148, 201, 255, 38, 24, 198, 242, 59, 0],
    [21, 90, 58, 13, 47, 98, 20, 18, 71, 75, 44, 106, 23, 14, 14, 12, 27, 139, 145, 157, 161, 42, 18, 109, 153, 60, 4, 0],
    [11, 14, 8, 7, 13, 7, 7, 13, 9, 6, 11, 8, 5, 9, 9, 9, 13, 12, 24, 26, 16, 9, 8, 9, 5, 0, 1, 0],
    [5, 4, 2, 1, 7, 3, 1, 6, 3, 0, 5, 3, 1, 5, 4, 2, 5, 5, 3, 6, 8, 3, 2, 3, 0, 0, 0, 0],
    [1, 1, 1, 0, 3, 1, 0, 2, 0, 0, 1, 0, 0, 1, 1, 0, 1, 2, 1, 2, 3, 0, 0, 0, 0, 0, 0, 0],
];
/// The column its bracket stands in, and the rows it fills.
const BAR: usize = 24;
const ROWS: std::ops::Range<usize> = 2..10;
/// How alike a spot has to be, 1 being the same. Backgrounds reach 0.62.
const ALIKE: f32 = 0.66;

/// Where `m/s]` stands, from its top left corner.
#[derive(Clone, Copy, Debug)]
struct Mark {
    x: usize,
    y: usize,
    alike: f32,
}

/// How much of each colour a label can have is in every pixel: red for hostiles, blue and green for allies, white for the rest.
/// Whatever is behind it mostly has little of the first three, however bright.
const COLOURS: [fn(u8, u8, u8) -> u8; 4] = [
    |blue, green, red| red.saturating_sub(green.max(blue)),
    |blue, _, red| blue.saturating_sub(red),
    |blue, green, red| green.saturating_sub(red.max(blue)),
    |blue, green, red| red.min(green).min(blue),
];

fn tinted(shot: &Shot, colour: fn(u8, u8, u8) -> u8) -> Grey {
    let values = shot.pixels.chunks_exact(4);
    Grey {
        width: shot.width,
        height: shot.height,
        values: values.map(|p| colour(p[0], p[1], p[2])).collect(),
    }
}

impl Grey {
    fn at(&self, x: usize, y: usize) -> f32 {
        f32::from(self.values[y * self.width + x])
    }

    /// The part between two corners at `width` × `height`, in between values blended.
    fn part(&self, from: (f32, f32), to: (f32, f32), width: usize, height: usize) -> Grey {
        let step = (
            (to.0 - from.0) / width as f32,
            (to.1 - from.1) / height as f32,
        );
        let spot = |at: f32, most: usize| {
            let at = at.clamp(0.0, (most - 1) as f32);
            let low = at as usize;
            (low, (low + 1).min(most - 1), at - low as f32)
        };
        let across: Vec<_> = (0..width)
            .map(|x| spot(from.0 + (x as f32 + 0.5) * step.0 - 0.5, self.width))
            .collect();
        let mut values = Vec::with_capacity(width * height);
        for y in 0..height {
            let (up, down, below) = spot(from.1 + (y as f32 + 0.5) * step.1 - 0.5, self.height);
            let (up, down) = (
                &self.values[up * self.width..],
                &self.values[down * self.width..],
            );
            for &(left, right, beside) in &across {
                let mix = |row: &[u8]| {
                    f32::from(row[left]) * (1.0 - beside) + f32::from(row[right]) * beside
                };
                values.push((mix(up) * (1.0 - below) + mix(down) * below) as u8);
            }
        }
        Grey {
            width,
            height,
            values,
        }
    }

    /// How alike the spot is to `SPEED`: their correlation, so neither brightness nor contrast matters. Every `step`th row.
    fn alike(&self, x: usize, y: usize, step: usize) -> f32 {
        let (mut here, mut both, mut own, mut squares, mut own_squares) = (0, 0, 0, 0, 0);
        let mut count = 0;
        for (down, row) in SPEED.iter().enumerate().step_by(step) {
            let start = (y + down) * self.width + x;
            let line: &[u8; WIDE] = self.values[start..start + WIDE].try_into().expect("WIDE");
            for (&value, &want) in line.iter().zip(row) {
                let (value, want) = (i32::from(value), i32::from(want));
                here += value;
                own += want;
                both += value * want;
                squares += value * value;
                own_squares += want * want;
            }
            count += WIDE;
        }
        let less = |whole: i32, a: i32, b: i32| whole as f32 - a as f32 * b as f32 / count as f32;
        let spread = less(squares, here, here) * less(own_squares, own, own);
        less(both, here, own) / spread.max(1.0).sqrt()
    }
}

/// Every `m/s]` in the picture, the clearest first.
fn marks(grey: &Grey) -> Vec<Mark> {
    let mut found: Vec<Mark> = Vec::new();
    // Rows in a column that stand out from what is right of them, as the bracket does: comparing whole shapes everywhere is slow.
    let mut bar = vec![0u8; grey.width];
    for y in 0..grey.height.saturating_sub(HIGH) {
        let row = &grey.values[(y + ROWS.end - 1) * grey.width..][..grey.width];
        for (x, bar) in bar.iter_mut().enumerate().take(grey.width - 4) {
            *bar = *bar << 1 | u8::from(row[x] > row[x + 3].saturating_add(8));
        }
        for x in 0..grey.width - WIDE {
            if bar[x + BAR].count_ones() < 5 {
                continue;
            }
            if grey.alike(x, y, 2) < ALIKE - 0.2 {
                continue;
            }
            let alike = grey.alike(x, y, 1);
            if alike < ALIKE {
                continue;
            }
            match found
                .iter_mut()
                .find(|one| one.x.abs_diff(x) < 9 && one.y.abs_diff(y) < 9)
            {
                Some(one) if one.alike >= alike => {}
                Some(one) => *one = Mark { x, y, alike },
                None => found.push(Mark { x, y, alike }),
            }
        }
    }
    found.sort_by(|a, b| b.alike.total_cmp(&a.alike));
    found
}

/// The corners of the name over a mark: left, top, right, bottom.
fn name_over(grey: &Grey, mark: Mark) -> (usize, usize, usize, usize) {
    // Letters and words closer than this belong together.
    const GAP: usize = 9;
    const REACH: usize = 130;
    // Text stands out at least this much: the name is brighter than the line under it.
    let mut there: Vec<f32> = (0..WIDE * HIGH)
        .map(|at| grey.at(mark.x + at % WIDE, mark.y + at / WIDE))
        .collect();
    there.sort_by(f32::total_cmp);
    let ink = (there[there.len() * 9 / 10] - there[there.len() / 4]) * 0.6;
    let inked = |x: usize, rows: std::ops::Range<usize>| {
        let mut most = 0.0f32;
        let mut least = 255.0f32;
        for y in rows.start.saturating_sub(2)..rows.end + 2 {
            let value = grey.at(x, y);
            least = least.min(value);
            most = most.max(if rows.contains(&y) { value } else { 0.0 });
        }
        most - least > ink
    };
    let grow = |from: usize, rows: std::ops::Range<usize>| {
        let least = from.saturating_sub(REACH);
        let most = (from + REACH).min(grey.width - 1);
        let (mut left, mut right) = (from, from);
        for x in (least..from).rev() {
            if left - x > GAP {
                break;
            }
            if inked(x, rows.clone()) {
                left = x;
            }
        }
        for x in from..=most {
            if x - right > GAP {
                break;
            }
            if inked(x, rows.clone()) {
                right = x;
            }
        }
        (left, right)
    };
    let end = mark.x + BAR + 1;
    let (start, _) = grow(end - 30, mark.y + 1..mark.y + 11);
    let middle = (start.max(end.saturating_sub(110)) + end) / 2;
    let up = |by: usize| mark.y.saturating_sub(by);
    let (mut left, mut right) = grow(middle, up(17)..up(7));
    let mut top = up(17);
    // Long names take a second line, one pitch higher.
    for by in [31, 45] {
        let rows = up(by)..up(by - 10);
        let filled = (middle.saturating_sub(16)..middle + 16).filter(|&x| inked(x, rows.clone()));
        if mark.y < by + 3 || filled.count() < 20 {
            break;
        }
        let (more_left, more_right) = grow(middle, rows);
        (left, right, top) = (left.min(more_left), right.max(more_right), up(by));
    }
    (left, top, right, up(6))
}

/// Unscanned ships are called like `DM-3348-UD`. Puts right what is often misread there; None for any other name.
fn id(name: &str) -> Option<String> {
    let mut glyphs: Vec<char> = name.chars().filter(|one| !one.is_whitespace()).collect();
    // A U falls apart into two, and takes the dash along when it is close.
    if let Some(at) = glyphs
        .iter()
        .skip(7)
        .position(|&one| one == 'J')
        .map(|at| at + 7)
        && matches!(glyphs[at - 1], 'l' | 'I' | '1' | '|' | '4' | '(' | 'L')
    {
        if glyphs.len() > 10 {
            glyphs.splice(at - 1..=at, ['U']);
        } else {
            glyphs.splice(at - 1..=at, ['-', 'U']);
        }
    }
    // One dash may be taken for a small letter, which such a name has none of.
    let dash = |at: usize| !glyphs[at].is_alphanumeric();
    let parted = |at: usize| dash(at) || glyphs[at].is_lowercase();
    if glyphs.len() != 10
        || !(parted(2) && parted(7) && (dash(2) || dash(7)))
        || glyphs[3..7]
            .iter()
            .filter(|one| one.is_ascii_digit())
            .count()
            < 2
    {
        return None;
    }
    let digit = |one: char| match one.to_ascii_uppercase() {
        'O' | 'D' | 'Q' | 'Ø' => '0',
        'I' | 'L' | '|' => '1',
        'Z' => '2',
        'S' => '5',
        'B' => '8',
        other => other,
    };
    let letter = |one: char| match one.to_ascii_uppercase() {
        '0' | 'Ø' | 'Q' => 'O',
        '1' | '|' => 'I',
        '5' => 'S',
        '8' => 'B',
        other => other,
    };
    let put = |(at, &one): (usize, &char)| match at {
        2 | 7 => '-',
        3..=6 => digit(one),
        _ => letter(one),
    };
    let id: Vec<char> = glyphs.iter().enumerate().map(put).collect();
    let right = |(at, one): (usize, &char)| match at {
        2 | 7 => true,
        3..=6 => one.is_ascii_digit(),
        _ => one.is_ascii_uppercase(),
    };
    id.iter()
        .enumerate()
        .all(right)
        .then(|| id.iter().collect())
}

/// D or O, for a letter read as either: a D's corners are as bright as its side, an O's are not.
fn round(grey: &Grey, near: usize, top: usize) -> char {
    let side = |left: usize, rows: std::ops::Range<usize>| {
        let count = (rows.len() * 2) as f32;
        let rows = rows.flat_map(|y| [grey.at(left, top + y), grey.at(left + 1, top + y)]);
        rows.sum::<f32>() / count
    };
    let stands = |left: &usize| side(*left, 4..6) as u32;
    let left = (near.saturating_sub(1)..=near + 1)
        .max_by_key(stands)
        .unwrap_or(near);
    let corners = (side(left, 1..2) + side(left, 8..9)) / 2.0;
    if corners > side(left, 4..6) * 0.88 {
        'D'
    } else {
        'O'
    }
}

/// What one picture shows of the target.
#[derive(Clone, Debug, PartialEq)]
pub enum Seen {
    /// None is boxed.
    Nothing,
    /// One is, but its name can't be read.
    Unread,
    Name(String),
}

/// Looks for the target in one picture; `read` turns a small dark-on-white picture (width, height, a byte a pixel) into its lines.
pub fn find(shot: &Shot, mut read: impl FnMut(usize, usize, Vec<u8>) -> Vec<String>) -> Seen {
    const EDGE: f32 = 5.0;
    let size = shot.height as f32 / HEIGHT as f32;
    let width = (shot.width as f32 / size) as usize;
    let mut best: Option<(Mark, Grey, Grey)> = None;
    for colour in COLOURS {
        let full = tinted(shot, colour);
        let whole = (shot.width as f32, shot.height as f32);
        let grey = if shot.height == HEIGHT {
            full.part((0.0, 0.0), whole, 1, 1)
        } else {
            full.part((0.0, 0.0), whole, width, HEIGHT)
        };
        let small = if shot.height == HEIGHT { &full } else { &grey };
        if let Some(&mark) = marks(small).first()
            && best
                .as_ref()
                .is_none_or(|(before, ..)| before.alike < mark.alike)
        {
            best = Some((mark, full, grey));
        }
    }
    let Some((mark, full, grey)) = best else {
        return Seen::Nothing;
    };
    let small = if shot.height == HEIGHT { &full } else { &grey };
    let (left, top, right, bottom) = name_over(small, mark);
    let from = ((left as f32 - EDGE) * size, (top as f32 - EDGE) * size);
    let to = ((right as f32 + EDGE) * size, (bottom as f32 + EDGE) * size);
    let mut plain = None;
    for zoom in [5.0, 7.0, 4.0] {
        let wide = ((to.0 - from.0) / size * zoom) as usize;
        let high = ((to.1 - from.1) / size * zoom) as usize;
        let mut close = full.part(from, to, wide, high);
        // Black on white, whatever the contrast was.
        let mut sorted = close.values.clone();
        sorted.sort_unstable();
        let (low, most) = (sorted[sorted.len() / 3], sorted[sorted.len() * 96 / 100]);
        let range = f32::from(most.saturating_sub(low).max(1));
        for value in &mut close.values {
            *value = 255 - (f32::from(value.saturating_sub(low)) / range * 255.0).min(255.0) as u8;
        }
        let said = read(wide, high, close.values).join(" ");
        let name = said.trim_matches(|one: char| !one.is_alphanumeric());
        if let Some(id) = id(name) {
            let mut id: Vec<char> = id.chars().collect();
            // Where each letter starts, a digit being narrower than most.
            for (at, x) in [(0, left), (1, left + 8), (9, right.saturating_sub(6))] {
                if matches!(id[at], 'D' | 'O') {
                    id[at] = round(small, x, top);
                }
            }
            return Seen::Name(id.into_iter().collect());
        }
        // Read the same twice is good enough for a name.
        let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
        if name.chars().filter(|one| one.is_alphanumeric()).count() < 2 {
            continue;
        }
        if plain.as_ref() == Some(&name) {
            return Seen::Name(name);
        }
        plain.get_or_insert(name);
    }
    plain.map_or(Seen::Unread, Seen::Name)
}

/// Pictures a press takes at most, and the time between them: whatever is behind the label moves on meanwhile.
const TRIES: usize = 5;
#[cfg(windows)]
const APART: std::time::Duration = std::time::Duration::from_millis(100);

/// What several pictures say together, once that's settled: a name read twice, or the likeliest when there are no more.
fn settled(seen: &[Seen]) -> Option<Seen> {
    let times = |one: &&Seen| seen.iter().filter(|other| other == one).count();
    let whole = |one: &&Seen| matches!(one, Seen::Name(name) if id(name).is_some());
    let names = seen.iter().filter(|one| matches!(one, Seen::Name(_)));
    match names.max_by_key(|one| (times(one), whole(one))) {
        Some(name) if times(&name) > 1 || seen.len() >= TRIES => Some(name.clone()),
        None if seen.len() >= TRIES && seen.contains(&Seen::Unread) => Some(Seen::Unread),
        None if seen.len() >= TRIES => Some(Seen::Nothing),
        _ => None,
    }
}

/// Reads the target off the game's window. An empty error: it is at it already.
#[cfg(windows)]
pub fn look() -> Result<Seen, &'static str> {
    use std::sync::{Mutex, TryLockError};
    static LOOKING: Mutex<()> = Mutex::new(());
    let _held = match LOOKING.try_lock() {
        Ok(held) => held,
        Err(TryLockError::Poisoned(held)) => held.into_inner(),
        Err(TryLockError::WouldBlock) => return Err(""),
    };
    let reader = Reader::new().map_err(|_| "Windows has no text recognition installed")?;
    let mut seen = Vec::new();
    loop {
        let shot = picture()?;
        seen.push(find(&shot, |width, height, grey| {
            reader.read(width, height, &grey)
        }));
        if let Some(seen) = settled(&seen) {
            return Ok(seen);
        }
        std::thread::sleep(APART);
    }
}

#[cfg(not(windows))]
pub fn look() -> Result<Seen, &'static str> {
    Err("Calling targets needs Windows")
}

/// The game's window as it is on the screen right now.
#[cfg(windows)]
fn picture() -> Result<Shot, &'static str> {
    use windows_sys::Win32::{
        Foundation::{POINT, RECT},
        Graphics::Gdi::{
            BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, ClientToScreen, CreateCompatibleBitmap,
            CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, GetDIBits,
            ReleaseDC, SRCCOPY, SelectObject,
        },
        UI::WindowsAndMessaging::{GetClientRect, GetForegroundWindow},
    };
    const AWAY: &str = "The game has to be in front.";
    if !crate::spot::game_in_front() {
        return Err(AWAY);
    }
    // SAFETY: plain numbers, for which zero is fine.
    let (mut area, mut corner, mut info) =
        unsafe { std::mem::zeroed::<(RECT, POINT, BITMAPINFO)>() };
    // SAFETY: both only write to what they are given; a window that is gone makes them fail.
    let there = unsafe {
        let window = GetForegroundWindow();
        GetClientRect(window, &mut area) != 0 && ClientToScreen(window, &mut corner) != 0
    };
    let (width, height) = (area.right, area.bottom);
    if !there || width < 640 || height < 480 {
        return Err(AWAY);
    }
    let mut pixels = vec![0u8; width as usize * height as usize * 4];
    let header = &mut info.bmiHeader;
    header.biSize = size_of::<BITMAPINFOHEADER>() as u32;
    (header.biWidth, header.biHeight) = (width, -height); // top row first
    (header.biPlanes, header.biBitCount) = (1, 32);
    header.biCompression = BI_RGB;
    // SAFETY: `pixels` holds height rows of width × 4 bytes, as `info` says; all that is made here is let go of again.
    let taken = unsafe {
        let screen = GetDC(std::ptr::null_mut());
        let memory = CreateCompatibleDC(screen);
        let bitmap = CreateCompatibleBitmap(screen, width, height);
        let before = SelectObject(memory, bitmap);
        let (left, top) = (corner.x, corner.y);
        let copied = BitBlt(memory, 0, 0, width, height, screen, left, top, SRCCOPY) != 0;
        SelectObject(memory, before);
        let rows = height as u32;
        let into = pixels.as_mut_ptr().cast();
        let read = GetDIBits(memory, bitmap, 0, rows, into, &mut info, DIB_RGB_COLORS);
        DeleteObject(bitmap);
        DeleteDC(memory);
        ReleaseDC(std::ptr::null_mut(), screen);
        copied && read == height
    };
    let shot = Shot {
        width: width as usize,
        height: height as usize,
        pixels,
    };
    taken
        .then_some(shot)
        .ok_or("No picture of the game to be had")
}

/// Windows' own text recognition. Runs on this PC.
#[cfg(windows)]
pub struct Reader(windows::Media::Ocr::OcrEngine);

#[cfg(windows)]
impl Reader {
    pub fn new() -> windows::core::Result<Self> {
        use windows::Media::Ocr::OcrEngine;
        let english = windows::Globalization::Language::CreateLanguage(&"en-US".into())?;
        OcrEngine::TryCreateFromLanguage(&english)
            .or_else(|_| OcrEngine::TryCreateFromUserProfileLanguages())
            .map(Self)
    }

    pub fn read(&self, width: usize, height: usize, grey: &[u8]) -> Vec<String> {
        self.lines(width, height, grey).unwrap_or_default()
    }

    fn lines(
        &self,
        width: usize,
        height: usize,
        grey: &[u8],
    ) -> windows::core::Result<Vec<String>> {
        use windows::{
            Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
            Storage::Streams::DataWriter,
        };
        let writer = DataWriter::new()?;
        writer.WriteBytes(grey)?;
        let picture = SoftwareBitmap::CreateCopyFromBuffer(
            &writer.DetachBuffer()?,
            BitmapPixelFormat::Gray8,
            width as i32,
            height as i32,
        )?;
        let said = self.0.RecognizeAsync(&picture)?.join()?;
        said.Lines()?
            .into_iter()
            .map(|line| Ok(line.Text()?.to_string()))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn puts_ids_right_and_leaves_names_alone() {
        for (read, meant) in [
            ("DM-3348-UD", "DM-3348-UD"),
            ("DM-33 48-UD", "DM-3348-UD"),
            ("0M-3B48-U0", "OM-3848-UO"),
            ("DM-3348eUD", "DM-3348-UD"),
        ] {
            assert_eq!(id(read).as_deref(), Some(meant), "{read}");
        }
        for name in ["Kestrel", "AB-SOIL-XY", "Halcyon_12", "AB-1234XYZ"] {
            assert_eq!(id(name), None, "{name}");
        }
    }

    #[test]
    fn settles_on_what_is_read_twice() {
        let name = |name: &str| Seen::Name(name.into());
        assert_eq!(settled(&[name("Lynx")]), None);
        assert_eq!(
            settled(&[name("Lynx"), Seen::Nothing, name("Lynx")]),
            Some(name("Lynx"))
        );
        let odd = [
            name("Dn 33"),
            name("DM-3348-UD"),
            Seen::Unread,
            name("x1"),
            Seen::Nothing,
        ];
        assert_eq!(
            settled(&odd),
            Some(name("DM-3348-UD")),
            "a whole ID over scraps"
        );
        assert_eq!(settled(&vec![Seen::Nothing; TRIES - 1]), None);
        assert_eq!(settled(&vec![Seen::Nothing; TRIES]), Some(Seen::Nothing));
        let mut hidden = vec![Seen::Nothing; TRIES];
        hidden[1] = Seen::Unread;
        assert_eq!(
            settled(&hidden),
            Some(Seen::Unread),
            "one is boxed: don't take the call back"
        );
    }

    /// A game window without a target, of any size, is nothing and no crash.
    #[test]
    fn finds_nothing_in_the_dark() {
        for (width, height) in [(640, 480), (1920, 1080), (3440, 1440)] {
            let pixels = vec![0; width * height * 4];
            let shot = Shot {
                width,
                height,
                pixels,
            };
            assert_eq!(find(&shot, |_, _, _| Vec::new()), Seen::Nothing);
        }
    }
}
