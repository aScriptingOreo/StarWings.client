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
                let huds: Vec<_> = live.members.iter().map(|member| member.hud()).collect();
                let people: Vec<hud::Person> = live
                    .members
                    .iter()
                    .zip(&huds)
                    .map(|(member, hud)| {
                        let status = if member.connected() {
                            "LINKED"
                        } else {
                            "OFFLINE"
                        };
                        (member.display_name.as_str(), hud.as_deref(), status)
                    })
                    .collect();
                hud::crewed_cards(ui, &people, hud::PANEL, |ui, index| {
                    hud::intel(ui, live.members[index].presence.as_ref(), None, false);
                });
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
        let accent = if wing_id.is_none() {
            hud::GREY
        } else if online > 0 {
            hud::GREEN
        } else {
            hud::ORANGE
        };
        hud::section(ui, &title, accent, |ui| {
            hud::status(
                ui,
                "PILOTS",
                &format!("{online}/{} LINKED", members.len()),
                accent,
            );
            let huds: Vec<_> = members
                .iter()
                .map(|member| live_member(live, member).and_then(|row| row.hud()))
                .collect();
            let people: Vec<hud::Person> = members
                .iter()
                .zip(&huds)
                .map(|(member, hud)| {
                    let linked = live_member(live, member).is_some_and(|row| row.connected());
                    let name = member
                        .display_name
                        .as_deref()
                        .unwrap_or("Awaiting Discord sign-in");
                    (
                        name,
                        hud.as_deref(),
                        if linked { "LINKED" } else { "OFFLINE" },
                    )
                })
                .collect();
            hud::crewed_cards(ui, &people, hud::PANEL, |ui, index| {
                let row = live_member(live, members[index]);
                hud::intel(ui, row.and_then(|row| row.presence.as_ref()), None, false);
                if let Some(picked) = controls(ui, details, members[index]) {
                    action = Some(picked);
                }
            });
            wing_contracts(
                ui,
                members
                    .iter()
                    .filter_map(|member| live_member(live, member)),
            );
        });
    }
    action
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
