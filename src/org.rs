//! Org View tab and org administration panels.
use crate::{
    auth::{OrgAction, OrgDetails, Role, RosterMember},
    hud,
    live::WingView,
};
use eframe::egui::{self, Color32, Ui};

/// Draft state for admin forms, kept between frames.
#[derive(Default)]
pub struct Drafts {
    pub new_wing: String,
    /// Rename fields, by wing id.
    pub wing_names: std::collections::HashMap<String, String>,
    /// The wing whose delete button was pressed once and awaits confirmation.
    pub deleting: Option<String>,
    pub ops_role: Option<String>,
    pub commander_role: Option<String>,
}

impl Drafts {
    pub fn load(&mut self, details: &OrgDetails) {
        let guild = details.discord_guild.as_ref();
        self.ops_role = guild.and_then(|guild| guild.ops_role_id.clone());
        self.commander_role = guild.and_then(|guild| guild.commander_role_id.clone());
    }
}

fn role_color(role: Role) -> Color32 {
    match role {
        Role::Admin => hud::RED,
        Role::Ops => hud::GREEN,
        Role::Commander => hud::AMBER,
        Role::Member => hud::GREY,
    }
}

/// Wings with live pilot cards. Returns the management action the user picked, if any.
pub fn show(
    ui: &mut Ui,
    details: Option<&OrgDetails>,
    live: Option<&WingView>,
    loading: bool,
    drafts: &mut Drafts,
) -> Option<OrgAction> {
    let Some(details) = details else {
        // Plain members can't load the org roster; show their wing from the live link.
        if loading {
            ui.spinner();
        }
        hud::section(ui, "YOUR WING", hud::ORANGE, |ui| match live {
            Some(live) if !live.members.is_empty() => {
                let rows: Vec<_> = live.members.iter().collect();
                let huds: Vec<_> = rows.iter().map(|member| member.hud()).collect();
                let names: Vec<_> = rows
                    .iter()
                    .map(|member| member.display_name.as_str())
                    .collect();
                wing_body(ui, "your-wing", &rows, &huds, &names, |_, _| {});
                wing_contracts(ui, live.members.iter());
            }
            _ => hud::status(ui, "WING", "NO LIVE DATA", hud::GREY),
        });
        if let Some(live) = live {
            intel_section(ui, live);
        }
        return None;
    };
    let you = &details.you;
    let mut action = None;
    if you.role == Role::Admin {
        hud::section(ui, "NEW WING", hud::ORANGE, |ui| {
            ui.horizontal(|ui| {
                ui.add(egui::TextEdit::singleline(&mut drafts.new_wing).hint_text("Wing name"));
                let name = drafts.new_wing.trim();
                if ui
                    .add_enabled(!name.is_empty(), egui::Button::new("Create wing"))
                    .clicked()
                {
                    action = Some(OrgAction::CreateWing(name.to_owned()));
                    drafts.new_wing.clear();
                }
            });
        });
    }
    if let Some(live) = live {
        intel_section(ui, live);
    }
    let shown = details
        .wings
        .iter()
        .filter(|wing| you.role.sees_org() || you.wing_id.as_deref() == Some(&wing.id));
    let groups = shown
        .map(|wing| (wing.name.to_uppercase(), Some(wing.id.as_str())))
        .chain([("UNASSIGNED".to_owned(), None)]);
    for (title, wing_id) in groups {
        let members: Vec<&RosterMember> = details
            .members
            .iter()
            .filter(|member| member.wing_id.as_deref() == wing_id)
            .collect();
        if wing_id.is_none() && members.is_empty() {
            continue;
        }
        let online = members
            .iter()
            .filter(|member| live_member(live, member).is_some_and(|row| row.connected()))
            .count();
        let wing = wing_id.and_then(|id| details.wings.iter().find(|wing| wing.id == id));
        let color = wing.and_then(|wing| hud::parse_color(wing.color.as_deref()?));
        let accent = if wing_id.is_none() {
            hud::GREY
        } else if let Some(color) = color {
            color
        } else if online > 0 {
            hud::GREEN
        } else {
            hud::ORANGE
        };
        hud::section(ui, &title, accent, |ui| {
            let rows: Vec<Option<&crate::live::Member>> = members
                .iter()
                .map(|member| live_member(live, member))
                .collect();
            let huds: Vec<_> = rows
                .iter()
                .map(|row| row.and_then(|row| row.hud()))
                .collect();
            let names: Vec<_> = members
                .iter()
                .map(|member| {
                    member
                        .display_name
                        .as_deref()
                        .unwrap_or("Awaiting Discord sign-in")
                })
                .collect();
            wing_body(ui, &title, &rows, &huds, &names, |ui, index| {
                if let Some(picked) = controls(ui, details, members[index]) {
                    action = Some(picked);
                }
            });
            wing_contracts(ui, rows.iter().flatten().copied());
            if let Some(wing) = wing.filter(|_| you.role.sees_org())
                && let Some(picked) = manage_wing(ui, wing, drafts)
            {
                action = Some(picked);
            }
        });
    }
    action
}

/// Rename, recolor and delete, for admins and ops. Delete takes a second click.
fn manage_wing(ui: &mut Ui, wing: &crate::auth::Wing, drafts: &mut Drafts) -> Option<OrgAction> {
    let mut action = None;
    egui::CollapsingHeader::new(hud::text("MANAGE WING", 13., hud::GREY))
        .id_salt(("manage", &wing.id))
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                let draft = drafts
                    .wing_names
                    .entry(wing.id.clone())
                    .or_insert_with(|| wing.name.clone());
                ui.add(egui::TextEdit::singleline(draft).desired_width(160.));
                let name = draft.trim();
                if ui
                    .add_enabled(
                        !name.is_empty() && name != wing.name,
                        egui::Button::new("Rename"),
                    )
                    .clicked()
                {
                    action = Some(OrgAction::EditWing {
                        wing_id: wing.id.clone(),
                        name: Some(name.to_owned()),
                        color: None,
                    });
                }
            });
            ui.horizontal(|ui| {
                ui.label(hud::text("COLOR", 12., hud::ORANGE));
                let current = wing.color.as_deref();
                for hex in hud::WING_COLORS {
                    let fill = hud::parse_color(hex).unwrap_or(hud::ORANGE);
                    let (rect, response) =
                        ui.allocate_exact_size(egui::vec2(18., 18.), egui::Sense::click());
                    ui.painter().rect_filled(rect, 0., fill);
                    if current.is_some_and(|current| current.eq_ignore_ascii_case(hex)) {
                        let stroke = egui::Stroke::new(2., hud::WHITE);
                        ui.painter().rect_stroke(
                            rect.expand(2.),
                            0.,
                            stroke,
                            egui::StrokeKind::Outside,
                        );
                    }
                    if response.clicked() {
                        action = Some(OrgAction::EditWing {
                            wing_id: wing.id.clone(),
                            name: None,
                            color: Some(Some(hex.to_owned())),
                        });
                    }
                }
                if current.is_some() && ui.button("Default").clicked() {
                    action = Some(OrgAction::EditWing {
                        wing_id: wing.id.clone(),
                        name: None,
                        color: Some(None),
                    });
                }
            });
            ui.horizontal(|ui| {
                if drafts.deleting.as_ref() == Some(&wing.id) {
                    ui.label(hud::text("Its pilots become unassigned.", 12., hud::AMBER));
                    if ui.button("Confirm delete").clicked() {
                        drafts.deleting = None;
                        action = Some(OrgAction::DeleteWing(wing.id.clone()));
                    }
                    if ui.button("Cancel").clicked() {
                        drafts.deleting = None;
                    }
                } else if ui.button("Delete wing").clicked() {
                    drafts.deleting = Some(wing.id.clone());
                }
            });
        });
    action
}

/// Anything that may or may not have a live row (roster members do; live members always do).
trait Row {
    fn live(&self) -> Option<&crate::live::Member>;
}

impl Row for &crate::live::Member {
    fn live(&self) -> Option<&crate::live::Member> {
        Some(self)
    }
}

impl Row for Option<&crate::live::Member> {
    fn live(&self) -> Option<&crate::live::Member> {
        *self
    }
}

/// Pilots in game first, grouped by shard (named once when the whole wing shares one),
/// then everyone linked-but-idle or offline folded away. `extra(ui, index)` adds rows
/// (management controls) under a person.
fn wing_body(
    ui: &mut Ui,
    id: &str,
    rows: &[impl Row],
    huds: &[Option<std::sync::Arc<crate::game::HudTelemetry>>],
    names: &[&str],
    mut extra: impl FnMut(&mut Ui, usize),
) {
    let presence = |index: usize| rows[index].live().and_then(|row| row.presence.as_ref());
    let shard = |index: usize| presence(index).and_then(|presence| presence.shard.as_deref());
    let person = |index: usize| -> hud::Person {
        let linked = rows[index].live().is_some_and(|row| row.connected());
        let status = if linked { "LINKED" } else { "OFFLINE" };
        (
            names[index],
            huds[index].as_deref(),
            status,
            presence(index),
        )
    };
    let (active, idle): (Vec<usize>, Vec<usize>) =
        (0..rows.len()).partition(|&index| huds[index].is_some());
    let mut shards: Vec<Option<&str>> = Vec::new();
    for &index in &active {
        if !shards.contains(&shard(index)) {
            shards.push(shard(index));
        }
    }
    let mut cards = |ui: &mut Ui, indices: &[usize]| {
        let people: Vec<_> = indices.iter().map(|&index| person(index)).collect();
        hud::crewed_cards(ui, &people, hud::PANEL, |ui, at| extra(ui, indices[at]));
    };
    match shards.as_slice() {
        [] => hud::status(ui, "IN GAME", "NOBODY", hud::GREY),
        [only] => {
            if let Some(shard) = only {
                hud::status(ui, "SHARD", &hud::short_shard(shard), hud::GREEN);
            }
            cards(ui, &active);
        }
        _ => {
            for group in &shards {
                let members: Vec<usize> = active
                    .iter()
                    .copied()
                    .filter(|&index| shard(index) == *group)
                    .collect();
                let label = group.map_or("UNKNOWN".into(), hud::short_shard);
                hud::status(ui, "SHARD", &label, hud::AMBER);
                cards(ui, &members);
            }
        }
    }
    if !idle.is_empty() {
        egui::CollapsingHeader::new(hud::text(
            &format!("LINKED / OFFLINE ({})", idle.len()),
            13.,
            hud::GREY,
        ))
        .id_salt(("idle", id))
        .show(ui, |ui| cards(ui, &idle));
    }
}

/// Recent Game.log events from everyone visible, and who has been shooting at us.
fn intel_section(ui: &mut Ui, live: &WingView) {
    if live.feed.is_empty() {
        return;
    }
    hud::section(ui, "INTEL", hud::RED, |ui| {
        let entries: Vec<_> = live
            .feed
            .iter()
            .rev()
            .take(15)
            .map(|entry| (hud::name_of(live, &entry.member_id), &entry.event))
            .collect();
        hud::feed(ui, &entries, hud::PANEL, true);
        let mut hostiles: Vec<&str> = Vec::new();
        for entry in &live.feed {
            if entry.event.kind == "ship_lost"
                && let Some(who) = entry.event.who.as_deref()
                && !hostiles.contains(&who)
            {
                hostiles.push(who);
            }
        }
        if !hostiles.is_empty() {
            ui.horizontal_wrapped(|ui| {
                ui.label(hud::text("HOSTILES", 12., hud::ORANGE));
                for who in hostiles {
                    hud::tag(ui, &who.to_uppercase(), hud::RED, 11.);
                }
            });
        }
    });
}

/// Contracts the wing's linked pilots are running, grouped by contract.
fn wing_contracts<'a>(ui: &mut Ui, members: impl Iterator<Item = &'a crate::live::Member>) {
    let people: Vec<_> = members
        .filter(|member| member.connected())
        .map(|member| (member.display_name.as_str(), member.missions.as_slice()))
        .collect();
    hud::contracts(ui, &people);
}

fn live_member<'a>(
    live: Option<&'a WingView>,
    member: &RosterMember,
) -> Option<&'a crate::live::Member> {
    live?
        .members
        .iter()
        .find(|row| row.member_id == member.member_id)
}

/// Role badge plus the wing controls the viewer is allowed to use on `member`.
fn controls(ui: &mut Ui, details: &OrgDetails, member: &RosterMember) -> Option<OrgAction> {
    let you = &details.you;
    let mut action = None;
    ui.horizontal_wrapped(|ui| {
        if member.role != Role::Member {
            hud::tag(ui, member.role.label(), role_color(member.role), 11.);
        }
        let assign = |wing_id: Option<String>| OrgAction::Assign {
            discord_id: member.discord_id.clone(),
            wing_id,
        };
        match you.role {
            Role::Admin => {
                let current = details
                    .wings
                    .iter()
                    .find(|wing| member.wing_id.as_ref() == Some(&wing.id))
                    .map_or("Unassigned", |wing| wing.name.as_str());
                egui::ComboBox::from_id_salt(("wing", &member.member_id))
                    .selected_text(current)
                    .show_ui(ui, |ui| {
                        if ui
                            .selectable_label(member.wing_id.is_none(), "Unassigned")
                            .clicked()
                            && member.wing_id.is_some()
                        {
                            action = Some(assign(None));
                        }
                        for wing in &details.wings {
                            let selected = member.wing_id.as_ref() == Some(&wing.id);
                            if ui.selectable_label(selected, &wing.name).clicked() && !selected {
                                action = Some(assign(Some(wing.id.clone())));
                            }
                        }
                    });
            }
            Role::Commander
                if member.role != Role::Admin && member.discord_id != you.discord_id =>
            {
                if member.wing_id.is_none() && you.wing_id.is_some() {
                    if ui.button("Add to my wing").clicked() {
                        action = Some(assign(you.wing_id.clone()));
                    }
                } else if member.wing_id.is_some()
                    && member.wing_id == you.wing_id
                    && ui.button("Remove from wing").clicked()
                {
                    action = Some(assign(None));
                }
            }
            _ => {}
        }
    });
    action
}

/// Admin panel mapping Discord roles to Ops and Wing Commander.
pub fn roles(ui: &mut Ui, details: &OrgDetails, drafts: &mut Drafts) -> Option<OrgAction> {
    let Some(guild) = &details.discord_guild else {
        ui.label("Link a Discord server on the StarWing website to map roles.");
        if let Some(url) = &details.bot_install_url
            && ui.button("Add StarWing bot").clicked()
        {
            let _ = open::that_detached(url);
        }
        return None;
    };
    hud::status(ui, "SERVER", &guild.name.to_uppercase(), hud::GREEN);
    if details.discord_roles.is_empty() {
        ui.label("No Discord roles found. Check that the StarWing bot is still in the server.");
        return None;
    }
    for (label, draft) in [
        ("OPS", &mut drafts.ops_role),
        ("WING COMMANDER", &mut drafts.commander_role),
    ] {
        ui.horizontal(|ui| {
            ui.add_sized(
                [120., 20.],
                egui::Label::new(hud::text(label, 13., hud::ORANGE)),
            );
            let name = draft.as_ref().map_or("None", |id| {
                details
                    .discord_roles
                    .iter()
                    .find(|role| &role.id == id)
                    .map_or("Unavailable", |role| role.name.as_str())
            });
            egui::ComboBox::from_id_salt(label)
                .selected_text(name)
                .width(200.)
                .show_ui(ui, |ui| {
                    ui.selectable_value(draft, None, "None");
                    for role in &details.discord_roles {
                        ui.selectable_value(draft, Some(role.id.clone()), &role.name);
                    }
                });
        });
    }
    let changed =
        drafts.ops_role != guild.ops_role_id || drafts.commander_role != guild.commander_role_id;
    let available = [&drafts.ops_role, &drafts.commander_role]
        .into_iter()
        .flatten()
        .all(|id| details.discord_roles.iter().any(|role| &role.id == id));
    ui.horizontal(|ui| {
        let save = ui
            .add_enabled(changed && available, egui::Button::new("Save roles"))
            .clicked();
        ui.label(hud::text(
            "Ops see every wing live. Wing Commanders manage their own wing.",
            12.,
            hud::GREY,
        ));
        save.then(|| OrgAction::SetRoles {
            ops: drafts.ops_role.clone(),
            commander: drafts.commander_role.clone(),
        })
    })
    .inner
}
