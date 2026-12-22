//! What the running copy does when Elepé is launched again.
//!
//! The single instance plugin ends the second process before it opens
//! anything, and calls [`second_launch`] here, in the copy already running.
//! It recognises a copy by the identifier in force, so a development copy and
//! the released one do not stop each other.

use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

use crate::MAIN_WINDOW;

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

/// Brings the window of this copy forward, if it exists yet, and records the
/// launch. It sends the turntable nothing. The arguments and the folder of the
/// second launch hold paths of the listener's machine: they are never read.
pub fn second_launch<R: Runtime>(app: &AppHandle<R>, _args: Vec<String>, _cwd: String) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        bring_forward(&window);
    }
    tracing::info!("Elepé was opened again");
}
