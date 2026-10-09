//! How instants are written in the database.

use elepe_core::model::UtcMillis;

use crate::db::StoreError;

/// Reads a stored instant. `what` names the column for the error, which never
/// repeats the stored text.
pub(crate) fn read(text: &str, what: &str) -> Result<UtcMillis, StoreError> {
    UtcMillis::parse_rfc3339(text).ok_or_else(|| StoreError::Corrupt(what.to_owned()))
}
