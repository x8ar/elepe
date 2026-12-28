//! The update rules: what is offered and when a newer version may be
//! installed.
//!
//! [`Updates`] is a pure state machine. It never calls the port
//! ([`UpdateSource`]): the shell does, and tells it what came of it.

mod source;

pub use semver::Version;
pub use source::{Package, Problem, Progress, Received, UpdateSource};

/// The longest version text that is accepted.
const MAX_VERSION_CHARS: usize = 32;

/// Reads a version text. One that is too long or not semver is a bad answer.
pub fn parse_version(text: &str) -> Result<Version, Problem> {
    if text.len() > MAX_VERSION_CHARS {
        return Err(Problem::BadAnswer);
    }
    Version::parse(text).map_err(|_| Problem::BadAnswer)
}

/// Where an update stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    /// Nothing is offered and nothing is known.
    Idle,
    /// A look is under way.
    Looking,
    /// The last look found nothing higher.
    UpToDate,
    /// A higher version can be chosen.
    Offered,
    /// The chosen version is being downloaded.
    Downloading,
    /// The downloaded version is being installed.
    Installing,
}

/// What became of a look, for the log.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Looked {
    /// A higher version is offered.
    Offer,
    /// There is nothing higher.
    UpToDate,
    /// An automatic look found the skipped version.
    Skipped,
    /// An automatic look found a version put off for this run.
    PutOff,
    /// The look did not go through.
    Failed(Problem),
}

/// The update machine of one run.
#[derive(Debug, Clone)]
pub struct Updates {
    installed: Version,
    /// The phase when no look is under way.
    resting: Phase,
    /// A look is under way, and whether the listener asked for it.
    looking: Option<bool>,
    offered: Option<Version>,
    problem: Option<Problem>,
    /// The version the listener never wants to be told about.
    skipped: Option<Version>,
    /// The versions put off until the next run.
    put_off: Vec<Version>,
}

impl Updates {
    /// The machine of a copy at version `installed`, with the version the
    /// listener skipped before, if any.
    pub fn new(installed: Version, skipped: Option<Version>) -> Self {
        Self {
            installed,
            resting: Phase::Idle,
            looking: None,
            offered: None,
            problem: None,
            skipped,
            put_off: Vec::new(),
        }
    }

    /// The version of this copy.
    pub fn installed(&self) -> &Version {
        &self.installed
    }

    /// Where the update stands.
    pub fn phase(&self) -> Phase {
        if self.looking.is_some() {
            Phase::Looking
        } else {
            self.resting
        }
    }

    /// The version that can be chosen, is downloading or is installing.
    pub fn offered(&self) -> Option<&Version> {
        self.offered.as_ref()
    }

    /// What went wrong last, if the listener is to be told.
    pub fn problem(&self) -> Option<Problem> {
        self.problem
    }

    /// Starts a look, `asked` for by the listener or due by itself. True when
    /// the caller has to ask the source: not while a look is under way, which
    /// is then as good as asked for, and not during a download or an install.
    pub fn look(&mut self, asked: bool) -> bool {
        if self.busy() {
            return false;
        }
        let under_way = self.looking;
        self.looking = Some(asked || under_way == Some(true));
        under_way.is_none()
    }

    /// Takes what a look came back with. `None` when no look is under way.
    pub fn looked(&mut self, result: Result<Option<Version>, Problem>) -> Option<Looked> {
        let asked = self.looking.take()?;
        // Checked here again, whatever the source says.
        let result = result.and_then(|found| match found {
            Some(version) if version.to_string().len() > MAX_VERSION_CHARS => {
                Err(Problem::BadAnswer)
            }
            found => Ok(found),
        });
        Some(match result {
            Err(problem) => {
                if asked {
                    self.problem = Some(problem);
                }
                Looked::Failed(problem)
            }
            Ok(found) => match found.filter(|version| higher(version, &self.installed)) {
                None => self.rest(Phase::UpToDate, None, Looked::UpToDate),
                Some(version) if !asked && self.is_skipped(&version) => Looked::Skipped,
                Some(version) if !asked && self.is_put_off(&version) => Looked::PutOff,
                Some(version) => self.rest(Phase::Offered, Some(version), Looked::Offer),
            },
        })
    }

    /// Comes to rest after a look that found something out.
    fn rest(&mut self, phase: Phase, offered: Option<Version>, outcome: Looked) -> Looked {
        self.resting = phase;
        self.offered = offered;
        self.problem = None;
        outcome
    }

    fn busy(&self) -> bool {
        matches!(self.resting, Phase::Downloading | Phase::Installing)
    }

    fn is_skipped(&self, version: &Version) -> bool {
        self.skipped
            .as_ref()
            .is_some_and(|skipped| skipped.cmp_precedence(version).is_eq())
    }

    fn is_put_off(&self, version: &Version) -> bool {
        self.put_off
            .iter()
            .any(|put_off| put_off.cmp_precedence(version).is_eq())
    }
}

/// Whether `version` is a higher number than `than`. Build metadata is no part
/// of the order.
fn higher(version: &Version, than: &Version) -> bool {
    version.cmp_precedence(than).is_gt()
}

#[cfg(test)]
mod tests;
