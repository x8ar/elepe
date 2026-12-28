//! What the running copy does when Elepé is launched again.
//!
//! The single instance plugin ends the second process before it opens
//! anything, and calls [`second_launch`] here, in the copy already running.
//! It recognises a copy by the identifier in force, so a development copy and
//! the released one do not stop each other.

use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

use crate::MAIN_WINDOW;
use crate::screen::ScreenWatch;

/// What bringing a window forward asks of it: a trait so the order is tested
/// without a real window.
pub trait Raise {
    /// Restores a minimised window.
    fn unminimize(&self);
    /// Shows a hidden window.
    fn show(&self);
    /// Puts the window in front and gives it the keyboard.
    fn set_focus(&self);
}

/// A refusal is ignored: the window stays where it is and nothing else is
/// affected.
impl<R: Runtime> Raise for WebviewWindow<R> {
    fn unminimize(&self) {
        let _ = WebviewWindow::unminimize(self);
    }

    fn show(&self) {
        let _ = WebviewWindow::show(self);
    }

    fn set_focus(&self) {
        let _ = WebviewWindow::set_focus(self);
    }
}

/// Restores the window before showing it, and shows it before giving it focus.
pub fn bring_forward(window: &impl Raise) {
    window.unminimize();
    window.show();
    window.set_focus();
}

/// Brings forward what the listener is to see: the box of the screen while it
/// is open, and otherwise the window, if it exists yet. The window is
/// transparent, so over a blank screen it would cover the box unseen.
pub fn come_forward(watch: Option<&ScreenWatch>, window: Option<&impl Raise>) {
    if watch.is_some_and(ScreenWatch::raise_box) {
        return;
    }
    if let Some(window) = window {
        bring_forward(window);
    }
}

/// Brings this copy forward ([`come_forward`]) and records the launch. It
/// sends the turntable nothing. The arguments and the folder of the second
/// launch hold paths of the listener's machine: they are never read.
pub fn second_launch<R: Runtime>(app: &AppHandle<R>, _args: Vec<String>, _cwd: String) {
    let watch = app.try_state::<ScreenWatch>();
    let window = app.get_webview_window(MAIN_WINDOW);
    come_forward(watch.as_deref(), window.as_ref());
    tracing::info!("Elepé was opened again");
}
