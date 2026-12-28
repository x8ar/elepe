//! `screen_ready` and `screen_failed`: what the screen says about itself.
//!
//! Neither takes an argument from the page, so no error text, stack or other
//! content of it can reach the app or its log. Each writes one fixed line and
//! tells [`ScreenWatch`], which decides about the box.

use tauri::State;

use crate::screen::ScreenWatch;

/// Command: the screen has been drawn.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub fn screen_ready(watch: State<'_, ScreenWatch>) {
    ready(&watch);
}

/// Command: the screen could not be drawn, and nothing of it is left.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub fn screen_failed(watch: State<'_, ScreenWatch>) {
    failed(&watch);
}

fn ready(watch: &ScreenWatch) {
    tracing::info!("the screen is ready");
    watch.ready();
}

fn failed(watch: &ScreenWatch) {
    tracing::warn!("the screen reported that it failed");
    watch.failed();
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    use super::*;
    use crate::identity::Identity;
    use crate::screen::TopWindow;
    use crate::start::{BoxContent, Notice};
    use crate::test_log::Log;

    /// Both signals answer nothing and take nothing from the page, which their
    /// types hold.
    const READY: fn(&ScreenWatch) = ready;
    const FAILED: fn(&ScreenWatch) = failed;

    /// Says that it was asked for a box, and shows none.
    struct Asked(std::sync::mpsc::Sender<()>);

    impl Notice for Asked {
        fn show(&self, _title: &str, _content: &BoxContent) {
            let _ = self.0.send(());
        }
    }

    impl TopWindow for Asked {
        fn chosen(&self) -> bool {
            false
        }

        fn set_on_top(&self, _on_top: bool) {}
    }

    fn watch() -> (ScreenWatch, std::sync::mpsc::Receiver<()>) {
        let (asked, boxes) = channel();
        let window = Arc::new(Asked(asked.clone()));
        let watch = ScreenWatch::new(Arc::new(Asked(asked)), window, |_| {});
        (watch, boxes)
    }

    #[tokio::test(start_paused = true)]
    async fn a_ready_screen_writes_one_fixed_line_and_ends_the_wait() {
        let (watch, boxes) = watch();
        Log::listen();

        READY(&watch);
        watch.clone().wait(Identity::Release).await;

        assert_eq!(
            Log::lines(),
            ["INFO elepe_lib::commands::screen: the screen is ready"]
        );
        assert!(boxes.try_recv().is_err());
    }

    #[tokio::test(start_paused = true)]
    async fn a_failed_screen_writes_one_fixed_warning_and_asks_for_the_box() {
        let (watch, boxes) = watch();
        Log::listen();

        FAILED(&watch);
        watch.clone().wait(Identity::Release).await;

        assert_eq!(
            Log::lines(),
            ["WARN elepe_lib::commands::screen: the screen reported that it failed"]
        );
        assert_eq!(boxes.recv_timeout(Duration::from_secs(10)), Ok(()));
    }
}
