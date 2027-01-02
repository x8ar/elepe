//! Encrypts the database of one copy of Elepé that was made before the
//! encryption. Close Elepé first.
//!
//! ```text
//! cargo run -p elepe --example encrypt -- development
//! cargo run -p elepe --example encrypt -- release
//! ```
//!
//! The old file stays beside the new one as `elepe.db-plain`. Delete it, with
//! `elepe.db-plain-wal` and `elepe.db-plain-shm`, once you have seen your shelf
//! and history in Elepé. It touches no file in `backups`.

use std::error::Error;
use std::path::Path;

use elepe_lib::database_key::find_or_make;
use elepe_lib::identity::Identity;
use elepe_lib::storage::DATABASE_FILE;

/// The copy that `word` names, with its folder.
fn copy(word: Option<&str>) -> Option<(Identity, &'static str)> {
    match word {
        Some("development") => Some((Identity::Development, "x8ar.elepe.dev")),
        Some("release") => Some((Identity::Release, "x8ar.elepe")),
        _ => None,
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let word = std::env::args().nth(1);
    let Some((identity, folder)) = copy(word.as_deref()) else {
        return Err("say which copy: development or release".into());
    };
    let local = std::env::var("LOCALAPPDATA")?;
    let file = Path::new(&local).join(folder).join(DATABASE_FILE);
    // Before the key: one that is made for an encrypted file would hide that
    // its own is gone.
    if !elepe_store::is_plain(&file) {
        return Err("there is no database without encryption in that copy".into());
    }
    let key = find_or_make(&identity.keys(), false)
        .map_err(|error| format!("no key: {}", error.kind()))?;
    let old = elepe_store::encrypt(&file, &key)?;
    println!("Done. The old file is {}", old.display());
    Ok(())
}
