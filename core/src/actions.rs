//! Buttons for the game (the DISPLAYS tab): the actions it lets other programs press, through its own telemetry service.
//! Needs "Game Telemetry Actions" on in the game's options. The SDK licence (§4) allows one action per press of the
//! player's own, nothing else: never call `press` because of something telemetry says, and never several in a row.
//! The one exception, decided by the project's owner: the helmet while suffocating, off by default (`dressing` in ui/src/lib/alerts.js).
use crate::game::{connect, request, wire};
use serde::Serialize;
use std::time::Duration;
use tonic::codegen::http::uri::PathAndQuery;

/// The longest the game holds an action down.
const LONGEST: u32 = 10_000;

#[derive(Debug, PartialEq, Serialize)]
pub struct Action {
    pub name: String,
    pub category: String,
    /// May be held down, not only tapped.
    pub holdable: bool,
}

/// Every action the game takes, in its order.
pub async fn list(endpoint: &str, passphrase: &str) -> Result<Vec<Action>, String> {
    let answer: wire::ListTriggerableActionsResponse = call(
        endpoint,
        passphrase,
        "/sc.game.telemetry.v1.GameTelemetryService/ListTriggerableActions",
        wire::ListTriggerableActionsRequest {},
    )
    .await?;
    let action = |action: wire::TriggerableAction| Action {
        name: action.action_name,
        category: action.category,
        holdable: action.holdable,
    };
    Ok(answer.actions.into_iter().map(action).collect())
}

/// Presses `name`, or holds it down for `hold` milliseconds. Answers with the game's word for how it went.
pub async fn press(
    endpoint: &str,
    passphrase: &str,
    name: String,
    hold: Option<u32>,
) -> Result<&'static str, String> {
    let answer: wire::TriggerGameActionResponse = call(
        endpoint,
        passphrase,
        "/sc.game.telemetry.v1.GameTelemetryService/TriggerGameAction",
        wire::TriggerGameActionRequest {
            action_name: name,
            hold_ms: hold.filter(|ms| *ms > 0).map(|ms| ms.min(LONGEST)),
        },
    )
    .await?;
    Ok(match answer.status {
        1 => "ok",
        2 => "unknown",
        3 => "inactive",
        4 => "early",
        6 => "tapOnly",
        7 => "blocked",
        _ => "failed",
    })
}

async fn call<Q, A>(
    endpoint: &str,
    passphrase: &str,
    path: &'static str,
    question: Q,
) -> Result<A, String>
where
    Q: prost::Message + 'static,
    A: prost::Message + Default + 'static,
{
    if passphrase.is_empty() {
        return Err("No telemetry passphrase yet.".into());
    }
    let asked = async {
        let mut client = connect(endpoint).await.map_err(|_| None)?;
        client.ready().await.map_err(|_| None)?;
        let question = request(passphrase, question).map_err(|_| None)?;
        client
            .unary(
                question,
                PathAndQuery::from_static(path),
                tonic_prost::ProstCodec::<Q, A>::default(),
            )
            .await
            .map_err(Some)
    };
    match tokio::time::timeout(Duration::from_secs(5), asked).await {
        Ok(Ok(answer)) => Ok(answer.into_inner()),
        Ok(Err(Some(status))) if status.code() == tonic::Code::Unauthenticated => {
            Err("The game refused the telemetry passphrase.".into())
        }
        Ok(Err(Some(status))) => Err(format!("The game said no: {}", status.message())),
        _ => Err("The game doesn't answer.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn presses_what_the_game_lists() {
        let url = crate::preview::menu().await;
        let actions = list(&url, "right").await.unwrap();
        assert_eq!(actions[0].name, "v_toggle_landing_system");
        assert!(actions[1].holdable && !actions[0].holdable);
        let press = |name: &str, hold| press(&url, "right", name.into(), hold);
        assert_eq!(press("v_toggle_landing_system", None).await, Ok("ok"));
        // 0 is a tap.
        assert_eq!(press("v_toggle_landing_system", Some(0)).await, Ok("ok"));
        assert_eq!(
            press("v_toggle_landing_system", Some(500)).await,
            Ok("tapOnly")
        );
        assert_eq!(press("v_invoke_ping", Some(60_000)).await, Ok("ok"));
        assert_eq!(press("nothing", None).await, Ok("unknown"));
        assert!(list(&url, "wrong").await.unwrap_err().contains("refused"));
        assert!(list("http://127.0.0.1:9", "right").await.is_err());
    }
}
