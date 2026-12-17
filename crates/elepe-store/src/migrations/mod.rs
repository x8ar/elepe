//! The embedded, append-only schema history.

use rusqlite_migration::{M, Migrations};

/// Every migration, oldest first. The number applied is kept in SQLite's
/// `user_version`. Never edit a released entry: append a new one.
pub(crate) fn all() -> Migrations<'static> {
    Migrations::new(vec![
        M::up(include_str!("001_initial.sql")),
        M::up(include_str!("002_play_details.sql")),
        M::up(include_str!("003_release_discs.sql")),
    ])
}
