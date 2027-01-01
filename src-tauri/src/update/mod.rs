//! Updates in the shell: the service that looks for them ([`service`]), what
//! it remembers between runs ([`file`]), what is put away before an install
//! ([`install`]) and where updates come from in a release copy ([`plugin`],
//! [`source_for`]). The rules are those of [`elepe_core::update`].

use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime};

use crate::commands::turntable::TurntableService;
use crate::identity::Identity;
use crate::runtime::RecorderSink;
use install::{Listening, Source};
use plugin::PluginSource;

pub mod file;
pub mod install;
pub mod plugin;
pub mod service;

/// Where the updates of a copy of `identity` come from: the address of the
/// settings for a release copy, and nowhere for any other, which then has no
/// way to reach it. Only here is the updater plugin registered, and before the
/// source, whose first look would panic without it.
///
/// To be called once, when the turntable and its recorder are managed. When
/// either of them or the plugin is missing the copy goes on without updates,
/// and the log says so.
pub fn source_for<R: Runtime>(app: &AppHandle<R>, identity: Identity) -> Option<Source> {
    if identity != Identity::Release {
        return None;
    }
    let source = release_source(app);
    if source.is_none() {
        tracing::error!("the updates could not be set up");
    }
    source
}

/// The turntable and its recorder, once both are managed.
pub fn listening<R: Runtime>(app: &AppHandle<R>) -> Option<Listening> {
    Some(Listening {
        driver: app.try_state::<TurntableService>()?.driver(),
        history: app.try_state::<Arc<RecorderSink>>()?.inner().clone(),
    })
}

fn release_source<R: Runtime>(app: &AppHandle<R>) -> Option<Source> {
    let listening = listening(app)?;
    // The error goes nowhere: it can quote the settings.
    app.plugin(tauri_plugin_updater::Builder::new().build())
        .ok()?;
    Some(Source {
        updates: Arc::new(PluginSource::new(app.clone())),
        listening,
    })
}

#[cfg(test)]
mod tests {
    /// The body of `run()` and what follows it, where nothing public shows the
    /// order of things.
    fn run_source() -> &'static str {
        let (_, run) = include_str!("../lib.rs")
            .split_once("pub fn run() {")
            .unwrap();
        run
    }

    /// Where the one `words` of `run()` is.
    fn at(words: &str) -> usize {
        assert_eq!(run_source().matches(words).count(), 1, "{words}");
        run_source().find(words).unwrap()
    }

    /// The source holds the turntable, so the turntable comes first. The first
    /// look is counted from the showing of the window.
    #[test]
    fn the_updates_are_wired_after_the_turntable_and_start_after_the_window() {
        let listening = at("manage_listening(app.handle()");
        let updates = at("manage_updates(app.handle(), identity,");
        let shown = at("start::window_shown();");
        let looking = at("start_timers(app.handle(), identity);");

        assert!(listening < updates && updates < shown && shown < looking);
        at("tauri::async_runtime::spawn(updates.run());");
    }
}
