//! The turntable: playing a record one side at a time.
//!
//! [`Turntable`] is a pure state machine in the style of the vinyl metaphor.
//! Nothing plays on its own, a side runs out and waits, and skipping inside a
//! side takes a deliberate needle drop. It never calls a port: commands and
//! observations go in, [`Effect`]s come out, and the driver (in the shell)
//! executes them, feeds back what the player says, and keeps the timers.
//!
//! # States
//!
//! ```text
//!      Load            DropNeedle(track?)
//!  Idle ----> Cued ----------------------> Playing <----------+
//!    ^         ^ |                           |   |             |
//!    |         | | SelectSide                |   | LiftNeedle  | DropNeedle
//!    |         | +--> (another side)         |   v             | (resume or seek)
//!    |         |                             |  NeedleUp ------+
//!    |         |                             |
//!    |         |  Flip (next side)           | side over
//!    |         +---------------------------- Runout
//!    |                                         |
//!    +-----------------------------------------+
//!             Flip on the last side
//!
//!  Eject, from any state, returns to Idle.
//! ```
//!
//! | from | input | to | effects |
//! |---|---|---|---|
//! | Idle | `Load` | Cued | none |
//! | Cued | `SelectSide` | Cued | none |
//! | Cued | `DropNeedle` | Playing | `PlaySide`, `ScheduleTick` |
//! | Playing | `LiftNeedle` | `NeedleUp` | `Pause` |
//! | `NeedleUp` | `DropNeedle` | Playing | `PlaySide`, `ScheduleTick` |
//! | Playing | side over | Runout | `Pause`, `LogSide`, maybe `LogAlbumComplete` |
//! | Playing | paused in Spotify | `NeedleUp` | none |
//! | Playing | no device, failed start | `NeedleUp`, with a [`Fault`] | none |
//! | Runout | `Flip` | Cued (next side) | none |
//! | Runout | `Flip`, last side | Idle | none |
//! | any | `Eject` | Idle | `Pause` and `LogSide` if a side was under way |
//!
//! - **`Load`** puts a record on the platter at side A, needle up. It emits no
//!   effect: opening the app, logging in or loading never starts playback.
//! - **`DropNeedle`** starts the cued side, or resumes after a lift. Resuming is
//!   the same [`Effect::PlaySide`] at the remembered position. Dropping on a
//!   given track is a *needle lift*: the UI makes the listener confirm it, and
//!   the turntable records it as a skip.
//! - **Runout** happens when the side is over: the last track is within 1.5 s
//!   of its end, the player stopped on the last track, or it plays something
//!   that is not on the side (Spotify continuing past the URI list). It always
//!   emits [`Effect::Pause`] and then waits. A player that starts again
//!   during the wait is paused again.
//! - **`Flip`** turns to the next playable side, which only starts on the next
//!   explicit `DropNeedle`. A blank side is never offered: after the last
//!   playable side there is no next side, and flipping puts the record away.
//! - **Faults** (no device, Premium required, session lost, ...) lift the
//!   needle and are reported by [`Turntable::fault`] until the next command.
//!
//! # Time
//!
//! The turntable reads no clock. Methods take a monotonic `now` (from
//! [`crate::ports::Clock`]). The position within the side is a [`SideClock`]
//! corrected by every snapshot ([`clock`]); polling slows down far from the
//! end of a side and speeds up near it ([`Turntable::next_poll_delay`]), and
//! an [`Effect::ScheduleTick`] forces a confirming poll just after the side
//! should have ended.
//!
//! # Heard in full
//!
//! Every runout (and every eject mid-side) emits an [`Effect::LogSide`] saying
//! whether the side ran to its end (`completed`) and whether the needle ever
//! jumped (`skipped`: a needle lift to another spot, or a forward jump of
//! more than 3 s seen in a snapshot). When the last playable side runs out
//! and every playable side was completed without a skip, the turntable emits
//! [`Effect::LogAlbumComplete`]. Persisting these is the history slice's job.

pub mod clock;
pub mod layout;
mod machine;
mod record;
mod types;

pub use clock::{Reading, RunoutCause, SideClock};
pub use layout::{SideLayout, layouts};
pub use machine::Turntable;
pub use types::{Command, Effect, Fault, Observation, Position, SideListen, State};

#[cfg(test)]
mod tests;
