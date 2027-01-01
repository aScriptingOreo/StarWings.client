//! What the boxed target is called, read off the screen when the player presses the callout key: the game's telemetry doesn't say.
//! One press takes a few pictures of the game's window, keeps them in memory only and hands on nothing but the label.
//!
//! The label stands under the target's box, over a line with distance and closing speed (`2.4km [176m/s]`), and only the
//! active target has a speed. The box turns with the ship, the text never does: `marks` looks for the shape of `m/s]` as a
//! picture, in each colour the game gives a label. Over it stands either an ID, two letters, four digits, two letters, or the
//! name of a pilot. Windows' text recognition misreads every other ID over anything bright, so their characters are compared
//! with drawings of our own (`GLYPHS`), and only an ID that leaves no doubt is called. Names go to Windows: free text in small
//! letters is what it's better at, and one wrong letter in a name does no harm. On Linux Tesseract does that, where it's installed.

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

/// How the game's labels look, 14 px to the em at `HEIGHT`: a character, how far the next one is, and its strokes, all in
/// tenths of a pixel from the left end of the line it stands on. Strokes are parted by `/`.
#[rustfmt::skip]
const GLYPHS: [(char, u8, &str); 37] = [
    ('A', 79, "7,7 36,80 65,7/15,24 58,24"),
    ('B', 78, "13,6 13,76 46,78 58,69 57,45 43,43 17,41/43,43 58,34 58,14 48,5 13,6"),
    ('C', 76, "56,70 47,78 22,78 12,67 11,17 24,4 48,5 56,12"),
    ('D', 79, "13,5 13,76 47,78 59,66 59,17 48,6 13,5"),
    ('E', 72, "50,78 13,76 13,6 50,5/12,40 48,42"),
    ('F', 69, "50,78 14,77 12,7/15,41 48,41"),
    ('G', 83, "59,70 50,78 23,78 12,67 11,17 22,5 54,4 59,17/45,41 61,40 63,6"),
    ('H', 79, "13,7 13,75/60,7 60,75/12,40 57,42"),
    ('I', 31, "12,7 13,76"),
    ('J', 65, "46,76 46,17 37,6 21,4 9,12"),
    ('K', 73, "13,7 13,75/54,77 21,40 55,6/18,53 21,40"),
    ('L', 66, "12,76 13,6 49,5"),
    ('M', 94, "12,7 14,77 43,29 73,78 75,7"),
    ('N', 80, "12,8 15,77 59,5 62,75"),
    ('O', 81, "12,16 11,66 23,78 51,78 62,67 62,14 47,3 22,5 12,16"),
    ('P', 75, "13,7 13,76 48,78 59,67 59,51 50,41 12,39"),
    ('Q', 81, "12,16 11,66 23,78 51,78 62,67 63,19 54,6 22,6 12,16/33,3 47,-4"),
    ('R', 81, "13,7 13,76 48,78 59,67 59,53 53,41 12,39/40,40 60,6"),
    ('S', 80, "58,70 49,78 23,78 12,68 13,51 25,45 45,40 60,34 62,14 47,3 22,5 13,12"),
    ('T', 71, "10,77 53,77/31,78 31,7"),
    ('U', 78, "12,76 11,17 24,4 47,4 59,17 58,76"),
    ('V', 76, "6,76 35,2 61,75"),
    ('W', 103, "6,75 25,4 49,76 70,5 90,76"),
    ('X', 72, "11,77 57,5/56,77 10,6"),
    ('Y', 70, "8,77 31,38 56,77/31,38 31,7"),
    ('Z', 70, "13,77 53,77 13,6 52,5"),
    ('0', 72, "11,13 10,68 21,78 45,78 55,68 55,15 44,4 18,6 11,13"),
    ('1', 72, "21,77 35,77 35,6/19,5 51,5"),
    ('2', 72, "13,70 22,78 43,78 53,69 53,52 41,43 23,34 13,26 12,6 52,5"),
    ('3', 72, "13,71 22,78 43,78 53,69 53,52 41,40 34,42/41,40 52,40 53,13 39,3 19,6 13,12"),
    ('4', 72, "46,79 9,25 55,22/46,79 50,8"),
    ('5', 72, "48,78 15,77 14,48 16,47 43,45 54,37 54,13 40,3 21,6 13,12"),
    ('6', 72, "51,71 42,78 21,78 10,67 11,12 26,3 47,6 54,16 54,37 44,46 18,47 15,38"),
    ('7', 72, "11,77 53,77 49,65 19,5"),
    ('8', 72, "21,78 43,78 53,69 52,46 38,42 13,43 10,64 11,69 21,78/13,43 13,34 9,17 21,4 47,6 54,17 52,35 38,42"),
    ('9', 72, "54,59 46,35 17,37 10,49 11,69 21,78 43,78 53,69 53,13 39,3 20,6 14,12"),
    ('-', 47, "11,34 29,34"),
];

/// Values on a grid of half pixels at `HEIGHT`.
struct Grid {
    width: usize,
    height: usize,
    values: Vec<f32>,
}

impl Grid {
    fn new(width: usize, height: usize, at: impl Fn(usize, usize) -> f32) -> Self {
        let values = (0..width * height).map(|one| at(one % width, one / width));
        Self {
            width,
            height,
            values: values.collect(),
        }
    }

    /// Each value made up of those around it, `reach` being the standard deviation.
    fn blurred(&self, reach: f32) -> Self {
        let far = (reach * 2.5).ceil() as isize;
        let share: Vec<f32> = (-far..=far)
            .map(|by| (-(by * by) as f32 / (2.0 * reach * reach)).exp())
            .collect();
        let whole: f32 = share.iter().sum();
        let along = |from: &Self, x: usize, y: usize, step: (isize, isize)| {
            let value = |(by, share): (isize, &f32)| {
                let x = (x as isize + by * step.0).clamp(0, self.width as isize - 1) as usize;
                let y = (y as isize + by * step.1).clamp(0, self.height as isize - 1) as usize;
                from.values[y * self.width + x] * share
            };
            (-far..=far).zip(&share).map(value).sum::<f32>() / whole
        };
        let across = Self::new(self.width, self.height, |x, y| along(self, x, y, (1, 0)));
        Self::new(self.width, self.height, |x, y| along(&across, x, y, (0, 1)))
    }

    /// What stands out from its surroundings.
    fn relief(&self, reach: f32) -> Self {
        let blurred = self.blurred(reach);
        let values = self.values.iter().zip(&blurred.values);
        Self {
            values: values.map(|(own, around)| own - around).collect(),
            ..blurred
        }
    }
}

/// A character to look for: evened out, so that multiplying it with a spot gives how alike they are.
struct Glyph {
    name: char,
    /// To the next one, in half pixels.
    next: usize,
    grid: Grid,
}

impl Glyph {
    /// What it's worth that it is this much like a spot: as much as it is wide, or one stem of an H would do for an I.
    fn worth(&self, like: f32) -> f32 {
        (like - 0.5) * self.next as f32
    }
}

/// Rows a character is compared on, half pixels, with this much around the letter itself.
const ROWS_HIGH: usize = 26;
const ABOVE: usize = 6;
const BESIDE: usize = 2;
/// What is further off than this (half pixels) is background.
const LOCAL: f32 = 5.0;
/// How thick and soft the game draws a stroke, half pixels.
const SOFT: f32 = 1.28;

fn glyphs() -> &'static [Glyph] {
    static GLYPHS_READY: std::sync::OnceLock<Vec<Glyph>> = std::sync::OnceLock::new();
    GLYPHS_READY.get_or_init(|| GLYPHS.iter().map(glyph).collect())
}

fn glyph(&(name, next, strokes): &(char, u8, &str)) -> Glyph {
    let point = |text: &str| {
        let (x, y) = text.split_once(',').expect("x,y");
        let half = |text: &str| text.parse::<f32>().expect("a number") / 5.0;
        (half(x), half(y))
    };
    let lines: Vec<Vec<(f32, f32)>> = strokes
        .split('/')
        .map(|stroke| stroke.split(' ').map(point).collect())
        .collect();
    let next = (f32::from(next) / 5.0).round() as usize;
    // Room for `relief` on every side; cut off again below.
    const ROOM: usize = 12;
    let drawn = Grid::new(next + 2 * ROOM, 17 + 2 * ROOM, |x, y| {
        let (x, y) = (
            x as f32 + 0.5 - ROOM as f32,
            (17 + ROOM) as f32 - y as f32 - 0.5,
        );
        let off = |ends: &[(f32, f32)]| {
            let ((ax, ay), (bx, by)) = (ends[0], ends[1]);
            let (dx, dy) = (bx - ax, by - ay);
            let along = (((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)).clamp(0.0, 1.0);
            (x - ax - along * dx).powi(2) + (y - ay - along * dy).powi(2)
        };
        let near = lines.iter().flat_map(|line| line.windows(2)).map(off);
        // A stroke as the game draws it, soft at its edges.
        (-near.fold(f32::MAX, f32::min) / (2.0 * SOFT * SOFT)).exp()
    });
    let stands = drawn.relief(LOCAL);
    let (left, top) = (ROOM - BESIDE, ROOM - ABOVE);
    let mut grid = Grid::new(next + 2 * BESIDE, ROWS_HIGH, |x, y| {
        stands.values[(y + top) * stands.width + x + left]
    });
    let middle = grid.values.iter().sum::<f32>() / grid.values.len() as f32;
    grid.values.iter_mut().for_each(|value| *value -= middle);
    let length = grid.values.iter().map(|value| value * value).sum::<f32>();
    grid.values
        .iter_mut()
        .for_each(|value| *value /= length.sqrt());
    Glyph { name, next, grid }
}

/// Two letters, four digits, two letters: every label is an ID like `DM-3348-UD`.
const SHAPE: [fn(char) -> bool; 10] = {
    const LETTER: fn(char) -> bool = |one| one.is_ascii_uppercase();
    const DIGIT: fn(char) -> bool = |one| one.is_ascii_digit();
    const DASH: fn(char) -> bool = |one| one == '-';
    [
        LETTER, LETTER, DASH, DIGIT, DIGIT, DIGIT, DIGIT, DASH, LETTER, LETTER,
    ]
};

/// How far apart two characters are.
fn apart(one: &Grid, other: &Grid) -> f32 {
    let rows = one.values.chunks(one.width);
    let rows = rows.zip(other.values.chunks(other.width));
    let both: f32 = rows
        .flat_map(|(one, other)| one.iter().zip(other).map(|(a, b)| a * b))
        .sum();
    (2.0 - 2.0 * both).max(0.01).sqrt()
}

/// How alike an ID has to be to what is on the screen to be called, and how far ahead of any other character each of its own in
/// one picture. Measured on hundreds of made-up labels over the game's skies, rocks and snow: mostly right or silent.
/// shortcut: an I at either end is the weak spot, a J or L with half of it washed out looks the same. Weigh what stands beside it if that bothers anyone.
const SURE: f32 = 0.65;
const CLEAR: f32 = 0.05;
/// Less like an ID than this, it is a name: those reach 0.55, and IDs hardly ever stay under it.
const AN_ID: f32 = 0.55;

/// The ID all pictures together show, how alike it is, and whether they leave no doubt. Each tells likenesses of its own because the background moves on.
fn id(seen: &[Likes]) -> Option<(String, f32, bool)> {
    let much = seen.len() as f32;
    let (mut name, mut alike, mut sure) = (String::new(), 0.0, true);
    for (place, fits) in SHAPE.iter().enumerate() {
        let like = |which: usize| seen.iter().map(|one| one[place][which]).sum::<f32>() / much;
        let fitting = glyphs()
            .iter()
            .enumerate()
            .filter(|(_, one)| fits(one.name));
        let all: Vec<_> = fitting.map(|(which, one)| (one, like(which))).collect();
        let worth = |(one, like): &(&Glyph, f32)| one.worth(*like);
        let first = all.iter().max_by(|a, b| worth(a).total_cmp(&worth(b)))?;
        let (best, most) = *first;
        // What tells two alike letters from each other is little, so their lead is measured by it.
        let clear = |other: &(&Glyph, f32)| {
            let lead = (worth(first) - worth(other)) / best.next.max(other.0.next) as f32;
            lead / apart(&best.grid, &other.0.grid) >= CLEAR / much.sqrt()
        };
        sure &= all.iter().all(|one| one.0.name == best.name || clear(one));
        name.push(best.name);
        alike += most / SHAPE.len() as f32;
    }
    Some((name, alike, sure && alike >= SURE))
}

/// How alike each place of an ID is to each of `GLYPHS`, 1 being the same.
type Likes = [[f32; GLYPHS.len()]; SHAPE.len()];

/// The ID that is most like what stands in `ink`, as its likenesses; no more than that, so that several pictures can be added up.
fn likes(ink: &Grid) -> Option<Likes> {
    /// Half pixels a character may stand off, and what each costs.
    const SLACK: [(isize, f32); 3] = [(0, 0.0), (-1, 0.3), (1, 0.3)];
    let (width, rows) = (ink.width, ink.height.checked_sub(ROWS_HIGH)? + 1);
    // Sums and sums of squares from the top left corner, for what stands in any box.
    let mut sums = vec![(0.0f64, 0.0f64); (width + 1) * (ink.height + 1)];
    for y in 0..ink.height {
        let mut row = (0.0, 0.0);
        for x in 0..width {
            let value = f64::from(ink.values[y * width + x]);
            row = (row.0 + value, row.1 + value * value);
            let above = sums[y * (width + 1) + x + 1];
            sums[(y + 1) * (width + 1) + x + 1] = (above.0 + row.0, above.1 + row.1);
        }
    }
    let alike = |glyph: &Glyph, x: usize, y: usize| {
        let Grid {
            width: wide,
            values,
            ..
        } = &glyph.grid;
        if x + wide > width {
            return 0.0;
        }
        let corner = |x: usize, y: usize| sums[y * (width + 1) + x];
        let (a, b) = (corner(x, y), corner(x + wide, y));
        let (c, d) = (corner(x, y + ROWS_HIGH), corner(x + wide, y + ROWS_HIGH));
        let (sum, squares) = (d.0 - b.0 - c.0 + a.0, d.1 - b.1 - c.1 + a.1);
        let spread = squares - sum * sum / values.len() as f64;
        let rows = values.chunks_exact(*wide).enumerate();
        let both = rows.map(|(down, row)| {
            let there = &ink.values[(y + down) * width + x..][..*wide];
            row.iter().zip(there).map(|(a, b)| a * b).sum::<f32>()
        });
        both.sum::<f32>() / (spread.max(1.0) as f32).sqrt()
    };
    let mut best: Option<(f32, Likes)> = None;
    for y in 0..rows {
        let likes: Vec<Vec<f32>> = glyphs()
            .iter()
            .map(|glyph| (0..width).map(|x| alike(glyph, x, y)).collect())
            .collect();
        // The best way to each column with one more character, and where it came from.
        let mut ways = vec![0.0f32; width];
        let mut trail: Vec<Vec<(usize, usize)>> = Vec::new();
        for fits in SHAPE {
            let mut next = vec![f32::MIN; width];
            let mut from = vec![(0, 0); width];
            for (which, glyph) in glyphs()
                .iter()
                .enumerate()
                .filter(|(_, one)| fits(one.name))
            {
                for x in (0..width).filter(|&x| ways[x] > f32::MIN) {
                    let worth = ways[x] + glyph.worth(likes[which][x]);
                    for (by, cost) in SLACK {
                        let to = (x + glyph.next).saturating_add_signed(by);
                        if to < width && worth - cost > next[to] {
                            (next[to], from[to]) = (worth - cost, (which, x));
                        }
                    }
                }
            }
            ways = next;
            trail.push(from);
        }
        let Some((mut x, &worth)) = ways.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1))
        else {
            continue;
        };
        if worth == f32::MIN || best.as_ref().is_some_and(|(most, _)| *most >= worth) {
            continue;
        }
        let mut here = [[0.0; GLYPHS.len()]; SHAPE.len()];
        for (from, here) in trail.iter().zip(&mut here).rev() {
            x = from[x].1;
            let near = x.saturating_sub(1)..(x + 2).min(width);
            for (here, likes) in here.iter_mut().zip(&likes) {
                *here = likes[near.clone()].iter().fold(0.0, |a, b| b.max(a));
            }
        }
        best = Some((worth, here));
    }
    best.map(|(_, likes)| likes)
}

/// The value at a spot between whole ones, along a cubic curve: straight lines between them would blur thin strokes.
fn between(spot: f32, at: impl Fn(f32) -> f32) -> f32 {
    let (low, t) = (spot.floor(), spot - spot.floor());
    let share = [
        ((-0.5 * t + 1.0) * t - 0.5) * t,
        (1.5 * t - 2.5) * t * t + 1.0,
        ((-1.5 * t + 2.0) * t + 0.5) * t,
        (0.5 * t - 0.5) * t * t,
    ];
    let steps = [-1.0, 0.0, 1.0, 2.0];
    steps
        .iter()
        .zip(share)
        .map(|(by, share)| at(low + by) * share)
        .sum()
}

/// The strip over a mark, in half pixels: how much of the label's colour is there, and how far it stands out in its strongest
/// and in its weakest channel. Over something bright the game washes the letters out to pink, which only the last one shows.
fn strip(shot: &Shot, size: f32, mark: Mark, colour: usize) -> Grid {
    let end = (mark.x + BAR) as f32;
    let (left, top) = (end - 100.0, mark.y as f32 - 21.5);
    let channel = |which: usize| {
        let value = |x: f32, y: f32| {
            let at = |x: f32, y: f32| {
                let x = x.clamp(0.0, (shot.width - 1) as f32) as usize;
                let y = y.clamp(0.0, (shot.height - 1) as f32) as usize;
                f32::from(shot.pixels[(y * shot.width + x) * 4 + which])
            };
            let mix = |y| between(x, |x| at(x, y));
            between(y, mix)
        };
        Grid::new(230, ROWS_HIGH + 9, |x, y| {
            let spot = |from: f32, by: usize| (from + (by as f32 + 0.5) / 2.0) * size - 0.5;
            value(spot(left, x), spot(top, y))
        })
    };
    let (blue, green, red) = (channel(0), channel(1), channel(2));
    let mixed = |mix: &dyn Fn(f32, f32, f32) -> f32| {
        Grid::new(blue.width, blue.height, |x, y| {
            let at = y * blue.width + x;
            mix(blue.values[at], green.values[at], red.values[at])
        })
    };
    let stands = |mix: &dyn Fn(f32, f32, f32) -> f32| mixed(mix).relief(8.0);
    let weakest = stands(&|b, g, r| b.min(g).min(r));
    let parts = match colour {
        0 => [
            stands(&|b, g, r| (r - g.max(b)).max(0.0)),
            stands(&|_, _, r| r),
        ],
        1 => [stands(&|b, _, r| (b - r).max(0.0)), stands(&|b, _, _| b)],
        2 => [
            stands(&|b, g, r| (g - r.max(b)).max(0.0)),
            stands(&|_, g, _| g),
        ],
        _ => return mixed(&|b, g, r| b.min(g).min(r)).relief(LOCAL),
    };
    let sum = |x: usize, y: usize| {
        let at = y * weakest.width + x;
        weakest.values[at].max(0.0) + parts[0].values[at].max(0.0) + parts[1].values[at].max(0.0)
    };
    Grid::new(weakest.width, weakest.height, sum).relief(LOCAL)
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

/// What one picture shows.
#[derive(Clone)]
enum Look {
    Nothing,
    Unread,
    /// How alike its label is to which ID.
    Id(Box<Likes>),
    Name(String),
}

/// Looks for the target in one picture; `read` turns a small dark-on-white picture (width, height, a byte a pixel) into its lines.
fn find(shot: &Shot, read: impl FnMut(usize, usize, Vec<u8>) -> Vec<String>) -> Look {
    let size = shot.height as f32 / HEIGHT as f32;
    let width = (shot.width as f32 / size) as usize;
    let mut best: Option<(Mark, usize, Grey)> = None;
    for (which, colour) in COLOURS.into_iter().enumerate() {
        let mut grey = tinted(shot, colour);
        if shot.height != HEIGHT {
            let whole = (shot.width as f32, shot.height as f32);
            grey = grey.part((0.0, 0.0), whole, width, HEIGHT);
        }
        if let Some(&mark) = marks(&grey).first()
            && best
                .as_ref()
                .is_none_or(|(before, ..)| before.alike < mark.alike)
        {
            best = Some((mark, which, grey));
        }
    }
    let Some((mark, colour, grey)) = best else {
        return Look::Nothing;
    };
    if let Some(likes) = likes(&strip(shot, size, mark, colour))
        && id(&[likes]).is_some_and(|(_, alike, _)| alike >= AN_ID)
    {
        return Look::Id(Box::new(likes));
    }
    let place = name_over(&grey, mark);
    written(&tinted(shot, COLOURS[colour]), size, place, read).map_or(Look::Unread, Look::Name)
}

/// The name standing between these corners (at `HEIGHT`), as Windows reads it.
fn written(
    full: &Grey,
    size: f32,
    (left, top, right, bottom): (usize, usize, usize, usize),
    mut read: impl FnMut(usize, usize, Vec<u8>) -> Vec<String>,
) -> Option<String> {
    const EDGE: f32 = 5.0;
    let from = ((left as f32 - EDGE) * size, (top as f32 - EDGE) * size);
    let to = ((right as f32 + EDGE) * size, (bottom as f32 + EDGE) * size);
    let mut first = None;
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
        let name = said.split_whitespace().collect::<Vec<_>>().join(" ");
        let name = name.trim_matches(|one: char| !one.is_alphanumeric());
        // An ID too faint for `likes` is one Windows gets wrong as well.
        // More letters than any name has are a busy background.
        let letters = name.chars().filter(|one| one.is_alphanumeric()).count();
        if !(2..=40).contains(&letters) || like_an_id(name) {
            continue;
        }
        // Read the same twice is good enough.
        if first.as_deref() == Some(name) {
            break;
        }
        first.get_or_insert(name.to_string());
    }
    first
}

/// Whether this is an ID, or what became of one: about ten characters, parted after the second and before the last but one.
fn like_an_id(name: &str) -> bool {
    let all: Vec<char> = name.chars().collect();
    let parted = |at: usize| !all[at].is_alphanumeric();
    (9..=11).contains(&all.len()) && parted(2) && parted(all.len() - 3)
}

/// How many letters have to change to get from one name to the other.
fn changes(one: &str, other: &str) -> usize {
    let other: Vec<char> = other.chars().collect();
    let mut row: Vec<usize> = (0..=other.len()).collect();
    for (down, a) in one.chars().enumerate() {
        let mut before = std::mem::replace(&mut row[0], down + 1);
        for (at, b) in other.iter().enumerate() {
            let here = (before + usize::from(a != *b)).min(row[at].min(row[at + 1]) + 1);
            before = std::mem::replace(&mut row[at + 1], here);
        }
    }
    row[other.len()]
}

/// Whether both are the same target: an ID to the letter, a name as good as Windows reads it.
pub fn same(one: &str, other: &str) -> bool {
    one == other
        || !like_an_id(one) && !like_an_id(other) && {
            let long = one.chars().count().min(other.chars().count());
            changes(one, other) <= long / 4
        }
}

/// Pictures a press takes at most, and the time between them: whatever is behind the label moves on meanwhile.
const TRIES: usize = 5;
const APART: std::time::Duration = std::time::Duration::from_millis(100);

/// What several pictures say together, once that's settled: an ID that leaves no doubt, a name read twice, or when there are
/// no more pictures the name closest to all that were read.
fn settled(looks: &[Look]) -> Option<Seen> {
    let (mut ids, mut names) = (Vec::new(), Vec::new());
    for look in looks {
        match look {
            Look::Id(likes) => ids.push(**likes),
            Look::Name(name) => names.push(name),
            Look::Nothing | Look::Unread => {}
        }
    }
    if let Some((name, _, true)) = id(&ids) {
        return Some(Seen::Name(name));
    }
    let twice = |name: &&&String| names.iter().filter(|other| other == name).count() > 1;
    if let Some(name) = names.iter().find(twice) {
        return Some(Seen::Name((*name).clone()));
    }
    if looks.len() < TRIES {
        return None;
    }
    if looks.iter().all(|look| matches!(look, Look::Nothing)) {
        return Some(Seen::Nothing);
    }
    let off = |name: &&&String| {
        names
            .iter()
            .map(|other| changes(name, other))
            .sum::<usize>()
    };
    let name = names.iter().min_by_key(off);
    let name = name.filter(|_| names.len() > ids.len());
    Some(name.map_or(Seen::Unread, |name| Seen::Name((*name).clone())))
}

/// Calls your target by itself (`Settings::auto_target`), when it changes.
#[derive(Default)]
pub struct Auto {
    glanced: Option<String>,
    /// The target it called last, or the player did or took back: that one is settled.
    dealt: Option<String>,
    called: Option<std::time::Instant>,
}

/// Between two calls of its own: the server takes a chat line every two seconds, and the player's have to get through.
const REST: std::time::Duration = std::time::Duration::from_secs(4);

impl Auto {
    /// A glance saw `name`: whether that is to be called now. Only what two glances in a row saw, so cycling
    /// through targets or misreading one calls nothing.
    pub fn calls(&mut self, name: &str, now: std::time::Instant) -> bool {
        let stays = self.glanced.replace(name.into());
        let stays = stays.is_some_and(|before| same(&before, name));
        let rested = self.called.is_none_or(|at| now - at >= REST);
        let calls = stays
            && rested
            && !self
                .dealt
                .as_deref()
                .is_some_and(|before| same(before, name));
        if calls {
            self.deal(name);
            self.called = Some(now);
        }
        calls
    }

    /// The player's own word on this target.
    pub fn deal(&mut self, name: &str) {
        self.dealt = Some(name.into());
    }
}

/// Reads the target off the game's window. An empty error: it is at it already.
pub fn look() -> Result<Seen, &'static str> {
    use std::sync::{Mutex, TryLockError};
    static LOOKING: Mutex<()> = Mutex::new(());
    let _held = match LOOKING.try_lock() {
        Ok(held) => held,
        Err(TryLockError::Poisoned(held)) => held.into_inner(),
        Err(TryLockError::WouldBlock) => return Err(""),
    };
    let reader = Reader::new().ok();
    match pictures(reader.as_ref(), false) {
        Ok(Seen::Unread) if cfg!(not(windows)) && reader.is_none() => {
            Err("Can't read the target's name. Pilots' names need Tesseract installed")
        }
        seen => seen,
    }
}

/// The same unasked, for `Auto`: one picture, and more only with a target on it.
pub fn glance(reader: Option<&Reader>) -> Result<Seen, &'static str> {
    pictures(reader, true)
}

/// Without a reader (Windows has no English, Linux no Tesseract installed) only IDs are read.
fn pictures(reader: Option<&Reader>, quick: bool) -> Result<Seen, &'static str> {
    let mut looks = Vec::new();
    loop {
        let shot = picture()?;
        looks.push(find(&shot, |width, height, grey| {
            reader.map_or_else(Vec::new, |reader| reader.read(width, height, &grey))
        }));
        if quick && matches!(looks[..], [Look::Nothing]) {
            return Ok(Seen::Nothing);
        }
        if let Some(seen) = settled(&looks) {
            return Ok(seen);
        }
        std::thread::sleep(APART);
    }
}

const AWAY: &str = "The game has to be in front.";
const NO_PICTURE: &str = "No picture of the game to be had";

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
    taken.then_some(shot).ok_or(NO_PICTURE)
}

#[cfg(not(windows))]
fn picture() -> Result<Shot, &'static str> {
    let shot = shown().map_err(|_| NO_PICTURE)?.ok_or(AWAY)?;
    // One colour all over is no picture, and must not pass for "no target".
    let blank = |pixel: &[u8]| pixel[..3] == shot.pixels[..3];
    if shot.pixels.chunks_exact(4).all(blank) {
        return Err(NO_PICTURE);
    }
    Ok(shot)
}

/// The game's window over X11, which Wine and Proton draw to, on Wayland too (XWayland). `None`: it isn't in front.
#[cfg(not(windows))]
fn shown() -> Result<Option<Shot>, Box<dyn std::error::Error>> {
    use x11rb::{
        connection::Connection,
        protocol::xproto::{AtomEnum, ConnectionExt, ImageFormat, MapState, WindowClass},
    };
    let (x, screen) = x11rb::connect(None)?;
    let root = x.setup().roots[screen].root;
    let active = x.intern_atom(true, b"_NET_ACTIVE_WINDOW")?.reply()?.atom;
    let active = x.get_property(false, root, active, AtomEnum::ANY, 0, 1)?;
    let active = active.reply()?.value32().and_then(|mut ids| ids.next());
    let Some(mut window) = active.filter(|&window| window != 0) else {
        return Ok(None);
    };
    let title = x.get_property(false, window, AtomEnum::WM_NAME, AtomEnum::ANY, 0, 64)?;
    if title.reply()?.value.trim_ascii() != b"Star Citizen" {
        return Ok(None);
    }
    let size = x.get_geometry(window)?.reply()?;
    let (width, height) = (size.width, size.height);
    if width < 640 || height < 480 {
        return Ok(None);
    }
    // Wine may draw in a window of the same size inside the game's own.
    'down: loop {
        for child in x.query_tree(window)?.reply()?.children.into_iter().rev() {
            let size = x.get_geometry(child)?.reply()?;
            let how = x.get_window_attributes(child)?.reply()?;
            if (size.width, size.height) == (width, height)
                && how.map_state == MapState::VIEWABLE
                && how.class == WindowClass::INPUT_OUTPUT
            {
                window = child;
                continue 'down;
            }
        }
        break;
    }
    let whole = x.get_image(ImageFormat::Z_PIXMAP, window, 0, 0, width, height, !0)?;
    let whole = whole.reply()?;
    let (width, height) = (usize::from(width), usize::from(height));
    if !matches!(whole.depth, 24 | 32) || whole.data.len() != width * height * 4 {
        return Err("not 8 bits a colour".into());
    }
    Ok(Some(Shot {
        width,
        height,
        pixels: whole.data,
    }))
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

/// The `tesseract` program, for who has it installed: Linux comes with no text recognition of its own.
#[cfg(not(windows))]
pub struct Reader;

#[cfg(not(windows))]
impl Reader {
    fn program() -> std::process::Command {
        let mut program = std::process::Command::new("tesseract");
        // The AppImage's libraries are for StarWing only, and pictures this small are read faster by one thread.
        program.env_remove("LD_LIBRARY_PATH");
        program.env("OMP_THREAD_LIMIT", "1");
        program.stderr(std::process::Stdio::null());
        program
    }

    pub fn new() -> std::io::Result<Self> {
        Self::program().arg("--version").output().map(|_| Self)
    }

    pub fn read(&self, width: usize, height: usize, grey: &[u8]) -> Vec<String> {
        self.lines(width, height, grey).unwrap_or_default()
    }

    fn lines(&self, width: usize, height: usize, grey: &[u8]) -> std::io::Result<Vec<String>> {
        use std::{io::Write, process::Stdio};
        let mut program = Self::program()
            .args(["stdin", "stdout", "-l", "eng", "--psm", "6"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        let mut picture = format!("P5 {width} {height} 255\n").into_bytes();
        picture.extend(grey);
        let sent = program.stdin.take().map(|mut to| to.write_all(&picture));
        let said = program.wait_with_output()?;
        sent.transpose()?;
        let said = String::from_utf8_lossy(&said.stdout);
        Ok(said.lines().map(str::to_string).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A picture with a target of this name, over a sky that is brighter on one side, drawn like the game does.
    fn drawn(name: &str, colour: [f32; 3], sky: f32) -> Shot {
        let (width, height) = (640, HEIGHT);
        let mut pixels = vec![0.0f32; width * height * 4];
        for (at, pixel) in pixels.chunks_exact_mut(4).enumerate() {
            let wave = ((at % width) as f32 / 9.0).sin() * ((at / width) as f32 / 7.0).cos();
            pixel[..3].fill(sky * (0.6 + 0.4 * (at % width) as f32 / width as f32) + 8.0 * wave);
        }
        let mut ink = |x: usize, y: usize, much: f32| {
            let pixel = &mut pixels[(y * width + x) * 4..][..3];
            for (value, colour) in pixel.iter_mut().zip(colour) {
                *value += much * (colour - 0.5 * *value);
            }
        };
        let (left, top) = (300, 500);
        for (y, row) in SPEED.iter().enumerate() {
            for (x, &much) in row.iter().enumerate() {
                ink(left + x, top + y, f32::from(much) / 255.0);
            }
        }
        // In tenths of a pixel, like `GLYPHS`.
        let mut start = (left + BAR - 92) as f32 * 10.0;
        for one in name.chars() {
            let (_, next, strokes) = GLYPHS.iter().find(|glyph| glyph.0 == one).unwrap();
            let point = |text: &str| {
                let (x, y) = text.split_once(',').unwrap();
                (x.parse::<f32>().unwrap(), y.parse::<f32>().unwrap())
            };
            let lines: Vec<Vec<_>> = strokes
                .split('/')
                .map(|stroke| stroke.split(' ').map(point).collect())
                .collect();
            let from = (start / 10.0) as usize - 1;
            for (x, y) in (0..14).flat_map(|x| (0..16).map(move |y| (from + x, top - 20 + y))) {
                let (px, py) = (
                    x as f32 * 10.0 + 5.0 - start,
                    (top - 8) as f32 * 10.0 - y as f32 * 10.0 - 5.0,
                );
                let off = |ends: &[(f32, f32)]| {
                    let ((ax, ay), (bx, by)) = (ends[0], ends[1]);
                    let (dx, dy) = (bx - ax, by - ay);
                    let along = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
                    let along = along.clamp(0.0, 1.0);
                    (px - ax - along * dx).hypot(py - ay - along * dy)
                };
                let near = lines.iter().flat_map(|line| line.windows(2)).map(off);
                ink(x, y, (1.0 - near.fold(f32::MAX, f32::min) / 11.0).max(0.0));
            }
            start += f32::from(*next);
        }
        let pixels = pixels.iter().map(|value| value.clamp(0.0, 255.0) as u8);
        Shot {
            width,
            height,
            pixels: pixels.collect(),
        }
    }

    #[test]
    fn reads_every_letter_and_digit() {
        const RED: [f32; 3] = [10.0, 10.0, 255.0];
        const BLUE: [f32; 3] = [255.0, 170.0, 70.0];
        const WHITE: [f32; 3] = [245.0, 245.0, 245.0];
        let mut unread = Vec::new();
        for name in [
            "AB-0123-CD",
            "EF-4567-GH",
            "JI-8901-KL",
            "MN-2334-OP",
            "QR-5668-ST",
            "UV-7990-WX",
            "YZ-4600-NA",
        ] {
            for (colour, sky) in [(RED, 30.0), (RED, 120.0), (BLUE, 90.0), (WHITE, 30.0)] {
                let look = find(&drawn(name, colour, sky), |_, _, _| Vec::new());
                match settled(&vec![look; TRIES]) {
                    Some(Seen::Unread) => unread.push((name, colour, sky)),
                    seen => {
                        assert_eq!(seen, Some(Seen::Name(name.into())), "{colour:?} over {sky}");
                    }
                }
            }
        }
        // The same picture five times over: in the game the background would have moved on.
        assert!(unread.len() <= 3, "{unread:?}");
    }

    /// Against a real X server: `xvfb-run -a -s "-screen 0 1920x1080x24" cargo test -p starwing real_window -- --ignored`
    #[cfg(not(windows))]
    #[test]
    #[ignore = "needs an X server of its own"]
    fn real_window() {
        use x11rb::{
            COPY_DEPTH_FROM_PARENT, COPY_FROM_PARENT,
            connection::Connection,
            protocol::xproto::{
                AtomEnum, ConnectionExt, CreateGCAux, CreateWindowAux, ImageFormat, PropMode,
                WindowClass,
            },
            wrapper::ConnectionExt as _,
        };
        let (x, screen) = x11rb::connect(None).unwrap();
        let root = x.setup().roots[screen].root;
        let window = |parent| {
            let id = x.generate_id().unwrap();
            x.create_window(
                COPY_DEPTH_FROM_PARENT,
                id,
                parent,
                0,
                0,
                640,
                HEIGHT as u16,
                0,
                WindowClass::INPUT_OUTPUT,
                COPY_FROM_PARENT,
                &CreateWindowAux::new(),
            )
            .unwrap();
            x.map_window(id).unwrap();
            id
        };
        let game = window(root);
        let inside = window(game); // like Wine's
        let titled = |title: &str| {
            let (name, text) = (AtomEnum::WM_NAME, AtomEnum::STRING);
            x.change_property8(PropMode::REPLACE, game, name, text, title.as_bytes())
                .unwrap();
            let active = x.intern_atom(false, b"_NET_ACTIVE_WINDOW").unwrap();
            let active = active.reply().unwrap().atom;
            x.change_property32(PropMode::REPLACE, root, active, AtomEnum::WINDOW, &[game])
                .unwrap();
            x.sync().unwrap();
        };
        titled("Star Citizen ");
        assert_eq!(look(), Err(NO_PICTURE), "nothing drawn yet");
        let drawn = drawn("DM-3348-UD", [10.0, 10.0, 255.0], 30.0);
        let pen = x.generate_id().unwrap();
        x.create_gc(pen, inside, &CreateGCAux::new()).unwrap();
        x.put_image(
            ImageFormat::Z_PIXMAP,
            inside,
            pen,
            640,
            HEIGHT as u16,
            0,
            0,
            0,
            24,
            &drawn.pixels,
        )
        .unwrap();
        x.sync().unwrap();
        assert_eq!(look(), Ok(Seen::Name("DM-3348-UD".into())));
        titled("Star Citizen - Mozilla Firefox");
        assert_eq!(look(), Err(AWAY));
    }

    #[test]
    fn says_nothing_when_in_doubt() {
        use Look::{Nothing, Unread};
        assert_eq!(settled(&[Nothing]), None, "one more look first");
        assert_eq!(settled(&vec![Nothing; TRIES]), Some(Seen::Nothing));
        let mut hidden = vec![Nothing; TRIES];
        hidden[1] = Unread;
        let boxed = "one is boxed: don't take the call back";
        assert_eq!(settled(&hidden), Some(Seen::Unread), "{boxed}");
        // Two targets, one after the other.
        let red = [10.0, 10.0, 255.0];
        let other = |name| find(&drawn(name, red, 120.0), |_, _, _| Vec::new());
        let mixed: Vec<Look> = (0..TRIES)
            .map(|at| other(["DM-3348-UD", "RO-1907-XC"][at % 2]))
            .collect();
        assert_eq!(settled(&mixed), Some(Seen::Unread));
    }

    #[test]
    fn names_are_read_by_windows_and_ids_are_not() {
        let red = [10.0, 10.0, 255.0];
        let said = |drawing: &str, said: &str| {
            let look = find(&drawn(drawing, red, 30.0), |_, _, _| vec![said.into()]);
            settled(&[look.clone(), look])
        };
        let name = |name: &str| Some(Seen::Name(name.into()));
        assert_eq!(said("VESPER", "Vesper"), name("Vesper"));
        assert_eq!(said("V-SP", "xXx42-Lynx7-"), name("xXx42-Lynx7"));
        assert_eq!(said("DM-3348-UD", "DN 3E"), name("DM-3348-UD"));
        assert_eq!(said("LYNX", "ND-GOO-NA"), None, "an ID gone wrong");
        assert_eq!(said("LYNX", &"ye a . PY ".repeat(20)), None, "noise");
        // Of five different readings the one in the middle.
        let read = ["Vespsr", "Ves er", "Vesper", "Wesper", "Vesp"];
        let looks: Vec<Look> = read.map(|one| Look::Name(one.into())).into();
        assert_eq!(settled(&looks), name("Vesper"));
    }

    #[test]
    fn the_same_target_read_a_little_differently() {
        assert!(same("Ione \"Six\" Mako", "lone \"Six\" Meko"));
        assert!(!same("Lynx", "Halcyon"));
        assert!(!same("DM-3348-UD", "DM-3349-UD"), "IDs count to the letter");
        assert_eq!(changes("Vesper", "Vespsr"), 1);
        assert_eq!(changes("", "abc"), 3);
    }

    #[test]
    fn calls_a_target_by_itself_once_it_stays() {
        let start = std::time::Instant::now();
        let after = |seconds| start + std::time::Duration::from_secs(seconds);
        let mut auto = Auto::default();
        assert!(!auto.calls("A", after(0)), "seen once");
        assert!(auto.calls("A", after(1)));
        assert!(!auto.calls("A", after(2)), "called already");
        assert!(!auto.calls("B", after(3)));
        assert!(!auto.calls("B", after(4)), "too soon after the last");
        assert!(auto.calls("B", after(5)));
        assert!(!auto.calls("C", after(20)));
        auto.deal("C"); // the player took that one back
        assert!(!auto.calls("C", after(21)));
        assert!(!auto.calls("A", after(22)));
        assert!(auto.calls("A", after(23)), "another one counts again");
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
            assert!(matches!(find(&shot, |_, _, _| Vec::new()), Look::Nothing));
        }
    }
}
