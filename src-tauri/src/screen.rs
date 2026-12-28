//! The box for a screen that stays blank or breaks.
//!
//! The screen says when it has been drawn and when it fails
//! ([`crate::commands::screen`]). A release copy whose window has been shown
//! waits for the first word. With none within the wait, or with a failure at
//! any time, it shows one native box, which needs no screen and no internet.
//! Closing that box closes Elepé, unless the box was for the wait and the
//! screen has arrived since. A development copy shows none: a stop in a
//! debugger or a slow build server would look the same. While the box is open,
//! a second launch of Elepé raises the box and not the window
//! ([`crate::instance`]).

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Manager, Runtime};

use crate::MAIN_WINDOW;
use crate::commands::preferences::PreferencesService;
use crate::identity::Identity;
use crate::start::{BoxContent, Notice};

/// The wait, in ticks of one [`TICK`] counted from the showing of the window.
/// Never under 20: a slow computer must not get a box.
const WAIT_TICKS: u32 = 20;

/// One step of the wait. The wait is counted in steps and not read from a
/// clock, so a computer that slept through it does not wake to a box.
const TICK: Duration = Duration::from_secs(1);

/// How often an open box that is not to be seen yet is looked for, and the
/// pause between two looks.
const RAISE_TRIES: u32 = 100;
const RAISE_WAIT: Duration = Duration::from_millis(50);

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
    /// From before the box can be seen until it is closed.
    box_open: bool,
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
        self.box_open = true;
        Some(due)
    }

    /// Whether Elepé closes with its box, asked when the box is closed. It
    /// stays open only if the screen has arrived and has not failed.
    fn closes_with_box(&self) -> bool {
        self.shown && !self.closing && (self.failed || !self.ready)
    }
}

/// The main window as the box needs it. It can be always on top, and it is
/// transparent: with a blank screen it would cover the box unseen.
pub trait TopWindow: Send + Sync {
    /// The listener's "always on top" choice, as it is now.
    fn chosen(&self) -> bool;
    /// Puts the window among the topmost ones or takes it out, without waiting
    /// for the main thread. A refusal is ignored.
    fn set_on_top(&self, on_top: bool);
}

/// The one window of the running app.
pub struct MainWindow<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> TopWindow for MainWindow<R> {
    fn chosen(&self) -> bool {
        self.0
            .try_state::<PreferencesService>()
            .is_some_and(|service| service.get().always_on_top)
    }

    fn set_on_top(&self, on_top: bool) {
        // Neither asks the window anything: a question would wait for the main
        // thread, and the box must not.
        if let Some(window) = self.0.get_webview_window(MAIN_WINDOW) {
            let _ = window.set_always_on_top(on_top);
        }
    }
}

/// The wait and the box of this run. A clone is the same watch.
#[derive(Clone)]
pub struct ScreenWatch {
    inner: Arc<Inner>,
}

struct Inner {
    state: Mutex<Screen>,
    notice: Arc<dyn Notice>,
    window: Arc<dyn TopWindow>,
    exit: Box<dyn Fn(i32) + Send + Sync>,
}

impl ScreenWatch {
    /// A watch that shows its box with `notice`, keeps `window` from covering
    /// it and closes Elepé with `exit`, which takes the exit code.
    pub fn new(
        notice: Arc<dyn Notice>,
        window: Arc<dyn TopWindow>,
        exit: impl Fn(i32) + Send + Sync + 'static,
    ) -> Self {
        Self {
            inner: Arc::new(Inner {
                state: Mutex::default(),
                notice,
                window,
                exit: Box::new(exit),
            }),
        }
    }

    /// The screen has been drawn.
    pub fn ready(&self) {
        self.state().ready();
    }

    /// The screen could not be drawn.
    pub fn failed(&self) {
        let due = self.state().failed();
        self.show(due);
    }

    /// Brings the open box forward, without waiting for it. False when no box
    /// is open, and then nothing is done.
    pub fn raise_box(&self) -> bool {
        if !self.state().box_open {
            return false;
        }
        // On a thread of its own: the box may not be there yet, and raising a
        // window waits for the thread that shows it.
        let watch = self.clone();
        let started = thread::Builder::new().spawn(move || {
            for _ in 0..RAISE_TRIES {
                // The lock is free again before the window is asked anything.
                let open = watch.state().box_open;
                if !open || watch.inner.notice.raise() {
                    return;
                }
                thread::sleep(RAISE_WAIT);
            }
        });
        // With no thread the box stays where it is: still no window over it.
        drop(started);
        true
    }

    /// Elepé is closing.
    pub fn closing(&self) {
        self.state().close();
    }

    /// The window of this copy, of `identity`, is shown: counts the wait from
    /// now and shows the box if it passes. Returns when there is nothing left
    /// to wait for.
    pub async fn wait(self, identity: Identity) {
        let due = self.state().arm(identity);
        self.show(due);
        while self.state().waiting() {
            tokio::time::sleep(TICK).await;
            let due = self.state().tick();
            self.show(due);
        }
    }

    fn state(&self) -> MutexGuard<'_, Screen> {
        self.inner
            .state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// Shows the box that is due, if one is. It has a thread of its own, so
    /// that the window, the music and a late "ready" go on while it is open.
    fn show(&self, due: Option<Due>) {
        let Some(due) = due else {
            return;
        };
        // A failure has its line already, from the command that told of it.
        if due == Due::NotReady {
            tracing::warn!("the screen was not ready in time");
        }
        // Sent before the box is there: a window that leaves the topmost ones
        // goes above every other window, and would go above the box too.
        self.inner.window.set_on_top(false);
        let watch = self.clone();
        let started = thread::Builder::new().spawn(move || {
            let content = BoxContent::screen_not_shown();
            watch.inner.notice.show("Elepé", &content);
            // Asked now and not before: the screen may have arrived meanwhile.
            let (closes, closing) = {
                let mut state = watch.state();
                state.box_open = false;
                (state.closes_with_box(), state.closing)
            };
            if closes {
                (watch.inner.exit)(0);
            } else if !closing {
                // Elepé stays: the window gets the choice of this moment.
                let chosen = watch.inner.window.chosen();
                watch.inner.window.set_on_top(chosen);
            }
        });
        // With no thread there is no box, and nothing else to tell.
        if started.is_err() {
            self.state().box_open = false;
        }
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
    use std::sync::{Arc, Mutex, PoisonError};
    use std::thread::{self, ThreadId};
    use std::time::Instant;

    use tokio::task::{JoinHandle, yield_now};

    use super::*;
    use crate::identity::Identity;
    use crate::instance::{Raise, come_forward};
    use crate::start::{BoxContent, Notice};
    use crate::test_log::Log;

    /// How long a test waits for a thread of its own before it gives up.
    const PATIENCE: Duration = Duration::from_secs(10);

    /// What was asked of the window, the box and the exit, in order.
    #[derive(Clone, Default)]
    struct Events(Arc<Mutex<Vec<String>>>);

    impl Events {
        fn add(&self, event: impl Into<String>) {
            self.0
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .push(event.into());
        }

        fn all(&self) -> Vec<String> {
            self.0
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .clone()
        }
    }

    /// The main window, with the listener's choice, which can change while a
    /// box is open.
    struct FakeWindow {
        events: Events,
        chosen: Arc<AtomicBool>,
    }

    impl TopWindow for FakeWindow {
        fn chosen(&self) -> bool {
            self.events.add("choice read");
            self.chosen.load(Ordering::SeqCst)
        }

        fn set_on_top(&self, on_top: bool) {
            self.events.add(format!("on top: {on_top}"));
        }
    }

    /// A box that says it was shown and stays open until the test closes it.
    struct FakeBox {
        shown: Sender<(String, String, ThreadId)>,
        closed: Mutex<Receiver<()>>,
        events: Events,
        raises: Raises,
    }

    /// The looks for an open box: how many find nothing before it is seen,
    /// and how many were made.
    #[derive(Clone, Default)]
    struct Raises {
        unseen: Arc<AtomicU32>,
        looks: Arc<AtomicU32>,
    }

    impl Notice for FakeBox {
        fn show(&self, title: &str, content: &BoxContent) {
            self.events.add("box");
            let _ = self
                .shown
                .send((title.to_owned(), content.plain(), thread::current().id()));
            let closed = self.closed.lock().unwrap_or_else(PoisonError::into_inner);
            let _ = closed.recv_timeout(PATIENCE);
        }

        fn raise(&self) -> bool {
            let look = self.raises.looks.fetch_add(1, Ordering::SeqCst);
            let seen = look >= self.raises.unseen.load(Ordering::SeqCst);
            if seen {
                self.events.add("box raised");
            }
            seen
        }
    }

    /// The main window as a second launch needs it, with what was asked of it.
    #[derive(Default)]
    struct Asked(RefCell<Vec<&'static str>>);

    impl Raise for Asked {
        fn unminimize(&self) {
            self.0.borrow_mut().push("unminimize");
        }

        fn show(&self) {
            self.0.borrow_mut().push("show");
        }

        fn set_focus(&self) {
            self.0.borrow_mut().push("set_focus");
        }
    }

    /// A watch over a fake box, window and exit.
    struct Rig {
        watch: ScreenWatch,
        shown: Receiver<(String, String, ThreadId)>,
        close: Sender<()>,
        exits: Receiver<i32>,
        events: Events,
        chosen: Arc<AtomicBool>,
        raises: Raises,
    }

    impl Rig {
        fn new() -> Self {
            let (show, shown) = channel();
            let (close, closed) = channel();
            let (exit, exits) = channel();
            let events = Events::default();
            let chosen = Arc::new(AtomicBool::new(false));
            let raises = Raises::default();
            let notice = FakeBox {
                raises: raises.clone(),
                shown: show,
                closed: Mutex::new(closed),
                events: events.clone(),
            };
            let window = FakeWindow {
                events: events.clone(),
                chosen: chosen.clone(),
            };
            let exited = events.clone();
            let watch = ScreenWatch::new(Arc::new(notice), Arc::new(window), move |code| {
                exited.add("exit");
                let _ = exit.send(code);
            });
            Self {
                watch,
                shown,
                close,
                exits,
                events,
                chosen,
                raises,
            }
        }

        /// Waits for `event`, which comes from a thread of its own.
        fn wait_for(&self, event: &str) {
            let started = Instant::now();
            while !self.events.all().iter().any(|seen| seen == event) {
                assert!(started.elapsed() < PATIENCE, "no {event}");
                thread::sleep(Duration::from_millis(10));
            }
        }

        /// Shows the window of a copy of `identity`.
        fn show_window(&self, identity: Identity) -> JoinHandle<()> {
            tokio::spawn(self.watch.clone().wait(identity))
        }

        /// The box that is on its way to the screen.
        fn open_box(&self) -> (String, String, ThreadId) {
            self.shown.recv_timeout(PATIENCE).expect("a box")
        }

        /// No box was shown, nor is one on its way.
        fn no_box(&self) -> bool {
            !self.watch.state().shown && self.shown.try_recv().is_err()
        }

        /// Every call of the exit, once all that could make one is gone.
        fn exits(self) -> Vec<i32> {
            let Self { watch, exits, .. } = self;
            drop(watch);
            let mut codes = Vec::new();
            loop {
                match exits.recv_timeout(PATIENCE) {
                    Ok(code) => codes.push(code),
                    Err(RecvTimeoutError::Disconnected) => return codes,
                    Err(RecvTimeoutError::Timeout) => panic!("a box is still open"),
                }
            }
        }
    }

    /// Lets `seconds` of the paused time pass, and half of one more.
    async fn pass(seconds: u64) {
        tokio::time::sleep(Duration::from_millis(seconds * 1_000 + 500)).await;
    }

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

    #[tokio::test(start_paused = true)]
    async fn an_unanswered_box_is_shown_at_the_end_of_the_wait_and_closes_elepe() {
        let rig = Rig::new();
        Log::listen();
        rig.show_window(Identity::Release);

        pass(19).await;
        assert!(rig.no_box());
        assert_eq!(Log::lines(), [""; 0]);
        tokio::time::sleep(Duration::from_secs(1)).await;

        let (title, text, _) = rig.open_box();
        assert_eq!(
            (title.as_str(), text),
            ("Elep\u{e9}", BoxContent::screen_not_shown().plain())
        );
        assert_eq!(
            Log::lines(),
            ["WARN elepe_lib::screen: the screen was not ready in time"]
        );
        rig.close.send(()).unwrap();
        assert_eq!(rig.exits(), [0]);
    }

    /// The box waits for a person, so it has a thread of its own, and the app
    /// still hears the screen meanwhile.
    #[tokio::test(start_paused = true)]
    async fn the_box_is_off_the_main_thread_and_a_late_ready_keeps_elepe_open() {
        let rig = Rig::new();
        rig.show_window(Identity::Release);
        pass(20).await;
        let (_, _, thread_of_box) = rig.open_box();
        assert_ne!(thread_of_box, thread::current().id());

        rig.watch.ready();
        rig.close.send(()).unwrap();

        assert_eq!(rig.exits(), [0_i32; 0]);
    }

    #[tokio::test(start_paused = true)]
    async fn a_screen_ready_in_time_gives_no_box_and_no_line() {
        let rig = Rig::new();
        Log::listen();
        let wait = rig.show_window(Identity::Release);
        pass(5).await;

        rig.watch.ready();
        pass(40).await;

        assert!(wait.is_finished());
        assert!(rig.no_box());
        assert_eq!(rig.events.all(), [""; 0]);
        assert_eq!(Log::lines(), [""; 0]);
    }

    /// Ready first, then failed, as an effect that throws in the first commit
    /// can send them.
    #[tokio::test(start_paused = true)]
    async fn a_failure_shows_one_box_and_closing_it_closes_elepe() {
        let rig = Rig::new();
        rig.show_window(Identity::Release);
        pass(2).await;
        rig.watch.ready();

        rig.watch.failed();
        rig.watch.failed();
        rig.open_box();
        rig.watch.ready();
        rig.close.send(()).unwrap();
        pass(40).await;

        assert!(rig.shown.try_recv().is_err());
        assert_eq!(rig.exits(), [0]);
    }

    #[tokio::test(start_paused = true)]
    async fn a_screen_that_failed_during_the_start_gets_its_box_with_the_window() {
        let rig = Rig::new();
        rig.watch.failed();
        assert!(rig.no_box());

        rig.show_window(Identity::Release);
        yield_now().await;

        rig.open_box();
        rig.close.send(()).unwrap();
        assert_eq!(rig.exits(), [0]);
    }

    /// A start that fails ends before the window is shown, so nothing waits.
    #[tokio::test(start_paused = true)]
    async fn a_start_that_never_showed_the_window_shows_none() {
        let rig = Rig::new();

        rig.watch.failed();
        pass(40).await;

        assert!(rig.no_box());
        assert_eq!(rig.exits(), [0_i32; 0]);
    }

    #[tokio::test(start_paused = true)]
    async fn a_development_copy_shows_no_box() {
        let rig = Rig::new();
        let wait = rig.show_window(Identity::Development);

        pass(40).await;
        rig.watch.failed();

        assert!(wait.is_finished());
        assert!(rig.no_box());
        assert_eq!(rig.exits(), [0_i32; 0]);
    }

    #[tokio::test(start_paused = true)]
    async fn closing_elepe_before_the_wait_ends_shows_no_box() {
        let rig = Rig::new();
        let wait = rig.show_window(Identity::Release);
        pass(19).await;

        rig.watch.closing();
        pass(40).await;
        rig.watch.failed();

        assert!(wait.is_finished());
        assert!(rig.no_box());
        assert_eq!(rig.exits(), [0_i32; 0]);
    }

    /// A box closed by an exit that is under way asks for no other one.
    #[tokio::test(start_paused = true)]
    async fn a_box_closed_while_elepe_closes_asks_for_no_exit() {
        let rig = Rig::new();
        rig.show_window(Identity::Release);
        pass(20).await;
        rig.open_box();

        rig.watch.closing();
        rig.close.send(()).unwrap();

        let events = rig.events.clone();
        assert_eq!(rig.exits(), [0_i32; 0]);
        assert_eq!(events.all(), ["on top: false", "box"]);
    }

    /// The window is transparent: left on top over a blank screen, it would
    /// cover the box unseen. It is lowered first, since a window that leaves
    /// the topmost ones goes above every other window. When Elepé stays open,
    /// it gets the choice of that moment, read only then.
    #[tokio::test(start_paused = true)]
    async fn the_window_is_not_on_top_while_the_box_is_open_and_is_again_after() {
        let rig = Rig::new();
        rig.show_window(Identity::Release);
        pass(20).await;
        rig.open_box();
        assert_eq!(rig.events.all(), ["on top: false", "box"]);

        rig.watch.ready();
        rig.chosen.store(true, Ordering::SeqCst);
        rig.close.send(()).unwrap();

        let events = rig.events.clone();
        assert_eq!(rig.exits(), [0_i32; 0]);
        assert_eq!(
            events.all(),
            ["on top: false", "box", "choice read", "on top: true"]
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_box_that_closes_elepe_does_not_raise_the_window_again() {
        let rig = Rig::new();
        rig.chosen.store(true, Ordering::SeqCst);
        rig.show_window(Identity::Release);
        pass(1).await;

        rig.watch.failed();
        rig.open_box();
        rig.close.send(()).unwrap();
        // The wait ends at its next tick, and lets go of the watch.
        pass(1).await;

        let events = rig.events.clone();
        assert_eq!(rig.exits(), [0]);
        assert_eq!(events.all(), ["on top: false", "box", "exit"]);
    }

    /// A computer that slept does not wake to a box.
    #[tokio::test(start_paused = true)]
    async fn a_tick_after_a_long_sleep_counts_as_one() {
        let rig = Rig::new();
        rig.show_window(Identity::Release);
        yield_now().await;

        tokio::time::advance(Duration::from_secs(3_600)).await;
        yield_now().await;

        assert_eq!(rig.watch.state().ticks, 1);
        assert!(rig.no_box());
    }

    /// The window is transparent: raised now, it would lie unseen over the
    /// box, which is the only thing that says what to do.
    #[tokio::test(start_paused = true)]
    async fn a_second_launch_while_the_box_is_open_raises_the_box_and_not_the_window() {
        let rig = Rig::new();
        rig.show_window(Identity::Release);
        pass(20).await;
        rig.open_box();
        let window = Asked::default();

        come_forward(Some(&rig.watch), Some(&window));
        rig.watch.ready();
        rig.wait_for("box raised");
        rig.close.send(()).unwrap();

        let events = rig.events.clone();
        assert_eq!(rig.exits(), [0_i32; 0]);
        assert_eq!(*window.0.borrow(), [""; 0]);
        assert_eq!(
            events.all(),
            [
                "on top: false",
                "box",
                "box raised",
                "choice read",
                "on top: false"
            ]
        );
    }

    /// The box is made on a thread of its own, so a launch can come after it
    /// is due and before it is there.
    #[tokio::test(start_paused = true)]
    async fn a_box_that_is_due_and_not_yet_seen_is_waited_for() {
        let rig = Rig::new();
        rig.raises.unseen.store(3, Ordering::SeqCst);
        rig.show_window(Identity::Release);
        pass(1).await;
        rig.watch.failed();
        let window = Asked::default();

        come_forward(Some(&rig.watch), Some(&window));
        rig.wait_for("box raised");
        rig.close.send(()).unwrap();
        pass(1).await;

        let (looks, events) = (rig.raises.looks.clone(), rig.events.clone());
        assert_eq!(rig.exits(), [0]);
        assert_eq!(*window.0.borrow(), [""; 0]);
        assert_eq!(looks.load(Ordering::SeqCst), 4);
        assert!(events.all().contains(&"box raised".to_owned()));
    }

    /// Closed before it was ever seen: nothing is left to look for.
    #[tokio::test(start_paused = true)]
    async fn a_box_closed_before_it_is_seen_is_looked_for_no_longer() {
        let rig = Rig::new();
        rig.raises.unseen.store(u32::MAX, Ordering::SeqCst);
        rig.show_window(Identity::Release);
        pass(20).await;
        rig.open_box();

        assert!(rig.watch.raise_box());
        rig.watch.ready();
        rig.close.send(()).unwrap();

        let looks = rig.raises.looks.clone();
        assert_eq!(rig.exits(), [0_i32; 0]);
        assert!(looks.load(Ordering::SeqCst) < RAISE_TRIES);
    }

    #[tokio::test(start_paused = true)]
    async fn with_no_box_open_a_second_launch_brings_the_window_forward() {
        let rig = Rig::new();
        let window = Asked::default();
        let forward = ["unminimize", "show", "set_focus"];
        let launch = || {
            window.0.borrow_mut().clear();
            come_forward(Some(&rig.watch), Some(&window));
            assert_eq!(*window.0.borrow(), forward);
        };

        // Before the window is shown, while the wait runs, and once a box was
        // closed and Elepé stayed.
        launch();
        rig.show_window(Identity::Release);
        pass(5).await;
        launch();
        pass(15).await;
        rig.open_box();
        rig.watch.ready();
        rig.close.send(()).unwrap();
        rig.wait_for("choice read");
        launch();

        assert_eq!(rig.raises.looks.load(Ordering::SeqCst), 0);
    }

    /// The body of `run()`, where nothing public shows the order of things.
    fn run_source() -> &'static str {
        let (_, run) = include_str!("lib.rs").split_once("pub fn run() {").unwrap();
        run
    }

    /// Where the one `words` of `run()` is.
    fn at(words: &str) -> usize {
        assert_eq!(run_source().matches(words).count(), 1, "{words}");
        run_source().find(words).unwrap()
    }

    /// The watch is there before the window can speak, the wait counts from
    /// the showing of the window and leaves through the normal goodbye, and a
    /// closing app is told before the put-back, which takes seconds.
    #[test]
    fn the_app_arms_the_wait_once_the_window_is_shown_and_ends_it_first() {
        let managed = at("app.manage(ScreenWatch::new(");
        let window = at("main_window(app.handle())");
        let shown = at("start::window_shown();");
        // The wait itself is in the helper that is called here.
        let wait = at("start_timers(app.handle(), identity);");
        at(".wait(identity)");
        let closing = at(".closing();");
        let put_back = at("put_back_for_exit()");

        assert!(managed < window && shown < wait && closing < put_back);
        at("move |code| handle.exit(code)");
        at("MainWindow(app.handle().clone())");
        assert!(!run_source().contains("process::exit"));
    }
}
