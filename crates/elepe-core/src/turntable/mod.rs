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
//!   Load           DropNeedle
//!  Idle ---> Cued -------------> Playing <---------+
//!             ^ ^                  |   |            |
//!             | |  SelectSide,     |   | LiftNeedle | DropNeedle
//!             | |  SelectTrack     |   v            | (resume)
//!             | +------------- NeedleUp -----------+
//!             |                    |
//!             |                    | side over
//!             |  Flip (next side)  v
//!             +------------------ Runout
//!             ^                    |
//!             +--------------------+
//!                  SelectSide
//!
//!  Eject, from any state, returns to Idle.
//! ```
//!
//! | from | input | to | effects |
//! |---|---|---|---|
//! | Idle | `Load` | Cued | none |
//! | Cued | `SelectSide`, `SelectTrack` | Cued | none |
//! | `NeedleUp` | `SelectSide`, `SelectTrack` | Cued | `LogSide` (abandoned run) |
//! | Runout | `SelectSide` | Cued | none |
//! | Cued | `DropNeedle` | Playing | `PlaySide`, `ScheduleTick`, `CheckLanding` |
//! | Playing | `LiftNeedle` | `NeedleUp` | `Pause` |
//! | any | `OwedRead`, the owed side still playing | unchanged | `Pause` |
//! | `NeedleUp` | `DropNeedle` | Playing | `PlaySide`, `ScheduleTick`, `CheckLanding` |
//! | Playing | `RequestReturned` | Playing | none (the bounds count from here) |
//! | Playing | `Landed`, right track | Playing | none |
//! | Playing | `Landed`, cannot tell yet | Playing | `CheckLanding` |
//! | Playing | `Landed`, another track of the side | Playing | `Prime`, `CheckLanding` |
//! | Playing | `Landed`, the primed track shows | Playing | `PlaySide`, `ScheduleTick`, `CheckLanding` |
//! | Playing | `Landed`, wrong again after the correction | Playing | `Mislanded` |
//! | Playing | `PrimeFailed` | Playing | none |
//! | Playing | `DeadlineReached` | Runout | `LogSide`, not completed |
//! | Playing | `Slept` | Playing | `ScheduleTick` |
//! | Playing | side over | Runout | `Pause` (only a player that still plays), `StuckAtEnd` (a player stuck at the end), `LogSide`, maybe `LogAlbumComplete` |
//! | Playing | paused in Spotify, on any track before the tail | `NeedleUp` | none |
//! | Playing | no device, failed start | `NeedleUp`, with a [`Fault`] | none |
//! | Runout | `Flip` | Cued (next side) | none |
//! | Runout | `Flip`, last side | refused | none |
//! | any | `Eject` | Idle | `Pause` and `LogSide` if a side was under way |
//! | Playing | `PutAway` | refused | none |
//! | any other | `PutAway` | Idle | those of `Eject` |
//!
//! - **`Load`** puts a record on the platter at side A, needle up. It emits no
//!   effect: opening the app, logging in or loading never starts playback.
//! - **Choosing** (`SelectSide`, `SelectTrack`) only moves the arm. It needs
//!   the needle up (cued, lifted, or resting at a runout) and never plays: the
//!   side lands cued at its first track, or the needle at the chosen track.
//!   Choosing while a side plays is refused and the side keeps playing. A
//!   choice made with the needle lifted mid-side forgets the place and reports
//!   the abandoned run.
//! - **`DropNeedle`** starts the cued side at the cued track, or resumes after
//!   a lift. Resuming is the same [`Effect::PlaySide`] at the remembered
//!   position. A drop that lands anywhere but the first track of the side is
//!   recorded as a skip.
//! - **The landing** is checked after every start (a drop, a resume, or the
//!   side sent again by a correction). The start also emits an
//!   [`Effect::CheckLanding`]: the driver reads the player after the given
//!   delay and answers with an [`Observation::Landed`]. The turntable judges
//!   the read and, when the player started another track of the side, asks for
//!   one [`Effect::Prime`] and then sends the side again; the whole schedule
//!   lives in [`Landing`] and is bounded, counting from when each request
//!   returned ([`Observation::RequestReturned`]), and the side is sent again
//!   from where the latest right read puts the primed track. A rejected priming
//!   request ([`Observation::PrimeFailed`]) and a second wrong landing
//!   ([`Effect::Mislanded`]) are accepted with no fault: the side plays on as
//!   the player started it. A lift, an eject, a pause in Spotify or a side that
//!   ends cancels the check. Nothing is read or sent for a landing unless a
//!   start asked for it, and a corrected landing is never a skip: polls are
//!   ignored while a priming request is in flight (at most 1.5 s), so the wrong
//!   track the player may still show is not read as the needle jumping ahead.
//! - **Runout** happens when the side is over. The side clock decides, and
//!   the player's report is only a guard ([`clock::read`]). A player that is
//!   not playing once the clock is in the last 2 s of the side (the tail) has
//!   stopped by itself, whatever it reports: it may name the side's first
//!   track at 0. No player, or no item while not playing, at that point is
//!   the same end and not a fault. In the tail a reading of the last track
//!   that is frozen or behind the clock does not pull the clock back: it is how
//!   the player reports its tail, not a seek. A player that still plays the
//!   last track 1.5 s past the end of the side (the grace) is stuck: it is
//!   paused and [`Effect::StuckAtEnd`] has the driver log it. A player that plays
//!   something that is not on the side (Spotify continuing past the URI list)
//!   ends the side at once. A last track that plays on the side is never a
//!   runout before the side's end: it is left to end by itself, so that Spotify
//!   lists it as played. [`Effect::Pause`] is emitted only when the player
//!   still plays: a player that stopped by itself is not paused. Runout then
//!   waits, and a player that starts again during the wait is paused again. A
//!   pause made in Spotify before the tail is a pause on any track, the last
//!   included, and never a runout.
//! - **An end nobody saw** is a runout that does not count as played through:
//!   nothing but silence from Spotify, too long after the side was last seen
//!   playing, a sleep ([`sleep::slept`]) that no later read showing the side
//!   playing makes up for, or a player that could not be read until
//!   [`Turntable::deadline`], five minutes after the side's end or after the
//!   wake if that was later. A sleep moves the clock on by the time it did not
//!   count, and a player found paused lifts the needle as usual. Reads that
//!   fail past the end are spaced out, up to 30 s apart, and at the deadline
//!   the needle rests in the runout without anything being sent.
//! - **`Flip`** turns to the next playable side, which only starts on the next
//!   explicit `DropNeedle`. A blank side is never offered: after the last
//!   playable side there is nothing to flip to and the flip is refused. The
//!   other sides stay choosable, and putting the record back is `Eject`.
//! - **Faults** (no device, Premium required, session lost, ...) lift the
//!   needle and are reported by [`Turntable::fault`] until the next command.
//!
//! # A pause that is owed
//!
//! The pause of a lift, or of an eject of a side that plays, is owed until it
//! arrives. It is kept beside the record on the platter, so that an eject or a
//! new record leaves it alone, and neither moves the other. After a failure the
//! driver reads the player at [`Turntable::owed_read_at`] and reports it as
//! [`Observation::OwedRead`]: the pause is sent again only when that read shows
//! a track of its side playing, and any other answer drops it. It waits as long
//! as Spotify asked, else 5 s and then 30 s, an hour for a quota refusal with
//! no wait. An eject brings the try forward unless Spotify asked to wait. It is
//! cancelled by a drop that reaches the player, and given up when its side
//! would have ended ([`Turntable::deadline`]). No active device owes nothing;
//! without a login or Premium it is not tried again.
//!
//! [`Turntable::unpaused`] says what became of a pause that failed, owed or
//! sent at the runout: it will be tried again, or it is given up. A runout
//! pause is given up when its wait outlasts the watch or the watch ends, and
//! there is nothing more to say of it once a read shows nothing playing or a
//! command succeeds.
//!
//! # Time
//!
//! The turntable reads no clock. Methods take a monotonic `now` (from
//! [`crate::ports::Clock`]). The position within the side is a [`SideClock`]
//! corrected by every snapshot ([`clock`]); polling slows down far from the
//! end of a side and speeds up near it ([`Turntable::next_poll_delay`]), and
//! an [`Effect::ScheduleTick`] forces a confirming poll when the clock reaches
//! the end of the side plus the grace (1.5 s), which is when a player stuck at
//! the end becomes a runout.
//!
//! The track shown ([`Turntable::position`]) is kept, not worked out from the
//! clock each time. The clock moves it on at the next start, without a read:
//! [`Turntable::next_track_at`] says when, and [`Turntable::show_track`] does
//! it. A read sets it too, except that one naming an earlier track keeps the
//! title unless it puts the clock back by more than 3 s ([`clock::fell_back`]):
//! an answer that is slow, or a little behind, does not bring the old title
//! back.
//!
//! # Heard in full
//!
//! Every runout (and every abandoned run: an eject, or a choice made with the
//! needle lifted mid-side) emits an [`Effect::LogSide`] saying whether the run
//! ran to the end of the side (`completed`) and whether it was a skip
//! (`skipped`: it started anywhere but the first track of the side, or the
//! needle jumped forward by more than 3 s in a snapshot). A pause and a resume
//! at the same place are not a skip.
//!
//! A side that completes without a skip is played through for the rest of the
//! record's stay on the platter, even if it is replayed badly afterwards. When
//! every playable side is played through, in any order, the turntable emits
//! [`Effect::LogAlbumComplete`] once. Putting the record back forgets it all.
//!
//! Each time a record is put on the platter it gets a *placement* number.
//! Both effects carry it, so the history slice can group the sides heard in one
//! stay. Persisting them is that slice's job.

pub mod clock;
mod landing;
pub mod layout;
mod machine;
mod owed;
mod record;
pub mod sleep;
mod types;

pub use clock::{Reading, RunoutCause, SideClock};
pub use landing::{
    FIRST_READ, GIVE_UP, Landing, PRIME_FIRST_READ, REREAD, RESEND_BY, Step, Verdict, landed_on,
};
pub use layout::{SideLayout, layouts};
pub use machine::Turntable;
pub use types::{Command, Effect, Fault, Observation, Position, SideListen, State, Unpaused};

#[cfg(test)]
mod tests;
