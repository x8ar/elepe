//! The box for a screen that stays blank or breaks.
//!
//! The screen says when it has been drawn and when it fails
//! ([`crate::commands::screen`]). A release copy whose window has been shown
//! waits for the first word. With none within the wait, or with a failure at
//! any time, it shows one native box, which needs no screen and no internet.
//! Closing that box closes Elepé, unless the box was for the wait and the
//! screen has arrived since. A development copy shows none: a stop in a
//! debugger or a slow build server would look the same.

#![cfg_attr(
    not(test),
    expect(dead_code, reason = "the task that drives the state comes next")
)]

use std::time::Duration;

use crate::identity::Identity;

/// The wait, in ticks of one [`TICK`] counted from the showing of the window.
/// Never under 20: a slow computer must not get a box.
const WAIT_TICKS: u32 = 20;

/// One step of the wait. The wait is counted in steps and not read from a
/// clock, so a computer that slept through it does not wake to a box.
const TICK: Duration = Duration::from_secs(1);

/// Why a box is due.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Due {
    /// The wait passed with no word from the screen.
    NotReady,
    /// The screen said that it failed.
    Failed,
}

/// What is known of the screen in this run.
#[derive(Debug, Default)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is its own fact, and they arrive in any order"
)]
struct Screen {
    armed: bool,
    ticks: u32,
    ready: bool,
    failed: bool,
    /// The one box of this run is spent.
    shown: bool,
    closing: bool,
}

impl Screen {
    /// The window is shown: a release copy starts to watch. What the screen
    /// said before this counts, so a box may be due at once.
    fn arm(&mut self, identity: Identity) -> Option<Due> {
        self.armed = identity == Identity::Release;
        self.due()
    }

    fn ready(&mut self) {
        self.ready = true;
    }

    /// A failure holds for the run, also against a "ready" that comes after.
    fn failed(&mut self) -> Option<Due> {
        self.failed = true;
        self.due()
    }

    fn tick(&mut self) -> Option<Due> {
        self.ticks = self.ticks.saturating_add(1);
        self.due()
    }

    /// Elepé is closing: from here on no box comes and none closes it.
    fn close(&mut self) {
        self.closing = true;
    }

    /// Whether another tick could still matter.
    fn waiting(&self) -> bool {
        self.armed && !self.closing && !self.shown && !self.ready && self.ticks < WAIT_TICKS
    }

    /// The box that is due now, which this spends: one per run.
    fn due(&mut self) -> Option<Due> {
        if !self.armed || self.closing || self.shown {
            return None;
        }
        let due = if self.failed {
            Due::Failed
        } else if !self.ready && self.ticks >= WAIT_TICKS {
            Due::NotReady
        } else {
            return None;
        };
        self.shown = true;
        Some(due)
    }

    /// Whether Elepé closes with its box, asked when the box is closed. It
    /// stays open only if the screen has arrived and has not failed.
    fn closes_with_box(&self) -> bool {
        self.shown && !self.closing && (self.failed || !self.ready)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::identity::Identity;

    /// An armed wait, as a release copy has it once its window is shown.
    fn armed() -> Screen {
        let mut screen = Screen::default();
        assert_eq!(screen.arm(Identity::Release), None);
        screen
    }

    /// Ticks `screen` `ticks` times and gives the boxes that came due.
    fn tick(screen: &mut Screen, ticks: u32) -> Vec<Due> {
        (0..ticks).filter_map(|_| screen.tick()).collect()
    }

    /// Never under 20 seconds, so that a slow computer gets no box.
    #[test]
    fn the_wait_is_twenty_ticks_of_one_second() {
        assert_eq!((WAIT_TICKS, TICK), (20, Duration::from_secs(1)));
    }

    #[test]
    fn no_signal_gives_one_box_at_the_end_of_the_wait_and_not_before() {
        let mut screen = armed();

        assert_eq!(tick(&mut screen, 19), []);
        assert!(screen.waiting());
        assert_eq!(screen.tick(), Some(Due::NotReady));
        assert!(!screen.waiting());
        assert_eq!(tick(&mut screen, 40), []);
    }

    #[test]
    fn ready_before_the_end_gives_no_box() {
        let mut screen = armed();
        tick(&mut screen, 19);

        screen.ready();

        assert!(!screen.waiting());
        assert_eq!(tick(&mut screen, 40), []);
    }

    #[test]
    fn closing_an_unanswered_box_closes_elepe() {
        let mut screen = armed();
        tick(&mut screen, 20);

        assert!(screen.closes_with_box());
    }

    #[test]
    fn ready_while_a_wait_box_is_open_means_stay() {
        let mut screen = armed();
        tick(&mut screen, 20);

        screen.ready();

        assert!(!screen.closes_with_box());
    }

    #[test]
    fn a_failure_gives_a_box_at_once_and_closes_also_after_ready() {
        let mut screen = armed();
        screen.ready();

        assert_eq!(screen.failed(), Some(Due::Failed));

        assert!(screen.closes_with_box());
    }

    #[test]
    fn a_failure_while_a_wait_box_is_open_means_close_and_no_second_box() {
        let mut screen = armed();
        tick(&mut screen, 20);
        screen.ready();

        assert_eq!(screen.failed(), None);

        assert!(screen.closes_with_box());
    }

    /// An effect that throws in the first commit can send both, in either
    /// order.
    #[test]
    fn a_failure_wins_over_ready_in_either_order() {
        let mut screen = armed();
        assert_eq!(screen.failed(), Some(Due::Failed));
        screen.ready();

        assert!(screen.closes_with_box());
    }

    #[test]
    fn a_failure_after_a_box_was_shown_gives_none() {
        let mut screen = armed();
        assert_eq!(screen.failed(), Some(Due::Failed));
        assert_eq!(screen.failed(), None);

        let mut late = armed();
        tick(&mut late, 20);
        late.ready();
        assert!(!late.closes_with_box());
        assert_eq!(late.failed(), None);
    }

    /// A script can fail while the app is still starting, before the wait.
    #[test]
    fn a_failure_before_the_window_is_shown_gives_its_box_when_it_is() {
        let mut screen = Screen::default();
        assert_eq!(screen.failed(), None);

        assert_eq!(screen.arm(Identity::Release), Some(Due::Failed));
    }

    #[test]
    fn ready_before_the_window_is_shown_is_kept() {
        let mut screen = Screen::default();
        screen.ready();

        screen.arm(Identity::Release);

        assert!(!screen.waiting());
        assert_eq!(tick(&mut screen, 40), []);
    }

    #[test]
    fn a_development_copy_is_never_armed() {
        let mut screen = Screen::default();

        assert_eq!(screen.arm(Identity::Development), None);

        assert!(!screen.waiting());
        assert_eq!(tick(&mut screen, 40), []);
        assert_eq!(screen.failed(), None);
    }

    #[test]
    fn once_elepe_is_closing_no_box_comes_and_none_closes_it() {
        let mut screen = armed();
        screen.close();
        assert!(!screen.waiting());
        assert_eq!(tick(&mut screen, 40), []);
        assert_eq!(screen.failed(), None);

        let mut open = armed();
        tick(&mut open, 20);
        open.close();
        assert!(!open.closes_with_box());
    }
}
