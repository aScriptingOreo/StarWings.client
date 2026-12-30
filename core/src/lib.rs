//! StarWing's data side, shared by the desktop front ends: the game's telemetry feed,
//! the Game.log reader, the account API and the wing link.
pub mod actions;
pub mod auth;
pub mod datapack;
pub mod game;
pub mod gamelog;
pub mod intel;
pub mod live;
pub mod places;
#[cfg(test)]
mod preview;
pub mod setup;
pub mod strings;
mod track;
