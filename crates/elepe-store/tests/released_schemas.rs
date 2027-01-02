//! Released schemas stay readable: a frozen example of each one opens with
//! every row, and no released script is edited.

mod common;

use common::{connect, key};
use std::fmt::Write as _;
use std::fs;
use std::path::PathBuf;

use elepe_store::Database;
use rusqlite::Connection;
use rusqlite::types::Value;
use sha2::{Digest, Sha256};

type TestResult = Result<(), Box<dyn std::error::Error>>;

/// The schema of the first release. Every schema from here up to the one before
/// the newest needs a frozen example.
const FIRST_RELEASED: i64 = 3;

/// The SHA-256 of every script. A value may change only if the script was never
/// released: a released script is never edited, the change goes in a new one.
const FINGERPRINTS: &[(&str, &str)] = &[
    (
        "001_initial.sql",
        "5c8fddcdf98eb617f327da447ecdcdd91849bcdaaece771be01c23f96080f3d4",
    ),
    (
        "002_play_details.sql",
        "73bcd3752ca020825074cc4b6ffd791aa1432a4e8e8bd62a76597f376342c87d",
    ),
    (
        "003_release_discs.sql",
        "867558466b319e83644d4a947ff2c73cf7867d89e7bd7bc36f3133b51741d579",
    ),
];

fn crate_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn fixture_path(version: i64) -> PathBuf {
    crate_dir().join(format!("tests/fixtures/schema-{version}.sql"))
}

/// The name and SHA-256 of every script in the folder. Read only.
fn scripts() -> Result<Vec<(String, String)>, Box<dyn std::error::Error>> {
    let mut scripts = Vec::new();
    for entry in fs::read_dir(crate_dir().join("src/migrations"))? {
        let path = entry?.path();
        if path.extension().is_some_and(|extension| extension == "sql") {
            let name = path.file_name().ok_or("a script with no name")?;
            let name = name.to_string_lossy().into_owned();
            let hash =
                Sha256::digest(fs::read(&path)?)
                    .iter()
                    .fold(String::new(), |mut hex, byte| {
                        let _ = write!(hex, "{byte:02x}");
                        hex
                    });
            scripts.push((name, hash));
        }
    }
    scripts.sort();
    Ok(scripts)
}

/// What is wrong between the scripts in the folder and the fingerprints kept
/// here, one sentence per script.
fn script_problems(scripts: &[(String, String)], kept: &[(&str, &str)]) -> Vec<String> {
    let changed = scripts.iter().filter_map(|(name, hash)| {
        match kept.iter().find(|(known, _)| known == name) {
            None => Some(format!("{name} has no fingerprint, its SHA-256 is {hash}")),
            Some((_, expected)) if expected != hash => {
                Some(format!("{name} was edited, its SHA-256 is now {hash}"))
            }
            Some(_) => None,
        }
    });
    let gone = kept
        .iter()
        .filter(|(known, _)| !scripts.iter().any(|(name, _)| name == known))
        .map(|(known, _)| format!("{known} has a fingerprint and is gone"));
    changed.chain(gone).collect()
}

/// The released schemas, up to the one before `newest`, that have no fixture.
fn released_without_fixture(newest: i64, fixtures: &[i64]) -> Vec<i64> {
    (FIRST_RELEASED..newest)
        .filter(|version| !fixtures.contains(version))
        .collect()
}

fn user_version(conn: &Connection) -> Result<i64, rusqlite::Error> {
    conn.query_row("PRAGMA user_version", [], |row| row.get(0))
}

type SchemaEntry = (String, String, String, Option<String>);

fn schema(conn: &Connection) -> Result<Vec<SchemaEntry>, rusqlite::Error> {
    conn.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name")?
        .query_map([], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })?
        .collect()
}

/// The rows of one table, with only the columns it had when they were written.
struct Table {
    name: String,
    columns: String,
    rows: Vec<Vec<Value>>,
}

fn rows(conn: &Connection, table: &str, columns: &str) -> Result<Vec<Vec<Value>>, rusqlite::Error> {
    let mut statement = conn.prepare(&format!("SELECT {columns} FROM {table} ORDER BY rowid"))?;
    let width = statement.column_count();
    statement
        .query_map([], |row| (0..width).map(|index| row.get(index)).collect())?
        .collect()
}

fn snapshot(conn: &Connection) -> Result<Vec<Table>, rusqlite::Error> {
    let names = conn
        .prepare(
            "SELECT name FROM sqlite_schema \
             WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )?
        .query_map([], |row| row.get(0))?
        .collect::<Result<Vec<String>, _>>()?;
    names
        .into_iter()
        .map(|name| {
            let columns = conn
                .prepare(&format!("SELECT * FROM {name}"))?
                .column_names()
                .join(", ");
            let rows = rows(conn, &name, &columns)?;
            Ok(Table {
                name,
                columns,
                rows,
            })
        })
        .collect()
}

/// Opens the fixture of one released schema with the current program.
fn opens_as_a_new_database_with_every_row(version: i64) -> TestResult {
    let script = fs::read_to_string(fixture_path(version))?;
    let dir = tempfile::tempdir()?;
    let new = dir.path().join("new.db");
    let old = dir.path().join("elepe.db");
    Database::open(&new, &key())?;
    connect(&old)?.execute_batch(&script)?;
    let before = {
        let conn = connect(&old)?;
        assert_eq!(user_version(&conn)?, version);
        snapshot(&conn)?
    };
    for table in &before {
        assert_ne!(table.rows.len(), 0, "no invented row in {}", table.name);
    }

    Database::open(&old, &key())?;

    let conn = connect(&old)?;
    let new = connect(&new)?;
    assert_eq!(user_version(&conn)?, user_version(&new)?);
    assert_eq!(schema(&conn)?, schema(&new)?);
    for table in before {
        assert_eq!(
            rows(&conn, &table.name, &table.columns)?,
            table.rows,
            "schema {version}, table {}",
            table.name
        );
    }
    Ok(())
}

#[test]
fn every_fixture_opens_as_a_new_database_with_every_row() -> TestResult {
    // Schema 3 is opened by name, so a missing file cannot pass unnoticed.
    opens_as_a_new_database_with_every_row(FIRST_RELEASED)?;
    let later = (FIRST_RELEASED + 1..).take_while(|&version| fixture_path(version).is_file());
    for version in later {
        opens_as_a_new_database_with_every_row(version)?;
    }
    Ok(())
}

#[test]
fn no_released_script_has_been_edited() -> TestResult {
    let scripts = scripts()?;
    assert_eq!(
        script_problems(&scripts, FINGERPRINTS),
        Vec::<String>::new()
    );
    Ok(())
}

#[test]
fn every_released_schema_has_a_fixture() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    Database::open(&path, &key())?;
    let newest = user_version(&connect(&path)?)?;
    // Schema 3 is required by name, also while it is the newest one.
    assert!(fixture_path(3).is_file(), "schema-3.sql is missing");
    let fixtures: Vec<i64> = (FIRST_RELEASED..=newest)
        .filter(|&version| fixture_path(version).is_file())
        .collect();

    assert_eq!(
        released_without_fixture(newest, &fixtures),
        Vec::<i64>::new()
    );
    Ok(())
}

fn owned(scripts: &[(&str, &str)]) -> Vec<(String, String)> {
    scripts
        .iter()
        .map(|&(name, hash)| (name.to_owned(), hash.to_owned()))
        .collect()
}

#[test]
fn the_script_guard_names_an_edited_a_new_and_a_missing_script() {
    let kept = [("001.sql", "aa"), ("002.sql", "bb")];

    assert_eq!(script_problems(&owned(&kept), &kept), Vec::<String>::new());
    assert_eq!(
        script_problems(&owned(&[("001.sql", "aa"), ("002.sql", "cc")]), &kept),
        ["002.sql was edited, its SHA-256 is now cc"]
    );
    assert_eq!(
        script_problems(
            &owned(&[("001.sql", "aa"), ("002.sql", "bb"), ("003.sql", "dd")]),
            &kept
        ),
        ["003.sql has no fingerprint, its SHA-256 is dd"]
    );
    assert_eq!(
        script_problems(&owned(&[("001.sql", "aa")]), &kept),
        ["002.sql has a fingerprint and is gone"]
    );
}

#[test]
fn the_fixture_guard_names_each_released_schema_without_one() {
    assert_eq!(released_without_fixture(3, &[]), Vec::<i64>::new());
    assert_eq!(released_without_fixture(4, &[]), [3]);
    assert_eq!(released_without_fixture(6, &[4]), [3, 5]);
    assert_eq!(released_without_fixture(5, &[3, 4]), Vec::<i64>::new());
}
