//! The source of updates of a release copy: `tauri-plugin-updater` behind the
//! port ([`UpdateSource`]). The plugin asks the address of the settings, reads
//! the answer and checks the file; [`PluginSource`] keeps it to what Elepé
//! accepts and turns its errors into fixed words. No text of an error, of an
//! answer or of an address leaves this module.
//!
//! The plugin has no limit of time or size. The service sets them and ends a
//! call by dropping its future, so nothing here moves a transfer into a task of
//! its own.
//!
//! The plugin's [`Update`] of the last offer is kept between the look and the
//! download, and only its version is downloaded. A look that found the version
//! the service has put off can replace it while an older offer is still on the
//! screen: a yes to the older one is then answered [`Problem::WrongVersion`].
//!
//! Before it starts the installer, the plugin runs a hook and then ends the
//! process. Its own hook hides every window and frees the single instance
//! lock, so a launch that then failed would leave Elepé running unseen. Ours
//! takes its place and only writes a line. The same hook tells a file that was
//! not saved from an installer that did not start.
//!
//! It works only in an app that has the plugin registered: without it the
//! plugin's builder panics.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use async_trait::async_trait;
use elepe_core::update::{
    Package, Problem, Progress, Received, UpdateSource, Version, parse_version,
};
use tauri::{AppHandle, Runtime};
use tauri_plugin_updater::{Error, Update, Updater, UpdaterExt};

use super::service::code;

#[cfg(test)]
mod tests;

/// Updates from the address of the settings, through the updater plugin.
pub struct PluginSource<R: Runtime> {
    app: AppHandle<R>,
    /// The answer and the file are asked for over HTTPS only, redirects too.
    https_answer: bool,
    /// A file address that is not HTTPS is refused.
    https_file: bool,
    /// What the last look found, for its download. A look that failed leaves
    /// it, as it leaves the offer.
    offer: Mutex<Option<Update>>,
    /// The hook of the install under way has run: the file is saved and the
    /// installer is about to be started.
    launching: Arc<AtomicBool>,
}

impl<R: Runtime> PluginSource<R> {
    /// The source of a release copy: HTTPS only.
    pub fn new(app: AppHandle<R>) -> Self {
        Self {
            app,
            https_answer: true,
            https_file: true,
            offer: Mutex::new(None),
            launching: Arc::new(AtomicBool::new(false)),
        }
    }

    /// The source of a test, which asks a server on this computer over plain
    /// HTTP.
    #[cfg(test)]
    fn local(app: AppHandle<R>) -> Self {
        Self {
            https_answer: false,
            https_file: false,
            ..Self::new(app)
        }
    }

    /// The plugin's updater, always from its builder for this app.
    fn updater(&self) -> Result<Updater, Error> {
        let https_only = self.https_answer;
        let launching = Arc::clone(&self.launching);
        let builder = self
            .app
            .updater_builder()
            // In the place of the plugin's hook, which the builder has set.
            .on_before_exit(move || installer_starting(&launching))
            .configure_client(move |client| client.https_only(https_only));
        // A proxy of the computer is not for a server on the computer itself.
        #[cfg(test)]
        let builder = if https_only {
            builder
        } else {
            builder.no_proxy()
        };
        builder.build()
    }

    fn offer(&self) -> MutexGuard<'_, Option<Update>> {
        self.offer.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The kept update, if it is the one of `version`.
    fn offered(&self, version: &Version) -> Option<Update> {
        self.offer()
            .as_ref()
            .filter(|update| parse_version(&update.version).as_ref() == Ok(version))
            .cloned()
    }

    /// Hands the file to the plugin, which checks it once more, saves it, runs
    /// the hook, starts it and ends the process. So on Windows this returns
    /// only when that failed; a panic of the plugin ends as no error. On a
    /// blocking thread, because the plugin writes and starts without yielding.
    async fn hand_over(&self, update: Update, bytes: Vec<u8>) -> Option<Error> {
        self.launching.store(false, Ordering::SeqCst);
        tokio::task::spawn_blocking(move || update.install(bytes))
            .await
            .ok()
            .and_then(Result::err)
    }
}

#[async_trait]
impl<R: Runtime> UpdateSource for PluginSource<R> {
    async fn look(&self) -> Result<Option<Version>, Problem> {
        let updater = self.updater().map_err(|error| problem(&error))?;
        let found = updater.check().await.map_err(|error| match &error {
            // The address answered, with something that is not the answer.
            Error::Reqwest(cause) if cause.is_decode() => Problem::BadAnswer,
            _ => problem(&error),
        })?;
        let Some(update) = found else {
            *self.offer() = None;
            return Ok(None);
        };
        let version = parse_version(&update.version)?;
        if self.https_file && update.download_url.scheme() != "https" {
            return Err(Problem::BadAnswer);
        }
        *self.offer() = Some(update);
        Ok(Some(version))
    }

    /// The plugin reads the file, then checks the signature and, as the
    /// settings ask, the signed version. It is all one future: dropping it
    /// closes the connection and drops every byte.
    async fn download(&self, version: &Version, progress: Progress) -> Result<Package, Problem> {
        // The offer of another version would be another file.
        let update = self.offered(version).ok_or(Problem::WrongVersion)?;
        let mut bytes = 0_u64;
        let file = update
            .download(
                |chunk, total| {
                    bytes = bytes.saturating_add(u64::try_from(chunk).unwrap_or(u64::MAX));
                    progress.report(Received { bytes, total });
                },
                || {},
            )
            .await
            .map_err(|error| problem(&error))?;
        Ok(Package::new(version.clone(), file))
    }

    async fn install(&self, package: Package) -> Problem {
        let problem = match self.offered(package.version()) {
            Some(update) => {
                // The error itself goes nowhere: it can name a path.
                let _ = self.hand_over(update, package.into_bytes()).await;
                install_problem(self.launching.load(Ordering::SeqCst))
            }
            // Without the update of its version, nothing can be saved.
            None => Problem::NotSaved,
        };
        tracing::warn!(
            code = code(problem),
            "the installer of an update did not start"
        );
        problem
    }
}

/// The hook before the installer. The line is with the system when this
/// returns, so it is in the log when the process ends.
pub(super) fn installer_starting(launching: &AtomicBool) {
    launching.store(true, Ordering::SeqCst);
    tracing::info!("the installer of an update is starting");
}

/// What an install that returned has failed at: before the hook the file was
/// being saved, after it the installer was being started.
fn install_problem(hook_ran: bool) -> Problem {
    if hook_ran {
        Problem::NotLaunched
    } else {
        Problem::NotSaved
    }
}

/// The word for an error of the plugin. Its text goes nowhere.
fn problem(error: &Error) -> Problem {
    match error {
        Error::Reqwest(_) => Problem::Unreachable,
        Error::ReleaseNotFound
        | Error::Network(_)
        | Error::Serialization(_)
        | Error::Semver(_)
        | Error::UrlParse(_)
        | Error::TargetNotFound(_)
        | Error::TargetsNotFound(_) => Problem::BadAnswer,
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) => Problem::BadSignature,
        Error::MissingSignedVersion | Error::SignedVersionMismatch { .. } => Problem::WrongVersion,
        _ => Problem::Unknown,
    }
}
