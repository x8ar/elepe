//! `log_folder_open` through Tauri's own argument handling, with the mock
//! runtime. The command declares no argument, so a webview that names a folder
//! changes nothing. No real folder is shown: the opener is a fake.

use std::error::Error;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use elepe_lib::commands::log::{self, FolderOpener, LogFolderService};
use serde_json::{Value, json};
use tauri::WebviewUrl;
use tauri::WebviewWindowBuilder;
use tauri::http::HeaderMap;
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{INVOKE_KEY, get_ipc_response, mock_builder, mock_context, noop_assets};
use tauri::webview::InvokeRequest;

/// Remembers each folder it is asked to show.
#[derive(Default)]
struct Asked(Mutex<Vec<PathBuf>>);

impl FolderOpener for Asked {
    fn open(&self, folder: &Path) -> io::Result<()> {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(folder.to_path_buf());
        Ok(())
    }
}

#[test]
fn a_path_from_the_webview_is_never_read() -> Result<(), Box<dyn Error>> {
    let data_dir = tempfile::tempdir()?;
    let elsewhere = tempfile::tempdir()?;
    let other = elsewhere.path().join("other");
    let opener = Arc::new(Asked::default());
    let app = mock_builder()
        .manage(LogFolderService::new(data_dir.path(), opener.clone()))
        .invoke_handler(tauri::generate_handler![log::log_folder_open])
        .build(mock_context(noop_assets()))?;
    let webview = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default()).build()?;
    let origin = if cfg!(any(windows, target_os = "android")) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    let named = json!({ "folder": other, "path": other, "dataDir": other, "with": "calc" });

    for body in [InvokeBody::default(), InvokeBody::Json(named)] {
        let request = InvokeRequest {
            cmd: "log_folder_open".into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: origin.parse()?,
            body,
            headers: HeaderMap::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        let answer = get_ipc_response(&webview, request)
            .map(tauri::ipc::InvokeResponseBody::deserialize::<Value>);

        assert!(matches!(answer, Ok(Ok(Value::Null))), "{answer:?}");
    }

    let shown = opener
        .0
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clone();
    let folder = data_dir.path().join("logs");
    assert_eq!(shown, [folder.clone(), folder]);
    assert!(!other.exists());
    Ok(())
}
