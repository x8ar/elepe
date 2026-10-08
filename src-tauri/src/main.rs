//! Binary entry point. All logic lives in the library crate.

// Prevents an extra console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    elepe_lib::run();
}
