//! The port to where updates come from.

use std::fmt;

use async_trait::async_trait;
use semver::Version;

/// Why a look, a download or an install did not go through. It carries no
/// text: nothing of an answer or of an error travels with it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Problem {
    /// A limit of time was reached.
    TimedOut,
    /// The address could not be reached.
    Unreachable,
    /// The answer is missing, incomplete or not in the expected form.
    BadAnswer,
    /// The file is larger than any installer of Elepé.
    TooLarge,
    /// The signature is missing or does not match the file.
    BadSignature,
    /// The signature does not carry the offered version.
    WrongVersion,
    /// A side is playing.
    SidePlaying,
    /// The player did not answer, so music may still sound.
    PlayerSilent,
    /// The listening history is still waiting to be written.
    HistoryNotWritten,
    /// The installer could not be saved.
    NotSaved,
    /// The installer did not start.
    NotLaunched,
    /// Anything else.
    Unknown,
}

/// The installer of one version, whole and already checked.
#[derive(Clone, PartialEq, Eq)]
pub struct Package {
    version: Version,
    bytes: Vec<u8>,
}

impl Package {
    /// A downloaded file that passed the checks of its source.
    pub fn new(version: Version, bytes: Vec<u8>) -> Self {
        Self { version, bytes }
    }

    /// The version it installs.
    pub fn version(&self) -> &Version {
        &self.version
    }

    /// The file itself.
    pub fn into_bytes(self) -> Vec<u8> {
        self.bytes
    }
}

impl fmt::Debug for Package {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Package")
            .field("version", &self.version)
            .field("len", &self.bytes.len())
            .finish()
    }
}

/// How far a download has come.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Received {
    /// The bytes received so far.
    pub bytes: u64,
    /// The size the server announced, if it did.
    pub total: Option<u64>,
}

/// Where a download says how far it has come.
pub struct Progress(Box<dyn Fn(Received) + Send + Sync>);

impl Progress {
    /// Hands every report to `report`.
    pub fn new(report: impl Fn(Received) + Send + Sync + 'static) -> Self {
        Self(Box::new(report))
    }

    /// Says how far the download has come.
    pub fn report(&self, received: Received) {
        (self.0)(received);
    }
}

impl fmt::Debug for Progress {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Progress")
    }
}

/// Where updates come from. It sets no limit of time or size: the caller
/// does, and ends a call by dropping its future.
#[async_trait]
pub trait UpdateSource: Send + Sync {
    /// The version the address names, if it is higher than this copy.
    async fn look(&self) -> Result<Option<Version>, Problem>;

    /// The whole file of that version, already checked against the key and
    /// the signed version.
    async fn download(&self, version: &Version, progress: Progress) -> Result<Package, Problem>;

    /// Starts the installer. Returns only when it did not start.
    async fn install(&self, package: Package) -> Problem;
}
