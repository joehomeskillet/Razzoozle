//! game/mod.rs — Domain-specific experience-mode logic, IO-free (contrast to
//! rust/server/src/socket which owns wiring/emission).
pub mod modes;

// Export PyramidClimb policy API for public use
pub use modes::pyramid_climb::{
    check_mode_outcome, ClimbResolutionPolicy, MovementReason, ProgressionMatrix,
    TeamMovementResolved, DEFAULT_MAX_STEP, MAX_MAX_STEP, MIN_MAX_STEP,
};
