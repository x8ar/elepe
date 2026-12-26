//! The rules of a small JSON file in the listener's folder, which holds one
//! object. A missing file holds nothing. A file that another program holds is
//! waited for, a moment only. A save writes over what the file holds at that
//! moment, to a temporary file that then takes its place, so there is never
//! half a file. A file that is not understood at all is kept aside before a
//! new one takes its place, and one that cannot be read is not written.

use std::fs;
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Map, Value};

use crate::storage::in_use;

/// How long one load or one save may wait, in all, for a file that another
/// program holds. Short, because the main thread waits.
const WAIT: Duration = Duration::from_millis(250);

/// The time between two tries.
const STEP: Duration = Duration::from_millis(25);

/// What a file that could be read holds: an object, or why it is not one.
pub type Held = serde_json::Result<Map<String, Value>>;

/// Whether a refused rename may work a moment later. Windows may also answer
/// error 5 when another program holds the file that the rename would replace.
fn refused_for_now(error: &io::Error) -> bool {
    in_use(error) || (cfg!(windows) && error.raw_os_error() == Some(5))
}

/// Tries `attempt` again, every [`STEP`], for as long as it fails in a way that
/// `passing` says can pass and there is time before `deadline`.
fn retried<T>(
    deadline: Instant,
    passing: fn(&io::Error) -> bool,
    mut attempt: impl FnMut() -> io::Result<T>,
) -> io::Result<T> {
    loop {
        match attempt() {
            Err(error) if passing(&error) && Instant::now() + STEP < deadline => {
                thread::sleep(STEP);
            }
            done => return done,
        }
    }
}

/// Renames `from` over `to`, waiting until `deadline` for a program that holds
/// either.
fn rename(from: &Path, to: &Path, deadline: Instant) -> io::Result<()> {
    retried(deadline, refused_for_now, || fs::rename(from, to))
}

/// One such file.
#[derive(Debug, Clone)]
pub struct JsonFile {
    path: PathBuf,
}

impl JsonFile {
    /// A handle on the file at `path`.
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }

    /// What the file holds now. The outer failure is a file that could not be
    /// read, the inner one a file that is not understood.
    pub fn load(&self) -> io::Result<Held> {
        self.read(Instant::now() + WAIT)
    }

    /// A held file is tried again until `deadline`; one that may not be read is
    /// not.
    fn read(&self, deadline: Instant) -> io::Result<Held> {
        match retried(deadline, in_use, || fs::read(&self.path)) {
            Ok(bytes) => Ok(serde_json::from_slice(&bytes)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Ok(Map::new())),
            Err(error) => Err(error),
        }
    }

    /// Writes what `change` makes of the object the file holds now. A file that
    /// is not understood counts as holding nothing: it is first renamed to
    /// `kept_aside`, in the same folder, and `kept` is then called with why it
    /// was not understood. When that rename fails the file stays as it was.
    pub fn save(
        &self,
        kept_aside: &str,
        change: impl FnOnce(&mut Map<String, Value>),
        kept: impl FnOnce(serde_json::Error),
    ) -> io::Result<()> {
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir)?;
        }
        // One wait for the whole save, however many steps find a file held.
        let deadline = Instant::now() + WAIT;
        // Read again: the file may have changed since the start.
        let read = self.read(deadline)?;
        let (mut held, broken) = match read {
            Ok(held) => (held, None),
            Err(error) => (Map::new(), Some(error)),
        };
        change(&mut held);
        let mut temporary = self.path.clone().into_os_string();
        temporary.push(".tmp");
        let temporary = PathBuf::from(temporary);
        let text = serde_json::to_string_pretty(&held).map_err(io::Error::other)?;
        retried(deadline, in_use, || {
            let mut file = fs::File::create(&temporary)?;
            file.write_all(text.as_bytes())?;
            // On the disk before it takes the place of the old file.
            file.sync_all()
        })?;
        // Only now, with the new content ready: the file is renamed, not
        // copied, so what is kept is never half of it.
        if let Some(error) = broken {
            rename(&self.path, &self.path.with_file_name(kept_aside), deadline)?;
            // Here and not at the end: the rename below can still fail.
            kept(error);
        }
        rename(&temporary, &self.path, deadline)
    }
}

#[cfg(test)]
mod tests;
