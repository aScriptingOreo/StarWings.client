use crate::{
    game::{ActorHud, HudTelemetry, ShipHud},
    live::{Connection, WingView},
};
use eframe::egui::{
    self, Align2, Color32, FontFamily, FontId, Frame, Pos2, Rect, Sense, Shape, Stroke, Ui, pos2,
    vec2,
};
use std::{
    cell::Cell,
    f32::consts::{FRAC_PI_2, TAU},
    sync::Arc,
};

thread_local! {
    /// Set while painting the overlay: rows stay on one line and the right edge of the
    /// widest row is recorded, so the overlay can size itself to fit.
    static NO_WRAP: Cell<Option<f32>> = const { Cell::new(None) };
}

/// Bends the overlay like the game's visor HUD: the side nearest the screen edge is
/// stretched taller, easing off to no stretch on the inner side. Every shape (text too) is
/// tessellated into a mesh and its vertices moved, so this runs after the overlay painted.
/// `content` is the unwarped size; the window must be `content.y * (1 + strength)` tall.
pub fn visor_warp(ctx: &egui::Context, content: egui::Vec2, left_edge: bool, strength: f32) {
    use egui::{Mesh, epaint::Tessellator, layers::ShapeIdx};
    if strength <= 0. || content.x <= 0. {
        return;
    }
    let font_size = ctx.fonts(|fonts| fonts.font_image_size());
    // Pre-rasterized discs only speed up small circles, and their atlas isn't reachable here.
    let options = egui::epaint::TessellationOptions {
        prerasterized_discs: false,
        ..ctx.tessellation_options(|options| *options)
    };
    let mut tessellator = Tessellator::new(ctx.pixels_per_point(), options, font_size, Vec::new());
    let middle = content.y * (1. + strength) / 2.;
    let warp = |point: Pos2| {
        let across = (point.x / content.x).clamp(0., 1.);
        let edge = if left_edge { 1. - across } else { across };
        let scale = 1. + strength * edge;
        pos2(point.x, middle + (point.y - content.y / 2.) * scale)
    };
    ctx.graphics_mut(|layers| {
        let list = layers.entry(egui::LayerId::background());
        for index in 0..list.next_idx().0 {
            list.mutate_shape(ShapeIdx(index), |clipped| {
                let mut mesh = Mesh::default();
                let shape = std::mem::replace(&mut clipped.shape, Shape::Noop);
                tessellator.tessellate_shape(shape, &mut mesh);
                for vertex in &mut mesh.vertices {
                    vertex.pos = warp(vertex.pos);
                }
                clipped.shape = Shape::mesh(mesh);
                clipped.clip_rect = Rect::EVERYTHING;
            });
        }
    });
}

/// A row of card items: wraps in the main window, stays on one line in the overlay.
fn flow(ui: &mut Ui, add: impl FnOnce(&mut Ui)) {
    match NO_WRAP.get() {
        Some(widest) => {
            let right = ui.horizontal(add).response.rect.right();
            NO_WRAP.set(Some(widest.max(right)));
        }
        None => {
            ui.horizontal_wrapped(add);
        }
    }
}

// NERV/MAGI-style palette (see reference/nerv-magi/src/tv/gfx.rs).
pub const ORANGE: Color32 = Color32::from_rgb(255, 153, 0);
pub const AMBER: Color32 = Color32::from_rgb(255, 196, 0);
pub const GREEN: Color32 = Color32::from_rgb(57, 255, 20);
const CYAN: Color32 = Color32::from_rgb(0, 230, 255);
pub const RED: Color32 = Color32::from_rgb(255, 48, 48);
pub const WHITE: Color32 = Color32::from_rgb(232, 232, 232);
pub const GREY: Color32 = Color32::from_rgb(110, 110, 110);
pub const BACKGROUND: Color32 = Color32::from_rgb(6, 6, 6);
const OFF: Color32 = Color32::from_rgba_premultiplied(56, 34, 0, 150);
pub const PANEL: Color32 = Color32::from_black_alpha(190);

/// Barlow Condensed everywhere plus orange, square-cornered widgets for both windows.
pub fn install_theme(ctx: &egui::Context) {
    let mut fonts = egui::FontDefinitions::default();
    fonts.font_data.insert(
        "cond".into(),
        Arc::new(egui::FontData::from_static(include_bytes!(
            "../assets/fonts/BarlowCondensed-SemiBold.ttf"
        ))),
    );
    if let Some(family) = fonts.families.get_mut(&FontFamily::Proportional) {
        family.insert(0, "cond".into());
    }
    ctx.set_fonts(fonts);
    ctx.style_mut(|style| {
        use egui::TextStyle as T;
        for (text_style, size) in [
            (T::Heading, 22.),
            (T::Body, 15.),
            (T::Button, 15.),
            (T::Small, 12.),
        ] {
            style.text_styles.insert(text_style, font(size));
        }
        style.spacing.button_padding = vec2(10., 4.);
        style.spacing.scroll = egui::style::ScrollStyle::thin();
        let visuals = &mut style.visuals;
        *visuals = egui::Visuals::dark();
        visuals.panel_fill = BACKGROUND;
        visuals.window_fill = BACKGROUND;
        visuals.extreme_bg_color = Color32::from_rgb(20, 13, 0);
        visuals.hyperlink_color = AMBER;
        visuals.selection.bg_fill = ORANGE.gamma_multiply(0.55);
        visuals.selection.stroke = Stroke::new(1., WHITE);
        let widgets = &mut visuals.widgets;
        widgets.noninteractive.fg_stroke.color = WHITE;
        widgets.noninteractive.bg_stroke = Stroke::new(1., ORANGE.gamma_multiply(0.3));
        for (state, fill, stroke, ink) in [
            (
                &mut widgets.inactive,
                Color32::from_rgb(28, 18, 0),
                ORANGE.gamma_multiply(0.6),
                AMBER,
            ),
            (
                &mut widgets.hovered,
                Color32::from_rgb(64, 38, 0),
                ORANGE,
                WHITE,
            ),
            (&mut widgets.active, ORANGE, AMBER, Color32::BLACK),
            (
                &mut widgets.open,
                Color32::from_rgb(64, 38, 0),
                ORANGE,
                WHITE,
            ),
        ] {
            state.bg_fill = fill;
            state.weak_bg_fill = fill;
            state.bg_stroke = Stroke::new(1., stroke);
            state.fg_stroke.color = ink;
            state.corner_radius = 0.into();
        }
        widgets.noninteractive.corner_radius = 0.into();
    });
}

fn font(size: f32) -> FontId {
    FontId::proportional(size)
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Mode {
    OnFoot,
    Eva,
    Ship,
    Offline,
}

impl Mode {
    fn of(telemetry: Option<&HudTelemetry>) -> Self {
        match telemetry {
            Some(HudTelemetry::Ship(_)) => Self::Ship,
            Some(HudTelemetry::Actor(actor)) if actor.seated => Self::Ship,
            Some(HudTelemetry::Actor(actor)) if actor.activity == "EVA" => Self::Eva,
            Some(HudTelemetry::Actor(_)) => Self::OnFoot,
            None => Self::Offline,
        }
    }

    fn color(self) -> Color32 {
        match self {
            Self::OnFoot => AMBER,
            Self::Eva => CYAN,
            Self::Ship => GREEN,
            Self::Offline => GREY,
        }
    }
}

/// Paints the overlay and returns the height its content needs.
pub fn paint(
    ui: &mut Ui,
    wing: Option<&str>,
    view: Option<&WingView>,
    local: Option<&HudTelemetry>,
    movable: bool,
    background_transparency: f32,
    fit: bool,
) -> egui::Vec2 {
    let alpha = (255. * (1. - background_transparency.clamp(0., 1.))).round() as u8;
    // Not pure black: the Windows overlay keys pure black out as see-through.
    let background = Color32::from_rgba_unmultiplied(6, 6, 6, alpha);
    let top = ui.cursor().top();
    header(ui, wing, view, movable, |_| {});
    // The overlay is for flying: only wingmates who are online.
    let members: Vec<_> = view
        .filter(|view| view.connection == Connection::Connected)
        .map_or(&[][..], |view| view.members.as_slice())
        .iter()
        .filter(|member| member.connected())
        .collect();
    let huds: Vec<_> = members.iter().map(|member| member.hud()).collect();
    let mut people: Vec<Person> = local
        .map(|local| ("YOU", Some(local), ""))
        .into_iter()
        .collect();
    people.extend(members.iter().zip(&huds).map(|(member, hud)| {
        let status = if member.connected() {
            "LINKED"
        } else {
            "OFFLINE"
        };
        (member.display_name.as_str(), hud.as_deref(), status)
    }));
    NO_WRAP.set(fit.then_some(0.));
    crewed_cards(ui, &people, background, |_, _| {});
    let widest = NO_WRAP.take().unwrap_or(0.);
    match view {
        Some(view) if view.connection != Connection::Connected => {
            notice(ui, "WING LINK UNAVAILABLE", RED, background)
        }
        Some(view) if view.members.is_empty() => {
            notice(ui, "AWAITING WING MEMBERS…", AMBER, background)
        }
        _ => {}
    }
    vec2(widest, ui.cursor().top() - top)
}

/// (name, telemetry, status when there's no telemetry).
pub type Person<'a> = (&'a str, Option<&'a HudTelemetry>, &'a str);

/// One card per person, except crew aboard the same ship share the pilot's card.
/// `extra(ui, index)` adds rows under each person (index into `people`).
pub fn crewed_cards(
    ui: &mut Ui,
    people: &[Person],
    background: Color32,
    mut extra: impl FnMut(&mut Ui, usize),
) {
    const MIN_CARD_WIDTH: f32 = 380.;
    const GAP: f32 = 6.;
    let huds: Vec<_> = people.iter().map(|person| person.1).collect();
    let mut groups = ship_groups(&huds);
    // Offline people last; the sort is stable so everyone else keeps their order.
    groups.sort_by_key(|group| people[group[0]].2 == "OFFLINE");
    // Wide windows lay cards side by side; narrow ones (and the overlay) keep one column.
    let available = ui.available_width();
    let columns = if NO_WRAP.get().is_some() {
        1
    } else {
        (((available + GAP) / (MIN_CARD_WIDTH + GAP)).floor() as usize).max(1)
    };
    let width = (available - GAP * (columns - 1) as f32) / columns as f32;
    for row in groups.chunks(columns) {
        ui.horizontal_top(|ui| {
            ui.spacing_mut().item_spacing.x = GAP;
            for group in row {
                ui.allocate_ui_with_layout(
                    vec2(width, 0.),
                    egui::Layout::top_down(egui::Align::Min),
                    |ui| {
                        ui.set_width(width);
                        let (name, telemetry, status) = people[group[0]];
                        card(ui, name, telemetry, status, background, |ui| {
                            extra(ui, group[0]);
                            if group.len() > 1 {
                                ui.label(text("CREW", 11., ORANGE));
                            }
                            for &index in &group[1..] {
                                crew_row(ui, people[index].0, people[index].1);
                                extra(ui, index);
                            }
                        });
                    },
                );
            }
        });
    }
}

/// Title row; `extra` adds widgets (the main window's tabs) after the org/wing name.
pub fn header(
    ui: &mut Ui,
    wing: Option<&str>,
    view: Option<&WingView>,
    movable: bool,
    extra: impl FnOnce(&mut Ui),
) {
    let sense = if movable {
        Sense::drag()
    } else {
        Sense::hover()
    };
    let row = ui.horizontal(|ui| {
        tag(ui, "STARWING", ORANGE, 15.);
        if let Some(wing) = wing {
            ui.label(text(&wing.to_uppercase(), 15., ORANGE));
        }
        extra(ui);
        let (rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), 18.), Sense::hover());
        let painter = ui.painter();
        let linked = view.map(|view| view.members.iter().filter(|m| m.connected()).count());
        let right = linked.map_or(rect.right(), |linked| {
            let color = if linked > 0 { GREEN } else { GREY };
            let label = format!("{linked} LINKED");
            painter
                .text(
                    rect.right_center(),
                    Align2::RIGHT_CENTER,
                    label,
                    font(12.),
                    color,
                )
                .left()
                - 8.
        });
        if right > rect.left() {
            let stroke = Stroke::new(1., ORANGE.gamma_multiply(0.5));
            painter.hline(rect.left()..=right, rect.center().y, stroke);
        }
    });
    let id = ui.id().with("drag");
    if ui.interact(row.response.rect, id, sense).drag_started() {
        ui.ctx().send_viewport_cmd(egui::ViewportCommand::StartDrag);
    }
    ui.add_space(2.);
}

/// Titled panel for the main window.
pub fn section(ui: &mut Ui, title: &str, accent: Color32, add: impl FnOnce(&mut Ui)) {
    panel(ui, accent, PANEL, |ui| {
        ui.horizontal(|ui| {
            tag(ui, title, accent, 13.);
            let (rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), 16.), Sense::hover());
            let stroke = Stroke::new(1., accent.gamma_multiply(0.4));
            ui.painter().hline(rect.x_range(), rect.center().y, stroke);
        });
        ui.add_space(3.);
        add(ui);
    });
    ui.add_space(3.);
}

/// Status lamp: a dot plus a short uppercase state.
pub fn status(ui: &mut Ui, label: &str, state: &str, color: Color32) {
    ui.horizontal(|ui| {
        let (rect, _) = ui.allocate_exact_size(vec2(10., 16.), Sense::hover());
        ui.painter().circle_filled(rect.center(), 4., color);
        ui.label(text(label, 12., ORANGE));
        ui.label(text(state, 15., color));
    });
}

pub fn notice(ui: &mut Ui, text: &str, color: Color32, background: Color32) {
    panel(ui, color, background, |ui| {
        ui.label(self::text(text, 13., color));
    });
}

fn panel(ui: &mut Ui, accent: Color32, background: Color32, add: impl FnOnce(&mut Ui)) {
    let response = Frame::new()
        .fill(background)
        .stroke(Stroke::new(1., ORANGE.gamma_multiply(0.35)))
        .inner_margin(egui::Margin {
            left: 10,
            right: 8,
            top: 5,
            bottom: 5,
        })
        .show(ui, |ui| {
            ui.set_min_width(ui.available_width());
            add(ui);
        })
        .response;
    ui.painter().rect_filled(
        Rect::from_min_size(response.rect.min, vec2(3., response.rect.height())),
        0.,
        accent,
    );
    ui.add_space(3.);
}

/// A pilot card: mode badge, state tag, gauges and readouts. `extra` adds rows under them.
pub fn card(
    ui: &mut Ui,
    name: &str,
    telemetry: Option<&HudTelemetry>,
    status: &str,
    background: Color32,
    extra: impl FnOnce(&mut Ui),
) {
    let mode = Mode::of(telemetry);
    let (state, detail) = match telemetry {
        Some(HudTelemetry::Actor(actor)) => (actor.activity.to_uppercase(), None),
        Some(HudTelemetry::Ship(ship)) => (
            ship.role.unwrap_or("Seated").to_uppercase(),
            ship.model.as_deref(),
        ),
        None => (status.into(), None),
    };
    let life = match telemetry {
        Some(HudTelemetry::Actor(actor)) => actor.life,
        Some(HudTelemetry::Ship(ship)) => ship.life,
        None => None,
    };
    let (state, accent) = match life {
        Some(life) => (life.to_uppercase(), RED),
        None => (state, mode.color()),
    };
    panel(ui, accent, background, |ui| {
        ui.horizontal_top(|ui| {
            badge(ui, mode);
            ui.vertical(|ui| {
                flow(ui, |ui| {
                    ui.label(text(name, 17., WHITE));
                    tag(ui, &state, accent, 12.);
                    if let Some(detail) = detail {
                        ui.label(text(&detail.to_uppercase(), 13., AMBER));
                    }
                });
                match telemetry {
                    Some(HudTelemetry::Actor(actor)) => actor_rows(ui, actor),
                    Some(HudTelemetry::Ship(ship)) => ship_rows(ui, ship),
                    None => {}
                }
                extra(ui);
            });
        });
    });
}

fn actor_rows(ui: &mut Ui, actor: &ActorHud) {
    gauges(ui, |ui| {
        ring(ui, "HEALTH", actor.health);
        ring(ui, "O2", actor.oxygen);
        ring(ui, "FOOD", actor.hunger);
        ring(ui, "WATER", actor.thirst);
    });
    readouts(ui, |ui| {
        if let Some(value) = actor.heart_rate {
            readout(ui, "HR", format!("{value:.0} BPM"), false);
        }
        if let Some(value) = actor.temperature {
            readout(ui, "TEMP", format!("{value:.1}°C"), false);
        }
        if let Some(value) = actor.outside_temperature {
            readout(ui, "EXT", format!("{value:.0}°C"), false);
        }
        if let Some(value) = actor.radiation {
            readout(ui, "RAD", format!("{value:.2}"), true);
        }
        if actor.breathable == Some(false) {
            readout(ui, "ATMO", "NO AIR".into(), true);
        }
        if let Some(level) = actor.intoxication {
            readout(ui, "INTOX", level.to_string(), true);
        }
        if let Some(gravity) = actor.gravity.filter(|gravity| (gravity - 1.).abs() > 0.05) {
            readout(ui, "GRAV", format!("{gravity:.2} G"), false);
        }
        if let Some(pressure) = actor
            .pressure
            .filter(|pressure| (pressure - 1.).abs() > 0.05)
        {
            readout(ui, "PRESS", format!("{pressure:.2}"), pressure < 0.5);
        }
    });
}

fn ship_rows(ui: &mut Ui, ship: &ShipHud) {
    gauges(ui, |ui| {
        shield_display(ui, ship);
        ring(ui, "HEALTH", ship.crew_health);
        ring(ui, "H2", ship.hydrogen);
        // The game often sends no quantum fuel; keep the slot so missing data reads as "--".
        if ship.kind.is_none() {
            ring_slot(ui, "QT", ship.quantum);
        } else {
            ring(ui, "QT", ship.quantum);
        }
        ring(ui, "BOOST", ship.boost);
    });
    if !ship.annunciators.is_empty() {
        flow(ui, |ui| {
            ui.spacing_mut().item_spacing = vec2(3., 3.);
            for (label, state) in &ship.annunciators {
                lamp(ui, label, *state);
            }
        });
    }
    flow(ui, |ui| {
        ui.spacing_mut().item_spacing = vec2(4., 3.);
        ship_tags(ui, ship);
    });
    readouts(ui, |ui| {
        if let Some(speed) = ship.speed {
            readout(ui, "SPD", format!("{speed:.0} M/S"), false);
        }
        if let Some(rate) = ship.vertical_speed.filter(|rate| rate.abs() >= 0.5) {
            readout(ui, "VS", format!("{rate:+.0} M/S"), false);
        }
        if let Some(altitude) = ship.radar_altitude.or(ship.altitude) {
            readout(ui, "ALT", format!("{altitude:.0} M"), false);
        }
        if let Some(heading) = ship.heading {
            readout(ui, "HDG", format!("{heading:03.0}°"), false);
        }
        if let Some(load) = ship.g_load {
            let limit = ship.g_limit.unwrap_or(f32::MAX);
            readout(ui, "G", format!("{load:.1}"), load.abs() >= limit * 0.8);
        }
        if let Some(preset) = &ship.preset {
            readout(ui, "GRP", preset.to_uppercase(), false);
        }
        if let Some((ready, total)) = ship.guns_ready {
            readout(ui, "GUNS", format!("{ready}/{total}"), ready == 0);
        }
        if let Some(amount) = ship.decoys {
            readout(ui, "DECOY", amount.to_string(), amount == 0);
        }
        if let Some(amount) = ship.noise {
            readout(ui, "NOISE", amount.to_string(), amount == 0);
        }
        if !ship.power_off.is_empty() {
            readout(ui, "PWR OFF", ship.power_off.join(" "), true);
        }
    });
}

/// State tags, only for what differs from a ship cruising normally.
fn ship_tags(ui: &mut Ui, ship: &ShipHud) {
    use crate::game::Deployment::{Deployed, Moving};
    if let Some(mode) = ship.mode {
        let color = match mode {
            "SCM" => GREEN,
            "NAV" => CYAN,
            _ => GREY,
        };
        let label = if ship.spooled {
            mode.to_uppercase()
        } else {
            format!("{} SPOOLING", mode.to_uppercase())
        };
        tag(ui, &label, color, 11.);
    }
    if let Some(kind) = ship.kind {
        tag(ui, &kind.to_uppercase(), GREY, 11.);
    }
    if ship.landed {
        tag(ui, "LANDED", GREY, 11.);
    }
    match ship.gear {
        Some(Deployed) => tag(ui, "GEAR DOWN", AMBER, 11.),
        Some(Moving) => tag(ui, "GEAR MOVING", AMBER, 11.),
        _ => {}
    }
    match ship.vtol {
        Some(Deployed) => tag(ui, "VTOL", AMBER, 11.),
        Some(Moving) => tag(ui, "VTOL MOVING", AMBER, 11.),
        _ => {}
    }
    if ship.decoupled {
        tag(ui, "DECOUPLED", AMBER, 11.);
    }
    if ship.cruise {
        tag(ui, "CRUISE", CYAN, 11.);
    }
    if ship.boost_critical {
        tag(ui, "BOOST CRIT", RED, 11.);
    } else if ship.boost_engaged {
        tag(ui, "BOOST", CYAN, 11.);
    }
    if ship.g_safe_off {
        tag(ui, "G-SAFE OFF", RED, 11.);
    }
    if ship.esp_off {
        tag(ui, "ESP OFF", AMBER, 11.);
    }
    if ship.doors_open == Some(true) {
        tag(ui, "DOORS OPEN", AMBER, 11.);
    } else if ship.doors_locked == Some(false) {
        tag(ui, "UNLOCKED", AMBER, 11.);
    }
    if ship.lights {
        tag(ui, "LIGHTS", WHITE, 11.);
    }
}

const SHIELD_BLUE: Color32 = Color32::from_rgb(40, 120, 255);
const DARK_RED: Color32 = Color32::from_rgb(150, 0, 0);

/// Full shields green, damaged shading from blue to red, gone dark red.
fn shield_color(percent: f32) -> Color32 {
    if percent >= 99.5 {
        GREEN
    } else if percent < 0.5 {
        DARK_RED
    } else {
        let t = percent / 100.;
        let mix = |a: u8, b: u8| (a as f32 + (b as f32 - a as f32) * t).round() as u8;
        Color32::from_rgb(
            mix(RED.r(), SHIELD_BLUE.r()),
            mix(RED.g(), SHIELD_BLUE.g()),
            mix(RED.b(), SHIELD_BLUE.b()),
        )
    }
}

/// Front/back/left/right shield faces around the hull percentage.
fn shield_display(ui: &mut Ui, ship: &ShipHud) {
    // ponytail: assumes the game lists faces front, back, left, right; unverified in combat.
    // Always drawn on ship cards: grey with "--" when the game sends nothing (shields are
    // only reported while up), dark red when the shield generators are unpowered.
    let faces: Option<[f32; 4]> = match ship.shield_faces.as_slice() {
        [front, back, left, right, ..] => Some([*front, *back, *left, *right]),
        _ if ship.shields_off => Some([0.; 4]),
        _ => ship.shields.map(|level| [level; 4]),
    };
    let (rect, _) = ui.allocate_exact_size(vec2(62., 62.), Sense::hover());
    let painter = ui.painter();
    let c = pos2(rect.center().x, rect.top() + 25.);
    let (edge, span) = (23., 17.);
    let sides = [
        (c + vec2(-span, -edge), c + vec2(span, -edge)),
        (c + vec2(-span, edge), c + vec2(span, edge)),
        (c + vec2(-edge, -span), c + vec2(-edge, span)),
        (c + vec2(edge, -span), c + vec2(edge, span)),
    ];
    for (index, (a, b)) in sides.into_iter().enumerate() {
        painter.line_segment([a, b], Stroke::new(6., OFF));
        let Some(percent) = faces.map(|faces| faces[index]) else {
            continue;
        };
        let color = shield_color(percent);
        if percent < 0.5 {
            painter.line_segment([a, b], Stroke::new(6., color));
            continue;
        }
        // Damage opens a gap in the middle that spreads to both ends; recharging closes it.
        let lit = (percent / 100.).clamp(0., 1.) * 0.5;
        painter.line_segment([a, a + (b - a) * lit], Stroke::new(6., color));
        painter.line_segment([b, b + (a - b) * lit], Stroke::new(6., color));
    }
    let hull = ship.hull.map_or("--".into(), |hull| format!("{hull:.0}"));
    let ink = ship
        .hull
        .map_or(GREY, |hull| if hull <= 20. { RED } else { WHITE });
    painter.text(c, Align2::CENTER_CENTER, hull, font(14.), ink);
    painter.text(
        pos2(c.x, rect.bottom()),
        Align2::CENTER_BOTTOM,
        "HULL/SHLD",
        font(11.),
        ORANGE,
    );
}

/// Annunciator lamp: 1 nominal, 2 off, 3/5 flashing, 4 minor, 6 major.
fn lamp(ui: &mut Ui, label: &str, state: i32) {
    let (rect, _) = ui.allocate_exact_size(vec2(31., 15.), Sense::hover());
    let flashing = matches!(state, 3 | 5);
    if flashing {
        ui.ctx()
            .request_repaint_after(std::time::Duration::from_millis(200));
    }
    let blink_on = (ui.input(|input| input.time) * 2.5) as i64 % 2 == 0;
    let (color, filled) = match state {
        1 => (GREEN.gamma_multiply(0.55), false),
        3 | 4 => (AMBER, !flashing || blink_on),
        5 | 6 => (RED, !flashing || blink_on),
        _ => (GREY.gamma_multiply(0.6), false),
    };
    let painter = ui.painter();
    if filled {
        painter.rect_filled(rect, 0., color);
    } else {
        painter.rect_stroke(rect, 0., Stroke::new(1., color), egui::StrokeKind::Inside);
    }
    let ink = if filled { Color32::BLACK } else { color };
    painter.text(rect.center(), Align2::CENTER_CENTER, label, font(10.), ink);
}

/// A crewmate folded into the card of the ship they're aboard.
pub fn crew_row(ui: &mut Ui, name: &str, telemetry: Option<&HudTelemetry>) {
    let Some(HudTelemetry::Ship(ship)) = telemetry else {
        return;
    };
    flow(ui, |ui| {
        ui.spacing_mut().item_spacing.x = 6.;
        ui.label(text(name, 14., WHITE));
        match ship.life {
            Some(life) => tag(ui, &life.to_uppercase(), RED, 11.),
            None => tag(ui, &ship.role.unwrap_or("Crew").to_uppercase(), GREEN, 11.),
        }
        if let Some(health) = ship.crew_health {
            readout(ui, "HP", format!("{health:.0}"), health <= 20.);
        }
    });
}

/// Groups indices of people aboard the same ship; the pilot leads each group.
pub fn ship_groups(huds: &[Option<&HudTelemetry>]) -> Vec<Vec<usize>> {
    let ship_id = |index: usize| match huds[index] {
        Some(HudTelemetry::Ship(ship)) => ship.ship_id.as_deref(),
        _ => None,
    };
    let mut groups: Vec<Vec<usize>> = Vec::new();
    for index in 0..huds.len() {
        let existing = ship_id(index).and_then(|id| {
            groups
                .iter_mut()
                .find(|group| ship_id(group[0]) == Some(id))
        });
        match existing {
            Some(group) => group.push(index),
            None => groups.push(vec![index]),
        }
    }
    for group in &mut groups {
        let pilot = group.iter().position(|&index| {
            matches!(huds[index], Some(HudTelemetry::Ship(ship)) if ship.role == Some("Pilot"))
        });
        if let Some(pilot) = pilot {
            group[..=pilot].rotate_right(1);
        }
    }
    groups
}

fn gauges(ui: &mut Ui, add: impl FnOnce(&mut Ui)) {
    flow(ui, |ui| {
        ui.spacing_mut().item_spacing = vec2(4., 2.);
        add(ui);
    });
}

fn readouts(ui: &mut Ui, add: impl FnOnce(&mut Ui)) {
    flow(ui, |ui| {
        ui.spacing_mut().item_spacing.x = 10.;
        add(ui);
    });
}

fn level(value: f32) -> Color32 {
    if value <= 20. {
        RED
    } else if value <= 50. {
        AMBER
    } else {
        GREEN
    }
}

/// Segmented circular gauge, filled clockwise from the top.
fn ring(ui: &mut Ui, label: &str, value: Option<f32>) {
    if value.is_some() {
        ring_slot(ui, label, value);
    }
}

/// A ring that is drawn even without data: unlit with "--" when `value` is None.
fn ring_slot(ui: &mut Ui, label: &str, value: Option<f32>) {
    const SEGMENTS: usize = 20;
    const RADIUS: f32 = 17.;
    let (rect, _) = ui.allocate_exact_size(vec2(44., 54.), Sense::hover());
    let painter = ui.painter();
    let center = pos2(rect.center().x, rect.top() + RADIUS + 3.);
    let color = value.map_or(GREY, level);
    let lit = value.map_or(0, |value| (value / 100. * SEGMENTS as f32).round() as usize);
    let gap = 0.05;
    for segment in 0..SEGMENTS {
        let start = segment as f32 / SEGMENTS as f32 * TAU - FRAC_PI_2 + gap;
        let end = (segment + 1) as f32 / SEGMENTS as f32 * TAU - FRAC_PI_2 - gap;
        let points = (0..=3)
            .map(|step| {
                let angle = start + (end - start) * step as f32 / 3.;
                center + RADIUS * vec2(angle.cos(), angle.sin())
            })
            .collect();
        let stroke = Stroke::new(4., if segment < lit { color } else { OFF });
        painter.add(Shape::line(points, stroke));
    }
    painter.circle_stroke(
        center,
        RADIUS - 5.,
        Stroke::new(0.6, ORANGE.gamma_multiply(0.4)),
    );
    let (number, ink) = match value {
        Some(value) => (
            format!("{value:.0}"),
            if value <= 20. { RED } else { WHITE },
        ),
        None => ("--".into(), GREY),
    };
    painter.text(center, Align2::CENTER_CENTER, number, font(14.), ink);
    painter.text(
        pos2(center.x, rect.bottom()),
        Align2::CENTER_BOTTOM,
        label,
        font(11.),
        ORANGE,
    );
}

pub fn text(text: &str, size: f32, color: Color32) -> egui::RichText {
    egui::RichText::new(text).font(font(size)).color(color)
}

/// One label so `horizontal_wrapped` can wrap each readout as a unit.
/// Label and value share a baseline (mixed font sizes don't, if laid out as one job).
pub fn readout(ui: &mut Ui, label: &str, value: String, caution: bool) {
    let painter = ui.painter();
    let label = painter.layout_no_wrap(label.into(), font(11.), ORANGE);
    let value = painter.layout_no_wrap(value, font(14.), if caution { RED } else { WHITE });
    let baseline = |galley: &egui::Galley| {
        galley
            .rows
            .first()
            .and_then(|row| row.glyphs.first())
            .map_or(galley.size().y, |glyph| glyph.pos.y)
    };
    let gap = 3.;
    let size = vec2(label.size().x + gap + value.size().x, value.size().y);
    let (rect, _) = ui.allocate_exact_size(size, Sense::hover());
    let label_top = rect.top() + baseline(&value) - baseline(&label);
    let value_left = rect.left() + label.size().x + gap;
    let painter = ui.painter();
    painter.galley(pos2(rect.left(), label_top), label, ORANGE);
    painter.galley(pos2(value_left, rect.top()), value, WHITE);
}

/// Slanted tab button; returns true when clicked.
pub fn tab(ui: &mut Ui, text: &str, selected: bool) -> bool {
    let width = ui
        .painter()
        .layout_no_wrap(text.into(), font(15.), WHITE)
        .size()
        .x;
    let (rect, response) = ui.allocate_exact_size(vec2(width + 32., 24.), Sense::click());
    let slant = 8.;
    let fill = if selected {
        ORANGE
    } else if response.hovered() {
        ORANGE.gamma_multiply(0.25)
    } else {
        Color32::TRANSPARENT
    };
    let painter = ui.painter();
    painter.add(Shape::convex_polygon(
        vec![
            pos2(rect.left() + slant, rect.top()),
            rect.right_top(),
            pos2(rect.right() - slant, rect.bottom()),
            rect.left_bottom(),
        ],
        fill,
        Stroke::new(1., ORANGE),
    ));
    let ink = if selected { Color32::BLACK } else { AMBER };
    painter.text(rect.center(), Align2::CENTER_CENTER, text, font(15.), ink);
    response.clicked()
}

/// Parallelogram label in the NERV heading style.
pub fn tag(ui: &mut Ui, text: &str, fill: Color32, size: f32) {
    let ink = Color32::BLACK;
    let galley = ui.painter().layout_no_wrap(text.into(), font(size), ink);
    let height = galley.size().y + 2.;
    let slant = height * 0.35;
    let size = vec2(galley.size().x + slant * 2. + 8., height);
    let (rect, _) = ui.allocate_exact_size(size, Sense::hover());
    let painter = ui.painter();
    painter.add(Shape::convex_polygon(
        vec![
            pos2(rect.left() + slant, rect.top()),
            rect.right_top(),
            pos2(rect.right() - slant, rect.bottom()),
            rect.left_bottom(),
        ],
        fill,
        Stroke::NONE,
    ));
    painter.galley(rect.center() - galley.size() / 2., galley, ink);
}

/// Hex button with a door and an outward arrow; returns true when clicked.
pub fn leave_button(ui: &mut Ui, hover: &str) -> bool {
    let (rect, response) = ui.allocate_exact_size(vec2(30., 28.), Sense::click());
    let response = response.on_hover_text(hover);
    let color = if response.hovered() { WHITE } else { AMBER };
    let painter = ui.painter();
    let c = rect.center();
    let hex: Vec<Pos2> = (0..6)
        .map(|i| c + 13. * vec2((i as f32 * TAU / 6.).cos(), (i as f32 * TAU / 6.).sin()))
        .collect();
    let fill = if response.hovered() { 0.3 } else { 0.12 };
    painter.add(Shape::convex_polygon(
        hex,
        ORANGE.gamma_multiply(fill),
        Stroke::new(1.5, ORANGE),
    ));
    let stroke = Stroke::new(1.6, color);
    let at = |x: f32, y: f32| c + vec2(x, y);
    // Door frame open on the right, then an arrow leaving through it.
    painter.add(Shape::line(
        vec![at(1., -6.), at(-5., -6.), at(-5., 6.), at(1., 6.)],
        stroke,
    ));
    painter.line_segment([at(-2., 0.), at(7., 0.)], stroke);
    painter.add(Shape::line(
        vec![at(4., -3.), at(7., 0.), at(4., 3.)],
        stroke,
    ));
    response.clicked()
}

/// Hex badge with a glyph for what the pilot is doing.
fn badge(ui: &mut Ui, mode: Mode) {
    let (rect, _) = ui.allocate_exact_size(vec2(38., 40.), Sense::hover());
    let painter = ui.painter();
    let color = mode.color();
    let c = pos2(rect.center().x, rect.top() + 19.);
    let hex: Vec<Pos2> = (0..6)
        .map(|i| {
            let angle = i as f32 * TAU / 6.;
            c + 17. * vec2(angle.cos(), angle.sin())
        })
        .collect();
    painter.add(Shape::convex_polygon(
        hex,
        color.gamma_multiply(0.12),
        Stroke::new(1.5, color),
    ));
    let stroke = Stroke::new(1.8, color);
    let line = |points: &[(f32, f32)]| {
        painter.add(Shape::line(
            points.iter().map(|(x, y)| c + vec2(*x, *y)).collect(),
            stroke,
        ));
    };
    let person = |scale: f32| {
        let p = |x: f32, y: f32| (x * scale, y * scale);
        painter.circle_stroke(c + vec2(0., -7. * scale), 2.6 * scale, stroke);
        line(&[p(0., -4.), p(0., 3.)]);
        line(&[p(-5., 0.), p(0., -2.5), p(5., 0.)]);
        line(&[p(-4., 10.), p(0., 3.), p(4., 10.)]);
    };
    match mode {
        Mode::OnFoot => person(1.),
        Mode::Eva => {
            person(0.75);
            for i in 0..10 {
                let angle = i as f32 * TAU / 10.;
                painter.circle_filled(c + 11. * vec2(angle.cos(), angle.sin()), 1., color);
            }
        }
        Mode::Ship => {
            let ship: Vec<Pos2> = [(0., -10.), (9., 8.), (0., 4.), (-9., 8.)]
                .iter()
                .map(|(x, y)| c + vec2(*x, *y))
                .collect();
            for half in [[ship[0], ship[1], ship[2]], [ship[0], ship[2], ship[3]]] {
                painter.add(Shape::convex_polygon(
                    half.to_vec(),
                    color.gamma_multiply(0.35),
                    Stroke::NONE,
                ));
            }
            painter.add(Shape::closed_line(ship, stroke));
        }
        Mode::Offline => line(&[(-6., 0.), (6., 0.)]),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overlay_transparency_changes_only_the_panel_fill() {
        let actor = HudTelemetry::Actor(ActorHud {
            activity: "On foot",
            health: Some(100.),
            ..Default::default()
        });
        let render = |transparency| {
            let ctx = egui::Context::default();
            ctx.run(Default::default(), |ctx| {
                egui::CentralPanel::default()
                    .frame(Frame::NONE)
                    .show(ctx, |ui| {
                        paint(ui, None, None, Some(&actor), false, transparency, true);
                    });
            })
            .shapes
        };
        let mut opaque = render(0.);
        let clear = render(1.);
        let fills = opaque
            .iter_mut()
            .filter_map(|shape| match &mut shape.shape {
                Shape::Rect(rect) if rect.fill == BACKGROUND => Some(&mut rect.fill),
                _ => None,
            });
        let mut panels = 0;
        for fill in fills {
            *fill = Color32::TRANSPARENT;
            panels += 1;
        }
        assert_eq!(panels, 1);
        assert_eq!(opaque, clear);
    }

    #[test]
    fn crew_aboard_one_ship_share_a_card_led_by_the_pilot() {
        let ship = |id: &str, role| {
            HudTelemetry::Ship(ShipHud {
                ship_id: Some(id.into()),
                role: Some(role),
                ..Default::default()
            })
        };
        let gunner = ship("A_1", "Gunner");
        let other = ship("B_2", "Pilot");
        let pilot = ship("A_1", "Pilot");
        let walker = HudTelemetry::Actor(ActorHud::default());
        let huds = [
            Some(&gunner),
            Some(&other),
            None,
            Some(&pilot),
            Some(&walker),
        ];
        assert_eq!(
            ship_groups(&huds),
            vec![vec![3, 0], vec![1], vec![2], vec![4]]
        );
    }

    #[test]
    fn shield_colors_run_green_blue_red_dark_red() {
        assert_eq!(shield_color(100.), GREEN);
        assert_eq!(shield_color(0.), DARK_RED);
        assert_eq!(shield_color(99.), Color32::from_rgb(42, 119, 253));
        assert_eq!(shield_color(1.), Color32::from_rgb(253, 49, 50));
    }

    #[test]
    fn mode_follows_telemetry() {
        let actor = |activity| {
            HudTelemetry::Actor(ActorHud {
                activity,
                ..Default::default()
            })
        };
        assert_eq!(Mode::of(None), Mode::Offline);
        assert_eq!(Mode::of(Some(&actor("On foot"))), Mode::OnFoot);
        assert_eq!(Mode::of(Some(&actor("EVA"))), Mode::Eva);
        assert_eq!(
            Mode::of(Some(&HudTelemetry::Ship(ShipHud::default()))),
            Mode::Ship
        );
        assert_eq!(level(20.), RED);
        assert_eq!(level(50.), AMBER);
        assert_eq!(level(51.), GREEN);
    }
}
