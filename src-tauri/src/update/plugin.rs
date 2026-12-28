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
//! It works only in an app that has the plugin registered: without it the
//! plugin's builder panics.

use std::sync::{Mutex, MutexGuard, PoisonError};

use async_trait::async_trait;
use elepe_core::update::{
    Package, Problem, Progress, Received, UpdateSource, Version, parse_version,
};
use tauri::{AppHandle, Runtime};
use tauri_plugin_updater::{Error, Update, Updater, UpdaterExt};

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
}

impl<R: Runtime> PluginSource<R> {
    /// The source of a release copy: HTTPS only.
    pub fn new(app: AppHandle<R>) -> Self {
        Self {
            app,
            https_answer: true,
            https_file: true,
            offer: Mutex::new(None),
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
        let builder = self
            .app
            .updater_builder()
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

    async fn install(&self, _package: Package) -> Problem {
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
