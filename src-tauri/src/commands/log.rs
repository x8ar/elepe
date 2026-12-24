//! `log_folder_open`: shows the log folder of the running copy in the file
//! manager, so that the listener can read the log and send it.
//!
//! The command takes no argument: the folder comes from [`crate::log::folder`]
//! and the webview can neither choose it nor see it.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::State;

use super::error::IpcError;
use crate::log;
use crate::storage::io_code;

/// What shows a folder: a trait so that no test opens a real one.
pub trait FolderOpener: Send + Sync {
    /// Shows `folder` in the file manager.
    fn open(&self, folder: &Path) -> io::Result<()>;
}

/// The system's file manager.
pub struct FileManager;

impl FolderOpener for FileManager {
    fn open(&self, folder: &Path) -> io::Result<()> {
        // Called from Rust only: the webview has no permission of the opener.
        tauri_plugin_opener::open_path(folder, None::<&str>).map_err(|error| match error {
            tauri_plugin_opener::Error::Io(error) => error,
            other => io::Error::other(other),
        })
    }
}

/// The log folder of the running copy and what opens it.
pub struct LogFolderService {
    folder: PathBuf,
    opener: Arc<dyn FolderOpener>,
}

impl LogFolderService {
    /// The log folder of the copy whose files are in `data_dir`.
    pub fn new(data_dir: &Path, opener: Arc<dyn FolderOpener>) -> Self {
        Self {
            folder: log::folder(data_dir),
            opener,
        }
    }

    /// Shows the folder, and makes it first when it is not there: the system
    /// does not show a folder that does not exist.
    pub fn open(&self) -> Result<(), IpcError> {
        fs::create_dir_all(&self.folder)
            .and_then(|()| self.opener.open(&self.folder))
            .map_err(|error| {
                tracing::warn!(
                    kind = io_code(&error).as_str(),
                    "the log folder did not open"
                );
                IpcError::log_folder_not_opened()
            })
    }
}

/// Command: shows the log folder.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub async fn log_folder_open(service: State<'_, LogFolderService>) -> Result<(), IpcError> {
    service.open()
}

#[cfg(test)]
mod tests {
    use std::sync::{Mutex, PoisonError};

    use super::*;
    use crate::commands::error::ErrorCode;
    use crate::test_log::Log;

    /// Remembers each folder it is asked to show, and whether it was there
    /// then. It can also refuse, as the system does.
    #[derive(Default)]
    struct Asked {
        folders: Mutex<Vec<(PathBuf, bool)>>,
        refuses: bool,
    }

    impl Asked {
        fn refusing() -> Self {
            Self {
                refuses: true,
                ..Self::default()
            }
        }

        fn folders(&self) -> Vec<(PathBuf, bool)> {
            self.folders
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .clone()
        }
    }

    impl FolderOpener for Asked {
        fn open(&self, folder: &Path) -> io::Result<()> {
            self.folders
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .push((folder.to_path_buf(), folder.is_dir()));
            if self.refuses {
                let text = format!("cannot show {}", folder.display());
                return Err(io::Error::new(io::ErrorKind::PermissionDenied, text));
            }
            Ok(())
        }
    }

    fn service(data_dir: &Path, opener: &Arc<Asked>) -> LogFolderService {
        LogFolderService::new(data_dir, opener.clone())
    }

    /// The two lines of a folder that did not open: what failed, and the
    /// failed command with the code the screen got.
    fn not_opened(kind: &str) -> [String; 2] {
        [
            format!("WARN elepe_lib::commands::log: the log folder did not open kind=\"{kind}\""),
            "WARN elepe_lib::commands::error: a command failed code=\"Unexpected\"".to_owned(),
        ]
    }

    #[test]
    fn the_folder_of_the_running_copy_is_created_if_missing_and_shown() {
        let data_dir = tempfile::tempdir().unwrap();
        let opener = Arc::new(Asked::default());
        Log::listen();

        let answer = service(data_dir.path(), &opener).open();

        assert_eq!(answer, Ok(()));
        assert_eq!(opener.folders(), [(data_dir.path().join("logs"), true)]);
        assert_eq!(Log::lines(), [""; 0]);
    }

    #[test]
    fn a_folder_that_is_there_is_shown_with_what_it_holds() {
        let data_dir = tempfile::tempdir().unwrap();
        let file = data_dir.path().join("logs").join("elepe.log");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "a line\n").unwrap();
        let opener = Arc::new(Asked::default());
        let service = service(data_dir.path(), &opener);

        assert_eq!(service.open(), Ok(()));
        assert_eq!(service.open(), Ok(()));

        assert_eq!(opener.folders().len(), 2);
        assert_eq!(fs::read_to_string(&file).unwrap(), "a line\n");
    }

    #[test]
    fn a_folder_the_system_cannot_show_is_a_fixed_sentence_and_holds_no_path() {
        let data_dir = tempfile::tempdir().unwrap();
        let opener = Arc::new(Asked::refusing());
        Log::listen();

        let error = service(data_dir.path(), &opener).open().unwrap_err();

        assert_eq!(
            (error.code, error.message.as_str(), error.retryable),
            (ErrorCode::Unexpected, "Log folder did not open.", true)
        );
        assert_eq!(Log::lines(), not_opened("PermissionDenied"));
    }

    #[test]
    fn a_folder_that_cannot_be_made_is_not_shown() {
        let data_dir = tempfile::tempdir().unwrap();
        fs::write(data_dir.path().join("logs"), "a file in the way").unwrap();
        let opener = Arc::new(Asked::default());
        Log::listen();

        let error = service(data_dir.path(), &opener).open().unwrap_err();

        assert_eq!(error.code, ErrorCode::Unexpected);
        assert_eq!(opener.folders(), []);
        assert_eq!(Log::lines(), not_opened("AlreadyExists"));
    }
}
