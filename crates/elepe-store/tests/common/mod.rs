//! What the tests share to reach a database beside the adapter.

use std::path::Path;

use elepe_store::DatabaseKey;
use rusqlite::Connection;

/// The key of every test.
pub fn key() -> DatabaseKey {
    DatabaseKey::new([0xa7; 32])
}

/// A second connection, with the key given as `SQLCipher` takes it.
pub fn connect(path: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "key", format!("x'{}'", key().expose()))?;
    Ok(conn)
}
