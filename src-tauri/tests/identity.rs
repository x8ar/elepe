//! Who the app says it is, read from the same build-time context the real app
//! uses, under Tauri's mock runtime.
//!
//! These tests ask for real folder paths and only compare them. Building the
//! mock app creates no window and no folder. Nothing here may open one.

use std::path::PathBuf;

use elepe_lib::client_id::ClientIdStore;
use elepe_lib::identity::{Identity, data_dir};
use tauri::Manager;
use tauri::test::{MockRuntime, mock_builder};

/// The local folder of this machine, and the one a copy of `identity` uses.
fn folders(identity: Identity) -> tauri::Result<(PathBuf, PathBuf)> {
    let app = mock_builder().build(elepe_lib::context::<MockRuntime>(identity))?;
    Ok((app.path().local_data_dir()?, data_dir(app.handle())?))
}

#[test]
fn each_identity_keeps_its_files_in_its_own_local_folder() -> tauri::Result<()> {
    let (local, release) = folders(Identity::Release)?;
    let (_, development) = folders(Identity::Development)?;

    assert_eq!(release, local.join("x8ar.elepe"));
    assert_eq!(development, local.join("x8ar.elepe.dev"));
    Ok(())
}

#[test]
fn the_built_context_reports_the_cargo_version() {
    let context = elepe_lib::context::<MockRuntime>(Identity::Release);

    assert_eq!(
        context.package_info().version.to_string(),
        env!("CARGO_PKG_VERSION")
    );
}

/// Only the path is asked for: nothing is opened.
#[test]
fn the_client_id_file_of_each_identity_is_in_its_local_folder() -> tauri::Result<()> {
    for (identity, folder) in [
        (Identity::Release, "x8ar.elepe"),
        (Identity::Development, "x8ar.elepe.dev"),
    ] {
        let (local, data) = folders(identity)?;

        let file = ClientIdStore::in_dir(&data);

        assert_eq!(file.path(), local.join(folder).join("spotify.json"));
    }
    Ok(())
}
