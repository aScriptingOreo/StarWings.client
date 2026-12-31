//! Fake game telemetry on 127.0.0.1:2942 for checking the HUD without Star Citizen.
//! `PREVIEW=foot|eva|ship|downed cargo test preview_server -- --ignored`, then run the app.
use crate::game::wire::{
    game_telemetry_service_server::{GameTelemetryService, GameTelemetryServiceServer},
    *,
};
use std::{pin::Pin, time::Duration};

struct Loop;

type Frames = Pin<
    Box<dyn futures_util::Stream<Item = Result<TelemetryStreamResponse, tonic::Status>> + Send>,
>;

fn gauge(current: f32) -> Option<Gauge> {
    Some(Gauge { current, max: 100. })
}

fn frame() -> TelemetryStreamResponse {
    let mode = std::env::var("PREVIEW").unwrap_or_default();
    let locomotion = match mode.as_str() {
        "foot" | "downed" => Locomotion::OnFoot,
        "eva" => Locomotion::Eva,
        _ => Locomotion::Seated,
    };
    let seated = locomotion == Locomotion::Seated;
    TelemetryStreamResponse {
        game: Some(GameFrame {
            debug: Some(GameDebugInfo {
                network: Some(NetworkStats { ping_ms: 42. }),
                server: Some(ServerPerformance { fps: 28. }),
                shard_id: Some("pub_use1b_13459838_040".into()),
            }),
        }),
        actor: Some(ActorFrame {
            fix: None,
            goal: None,
            vitals: Some(ActorVitals {
                health: gauge(86.),
                oxygen: gauge(34.),
                hunger: gauge(62.),
                thirst: gauge(12.),
                body_temperature: Some(Gauge {
                    current: 36.8,
                    max: 100.,
                }),
                heart_rate: Some(92.),
                intoxication_level: 2,
                gravity: 0.38,
                pressure: 0.6,
            }),
            state: Some(ActorState {
                locomotion: locomotion as i32,
                crew_role: 1,
                seat_name: "Pilot_Seat".into(),
                ..Default::default()
            }),
            environment: Some(ActorEnvironment {
                external_temperature: -42.,
                ambient_radiation_rate: 0.35,
                breathable_atmosphere: locomotion == Locomotion::OnFoot,
            }),
        }),
        events: (mode == "downed").then(|| EventsFrame {
            events: vec![GameEvent { r#type: 6 }],
        }),
        vehicle: seated.then(|| VehicleFrame {
            state: Some(VehicleState {
                name: "ANVL_F7C_Hornet_Mk_II_100000000042".into(),
                class_name: "ANVL_F7C_Hornet_Mk_II".into(),
                r#type: 1,
                lights_enabled: true,
                doors: Some(Doors { open: 2, lock: 2 }),
                annunciators: Some(Annunciators {
                    pwr: 1,
                    wpn: 4,
                    thr: 1,
                    shld: 5,
                    cool: 2,
                    qdrv: 2,
                    radr: 1,
                    prox: 1,
                    hit: 6,
                    misl: 3,
                }),
                flight: Some(VehicleFlight {
                    state: Some(FlightState {
                        landed: false,
                        gear: Some(1),
                        vtol: Some(2),
                        transformation: None,
                    }),
                    settings: Some(FlightSettings {
                        coupled: Some(Toggle {
                            enabled: true,
                            active: false,
                        }),
                        ..Default::default()
                    }),
                    instruments: Some(FlightInstruments {
                        speed: 214.,
                        hydrogen_fuel: 0.71,
                        quantum_fuel: Some(0.18),
                        g_meter: Some(Gauge {
                            current: 4.2,
                            max: 11.1,
                        }),
                        boost: Some(ThrusterBoost {
                            engaged: true,
                            reserves: 0.45,
                            critical: false,
                        }),
                        altitude: Some(f32::MAX),
                        radar_altitude: Some(1840.),
                        vertical_speed: Some(-12.4),
                        atmospheric_density: Some(1.2),
                        heading: Some(47.),
                    }),
                }),
                power: Some(Power {
                    powerplants: true,
                    engines: true,
                    weapons: true,
                    coolers: true,
                    life_support: true,
                    gravity_generators: true,
                    sensors: false,
                    shield_generators: true,
                    shield_emitters: true,
                }),
                shields: Some(Shields {
                    level: 0.6,
                    faces: vec![1., 0.55, 0.15, 0.],
                }),
                quantum_travel: None,
                health: Some(0.64),
                master_mode: Some(MasterMode {
                    mode: 2,
                    spooled: true,
                }),
            }),
        }),
        weapons: seated.then(|| WeaponsFrame {
            preset_name: "Group 1".into(),
            weapons: vec![
                WeaponStatus {
                    ready: true,
                    in_preset: true,
                },
                WeaponStatus {
                    ready: true,
                    in_preset: true,
                },
                WeaponStatus {
                    ready: false,
                    in_preset: true,
                },
            ],
            countermeasures: vec![
                Countermeasure {
                    kind: 1,
                    remaining: 8,
                },
                Countermeasure {
                    kind: 2,
                    remaining: 0,
                },
            ],
        }),
    }
}

#[tonic::async_trait]
impl GameTelemetryService for Loop {
    type TelemetryStreamStream = Frames;
    async fn telemetry_stream(
        &self,
        _: tonic::Request<TelemetryStreamRequest>,
    ) -> Result<tonic::Response<Frames>, tonic::Status> {
        Ok(tonic::Response::new(Box::pin(
            futures_util::stream::unfold((), |_| async {
                tokio::time::sleep(Duration::from_millis(250)).await;
                Some((Ok(frame()), ()))
            }),
        )))
    }

    async fn trigger_game_action(
        &self,
        request: tonic::Request<TriggerGameActionRequest>,
    ) -> Result<tonic::Response<TriggerGameActionResponse>, tonic::Status> {
        Ok(tonic::Response::new(trigger(request.into_inner())))
    }
    async fn list_triggerable_actions(
        &self,
        request: tonic::Request<ListTriggerableActionsRequest>,
    ) -> Result<tonic::Response<ListTriggerableActionsResponse>, tonic::Status> {
        drop(request);
        Ok(tonic::Response::new(actions()))
    }
}

/// Takes the passphrase "right" and then sends nothing, like the main menu. "late" is refused only after the stream opened.
struct Menu;

#[tonic::async_trait]
impl GameTelemetryService for Menu {
    type TelemetryStreamStream = Frames;
    async fn telemetry_stream(
        &self,
        request: tonic::Request<TelemetryStreamRequest>,
    ) -> Result<tonic::Response<Frames>, tonic::Status> {
        let sent = format!("{:?}", request.metadata());
        let refused = || tonic::Status::unauthenticated("wrong passphrase");
        if sent.contains("right") {
            return Ok(tonic::Response::new(Box::pin(
                futures_util::stream::pending(),
            )));
        }
        if sent.contains("late") {
            return Ok(tonic::Response::new(Box::pin(futures_util::stream::once(
                async move { Err(refused()) },
            ))));
        }
        Err(refused())
    }

    async fn trigger_game_action(
        &self,
        request: tonic::Request<TriggerGameActionRequest>,
    ) -> Result<tonic::Response<TriggerGameActionResponse>, tonic::Status> {
        Ok(tonic::Response::new(trigger(request.into_inner())))
    }
    async fn list_triggerable_actions(
        &self,
        request: tonic::Request<ListTriggerableActionsRequest>,
    ) -> Result<tonic::Response<ListTriggerableActionsResponse>, tonic::Status> {
        if format!("{:?}", request.metadata()).contains("wrong") {
            return Err(tonic::Status::unauthenticated("wrong passphrase"));
        }
        Ok(tonic::Response::new(actions()))
    }
}

/// Two actions, only the second of which can be held.
fn actions() -> ListTriggerableActionsResponse {
    let action = |name: &str, category: &str, holdable| TriggerableAction {
        action_name: name.into(),
        category: category.into(),
        holdable,
    };
    ListTriggerableActionsResponse {
        actions: vec![
            action("v_toggle_landing_system", "spaceship_movement", false),
            action("v_invoke_ping", "spaceship_radar", true),
        ],
    }
}

fn trigger(request: TriggerGameActionRequest) -> TriggerGameActionResponse {
    let known = actions().actions;
    let found = known.iter().find(|a| a.action_name == request.action_name);
    let status = match (found, request.hold_ms) {
        (None, _) => 2,
        (Some(action), Some(_)) if !action.holdable => 6,
        (_, Some(10_001..)) => 5,
        _ => 1,
    };
    TriggerGameActionResponse { status }
}

/// The `Menu` server on a free port.
pub(crate) async fn menu() -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(
        tonic::transport::Server::builder()
            .add_service(GameTelemetryServiceServer::new(Menu))
            .serve_with_incoming(tokio_stream::wrappers::TcpListenerStream::new(listener)),
    );
    format!("http://{address}")
}

#[tokio::test]
async fn only_the_right_passphrase_is_accepted() {
    let address = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    tokio::spawn(
        tonic::transport::Server::builder()
            .add_service(GameTelemetryServiceServer::new(Menu))
            .serve(address),
    );
    for (passphrase, taken) in [("wrong", false), ("late", false), ("right", true)] {
        let (output, mut seen) = tokio::sync::watch::channel(crate::game::GameState::default());
        let (_keep, mut anchors) = tokio::sync::watch::channel(String::new());
        let (_kept, goals) = tokio::sync::watch::channel(None);
        let endpoint = format!("http://{address}");
        let verdict = async {
            loop {
                seen.changed().await.unwrap();
                let state = seen.borrow_and_update().clone();
                if state.accepted || state.denied {
                    return (state.accepted, state.denied);
                }
            }
        };
        let found = tokio::select! {
            found = verdict => found,
            () = crate::game::follow(&endpoint, passphrase, &output, &mut anchors, &goals) => unreachable!(),
            () = tokio::time::sleep(Duration::from_secs(20)) => panic!("no answer for {passphrase}"),
        };
        assert_eq!(found, (taken, !taken), "{passphrase}");
    }
}

#[tokio::test]
#[ignore]
async fn preview_server() {
    tonic::transport::Server::builder()
        .add_service(GameTelemetryServiceServer::new(Loop))
        .serve(
            std::env::var("PREVIEW_ADDR")
                .unwrap_or("127.0.0.1:2942".into())
                .parse()
                .unwrap(),
        )
        .await
        .unwrap();
}
