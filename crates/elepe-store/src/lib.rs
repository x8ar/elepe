//! SQLite adapter for Elepé's persistence ports.
//!
//! The outer ring that owns every SQL statement: `elepe-core` and the UI never
//! see a query.
//!
//! - [`Database`]: one connection behind a mutex, opened with the embedded
//!   migrations applied. Calls run on the blocking thread pool.
//! - [`DatabaseKey`]: what the file and its copies are encrypted with. Who
//!   opens the database keeps it.
//! - [`SqliteShelf`]: the [`ShelfRepo`](elepe_core::ports::ShelfRepo)
//!   implementation, the local copy of the user's saved albums.
//!
//! - [`SqlitePlayLog`]: the [`PlayLog`](elepe_core::ports::PlayLog)
//!   implementation, the plays fetched from recently-played and the sync
//!   cursor.
//! - [`SqliteQuotaPauses`], the
//!   [`QuotaPauseRepo`](elepe_core::ports::QuotaPauseRepo) implementation: the
//!   quota pauses that outlive a restart.
//! - [`SqliteListenLog`]: the [`ListenLog`](elepe_core::ports::ListenLog)
//!   implementation, the album listens with their sides and the log of
//!   albums heard in full.
//! - [`SqliteListenerData`]: the [`ListenerData`](elepe_core::ports::ListenerData)
//!   implementation, which deletes the shelf, the history and the copies.
//!
//! Removing an album from the shelf never touches the listening history.

mod backup;
mod contents;
#[cfg(feature = "convert")]
mod convert;
mod db;
mod key;
mod listen_log;
mod listener_data;
mod migrations;
mod open;
mod play_log;
mod quota_pauses;
mod shelf_repo;
mod time;

#[cfg(feature = "convert")]
pub use convert::{ConvertError, encrypt, is_plain};
pub use db::{Database, StoreError};
pub use key::DatabaseKey;
pub use listen_log::SqliteListenLog;
pub use listener_data::SqliteListenerData;
pub use open::{OpenError, OpenFailure};
pub use play_log::SqlitePlayLog;
pub use quota_pauses::SqliteQuotaPauses;
pub use shelf_repo::SqliteShelf;
