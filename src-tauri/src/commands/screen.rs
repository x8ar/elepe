//! `screen_ready` and `screen_failed`: what the screen says about itself.
//!
//! Neither takes an argument, so no error text, stack or other content of the
//! page can reach the app or its log. Each writes one fixed line.

/// Command: the screen has been drawn.
#[tauri::command]
pub fn screen_ready() {
    tracing::info!("the screen is ready");
}

/// Command: the screen could not be drawn, and nothing of it is left.
#[tauri::command]
pub fn screen_failed() {
    tracing::warn!("the screen reported that it failed");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_log::Log;

    /// Both signals take nothing and answer nothing, which their type holds.
    const READY: fn() = screen_ready;
    const FAILED: fn() = screen_failed;

    #[test]
    fn a_ready_screen_writes_one_fixed_line() {
        Log::listen();

        READY();

        assert_eq!(
            Log::lines(),
            ["INFO elepe_lib::commands::screen: the screen is ready"]
        );
    }

    #[test]
    fn a_failed_screen_writes_one_fixed_warning() {
        Log::listen();

        FAILED();

        assert_eq!(
            Log::lines(),
            ["WARN elepe_lib::commands::screen: the screen reported that it failed"]
        );
    }
}
