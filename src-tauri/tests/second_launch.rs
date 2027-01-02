//! What the running copy does when Elepé is launched again. No real window and
//! no second process: the callback is called as the single instance plugin
//! would call it, on Tauri's mock runtime.

use std::cell::RefCell;
use std::error::Error;
use std::io;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use elepe_core::model::{Album, Track};
use elepe_core::testing::FakePlayback;
use elepe_lib::commands::turntable::TurntableService;
use elepe_lib::database_key::MemoryKeyStore;
use elepe_lib::identity::Identity;
use elepe_lib::instance::{Raise, bring_forward, second_launch};
use elepe_lib::screen::{ScreenWatch, TopWindow};
use elepe_lib::start::{BoxContent, Notice};
use elepe_lib::{MAIN_WINDOW, manage_listening, storage};
use elepe_store::OpenFailure;
use tauri::test::{mock_builder, mock_context, noop_assets};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

type TestResult = Result<(), Box<dyn Error>>;

/// Everything the subscriber of a test wrote.
#[derive(Clone, Default)]
struct Written(Arc<Mutex<Vec<u8>>>);

impl io::Write for Written {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// The text of every line written while `action` ran, with no time or level,
/// so that a field or a second line would show.
fn lines_of(action: impl FnOnce()) -> Result<String, Box<dyn Error>> {
    let written = Written::default();
    let writer = written.clone();
    let subscriber = tracing_subscriber::fmt()
        .without_time()
        .with_level(false)
        .with_target(false)
        .with_ansi(false)
        .with_writer(move || writer.clone())
        .finish();
    tracing::subscriber::with_default(subscriber, action);
    let bytes = written.0.lock().unwrap_or_else(PoisonError::into_inner);
    Ok(String::from_utf8(bytes.clone())?)
}

/// The command line and folder of a second launch, full of what must not be
/// written.
fn planted() -> (Vec<String>, String) {
    let folder = r"C:\Users\planted-name\Music".to_owned();
    let arguments = vec![
        format!(r"{folder}\elepe.exe"),
        "planted-argument".to_owned(),
    ];
    (arguments, folder)
}

/// A record is on the platter, so that any turntable command would show in the
/// state or in what the player was asked. The window comes second: a launch
/// can arrive before there is one.
#[test]
fn a_second_launch_writes_one_fixed_line_and_leaves_the_turntable_alone() -> TestResult {
    let dir = tempfile::tempdir()?;
    let storage = storage::open(dir.path(), &MemoryKeyStore::with(7)).map_err(OpenFailure::code)?;
    let album = Album {
        id: "lp".into(),
        uri: "spotify:album:lp".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: vec![Track {
            uri: "spotify:track:1".into(),
            title: "One".into(),
            duration_ms: 60_000,
            disc_number: None,
        }],
    };
    tauri::async_runtime::block_on(storage.shelf.upsert(&[album]))?;
    let device = Arc::new(FakePlayback::new());
    let app = mock_builder().build(mock_context(noop_assets()))?;
    manage_listening(app.handle(), device.clone(), storage);
    let turntable = app.state::<TurntableService>();
    let cued = tauri::async_runtime::block_on(turntable.load("lp")).map_err(|e| e.message)?;
    let asked = device.calls();

    for with_window in [false, true] {
        if with_window {
            WebviewWindowBuilder::new(&app, MAIN_WINDOW, WebviewUrl::default()).build()?;
        }
        let (arguments, folder) = planted();

        let lines = lines_of(|| second_launch(app.handle(), arguments, folder))?;

        assert_eq!(lines, "Elepé was opened again\n", "window: {with_window}");
        assert_eq!(
            tauri::async_runtime::block_on(turntable.state()),
            Ok(cued.clone())
        );
        assert_eq!(device.calls(), asked, "window: {with_window}");
    }
    Ok(())
}

/// A window that records what it was asked to do.
#[derive(Default)]
struct Asked(RefCell<Vec<&'static str>>);

impl Raise for Asked {
    fn unminimize(&self) {
        self.0.borrow_mut().push("unminimize");
    }

    fn show(&self) {
        self.0.borrow_mut().push("show");
    }

    fn set_focus(&self) {
        self.0.borrow_mut().push("set_focus");
    }
}

#[test]
fn the_window_is_restored_then_shown_then_given_focus() {
    let window = Asked::default();

    bring_forward(&window);

    assert_eq!(*window.0.borrow(), ["unminimize", "show", "set_focus"]);
}

/// A box that stays open while its test holds the other end, and tells when it
/// is raised.
struct OpenBox {
    raised: Sender<()>,
    closed: Mutex<Receiver<()>>,
}

impl Notice for OpenBox {
    fn show(&self, _title: &str, _content: &BoxContent) {
        let closed = self.closed.lock().unwrap_or_else(PoisonError::into_inner);
        let _ = closed.recv_timeout(Duration::from_secs(10));
    }

    fn raise(&self) -> bool {
        let _ = self.raised.send(());
        true
    }
}

/// A window whose place among the others does not matter here.
struct Plain;

impl TopWindow for Plain {
    fn chosen(&self) -> bool {
        false
    }

    fn set_on_top(&self, _on_top: bool) {}
}

#[test]
fn a_second_launch_while_the_screen_box_is_open_raises_the_box() -> TestResult {
    let app = mock_builder().build(mock_context(noop_assets()))?;
    let (tell, raises) = channel();
    let (close, closed) = channel();
    let notice = OpenBox {
        raised: tell,
        closed: Mutex::new(closed),
    };
    let watch = ScreenWatch::new(Arc::new(notice), Arc::new(Plain), |_| {});
    app.manage(watch.clone());
    watch.failed();
    tauri::async_runtime::block_on(watch.wait(Identity::Release));
    let (arguments, folder) = planted();

    let lines = lines_of(|| second_launch(app.handle(), arguments, folder))?;

    assert_eq!(lines, "Elepé was opened again\n");
    raises.recv_timeout(Duration::from_secs(10))?;
    drop(close);
    Ok(())
}
