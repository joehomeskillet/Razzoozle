#[allow(dead_code, unused_imports)] // The routes follow in S2.
pub mod assignments;
mod catalog;
pub mod classes;
mod config;
mod media;
pub mod pins;
mod quizz;
mod results;
mod submissions;
mod theme;
pub mod types;
pub mod user_ai;
pub mod users;

pub use catalog::*;
pub use classes::*;
pub use config::*;
pub use media::*;
#[cfg(test)]
pub use pins::*;
pub use quizz::*;
pub use results::*;
pub use submissions::*;
pub use theme::*;
#[cfg(test)]
pub use user_ai::*;
#[cfg(test)]
pub use users::*;
pub mod labels;
pub use labels::*;
#[cfg(test)]
mod tests_classes_bulk;
#[cfg(test)]
mod tests_classes_characterization;
#[cfg(test)]
mod tests_students_characterization;
