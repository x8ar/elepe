//! Window size, zoom and the first show.
//!
//! The art is drawn on a 200 x 300 grid and must reach the screen as whole
//! device pixels (see the app-shell spec, "Integer scaling"). Two things make
//! that true:
//!
//! - the window's inner size is `200 N x 300 N` physical pixels, where `N` is
//!   the largest whole multiple that fits the monitor's work area, and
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

use std::sync::Mutex;

use tauri::{PhysicalSize, Runtime, WebviewWindow, WindowEvent};

/// Width of the art grid, in art pixels.
pub const BASE_WIDTH: u32 = 200;
/// Height of the art grid, in art pixels.
pub const BASE_HEIGHT: u32 = 300;
/// The largest scale used, however big the display is.
pub const MAX_SCALE: u32 = 4;

/// The largest whole multiple of the art grid that fits a work area of
/// `width x height` physical pixels, between 1 and [`MAX_SCALE`]. A display
/// too small for the grid still gets 1, never a fraction.
pub fn pick_scale(width: u32, height: u32) -> u32 {
    (width / BASE_WIDTH)
        .min(height / BASE_HEIGHT)
        .clamp(1, MAX_SCALE)
}

/// What [`Fit`] needs from a window. Implemented for the real window and, in
/// the tests, for a fake that records the calls.
pub trait Surface {
    /// Width and height, in physical pixels, of the work area of the monitor
    /// the window is on; `None` when there is no monitor to ask.
    fn work_area(&self) -> Option<(u32, u32)>;
    /// The OS scale factor of the monitor the window is on.
    fn scale_factor(&self) -> f64;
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

impl<R: Runtime> AlwaysOnTop for WebviewWindow<R> {
    fn set_always_on_top(&self, on_top: bool) -> Result<(), String> {
        WebviewWindow::set_always_on_top(self, on_top).map_err(|error| error.to_string())
    }
}

impl<R: Runtime> Surface for WebviewWindow<R> {
    fn work_area(&self) -> Option<(u32, u32)> {
        let monitor = self
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| self.primary_monitor().ok().flatten())?;
        let size = monitor.work_area().size;
        Some((size.width, size.height))
    }

    fn scale_factor(&self) -> f64 {
        WebviewWindow::scale_factor(self).unwrap_or(1.0)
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

/// Keeps the window at `200 N x 300 N` with the zoom that cancels the OS
/// scale. One per window.
#[derive(Debug, Default)]
pub struct Fit {
    target: Mutex<Option<Target>>,
}

impl Fit {
    fn target_for<S: Surface>(surface: &S) -> (u32, u32) {
        let scale = surface
            .work_area()
            .map_or(1, |(width, height)| pick_scale(width, height));
        (BASE_WIDTH * scale, BASE_HEIGHT * scale)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Target>> {
        // The guarded value is plain data, so a poisoned lock is still usable.
        self.target
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Sizes the window, sets the zoom and shows it, in that order.
    pub fn place<S: Surface>(&self, surface: &S) {
        let (width, height) = Self::target_for(surface);
        *self.lock() = Some(Target {
            width,
            height,
            awaiting_resize: false,
        });
        surface.set_inner_size(width, height);
        surface.set_zoom(1.0 / surface.scale_factor());
        surface.show();
    }

    /// The window moved to a monitor with another scale, or Windows scaling
    /// changed. Recomputes the target and the zoom; the size itself waits for
    /// Windows' own resize (see the module docs).
    pub fn scale_factor_changed<S: Surface>(&self, surface: &S, scale_factor: f64) {
        let (width, height) = Self::target_for(surface);
        *self.lock() = Some(Target {
            width,
            height,
            awaiting_resize: true,
        });
        surface.set_zoom(1.0 / scale_factor);
    }

    /// The window was resized. After a scale change, puts the size back to the
    /// target once Windows is done with its own resize. An empty size is a
    /// minimised window and is left alone.
    pub fn resized<S: Surface>(&self, surface: &S, width: u32, height: u32) {
        if width == 0 || height == 0 {
            return;
        }
        let owed = {
            let mut guard = self.lock();
            let Some(target) = guard.as_mut().filter(|target| target.awaiting_resize) else {
                return;
            };
            if (width, height) == (target.width, target.height) {
                target.awaiting_resize = false;
                return;
            }
            (target.width, target.height)
        };
        surface.set_inner_size(owed.0, owed.1);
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

/// Opens `window` (see [`open`]) and keeps it sized as the scale changes.
pub fn manage<R: Runtime>(window: &WebviewWindow<R>, always_on_top: bool) {
    let fit = Fit::default();
    open(window, &fit, always_on_top);
    let handle = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
            fit.scale_factor_changed(&handle, *scale_factor);
        }
        WindowEvent::Resized(size) => fit.resized(&handle, size.width, size.height),
        _ => {}
    });
}

#[cfg(test)]
mod tests;
