use std::collections::BTreeSet;
use std::io;

use rusqlite::ffi;

use super::*;

/// Stands for what an error may carry: a path and a statement.
const PLANTED: &str = r"C:\Users\planted name\elepe.db: SELECT secret FROM saved_albums";

fn sqlite(code: std::ffi::c_int) -> rusqlite::Error {
    rusqlite::Error::SqliteFailure(ffi::Error::new(code), Some(PLANTED.to_owned()))
}

fn system(kind: io::ErrorKind) -> io::Error {
    io::Error::new(kind, PLANTED)
}

fn assert_letters(word: &str) {
    assert!(!word.is_empty() && word.len() <= 32, "{word}");
    assert!(word.chars().all(|c| c.is_ascii_alphabetic()), "{word}");
}

/// Each cause of the design's table, with its case in the ordinary open, in
/// the copy (first on the database itself, then on the copy) and in the
/// update.
#[test]
fn each_cause_has_its_case_in_each_stage() {
    use OpenFailure::{
        CopyFailed, Damaged, DiskFull, Locked, NoPermission, Other, UpdateFailed,
    };

    let sqlite_causes = [
        (ffi::SQLITE_BUSY, [Locked, Locked, CopyFailed, UpdateFailed]),
        (ffi::SQLITE_LOCKED, [Locked, Locked, CopyFailed, UpdateFailed]),
        (ffi::SQLITE_NOTADB, [Damaged, Damaged, CopyFailed, UpdateFailed]),
        (ffi::SQLITE_CORRUPT, [Damaged, Damaged, CopyFailed, UpdateFailed]),
        (ffi::SQLITE_FULL, [DiskFull, DiskFull, DiskFull, UpdateFailed]),
        // Until the files are looked at, these two have no better name.
        (ffi::SQLITE_READONLY, [Other, CopyFailed, CopyFailed, UpdateFailed]),
        (ffi::SQLITE_CANTOPEN, [Other, CopyFailed, CopyFailed, UpdateFailed]),
        (ffi::SQLITE_PERM, [NoPermission, CopyFailed, CopyFailed, UpdateFailed]),
        (ffi::SQLITE_ERROR, [Other, CopyFailed, CopyFailed, UpdateFailed]),
        (ffi::SQLITE_IOERR, [Other, CopyFailed, CopyFailed, UpdateFailed]),
    ];
    let system_causes = [
        (io::ErrorKind::StorageFull, [DiskFull, DiskFull, DiskFull, UpdateFailed]),
        (
            io::ErrorKind::PermissionDenied,
            [NoPermission, CopyFailed, CopyFailed, UpdateFailed],
        ),
        (
            io::ErrorKind::ReadOnlyFilesystem,
            [NoPermission, CopyFailed, CopyFailed, UpdateFailed],
        ),
        (io::ErrorKind::Other, [Other, CopyFailed, CopyFailed, UpdateFailed]),
    ];
    let stages = [Stage::Open, Stage::Source, Stage::Copy, Stage::Update];

    for (code, expected) in sqlite_causes {
        for (stage, expected) in stages.into_iter().zip(expected) {
            let error = OpenError::sqlite(&sqlite(code), stage);
            assert_eq!(error.failure(), expected, "{code} {stage:?}");
            assert_letters(error.kind());

            // The same cause, as a migration reports it.
            let migration = rusqlite_migration::Error::with_sql(sqlite(code), PLANTED);
            let error = OpenError::migration(&migration, stage);
            assert_eq!(error.failure(), expected, "{code} {stage:?}");
            assert_letters(error.kind());
        }
    }
    for (kind, expected) in system_causes {
        for (stage, expected) in stages.into_iter().zip(expected) {
            let error = OpenError::system(&system(kind), stage);
            assert_eq!(error.failure(), expected, "{kind:?} {stage:?}");
            assert_letters(error.kind());
        }
    }
}

/// Windows answers 32 or 33 when another program holds the file. On other
/// systems those numbers mean something else.
#[cfg(windows)]
#[test]
fn a_file_another_program_holds_is_held() {
    for code in [32, 33] {
        let error = io::Error::from_raw_os_error(code);

        let open = OpenError::system(&error, Stage::Open);
        assert_eq!(open.failure(), OpenFailure::Held, "{code}");
        assert_eq!(open.kind(), "Sharing");
        assert_eq!(
            OpenError::system(&error, Stage::Copy).failure(),
            OpenFailure::CopyFailed
        );
    }
}

#[test]
fn every_case_has_its_own_word() {
    use OpenFailure::{
        CopyFailed, Damaged, DiskFull, Held, Locked, Newer, NoPermission, Other, UpdateFailed,
    };
    let cases = [
        Newer,
        Locked,
        Held,
        Damaged,
        NoPermission,
        DiskFull,
        CopyFailed,
        UpdateFailed,
        Other,
    ];

    let words: BTreeSet<&str> = cases.into_iter().map(OpenFailure::code).collect();

    assert_eq!(words.len(), cases.len(), "{words:?}");
    for word in words {
        assert_letters(word);
    }
}

/// Neither the words nor the printed error can carry what a cause held.
#[test]
fn an_open_error_keeps_nothing_of_its_cause() {
    let errors = [
        OpenError::sqlite(&sqlite(ffi::SQLITE_CORRUPT), Stage::Open),
        OpenError::sqlite(&rusqlite::Error::InvalidPath(PLANTED.into()), Stage::Open),
        OpenError::migration(&rusqlite_migration::Error::Hook(PLANTED.into()), Stage::Update),
        OpenError::from_folder(&system(io::ErrorKind::Other)),
    ];

    for error in errors {
        assert_letters(error.kind());
        let printed = format!("{error} {error:?}");
        assert!(!printed.contains("planted"), "{printed}");
        assert!(!printed.contains("secret"), "{printed}");
        assert!(std::error::Error::source(&error).is_none());
    }
}

#[test]
fn a_folder_error_is_no_permission_full_disk_or_other() {
    for (kind, expected) in [
        (io::ErrorKind::PermissionDenied, OpenFailure::NoPermission),
        (io::ErrorKind::StorageFull, OpenFailure::DiskFull),
        (io::ErrorKind::AlreadyExists, OpenFailure::Other),
    ] {
        let error = OpenError::from_folder(&system(kind));

        assert_eq!(error.failure(), expected, "{kind:?}");
        assert_eq!(error.kind(), format!("{kind:?}"));
    }
}
