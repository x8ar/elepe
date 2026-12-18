//! Window size, zoom and the first show.
//!
//! The art is drawn on a 200 x 300 grid and must reach the screen as whole
//! device pixels (see the app-shell spec, "Integer scaling"). Two things make
//! that true:
//!
//! - the window's inner size is `200 N x 300 N` physical pixels, where `N` is
//!   the smaller of the multiple the listener chose in Settings (none means the
//!   largest) and the largest whole multiple that fits the monitor's work
//!   area, and
//! - the webview zoom is `1 / scale_factor`, which cancels the OS scaling, so
//!   one CSS pixel is one device pixel at 100%, 125% and 150% alike. The UI
//!   reads `N` back as `innerWidth / 200`.
//!
//! The window starts hidden (`visible: false` in the config) and is shown only
//! after both are set, so it never flashes at a wrong size.
//!
//! Windows answers a change of scale (a Windows scaling change, or a move to
//! another monitor) by resizing the window to its own suggested rectangle
//! *after* the scale-change handler returned, which would undo a size set in
//! the handler: the 5.18 spike saw 760 x 900 become 952 x 1127 at 125%. So the
//! handler only recomputes the zoom and the target, and the size is applied
//! when the resize that follows arrives.
//!
//! That order is not certain: the resize can also reach the shell before the
//! scale-change event, or without one, and a window that waits for a resize
//! that already came is left at Windows' size (G3 round 5, R5-14: a 2x window
//! came out 500 x 750 at 125%, art in a corner). The window is not resizable,
//! so every size but the target is wrong, and the rule does not depend on the
//! order: every non-empty resize to another size is put back to the target,
//! whether or not a scale change is awaited; the scale-change handler puts back
//! a window it already finds off the target; and the focus and move re-fits do
//! the same. The same off size is not answered twice in a row, so a window
//! manager that refuses the size cannot start a loop; reaching the target, or a
//! new scale change, clears that.
//!
//! `WebView2` also does not keep the zoom across a minimise and restore or a
//! change of monitor (G3 finding F31), and nothing tells the shell it was lost.
//! So the zoom is put on again at every resize that has a size and at every
//! move, not only at the first placement and on a scale change. An empty
//! resize is a minimise, and while the window is minimised the scale factor it
//! reports is not to be trusted, so the zoom is left alone until the restore.
//!
//! A change of display resolution at one scale factor fires no scale-change
//! event, and Tauri has no display-change event (G3 round 2, R2-5), so the
//! multiple is looked at again when the window takes focus and when it moves
//! ([`Fit::refit`]), not only at the first placement. A window that a new size
//! would push past the work area is moved back inside first (R2-D9). A choice larger than the
//! display fits is kept and shown as the largest that fits, so a smaller
//! monitor shrinks the window and a larger one brings the chosen size back.

use std::sync::{Arc, Mutex};

use tauri::{PhysicalPosition, PhysicalSize, Runtime, WebviewWindow, WindowEvent};

/// Width of the art grid, in art pixels.
pub const BASE_WIDTH: u32 = 200;
/// Height of the art grid, in art pixels.
pub const BASE_HEIGHT: u32 = 300;
/// The largest scale used, however big the display is.
pub const MAX_SCALE: u32 = 4;
/// The smallest multiple the listener can choose. 1x is not offered (text
/// clips at 1x); it is only ever the automatic size of a display that fits
/// nothing larger.
pub const MIN_CHOICE: u32 = 2;

/// The largest whole multiple of the art grid that fits a work area of
/// `width x height` physical pixels, between 1 and [`MAX_SCALE`]. A display
/// too small for the grid still gets 1, never a fraction.
pub fn pick_scale(width: u32, height: u32) -> u32 {
    (width / BASE_WIDTH)
        .min(height / BASE_HEIGHT)
        .clamp(1, MAX_SCALE)
}

/// The multiple the window takes: the listener's choice, or the largest that
/// fits when there is none, and never more than fits. A choice of 4x on a
/// display that fits 3x is 3x for now and 4x again on a larger display.
pub fn scale_for(choice: Option<u32>, largest: u32) -> u32 {
    choice.map_or(largest, |choice| choice.min(largest))
}

/// The multiples the listener can choose between on a work area of
/// `width x height` physical pixels: from the largest that fits down to
/// [`MIN_CHOICE`], largest first. Empty when only 1x fits, because 1x is never
/// offered.
pub fn multiples_that_fit(width: u32, height: u32) -> Vec<u32> {
    (MIN_CHOICE..=pick_scale(width, height)).rev().collect()
}

/// The webview zoom that cancels the OS scaling: `1 / scale_factor`. A factor
/// that cannot be right (zero, negative, not a number) leaves the page at 1
/// instead of zooming it to nothing or to infinity.
pub fn zoom_for(scale_factor: f64) -> f64 {
    if scale_factor.is_finite() && scale_factor > 0.0 {
        1.0 / scale_factor
    } else {
        1.0
    }
}

/// A rectangle of the desktop, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    /// Left edge.
    pub x: i32,
    /// Top edge.
    pub y: i32,
    /// Width.
    pub width: u32,
    /// Height.
    pub height: u32,
}

/// Where a window of `size` at `position` has to be so that all of it is inside
/// `area`, or `None` when it already is. It is moved only as far as it must,
/// per axis. A window the area cannot hold has its top left put at the area's,
/// so the top bar stays on screen and can still drag it.
pub fn position_inside(position: (i32, i32), size: (u32, u32), area: Rect) -> Option<(i32, i32)> {
    let inside = (
        axis_inside(position.0, size.0, area.x, area.width),
        axis_inside(position.1, size.1, area.y, area.height),
    );
    (inside != position).then_some(inside)
}

/// One axis of [`position_inside`]. Computed in `i64` so a position at either
/// end of `i32` cannot overflow.
fn axis_inside(start: i32, size: u32, area_start: i32, area_size: u32) -> i32 {
    let Some(room) = area_size.checked_sub(size) else {
        return area_start;
    };
    let last = i64::from(area_start) + i64::from(room);
    let inside = i64::from(start).clamp(i64::from(area_start), last);
    i32::try_from(inside).unwrap_or(area_start)
}

/// What [`Fit`] needs from a window. Implemented for the real window and, in
/// the tests, for a fake that records the calls.
pub trait Surface {
    /// Width and height, in physical pixels, of the work area of the monitor
    /// the window is on; `None` when there is no monitor to ask.
    fn work_area(&self) -> Option<(u32, u32)>;
    /// The OS scale factor of the monitor the window is on.
    fn scale_factor(&self) -> f64;
    /// Where the window is: its outer top left, in physical pixels; `None`
    /// when it cannot be asked.
    fn position(&self) -> Option<(i32, i32)>;
    /// The work area of the monitor the window is on, with its origin (which
    /// is not 0, 0 for a monitor left of or above the primary one); `None`
    /// when there is no monitor to ask.
    fn work_rect(&self) -> Option<Rect>;
    /// Moves the window's outer top left, in physical pixels.
    fn set_position(&self, x: i32, y: i32);
    /// The inner size, in physical pixels; `None` when it cannot be asked.
    fn inner_size(&self) -> Option<(u32, u32)>;
    /// Sets the inner size, in physical pixels.
    fn set_inner_size(&self, width: u32, height: u32);
    /// Sets the webview zoom.
    fn set_zoom(&self, zoom: f64);
    /// Shows the window.
    fn show(&self);
}

/// Pins a window above the others. A separate trait from [`Surface`] because
/// the preferences commands change it long after the window was placed, and
/// unlike the placement calls their caller needs to know when it failed.
pub trait AlwaysOnTop {
    /// Keeps the window above other windows, or stops doing so.
    fn set_always_on_top(&self, on_top: bool) -> Result<(), String>;
}

/// The window size the listener chose in Settings, as the preferences service
/// sees it: a separate trait from [`Surface`] so the service is tested without
/// a window and the webview needs no window permission to change the size.
pub trait WindowSizing {
    /// Takes the size the listener chose (none is the largest that fits).
    fn apply(&self, choice: Option<u32>);
    /// The multiples the listener can choose between on the monitor the
    /// window is on, largest first; none when only 1x fits.
    fn multiples(&self) -> Vec<u32>;
}

/// [`WindowSizing`] over a window and the [`Fit`] that window is kept at, so a
/// size chosen in Settings and the re-fit on focus and move act on one `Fit`.
pub struct FitWindow<S> {
    surface: S,
    fit: Arc<Fit>,
}

impl<S> FitWindow<S> {
    /// The sizing of `surface`, over the fit that keeps it sized.
    pub fn new(surface: S, fit: Arc<Fit>) -> Self {
        Self { surface, fit }
    }
}

impl<S: Surface> WindowSizing for FitWindow<S> {
    fn apply(&self, choice: Option<u32>) {
        self.fit.choose(&self.surface, choice);
    }

    fn multiples(&self) -> Vec<u32> {
        Fit::multiples(&self.surface)
    }
}

impl<R: Runtime> AlwaysOnTop for WebviewWindow<R> {
    fn set_always_on_top(&self, on_top: bool) -> Result<(), String> {
        WebviewWindow::set_always_on_top(self, on_top).map_err(|error| error.to_string())
    }
}

/// The monitor `window` is on, or the primary one.
fn monitor_of<R: Runtime>(window: &WebviewWindow<R>) -> Option<tauri::Monitor> {
    window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
}

impl<R: Runtime> Surface for WebviewWindow<R> {
    fn work_area(&self) -> Option<(u32, u32)> {
        let size = monitor_of(self)?.work_area().size;
        Some((size.width, size.height))
    }

    fn scale_factor(&self) -> f64 {
        WebviewWindow::scale_factor(self).unwrap_or(1.0)
    }

    fn position(&self) -> Option<(i32, i32)> {
        self.outer_position()
            .ok()
            .map(|position| (position.x, position.y))
    }

    fn work_rect(&self) -> Option<Rect> {
        let monitor = monitor_of(self)?;
        let area = monitor.work_area();
        Some(Rect {
            x: area.position.x,
            y: area.position.y,
            width: area.size.width,
            height: area.size.height,
        })
    }

    fn set_position(&self, x: i32, y: i32) {
        if let Err(error) = WebviewWindow::set_position(self, PhysicalPosition::new(x, y)) {
            tracing::warn!(%error, "the window could not be moved");
        }
    }

    fn inner_size(&self) -> Option<(u32, u32)> {
        WebviewWindow::inner_size(self)
            .ok()
            .map(|size| (size.width, size.height))
    }

    fn set_inner_size(&self, width: u32, height: u32) {
        if let Err(error) = self.set_size(PhysicalSize::new(width, height)) {
            tracing::warn!(%error, "the window could not be resized");
        }
    }

    fn set_zoom(&self, zoom: f64) {
        if let Err(error) = WebviewWindow::set_zoom(self, zoom) {
            tracing::warn!(%error, "the webview zoom could not be set");
        }
    }

    fn show(&self) {
        if let Err(error) = WebviewWindow::show(self) {
            tracing::warn!(%error, "the window could not be shown");
        }
    }
}

/// The size the window should have, and whether a resize that follows a scale
/// change is still owed.
#[derive(Debug, Clone, Copy)]
struct Target {
    width: u32,
    height: u32,
    /// A scale change happened and Windows' own resize has not arrived yet.
    awaiting_resize: bool,
}

/// What [`Fit`] remembers between events.
#[derive(Debug, Default)]
struct State {
    /// Set by the first placement; before it, events are ignored.
    target: Option<Target>,
    /// The zoom applied last, so a stream of moves is not sent to the webview
    /// again and again.
    zoom: Option<f64>,
    /// The window is minimised: it last reported an empty size.
    minimised: bool,
    /// The multiple the listener chose; none is the largest that fits.
    choice: Option<u32>,
    /// The off size last put back (R5-14), so the same one is not answered
    /// twice in a row. Reaching the target and a scale change clear it.
    answered: Option<(u32, u32)>,
}

/// Keeps the window at `200 N x 300 N` with the zoom that cancels the OS
/// scale. One per window.
#[derive(Debug, Default)]
pub struct Fit {
    state: Mutex<State>,
}

impl Fit {
    /// A fit that starts with the listener's saved choice (none means the
    /// largest multiple that fits).
    pub fn new(choice: Option<u32>) -> Self {
        Self {
            state: Mutex::new(State {
                choice,
                ..State::default()
            }),
        }
    }

    /// The multiple the listener chose, as stored: not what the window shows,
    /// which is never larger than fits.
    pub fn choice(&self) -> Option<u32> {
        self.lock().choice
    }

    /// The multiples the listener can choose between on the monitor `surface`
    /// is on, largest first ([`multiples_that_fit`]); none without a monitor.
    pub fn multiples<S: Surface>(surface: &S) -> Vec<u32> {
        surface
            .work_area()
            .map_or_else(Vec::new, |(width, height)| {
                multiples_that_fit(width, height)
            })
    }

    /// The size the window should have: the smaller of the choice and the
    /// largest multiple that fits (1x without a monitor).
    fn target_for<S: Surface>(&self, surface: &S) -> (u32, u32) {
        let choice = self.choice();
        let largest = surface
            .work_area()
            .map_or(1, |(width, height)| pick_scale(width, height));
        let scale = scale_for(choice, largest);
        (BASE_WIDTH * scale, BASE_HEIGHT * scale)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        // The guarded value is plain data, so a poisoned lock is still usable.
        self.state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Puts the zoom for `scale_factor` on the webview and remembers it.
    fn apply_zoom<S: Surface>(&self, surface: &S, scale_factor: f64) {
        let zoom = zoom_for(scale_factor);
        self.lock().zoom = Some(zoom);
        surface.set_zoom(zoom);
    }

    /// The listener chose a size in Settings (none is the largest that fits).
    /// The choice is stored. When the window is placed and not minimised, it
    /// takes the new size at once ([`Fit::refit`]); while a scale change still
    /// awaits its resize, only the size that resize is put back to changes;
    /// before the first placement or while minimised the choice waits for them.
    pub fn choose<S: Surface>(&self, surface: &S, choice: Option<u32>) {
        let awaiting = {
            let mut state = self.lock();
            state.choice = choice;
            match state.target {
                Some(target) if !state.minimised => target.awaiting_resize,
                _ => return,
            }
        };
        if awaiting {
            let (width, height) = self.target_for(surface);
            if let Some(target) = self.lock().target.as_mut() {
                target.width = width;
                target.height = height;
            }
            return;
        }
        self.refit(surface);
    }

    /// Sizes the window, sets the zoom and shows it, in that order.
    pub fn place<S: Surface>(&self, surface: &S) {
        let (width, height) = self.target_for(surface);
        {
            let mut state = self.lock();
            state.target = Some(Target {
                width,
                height,
                awaiting_resize: false,
            });
            state.minimised = false;
        }
        surface.set_inner_size(width, height);
        self.apply_zoom(surface, surface.scale_factor());
        surface.show();
    }

    /// The window moved to a monitor with another scale, or Windows scaling
    /// changed. Recomputes the target and the zoom. Windows' own resize may
    /// come after this (then [`Fit::resized`] puts the size back) or may have
    /// come before it: a window that is already known to be off the target is
    /// put back here, and one that is already on it owes nothing (R5-14). A
    /// size that cannot be read leaves the resize pending, as before.
    pub fn scale_factor_changed<S: Surface>(&self, surface: &S, scale_factor: f64) {
        let (width, height) = self.target_for(surface);
        let inner = surface.inner_size().filter(|&(w, h)| w != 0 && h != 0);
        let on_target = inner == Some((width, height));
        {
            let mut state = self.lock();
            state.target = Some(Target {
                width,
                height,
                awaiting_resize: !on_target,
            });
            // A scale change starts over: Windows' resize that follows may be
            // the very size that was refused before it.
            state.answered = None;
        }
        self.apply_zoom(surface, scale_factor);
        if inner.is_some() && !on_target {
            surface.set_inner_size(width, height);
        }
    }

    /// The window was resized. Puts the zoom on again (`WebView2` may have lost
    /// it, and cannot say so), and puts the size back to the target when it is
    /// any other, whether or not a scale change is awaited (R5-14: the window
    /// is not resizable, and Windows' resize can come before the scale-change
    /// event). The same off size is not answered twice in a row, so a window
    /// manager that refuses the size cannot start a loop. An empty size is a
    /// minimised window and is left alone.
    pub fn resized<S: Surface>(&self, surface: &S, width: u32, height: u32) {
        let empty = width == 0 || height == 0;
        {
            let mut state = self.lock();
            state.minimised = empty;
            if empty || state.target.is_none() {
                return;
            }
        }
        self.apply_zoom(surface, surface.scale_factor());
        let owed = {
            let mut state = self.lock();
            let Some(target) = state.target else {
                return;
            };
            let owed = (target.width, target.height);
            if (width, height) == owed {
                if let Some(target) = state.target.as_mut() {
                    target.awaiting_resize = false;
                }
                state.answered = None;
                return;
            }
            if state.answered == Some((width, height)) {
                // Refused once already: Windows is done, nothing is awaited.
                if let Some(target) = state.target.as_mut() {
                    target.awaiting_resize = false;
                }
                return;
            }
            state.answered = Some((width, height));
            owed
        };
        surface.set_inner_size(owed.0, owed.1);
    }

    /// Looks at the work area again. When the multiple the window should have
    /// (the choice, or the largest that fits) is not the one it has, it stores
    /// the new target, moves the window back inside the work area when the new
    /// size would leave it, sizes the window and puts the zoom on again. When
    /// the multiple is the one already shown but the window reports another
    /// size, it is put back to the target the same way, once for each off size
    /// (R5-14). It does nothing before the first placement, while the window is
    /// minimised or while a scale change still awaits its resize (that resize
    /// puts the size right), and when the window is already as it should be.
    pub fn refit<S: Surface>(&self, surface: &S) {
        {
            let state = self.lock();
            match state.target {
                Some(target) if !state.minimised && !target.awaiting_resize => {}
                _ => return,
            }
        }
        let (width, height) = self.target_for(surface);
        let changed = {
            let mut state = self.lock();
            let Some(target) = state.target.as_mut() else {
                return;
            };
            let changed = (target.width, target.height) != (width, height);
            target.width = width;
            target.height = height;
            if changed {
                state.answered = None;
            }
            changed
        };
        if !changed {
            let off = surface
                .inner_size()
                .filter(|&(w, h)| w != 0 && h != 0 && (w, h) != (width, height));
            let Some(off) = off else {
                return;
            };
            let mut state = self.lock();
            if state.answered == Some(off) {
                return;
            }
            state.answered = Some(off);
        }
        keep_inside(surface, width, height);
        surface.set_inner_size(width, height);
        self.apply_zoom(surface, surface.scale_factor());
    }

    /// The window was moved, possibly to another monitor. Looks at the work
    /// area again ([`Fit::refit`]), then puts the zoom on again unless it is
    /// the value applied last (a drag fires this at the rate of the mouse).
    /// Nothing is done while the window is minimised.
    pub fn moved<S: Surface>(&self, surface: &S) {
        {
            let state = self.lock();
            if state.target.is_none() || state.minimised {
                return;
            }
        }
        self.refit(surface);
        let zoom = zoom_for(surface.scale_factor());
        {
            let mut state = self.lock();
            if state
                .zoom
                .is_some_and(|last| last.to_bits() == zoom.to_bits())
            {
                return;
            }
            state.zoom = Some(zoom);
        }
        surface.set_zoom(zoom);
    }
}

/// Moves the window, when it has to be, so that a size of `width x height`
/// from where it is now stays inside the work area. The window is moved before
/// it is resized, so it grows in place and never shows past an edge. The top
/// left stays where it is otherwise: nothing moves when the window is already
/// inside, or when the position or the work area cannot be read. Callers hold
/// no lock: Windows fires `Moved` inside `set_position`.
fn keep_inside<S: Surface>(surface: &S, width: u32, height: u32) {
    let (Some(position), Some(area)) = (surface.position(), surface.work_rect()) else {
        return;
    };
    if let Some((x, y)) = position_inside(position, (width, height), area) {
        surface.set_position(x, y);
    }
}

/// Applies the saved always-on-top choice, then places and shows the window.
/// The choice comes first so a pinned window never appears below the others
/// and then jumps. A window that refuses the pin is still shown.
pub fn open<W: Surface + AlwaysOnTop>(window: &W, fit: &Fit, always_on_top: bool) {
    if let Err(reason) = window.set_always_on_top(always_on_top) {
        tracing::warn!(%reason, "the saved always-on-top choice could not be applied");
    }
    fit.place(window);
}

/// Opens `window` (see [`open`]) and keeps it sized as the scale changes. The
/// `fit` is the one the preferences service applies the chosen size to.
pub fn manage<R: Runtime>(window: &WebviewWindow<R>, fit: Arc<Fit>, always_on_top: bool) {
    open(window, &fit, always_on_top);
    let handle = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
            fit.scale_factor_changed(&handle, *scale_factor);
        }
        WindowEvent::Resized(size) => fit.resized(&handle, size.width, size.height),
        WindowEvent::Moved(_) => fit.moved(&handle),
        WindowEvent::Focused(true) => fit.refit(&handle),
        _ => {}
    });
}

#[cfg(test)]
mod tests;
