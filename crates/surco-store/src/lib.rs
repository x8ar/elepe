//! SQLite adapter for Surco's persistence ports.
//!
//! The outer ring that owns every SQL statement: `surco-core` and the UI never
//! see a query.
//!
//! - [`Database`]: one connection behind a mutex, opened with the embedded
//!   migrations applied. Calls run on the blocking thread pool.
//! - [`SqliteShelf`]: the [`ShelfRepo`](surco_core::ports::ShelfRepo)
//!   implementation, the local copy of the user's saved albums.
//!
//! The listening-history tables exist from the first migration but are used
//! by later slices. Removing an album from the shelf never touches them.

mod db;
mod migrations;
mod shelf_repo;

pub use db::{Database, StoreError};
pub use shelf_repo::SqliteShelf;
