//! The runtime driver: the part of the shell that makes the turntable play.
//!
//! `elepe-core`'s [`Turntable`](elepe_core::turntable::Turntable) is a pure
//! state machine. This module owns one, executes the [`Effect`](elepe_core::turntable::Effect)s it returns
//! against a [`PlaybackPort`](elepe_core::ports::PlaybackPort), keeps its
//! timers, and tells the rest of the app what happened.
//!
//! - [`driver`] builds a [`DriverHandle`] (what commands and the UI talk to)
//!   and a [`DriverTask`] (the event loop, run on the async runtime).
//! - Nothing happens until a command arrives: the driver never plays on its
//!   own and does not poll while the turntable is idle, cued or lifted.
//! - **Polling** runs only while a side plays (and, slowly, for the five
//!   minutes a runout is watched, to pause a player that carries on; after
//!   them the driver keeps no timer). Its pace comes from the
//!   turntable ([`Turntable::next_poll_delay`](elepe_core::turntable::Turntable::next_poll_delay)):
//!   far from the end of a side it is lazy, near the end it tightens to one
//!   second, and the forced check scheduled 1.5 s after the side's expected end
//!   ([`Effect::ScheduleTick`](elepe_core::turntable::Effect)) guards the
//!   runout. A side runs out by itself: the driver pauses only a player that
//!   still plays at that point, never one that stopped on its own.
//! - **The next track**: the driver also waits for the instant the next one
//!   starts by the side's clock
//!   ([`Turntable::next_track_at`](elepe_core::turntable::Turntable::next_track_at))
//!   and then only sends the state, so the title moves on without a read,
//!   also while reads fail or are suspended. No read is planned or moved by it.
//! - **Reads and writes**: a read of the player runs in a task of its own,
//!   one at a time, so a press is never held by it. Requests that change the
//!   player are awaited in the driver's loop, in order, and the loop takes a
//!   request before an answer, and an answer before a timer. An accepted
//!   command drops the read under way and a sleep does too: the task runs to
//!   its end, so a login renewal in it is kept, but its answer is never used.
//!   A refused command keeps it, and a task that panics is a read without an
//!   answer. A read timer that comes due meanwhile waits for the slot, the
//!   forced check too.
//! - **Looks**: the window's focus asks the driver to look now
//!   ([`DriverHandle::look`]), at most once every 5 s. While a side plays or its
//!   runout is watched that is a poll, or a wait for the one under way, and it answers
//!   with the volume the poll brought. Cued, needle up, empty, past the watch
//!   or with a landing pending it reads nothing and leaves the volume to be read on its own.
//!   During the quota pause nothing is read at all. A look never starts
//!   anything, and a command that overtakes its read leaves it with nothing.
//! - **Round trip**: a snapshot describes the player when it answered, which
//!   is about halfway through the exchange, so it is handed to the turntable
//!   as of `response time - round trip / 2` ([`observed_at`]), both instants
//!   noted by the read's task.
//! - **Settle window**: the turntable ignores snapshots for 2 s after a play
//!   request returned; the driver reports the return as
//!   [`Observation::RequestReturned`](elepe_core::turntable::Observation) after
//!   each side or priming request, and otherwise only has to pass the right
//!   instant.
//! - **Landing check**: after every request that starts a side (a drop, a
//!   resume) the turntable asks for one read of the player
//!   ([`Effect::CheckLanding`](elepe_core::turntable::Effect)) to see which
//!   track plays. The driver keeps one timer for it next to the poll and the
//!   forced check, reads when it fires and hands the answer back as
//!   [`Observation::Landed`](elepe_core::turntable::Observation). The read is
//!   no poll: a failed read says nothing, and it never changes the volume, what
//!   the driver has seen or the quota pause. A right landing costs the one read
//!   and announces nothing; the turntable decides every later step.
//! - **Correcting a landing**: when the read shows another track of the side,
//!   the turntable asks for [`Effect::Prime`](elepe_core::turntable::Effect)
//!   (the player starts the album at the requested track, through
//!   [`PlaybackPort::prime`](elepe_core::ports::PlaybackPort::prime)), then
//!   reads again and sends the side's own URIs once more. That is the only
//!   correction a start gets. A prime that fails is logged and feeds
//!   `PrimeFailed`: nothing is sent again and no fault is shown. A second
//!   wrong landing is only logged
//!   ([`Effect::Mislanded`](elepe_core::turntable::Effect)) and the side plays
//!   on. A lift or an eject drops the landing timer with the landing.
//! - **Quota**: when a poll fails with `QUOTA_EXCEEDED`, adaptive polling is
//!   suspended for [`QUOTA_SUSPENSION`] (one hour). The single forced check at
//!   the expected end of the side plus the grace still runs: it is what guards
//!   the runout.
//! - **Deadline**: reads that fail after the side's end are spaced out, and
//!   five minutes after it the driver gives the side up without a read
//!   ([`Turntable::deadline`](elepe_core::turntable::Turntable::deadline)),
//!   whatever wait or quota pause is under way.
//! - **Sleep**: every time the loop wakes, the driver compares how long it
//!   waited, on both clocks, with what it planned
//!   ([`sleep::slept`](elepe_core::turntable::sleep::slept)). While a side
//!   plays it never waits more than 30 s, and such a wake sends nothing.
//! - **Handing the player back**: when a command puts the record back in its
//!   sleeve (an eject; a flip past the last side is refused), the driver calls
//!   [`PlaybackPort::release`](elepe_core::ports::PlaybackPort::release) so the
//!   adapter can restore the listener's own player settings (shuffle and
//!   repeat). A failure is only logged. The driver then announces
//!   [`Event::RecordPutBack`], after the listen of the side that was under way.
//! - **Putting away for an install**: [`DriverHandle::put_away`] ejects unless
//!   a side plays, as one request, and while its [`Hold`] is kept every command
//!   but an eject is refused. The hold is dropped with its owner, so no path
//!   leaves the turntable refusing records.
//! - **Runout pause** is retried after one second if the pause failed, so a
//!   player that continues past the side is not left running. It is sent only
//!   to a player that still plays: another item, or the last track stuck at its
//!   end (Spotify can do that with crossfade on). A stuck end is logged once, at
//!   info level, with the side's letter and no track data.
//!
//! Time is injected as a [`Clock`](elepe_core::ports::Clock). Tests use
//! [`RuntimeClock`] with Tokio's paused time, so a 20-minute side plays in
//! microseconds and every timestamp is exact.
//!
//! Two more tasks live here and never touch the player:
//!
//! - the **recorder** ([`recorder`]) turns the driver's events into the listen
//!   log, off the driver's thread of control;
//! - the **poller** ([`Poller`]) copies Spotify's recently-played into the
//!   play log at startup and every 15 minutes. It only reads, and it backs off
//!   on rate limits and an exhausted quota.
//!
//! The webview reaches the driver through the turntable commands
//! (`crate::commands::turntable`), and the driver's state changes reach the
//! webview through `crate::turntable_host`.

mod clock;
mod driver;
mod history;
mod poller;
mod view;

pub use clock::RuntimeClock;
pub use driver::{
    DriverError, DriverHandle, DriverTask, Hold, Look, PutAwayError, QUOTA_SUSPENSION, driver,
    observed_at,
};
pub use history::{Recorder, RecorderSink, RecorderTask, recorder};
pub use poller::Poller;
pub use view::{Event, EventSink, PlayerVolume, Tee, TurntableView};

#[cfg(test)]
mod tests;
