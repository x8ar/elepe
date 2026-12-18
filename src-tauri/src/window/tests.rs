//! The scale rule and the order of the window calls, against a fake window
//! that records them: no Tauri runtime or display needed.

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::Arc;

use super::{
    AlwaysOnTop, BASE_HEIGHT, BASE_WIDTH, Fit, FitWindow, MAX_SCALE, Rect, Surface, WindowSizing,
    multiples_that_fit, open, pick_scale, position_inside, scale_for, zoom_for,
};

#[derive(Debug, Clone, Copy, PartialEq)]
enum Call {
    Position(i32, i32),
    Size(u32, u32),
    Zoom(f64),
    Show,
    Pin(bool),
}

/// A window on a monitor with a given work area and scale factor.
struct FakeWindow {
    work_area: Cell<Option<(u32, u32)>>,
    scale_factor: Cell<f64>,
    /// Where the window is; none means the fake cannot say, so it is never moved.
    position: Cell<Option<(i32, i32)>>,
    /// The top left of the work area (a second monitor can be left of or above 0, 0).
    origin: Cell<(i32, i32)>,
    /// The inner size the window reports; none means the fake cannot say.
    inner: Cell<Option<(u32, u32)>>,
    calls: RefCell<Vec<Call>>,
    /// The fit this window belongs to. Every call checks that the fit's lock
    /// is free, because Windows fires `Resized` and `Moved` inside the calls
    /// and those events take the same lock.
    fit: RefCell<Option<Rc<Fit>>>,
}

impl FakeWindow {
    fn on(work_area: (u32, u32), scale_factor: f64) -> Self {
        Self {
            work_area: Cell::new(Some(work_area)),
            scale_factor: Cell::new(scale_factor),
            position: Cell::new(None),
            origin: Cell::new((0, 0)),
            inner: Cell::new(None),
            calls: RefCell::default(),
            fit: RefCell::default(),
        }
    }

    fn record(&self, call: Call) {
        if let Some(fit) = &*self.fit.borrow() {
            assert!(
                fit.state.try_lock().is_ok(),
                "{call:?} was made while the fit's lock was held"
            );
        }
        self.calls.borrow_mut().push(call);
    }

    fn calls(&self) -> Vec<Call> {
        self.calls.borrow().clone()
    }

    fn clear(&self) {
        self.calls.borrow_mut().clear();
    }
}

impl AlwaysOnTop for FakeWindow {
    fn set_always_on_top(&self, on_top: bool) -> Result<(), String> {
        self.calls.borrow_mut().push(Call::Pin(on_top));
        Ok(())
    }
}

impl Surface for FakeWindow {
    fn work_area(&self) -> Option<(u32, u32)> {
        self.work_area.get()
    }
    fn scale_factor(&self) -> f64 {
        self.scale_factor.get()
    }
    fn position(&self) -> Option<(i32, i32)> {
        self.position.get()
    }
    fn work_rect(&self) -> Option<Rect> {
        let (x, y) = self.origin.get();
        self.work_area.get().map(|(width, height)| Rect {
            x,
            y,
            width,
            height,
        })
    }
    fn set_position(&self, x: i32, y: i32) {
        self.record(Call::Position(x, y));
        self.position.set(Some((x, y)));
    }
    fn inner_size(&self) -> Option<(u32, u32)> {
        self.inner.get()
    }
    fn set_inner_size(&self, width: u32, height: u32) {
        self.record(Call::Size(width, height));
    }
    fn set_zoom(&self, zoom: f64) {
        self.record(Call::Zoom(zoom));
    }
    fn show(&self) {
        self.calls.borrow_mut().push(Call::Show);
    }
}

#[test]
fn the_scale_is_the_largest_whole_multiple_that_fits_the_work_area() {
    // 1920 x 1080 minus the task bar: height decides (1040 / 300 = 3).
    assert_eq!(pick_scale(1920, 1040), 3);
    // 1366 x 768: 728 / 300 = 2.
    assert_eq!(pick_scale(1366, 728), 2);
    // Width decides when the screen is narrow and tall.
    assert_eq!(pick_scale(450, 1400), 2);
    // Exactly one multiple fits, not one pixel less.
    assert_eq!(pick_scale(600, 900), 3);
    assert_eq!(pick_scale(599, 900), 2);
}

#[test]
fn the_scale_never_drops_below_one_and_stops_at_the_cap() {
    // A display that fits only the base size, and a work area of nothing.
    assert_eq!(pick_scale(250, 350), 1);
    assert_eq!(pick_scale(199, 299), 1);
    assert_eq!(pick_scale(0, 0), 1);
    // 2560 x 1440 and 3840 x 2160 (the 125% and 150% work areas of today's
    // laptops and monitors) fit more than the cap.
    assert_eq!(pick_scale(2560, 1400), 4);
    assert_eq!(pick_scale(3840, 2100), MAX_SCALE);
    assert_eq!(MAX_SCALE, 4);
}

#[test]
fn placing_sets_the_size_then_the_zoom_and_shows_last() {
    let window = FakeWindow::on((1920, 1040), 1.25);
    let fit = Fit::default();

    fit.place(&window);

    assert_eq!(
        window.calls(),
        [
            Call::Size(BASE_WIDTH * 3, BASE_HEIGHT * 3),
            Call::Zoom(0.8),
            Call::Show
        ]
    );
}

#[test]
fn placing_on_a_small_display_is_one_to_one() {
    let window = FakeWindow::on((250, 350), 1.0);

    Fit::default().place(&window);

    assert_eq!(
        window.calls(),
        [Call::Size(200, 300), Call::Zoom(1.0), Call::Show]
    );
}

#[test]
fn placing_without_a_monitor_falls_back_to_one_to_one() {
    let window = FakeWindow::on((0, 0), 1.5);
    window.work_area.set(None);

    Fit::default().place(&window);

    assert_eq!(
        window.calls(),
        [Call::Size(200, 300), Call::Zoom(1.0 / 1.5), Call::Show]
    );
}

/// The 5.18 spike: Windows answers a scale change by resizing the window to
/// its own suggested rectangle after the handler returned (760 x 900 became
/// 952 x 1127 at 125%). The size has to be put back after that resize.
#[test]
fn the_size_is_put_back_after_windows_resizes_for_the_new_scale() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    let fit = Fit::default();
    fit.place(&window);
    window.clear();

    // The window moves to a 150% monitor: the zoom follows at once and the
    // size is left alone, because the handler runs before Windows resizes.
    window.scale_factor.set(1.5);
    fit.scale_factor_changed(&window, 1.5);
    assert_eq!(window.calls(), [Call::Zoom(1.0 / 1.5)]);

    // Windows' own resize arrives afterwards; the zoom is put on again and
    // the size is applied.
    fit.resized(&window, 900, 1350);
    assert_eq!(
        window.calls(),
        [
            Call::Zoom(1.0 / 1.5),
            Call::Zoom(1.0 / 1.5),
            Call::Size(600, 900)
        ]
    );

    // The resize our own call causes needs no size call. A later resize to
    // another size is put back too (R5-14: the window is not resizable).
    window.clear();
    fit.resized(&window, 600, 900);
    assert_eq!(window.calls(), [Call::Zoom(1.0 / 1.5)]);
    window.clear();
    fit.resized(&window, 900, 1350);
    assert_eq!(
        window.calls(),
        [Call::Zoom(1.0 / 1.5), Call::Size(600, 900)]
    );
}

#[test]
fn a_new_monitor_with_a_smaller_work_area_picks_a_smaller_scale() {
    let window = FakeWindow::on((2560, 1400), 1.0);
    let fit = Fit::default();
    fit.place(&window);
    assert_eq!(window.calls()[0], Call::Size(800, 1200));
    window.clear();

    window.work_area.set(Some((1366, 728)));
    window.scale_factor.set(1.25);
    fit.scale_factor_changed(&window, 1.25);
    fit.resized(&window, 1000, 1500);

    assert_eq!(
        window.calls(),
        [Call::Zoom(0.8), Call::Zoom(0.8), Call::Size(400, 600)]
    );
}

#[test]
fn a_resize_that_already_matches_needs_no_size_call() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    let fit = Fit::default();
    fit.place(&window);
    window.clear();

    fit.scale_factor_changed(&window, 1.0);
    fit.resized(&window, 600, 900);

    assert_eq!(window.calls(), [Call::Zoom(1.0), Call::Zoom(1.0)]);
}

/// R5-14: the window is not resizable, so any inner size but the target is
/// wrong. Windows' resize can reach the handler before the scale-change event
/// (or without one), so the size is put back whatever the order.
#[test]
fn a_resize_that_arrives_before_the_scale_change_event_is_put_back() {
    let (window, fit) = placed((1920, 1040), Some(2));

    // 100% -> 125%: Windows' suggested size (500 x 750) arrives first.
    window.scale_factor.set(1.25);
    fit.resized(&window, 500, 750);
    assert_eq!(window.calls(), [Call::Zoom(0.8), Call::Size(400, 600)]);
    window.clear();

    // The scale-change event follows, and then the resize of our own call.
    fit.scale_factor_changed(&window, 1.25);
    fit.resized(&window, 400, 600);
    assert_eq!(window.calls(), [Call::Zoom(0.8), Call::Zoom(0.8)]);
    window.clear();

    // Windows' own resize after the event is put back as well.
    fit.resized(&window, 500, 750);
    assert_eq!(window.calls(), [Call::Zoom(0.8), Call::Size(400, 600)]);
}

#[test]
fn a_resize_that_arrives_after_the_scale_change_event_is_put_back() {
    let (window, fit) = placed((1920, 1040), Some(2));

    window.scale_factor.set(1.25);
    fit.scale_factor_changed(&window, 1.25);
    fit.resized(&window, 500, 750);

    assert_eq!(
        window.calls(),
        [Call::Zoom(0.8), Call::Zoom(0.8), Call::Size(400, 600)]
    );
}

#[test]
fn an_off_size_with_no_scale_change_pending_is_put_back() {
    let (window, fit) = placed((1920, 1040), Some(2));

    fit.resized(&window, 500, 750);

    assert_eq!(window.calls(), [Call::Zoom(1.0), Call::Size(400, 600)]);
}

#[test]
fn the_same_off_size_twice_in_a_row_is_answered_once() {
    let (window, fit) = placed((1920, 1040), Some(2));

    // A window manager that refuses the size keeps reporting the same one.
    fit.resized(&window, 500, 750);
    fit.resized(&window, 500, 750);
    fit.resized(&window, 500, 750);

    assert_eq!(
        window.calls(),
        [
            Call::Zoom(1.0),
            Call::Size(400, 600),
            Call::Zoom(1.0),
            Call::Zoom(1.0)
        ]
    );
}

#[test]
fn another_off_size_is_answered_and_reaching_the_target_clears_the_guard() {
    let (window, fit) = placed((1920, 1040), Some(2));

    fit.resized(&window, 500, 750);
    fit.resized(&window, 520, 780);
    fit.resized(&window, 400, 600);
    fit.resized(&window, 500, 750);

    let sizes: Vec<Call> = window
        .calls()
        .into_iter()
        .filter(|call| matches!(call, Call::Size(..)))
        .collect();
    assert_eq!(
        sizes,
        [
            Call::Size(400, 600),
            Call::Size(400, 600),
            Call::Size(400, 600)
        ]
    );
}

/// The refused size must not lock the window out of the next scale change: the
/// event after it starts over.
#[test]
fn a_scale_change_event_clears_the_guard() {
    let (window, fit) = placed((1920, 1040), Some(2));
    fit.resized(&window, 500, 750);
    window.clear();

    window.scale_factor.set(1.25);
    fit.scale_factor_changed(&window, 1.25);
    fit.resized(&window, 500, 750);

    assert_eq!(
        window.calls(),
        [Call::Zoom(0.8), Call::Zoom(0.8), Call::Size(400, 600)]
    );
}

#[test]
fn a_scale_change_that_finds_the_window_off_its_target_puts_it_back_at_once() {
    let (window, fit) = placed((1920, 1040), Some(2));

    // Windows' resize came first and the window still reports its size.
    window.scale_factor.set(1.25);
    window.inner.set(Some((500, 750)));
    fit.scale_factor_changed(&window, 1.25);

    assert_eq!(window.calls(), [Call::Zoom(0.8), Call::Size(400, 600)]);
}

#[test]
fn a_scale_change_that_finds_the_window_on_its_target_waits_for_nothing() {
    let (window, fit) = placed((1920, 1040), Some(2));

    window.scale_factor.set(1.25);
    window.inner.set(Some((400, 600)));
    fit.scale_factor_changed(&window, 1.25);
    assert_eq!(window.calls(), [Call::Zoom(0.8)]);
    window.clear();

    // Nothing is owed, so a re-fit is not held back.
    window.work_area.set(Some((2560, 1400)));
    fit.choose(&window, None);
    assert_eq!(window.calls(), [Call::Size(800, 1200), Call::Zoom(0.8)]);
}

#[test]
fn the_focus_re_fit_puts_an_off_target_window_back() {
    let (window, fit) = placed((1920, 1040), Some(2));

    window.inner.set(Some((500, 750)));
    fit.refit(&window);

    assert_eq!(window.calls(), [Call::Size(400, 600), Call::Zoom(1.0)]);
}

#[test]
fn the_move_re_fit_puts_an_off_target_window_back_once() {
    let (window, fit) = placed((1920, 1040), Some(2));

    // A drag fires `Moved` many times; a window that stays off is answered once.
    window.inner.set(Some((500, 750)));
    fit.moved(&window);
    fit.moved(&window);
    fit.refit(&window);

    assert_eq!(window.calls(), [Call::Size(400, 600), Call::Zoom(1.0)]);

    // Once it was on its target the guard is clear for the next time.
    window.inner.set(Some((400, 600)));
    fit.resized(&window, 400, 600);
    window.clear();
    window.inner.set(Some((500, 750)));
    fit.refit(&window);
    assert_eq!(window.calls(), [Call::Size(400, 600), Call::Zoom(1.0)]);
}

#[test]
fn a_window_on_its_target_or_of_unknown_size_is_not_resized_by_a_re_fit() {
    let (window, fit) = placed((1920, 1040), Some(2));

    window.inner.set(Some((400, 600)));
    fit.refit(&window);
    fit.moved(&window);
    window.inner.set(None);
    fit.refit(&window);

    assert_eq!(window.calls(), []);
}

#[test]
fn a_re_fit_leaves_a_minimised_or_waiting_window_alone() {
    let (window, fit) = placed((1920, 1040), Some(2));
    window.inner.set(Some((500, 750)));

    // Minimised: the size it reports is empty or not to be trusted.
    fit.resized(&window, 0, 0);
    window.clear();
    fit.refit(&window);
    fit.moved(&window);
    assert_eq!(window.calls(), []);

    // A scale change that still waits for Windows' resize is not fought twice.
    let (window, fit) = placed((1920, 1040), Some(2));
    fit.scale_factor_changed(&window, 1.0);
    window.clear();
    window.inner.set(Some((500, 750)));
    fit.refit(&window);
    fit.moved(&window);
    assert_eq!(window.calls(), []);
}

#[test]
fn an_off_target_re_fit_moves_the_window_inside_before_the_size() {
    let (window, fit) = placed((1920, 1040), Some(3));
    window.position.set(Some((1500, 800)));

    window.inner.set(Some((750, 1125)));
    fit.refit(&window);

    assert_eq!(
        window.calls(),
        [
            Call::Position(1320, 140),
            Call::Size(600, 900),
            Call::Zoom(1.0)
        ]
    );
}

/// Windows fires `Resized` inside the calls, so none may be made with the
/// lock held, including the ones R5-14 added.
#[test]
fn the_size_calls_of_the_put_back_do_not_hold_the_lock() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    let fit = Rc::new(Fit::new(Some(2)));
    *window.fit.borrow_mut() = Some(fit.clone());
    window.position.set(Some((1500, 800)));
    fit.place(&window);

    window.inner.set(Some((500, 750)));
    fit.scale_factor_changed(&window, 1.25);
    fit.resized(&window, 500, 750);
    fit.resized(&window, 520, 780);
    fit.refit(&window);
    fit.moved(&window);

    assert!(
        window.calls().contains(&Call::Size(400, 600)),
        "{:?}",
        window.calls()
    );
}

#[test]
fn a_minimised_window_is_left_alone() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    let fit = Fit::default();
    fit.place(&window);
    window.scale_factor.set(1.25);
    fit.scale_factor_changed(&window, 1.25);
    window.clear();

    // Windows reports an empty size while the window is minimised.
    fit.resized(&window, 0, 0);
    assert_eq!(window.calls(), []);

    // The restore brings the real size, which is then put right.
    fit.resized(&window, 750, 1125);
    assert_eq!(window.calls(), [Call::Zoom(0.8), Call::Size(600, 900)]);
}

#[test]
fn a_resize_before_any_placement_is_ignored() {
    let window = FakeWindow::on((1920, 1040), 1.0);

    Fit::default().resized(&window, 800, 600);

    assert_eq!(window.calls(), []);
}

#[test]
fn the_zoom_to_apply_is_one_over_the_scale_factor() {
    assert_eq!(zoom_for(1.0), 1.0);
    assert_eq!(zoom_for(1.25), 0.8);
    assert_eq!(zoom_for(1.5), 1.0 / 1.5);
    assert_eq!(zoom_for(2.0), 0.5);
}

/// A factor the OS cannot have reported (it is unreliable while the window is
/// being minimised) must never zoom the page to nothing or to infinity.
#[test]
fn a_scale_factor_that_cannot_be_right_leaves_the_page_unzoomed() {
    for factor in [0.0, -1.25, f64::NAN, f64::INFINITY] {
        assert_eq!(zoom_for(factor), 1.0, "factor {factor}");
    }
}

/// F31: `WebView2` does not keep the zoom across a minimise or a monitor change,
/// and the shell cannot see that it was lost, so a resize puts it on again even
/// when it is the value applied last.
#[test]
fn a_non_zero_resized_re_applies_the_zoom() {
    let window = FakeWindow::on((1920, 1040), 1.25);
    let fit = Fit::default();
    fit.place(&window);
    window.clear();

    fit.resized(&window, 600, 900);
    fit.resized(&window, 600, 900);

    assert_eq!(window.calls(), [Call::Zoom(0.8), Call::Zoom(0.8)]);
}

#[test]
fn a_zero_size_resized_does_not_touch_the_zoom() {
    let window = FakeWindow::on((1920, 1040), 1.25);
    let fit = Fit::default();
    fit.place(&window);
    window.clear();
    // The factor read while minimised is not to be trusted.
    window.scale_factor.set(1.0);

    fit.resized(&window, 0, 0);
    fit.resized(&window, 0, 900);
    fit.resized(&window, 600, 0);

    assert_eq!(window.calls(), []);
}

#[test]
fn a_restore_after_a_minimise_re_applies_the_zoom() {
    let window = FakeWindow::on((1920, 1040), 1.25);
    let fit = Fit::default();
    fit.place(&window);
    window.clear();

    fit.resized(&window, 0, 0);
    assert_eq!(window.calls(), []);
    fit.resized(&window, 600, 900);

    assert_eq!(window.calls(), [Call::Zoom(0.8)]);
}

#[test]
fn moved_re_applies_the_zoom() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    let fit = Fit::default();
    fit.place(&window);
    window.clear();

    // The window was dragged to a 125% monitor.
    window.scale_factor.set(1.25);
    fit.moved(&window);

    assert_eq!(window.calls(), [Call::Zoom(0.8)]);
}

/// A drag fires `Moved` at the rate of the mouse; the webview is only asked
/// when the zoom is not what was applied last.
#[test]
fn moved_skips_the_webview_call_when_the_zoom_is_the_last_one_applied() {
    let window = FakeWindow::on((1920, 1040), 1.25);
    let fit = Fit::default();
    fit.place(&window);
    window.clear();

    for _ in 0..3 {
        fit.moved(&window);
    }
    assert_eq!(window.calls(), []);

    window.scale_factor.set(1.5);
    fit.moved(&window);
    fit.moved(&window);
    assert_eq!(window.calls(), [Call::Zoom(1.0 / 1.5)]);
}

/// What a resize or a scale change applied counts as "the last one applied" for
/// a move, and a resize after a move is never skipped.
#[test]
fn every_zoom_that_is_applied_is_remembered_for_moved() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    let fit = Fit::default();
    fit.place(&window);
    window.scale_factor.set(1.25);
    fit.resized(&window, 600, 900);
    window.clear();

    fit.moved(&window);
    assert_eq!(window.calls(), []);
    fit.resized(&window, 600, 900);

    assert_eq!(window.calls(), [Call::Zoom(0.8)]);
}

/// Windows parks a minimised window far off screen, which fires `Moved` while
/// the factor is not to be trusted.
#[test]
fn moved_while_minimised_leaves_the_zoom_alone_until_the_restore() {
    let window = FakeWindow::on((1920, 1040), 1.25);
    let fit = Fit::default();
    fit.place(&window);
    window.clear();

    fit.resized(&window, 0, 0);
    window.scale_factor.set(1.0);
    fit.moved(&window);
    assert_eq!(window.calls(), []);

    window.scale_factor.set(1.25);
    fit.resized(&window, 600, 900);
    assert_eq!(window.calls(), [Call::Zoom(0.8)]);
    window.clear();
    fit.moved(&window);
    assert_eq!(window.calls(), []);
}

#[test]
fn a_move_before_any_placement_is_ignored() {
    let window = FakeWindow::on((1920, 1040), 1.25);

    Fit::default().moved(&window);

    assert_eq!(window.calls(), []);
}

/// A resolution change at one scale factor fires no scale-change event, and
/// Tauri has no display-change event either (the `WindowEvent` list of tauri
/// 2.11 has none), so the next focus or move is when the window looks again.
#[test]
fn a_work_area_that_grows_at_the_same_factor_re_fits_on_focus_to_the_larger_n() {
    let window = FakeWindow::on((1366, 728), 1.0);
    let fit = Fit::default();
    fit.place(&window);
    assert_eq!(window.calls()[0], Call::Size(400, 600));
    window.clear();

    window.work_area.set(Some((1920, 1040)));
    fit.refit(&window);

    assert_eq!(window.calls(), [Call::Size(600, 900), Call::Zoom(1.0)]);
}

#[test]
fn a_work_area_that_shrinks_re_fits_on_move() {
    let window = FakeWindow::on((1920, 1040), 1.25);
    let fit = Fit::default();
    fit.place(&window);
    window.clear();

    window.work_area.set(Some((1366, 728)));
    fit.moved(&window);

    assert_eq!(window.calls(), [Call::Size(400, 600), Call::Zoom(0.8)]);
}

/// The target the refit stores is the one a later resize is held to.
#[test]
fn a_refit_stores_its_target_so_the_next_resize_matches_it() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    let fit = Fit::default();
    fit.place(&window);
    window.work_area.set(Some((1366, 728)));
    fit.refit(&window);
    window.clear();

    fit.refit(&window);
    fit.scale_factor_changed(&window, 1.0);
    fit.resized(&window, 400, 600);

    assert_eq!(
        window.calls(),
        [Call::Zoom(1.0), Call::Zoom(1.0)],
        "the stored target is 2x, so a 2x resize is already right"
    );
}

#[test]
fn no_size_call_when_n_is_unchanged() {
    let window = FakeWindow::on((1920, 1040), 1.25);
    let fit = Fit::default();
    fit.place(&window);
    window.clear();

    // A slightly different work area (a task bar that grew) with the same N.
    window.work_area.set(Some((1920, 960)));
    fit.refit(&window);
    fit.refit(&window);
    fit.moved(&window);

    assert_eq!(window.calls(), []);
}

#[test]
fn no_refit_before_a_placement() {
    let window = FakeWindow::on((1920, 1040), 1.0);

    Fit::default().refit(&window);

    assert_eq!(window.calls(), []);
}

#[test]
fn no_refit_while_minimised() {
    let window = FakeWindow::on((1366, 728), 1.0);
    let fit = Fit::default();
    fit.place(&window);
    fit.resized(&window, 0, 0);
    window.clear();

    window.work_area.set(Some((1920, 1040)));
    fit.refit(&window);
    assert_eq!(window.calls(), []);

    // The restore brings a size, and the next focus fits it.
    fit.resized(&window, 400, 600);
    window.clear();
    fit.refit(&window);
    assert_eq!(window.calls(), [Call::Size(600, 900), Call::Zoom(1.0)]);
}

#[test]
fn no_refit_while_a_scale_change_awaits_its_resize() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    let fit = Fit::default();
    fit.place(&window);
    window.scale_factor.set(1.25);
    fit.scale_factor_changed(&window, 1.25);
    window.clear();

    window.work_area.set(Some((1366, 728)));
    fit.refit(&window);
    fit.moved(&window);

    assert_eq!(window.calls(), []);
}

/// The saved always-on-top choice has to be in force before the window shows,
/// or a pinned window would appear and then jump above the others.
#[test]
fn a_saved_pin_is_applied_before_the_window_is_sized_and_shown() {
    let window = FakeWindow::on((1920, 1040), 1.0);

    open(&window, &Fit::default(), true);

    assert_eq!(
        window.calls(),
        [
            Call::Pin(true),
            Call::Size(600, 900),
            Call::Zoom(1.0),
            Call::Show
        ]
    );
}

#[test]
fn an_unpinned_window_is_unpinned_explicitly_before_it_shows() {
    let window = FakeWindow::on((250, 350), 1.25);

    open(&window, &Fit::default(), false);

    assert_eq!(
        window.calls(),
        [
            Call::Pin(false),
            Call::Size(200, 300),
            Call::Zoom(0.8),
            Call::Show
        ]
    );
}

fn placed(work_area: (u32, u32), choice: Option<u32>) -> (FakeWindow, Fit) {
    let window = FakeWindow::on(work_area, 1.0);
    let fit = Fit::new(choice);
    fit.place(&window);
    window.clear();
    (window, fit)
}

#[test]
fn the_multiples_that_fit_are_listed_largest_first_from_2x_to_the_largest_that_fits() {
    assert_eq!(multiples_that_fit(2560, 1400), [4, 3, 2]);
    assert_eq!(multiples_that_fit(1920, 1040), [3, 2]);
    assert_eq!(multiples_that_fit(1366, 728), [2]);
    assert_eq!(multiples_that_fit(3840, 2100), [4, 3, 2], "stops at 4x");
}

#[test]
fn only_1x_fitting_or_no_monitor_offers_none() {
    assert_eq!(multiples_that_fit(250, 350), Vec::<u32>::new());
    assert_eq!(multiples_that_fit(0, 0), Vec::<u32>::new());
    let window = FakeWindow::on((1920, 1040), 1.0);
    window.work_area.set(None);
    assert_eq!(Fit::multiples(&window), Vec::<u32>::new());
}

#[test]
fn the_fit_lists_what_fits_the_window_s_own_monitor() {
    let window = FakeWindow::on((1920, 1040), 1.0);

    assert_eq!(Fit::multiples(&window), [3, 2]);
}

#[test]
fn the_scale_is_the_smaller_of_the_choice_and_the_largest_that_fits() {
    assert_eq!(scale_for(None, 3), 3, "no choice is the largest");
    assert_eq!(scale_for(Some(4), 3), 3);
    assert_eq!(scale_for(Some(2), 3), 2);
    assert_eq!(scale_for(Some(3), 3), 3);
    assert_eq!(scale_for(Some(2), 1), 1, "any choice on a 1x display is 1x");
    assert_eq!(scale_for(None, 1), 1);
}

#[test]
fn placing_with_a_saved_choice_sizes_the_window_to_it() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    let fit = Fit::new(Some(2));

    fit.place(&window);

    assert_eq!(
        window.calls(),
        [Call::Size(400, 600), Call::Zoom(1.0), Call::Show]
    );
    assert_eq!(fit.choice(), Some(2));
}

#[test]
fn a_choice_made_after_placing_sizes_the_window_puts_the_zoom_on_again_and_stores_the_target() {
    let (window, fit) = placed((1920, 1040), None);

    fit.choose(&window, Some(2));

    assert_eq!(window.calls(), [Call::Size(400, 600), Call::Zoom(1.0)]);
    assert_eq!(fit.choice(), Some(2));
    window.clear();
    fit.refit(&window);
    fit.resized(&window, 400, 600);
    assert_eq!(
        window.calls(),
        [Call::Zoom(1.0)],
        "the stored target is 2x, so the next refit and resize make no size call"
    );
}

#[test]
fn a_choice_that_is_the_size_already_shown_makes_no_size_call() {
    let (window, fit) = placed((1366, 728), None);

    fit.choose(&window, Some(2));
    fit.choose(&window, None);

    assert_eq!(window.calls(), []);
    assert_eq!(fit.choice(), None);
}

#[test]
fn a_choice_larger_than_anything_that_fits_is_kept_and_the_largest_that_fits_is_shown() {
    let (window, fit) = placed((1366, 728), None);

    fit.choose(&window, Some(4));

    assert_eq!(window.calls(), []);
    assert_eq!(fit.choice(), Some(4));
}

/// R2-5's deferred live check, as a unit test: the choice outlives a smaller
/// monitor and comes back with the larger one.
#[test]
fn a_smaller_monitor_shrinks_the_window_and_keeps_the_choice_a_larger_one_brings_it_back() {
    let (window, fit) = placed((2560, 1400), Some(4));
    fit.refit(&window);
    assert_eq!(window.calls(), []);

    window.work_area.set(Some((1366, 728)));
    fit.refit(&window);
    assert_eq!(window.calls(), [Call::Size(400, 600), Call::Zoom(1.0)]);
    assert_eq!(fit.choice(), Some(4));
    window.clear();

    window.work_area.set(Some((2560, 1400)));
    fit.refit(&window);
    assert_eq!(window.calls(), [Call::Size(800, 1200), Call::Zoom(1.0)]);
    assert_eq!(fit.choice(), Some(4));
}

#[test]
fn a_choice_made_before_the_first_placement_is_only_stored_and_place_uses_it() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    let fit = Fit::default();

    fit.choose(&window, Some(2));
    assert_eq!(window.calls(), []);
    assert_eq!(fit.choice(), Some(2));

    fit.place(&window);
    assert_eq!(
        window.calls(),
        [Call::Size(400, 600), Call::Zoom(1.0), Call::Show]
    );
}

#[test]
fn a_choice_made_while_minimised_is_stored_and_the_next_refit_applies_it() {
    let (window, fit) = placed((1920, 1040), None);
    fit.resized(&window, 0, 0);

    fit.choose(&window, Some(2));
    assert_eq!(window.calls(), []);
    assert_eq!(fit.choice(), Some(2));

    fit.resized(&window, 600, 900);
    window.clear();
    fit.refit(&window);
    assert_eq!(window.calls(), [Call::Size(400, 600), Call::Zoom(1.0)]);
}

#[test]
fn a_choice_made_while_a_scale_change_awaits_its_resize_changes_the_size_that_resize_is_put_back_to()
 {
    let (window, fit) = placed((1920, 1040), None);
    window.scale_factor.set(1.25);
    fit.scale_factor_changed(&window, 1.25);
    window.clear();

    fit.choose(&window, Some(2));
    assert_eq!(
        window.calls(),
        [],
        "the resize that follows does the sizing"
    );

    fit.resized(&window, 750, 1125);
    assert_eq!(window.calls(), [Call::Zoom(0.8), Call::Size(400, 600)]);
}

#[test]
fn a_scale_change_keeps_the_choice_in_its_new_target() {
    let (window, fit) = placed((2560, 1400), Some(2));
    window.scale_factor.set(1.25);
    fit.scale_factor_changed(&window, 1.25);
    window.clear();

    fit.resized(&window, 1000, 1500);

    assert_eq!(window.calls(), [Call::Zoom(0.8), Call::Size(400, 600)]);
}

/// Windows fires `Resized` inside `set_size` and the handler takes the fit's
/// lock, so no call to the window may be made with the lock held.
#[test]
fn a_size_call_that_re_enters_the_fit_does_not_deadlock() {
    let window = FakeWindow::on((2560, 1400), 1.0);
    let fit = Rc::new(Fit::default());
    *window.fit.borrow_mut() = Some(fit.clone());

    window.position.set(Some((2000, 500)));
    fit.place(&window);
    fit.choose(&window, Some(2));
    fit.choose(&window, None);
    window.work_area.set(Some((1366, 728)));
    fit.refit(&window);
    window.scale_factor.set(1.25);
    fit.scale_factor_changed(&window, 1.25);
    fit.resized(&window, 1000, 1500);
    fit.moved(&window);

    assert!(window.calls().len() > 4, "{:?}", window.calls());
}

/// The fake window shared between the test and the sizing under test.
struct Shared(Rc<FakeWindow>);

impl Surface for Shared {
    fn work_area(&self) -> Option<(u32, u32)> {
        self.0.work_area()
    }
    fn scale_factor(&self) -> f64 {
        self.0.scale_factor()
    }
    fn position(&self) -> Option<(i32, i32)> {
        self.0.position()
    }
    fn work_rect(&self) -> Option<Rect> {
        self.0.work_rect()
    }
    fn set_position(&self, x: i32, y: i32) {
        self.0.set_position(x, y);
    }
    fn inner_size(&self) -> Option<(u32, u32)> {
        self.0.inner_size()
    }
    fn set_inner_size(&self, width: u32, height: u32) {
        self.0.set_inner_size(width, height);
    }
    fn set_zoom(&self, zoom: f64) {
        self.0.set_zoom(zoom);
    }
    fn show(&self) {
        self.0.show();
    }
}

#[test]
fn the_sizing_hands_the_choice_to_the_shared_fit_and_lists_what_fits() {
    let window = Rc::new(FakeWindow::on((1920, 1040), 1.0));
    let fit = Arc::new(Fit::default());
    fit.place(&Shared(window.clone()));
    window.clear();
    let sizing = FitWindow::new(Shared(window.clone()), fit.clone());

    sizing.apply(Some(2));

    assert_eq!(window.calls(), [Call::Size(400, 600), Call::Zoom(1.0)]);
    assert_eq!(
        fit.choice(),
        Some(2),
        "the focus re-fit sees the same choice"
    );
    assert_eq!(sizing.multiples(), [3, 2]);
}

const AREA: Rect = Rect {
    x: 0,
    y: 0,
    width: 1920,
    height: 1040,
};

#[test]
fn a_window_inside_the_work_area_stays_where_it_is() {
    assert_eq!(position_inside((100, 100), (600, 900), AREA), None);
}

#[test]
fn a_window_exactly_touching_the_far_edges_is_inside() {
    assert_eq!(position_inside((1320, 140), (600, 900), AREA), None);
    assert_eq!(position_inside((0, 0), (1920, 1040), AREA), None);
}

#[test]
fn a_window_low_on_the_screen_moves_up_until_its_bottom_edge_is_on_the_work_area_s() {
    assert_eq!(
        position_inside((100, 700), (600, 900), AREA),
        Some((100, 140))
    );
}

#[test]
fn a_window_past_the_right_edge_moves_left() {
    assert_eq!(
        position_inside((1500, 50), (600, 900), AREA),
        Some((1320, 50))
    );
}

#[test]
fn both_axes_are_brought_back_at_once() {
    assert_eq!(
        position_inside((1500, 700), (600, 900), AREA),
        Some((1320, 140))
    );
}

#[test]
fn a_window_above_or_left_of_the_work_area_moves_to_its_edge() {
    assert_eq!(position_inside((-50, -20), (600, 900), AREA), Some((0, 0)));
    assert_eq!(
        position_inside((-50, 100), (600, 900), AREA),
        Some((0, 100))
    );
}

#[test]
fn the_work_area_s_own_origin_counts() {
    // A second monitor left of the first, and a task bar along the top.
    let left = Rect {
        x: -1920,
        y: 40,
        width: 1920,
        height: 1000,
    };

    assert_eq!(
        position_inside((-100, 500), (600, 900), left),
        Some((-600, 140))
    );
    assert_eq!(
        position_inside((-2500, 10), (600, 900), left),
        Some((-1920, 40))
    );
    assert_eq!(position_inside((-1500, 100), (600, 900), left), None);
}

/// A window the work area cannot hold still has its top left, and with it the
/// top bar, on screen.
#[test]
fn a_window_larger_than_the_work_area_aligns_its_top_left_to_the_area_s() {
    let area = Rect {
        x: 100,
        y: 40,
        width: 250,
        height: 350,
    };

    assert_eq!(
        position_inside((300, 300), (600, 900), area),
        Some((100, 40))
    );
    assert_eq!(position_inside((100, 40), (600, 900), area), None);
}

#[test]
fn a_position_far_outside_cannot_overflow() {
    assert_eq!(
        position_inside((i32::MAX, i32::MIN), (600, 900), AREA),
        Some((1320, 0))
    );
}

#[test]
fn choosing_a_bigger_size_on_a_window_low_on_the_screen_moves_it_then_sizes_it_then_puts_the_zoom_on()
 {
    let (window, fit) = placed((1920, 1040), Some(2));
    window.position.set(Some((100, 700)));

    fit.choose(&window, None);

    assert_eq!(
        window.calls(),
        [
            Call::Position(100, 140),
            Call::Size(600, 900),
            Call::Zoom(1.0)
        ]
    );
}

#[test]
fn a_window_that_stays_inside_is_not_moved() {
    let (window, fit) = placed((1920, 1040), Some(2));
    window.position.set(Some((100, 50)));

    fit.choose(&window, None);

    assert_eq!(window.calls(), [Call::Size(600, 900), Call::Zoom(1.0)]);
}

#[test]
fn a_refit_that_grows_the_window_moves_it_too() {
    let (window, fit) = placed((1366, 728), None);
    window.position.set(Some((1500, 500)));

    window.work_area.set(Some((1920, 1040)));
    fit.refit(&window);

    assert_eq!(
        window.calls(),
        [
            Call::Position(1320, 140),
            Call::Size(600, 900),
            Call::Zoom(1.0)
        ]
    );
}

#[test]
fn a_smaller_work_area_that_leaves_the_window_outside_moves_it_back() {
    let (window, fit) = placed((2560, 1400), None);
    window.position.set(Some((1700, 100)));

    window.work_area.set(Some((1366, 728)));
    fit.refit(&window);

    assert_eq!(
        window.calls(),
        [
            Call::Position(966, 100),
            Call::Size(400, 600),
            Call::Zoom(1.0)
        ]
    );
}

/// The move belongs to a size change: a focus re-fit that finds the same
/// multiple leaves the window where the listener put it.
#[test]
fn a_refit_that_changes_nothing_moves_nothing() {
    let (window, fit) = placed((1920, 1040), None);
    window.position.set(Some((1700, 900)));

    fit.refit(&window);
    fit.moved(&window);

    assert_eq!(window.calls(), []);
}

#[test]
fn nothing_is_moved_before_placement_while_minimised_or_with_no_known_position() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    window.position.set(Some((100, 700)));
    let fit = Fit::default();
    fit.choose(&window, Some(3));
    assert_eq!(window.calls(), [], "before the first placement");

    fit.place(&window);
    fit.resized(&window, 0, 0);
    window.clear();
    fit.choose(&window, Some(2));
    fit.choose(&window, None);
    assert_eq!(window.calls(), [], "while minimised");

    let (window, fit) = placed((1920, 1040), Some(2));
    fit.choose(&window, None);
    assert_eq!(
        window.calls(),
        [Call::Size(600, 900), Call::Zoom(1.0)],
        "no known position"
    );
}

/// The first show is hidden and the operating system placed it; only a size
/// change of a shown window is followed by a move.
#[test]
fn the_first_placement_does_not_move_the_window() {
    let window = FakeWindow::on((1920, 1040), 1.0);
    window.position.set(Some((1700, 900)));

    Fit::default().place(&window);

    assert_eq!(
        window.calls(),
        [Call::Size(600, 900), Call::Zoom(1.0), Call::Show]
    );
}
