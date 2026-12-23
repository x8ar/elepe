//! The files of the local log: `elepe.log`, and two older ones beside it,
//! `elepe.1.log` and `elepe.2.log`, the oldest.
//!
//! Nothing here may disturb the app. A write that fails loses its line in
//! silence: there is no panic, no error to anyone and no `tracing` call, which
//! would come back here. The lines that were lost are counted, and the next
//! write that works says how many there were.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write as _};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError, TryLockError};
use std::thread;
use std::time::{Duration, Instant};

use super::layer::{LineSink, now};

/// The most one file of the log holds.
pub const MAX_FILE: u64 = 524_288;
/// The most one line holds, without its line break.
pub const MAX_LINE: usize = 1_024;

const CURRENT: &str = "elepe.log";
const NEWER: &str = "elepe.1.log";
const OLDEST: &str = "elepe.2.log";
/// How long a panic waits for a line under way before it gives its own up.
const PANIC_WAIT: Duration = Duration::from_millis(100);

/// Writes the log into one folder.
pub struct Writer {
    dir: PathBuf,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    /// The current file. `None` until it can be opened, and again after a write
    /// or a rotation that failed, so that the next line starts from what is on
    /// the disk.
    file: Option<File>,
    size: u64,
    lost: u64,
}

impl Writer {
    /// A writer over `dir`, which is created if it is missing. It never fails:
    /// when the folder or the file cannot be had, it tries again at each line.
    pub fn open(dir: PathBuf) -> Self {
        let writer = Self {
            dir,
            state: Mutex::default(),
        };
        // A failure is tried again, and counted, when there is a line to write.
        let _ = writer.reopen(&mut writer.state.lock().unwrap_or_else(PoisonError::into_inner));
        writer
    }

    /// Writes `text` as one line, after saying how many were lost before it.
    fn write(&self, state: &mut State, text: &str) {
        if state.lost > 0 {
            let notice = format!(
                "{} WARN log lines were lost count={}",
                now().to_rfc3339(),
                state.lost
            );
            if self.put(state, &notice).is_ok() {
                state.lost = 0;
            }
        }
        if self.put(state, text).is_err() {
            state.lost = state.lost.saturating_add(1);
        }
    }

    /// Appends one line, rotating first when the current file has no room.
    fn put(&self, state: &mut State, text: &str) -> io::Result<()> {
        let line = one_line(text);
        let length = line.len() as u64;
        if state.file.is_none() {
            self.reopen(state)?;
        }
        if state.size + length > MAX_FILE {
            // Closed before the renames.
            state.file = None;
            self.rotate()?;
            self.reopen(state)?;
        }
        let Some(file) = state.file.as_mut() else {
            return Err(io::ErrorKind::NotFound.into());
        };
        // One call and no buffer of ours: the line is with the system when this
        // returns, so it survives a killed process.
        if let Err(error) = file.write_all(line.as_bytes()) {
            // Part of it may be on the disk: the size is read again.
            state.file = None;
            return Err(error);
        }
        state.size += length;
        Ok(())
    }

    fn reopen(&self, state: &mut State) -> io::Result<()> {
        fs::create_dir_all(&self.dir)?;
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.dir.join(CURRENT))?;
        state.size = file.metadata()?.len();
        state.file = Some(file);
        Ok(())
    }

    /// The newer file becomes the oldest one, then the current file the newer
    /// one. It stops at the first rename that is refused, so that nothing newer
    /// is overwritten. A file that is not there is one rename less to do.
    fn rotate(&self) -> io::Result<()> {
        for (from, to) in [(NEWER, OLDEST), (CURRENT, NEWER)] {
            match fs::rename(self.dir.join(from), self.dir.join(to)) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
                _ => {}
            }
        }
        Ok(())
    }
}

impl LineSink for Writer {
    fn line(&self, text: &str) {
        // A thread that panicked with the lock held leaves a state that still
        // works: at worst its line is half written.
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        self.write(&mut state, text);
    }
}

impl Writer {
    /// Takes `text` as one line from a panic hook. The thread that panicked may
    /// be the one that holds the lock, so it waits for [`PANIC_WAIT`] at most
    /// and then gives the line up: a panic must never hang.
    pub fn line_from_panic(&self, text: &str) {
        let deadline = Instant::now() + PANIC_WAIT;
        loop {
            match self.state.try_lock() {
                Ok(mut state) => return self.write(&mut state, text),
                Err(TryLockError::Poisoned(state)) => {
                    return self.write(&mut state.into_inner(), text);
                }
                Err(TryLockError::WouldBlock) if Instant::now() < deadline => {
                    thread::sleep(Duration::from_millis(5));
                }
                Err(TryLockError::WouldBlock) => return,
            }
        }
    }

    /// Holds the lock of the writer, as a line under way does.
    #[cfg(test)]
    pub(super) fn hold(&self) -> impl Sized + '_ {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl LineSink for Arc<Writer> {
    fn line(&self, text: &str) {
        self.as_ref().line(text);
    }
}

/// `text` as it goes to the file: with no line break inside, at most
/// [`MAX_LINE`] bytes long, and ended by one.
fn one_line(text: &str) -> String {
    let cut = text.floor_char_boundary(MAX_LINE);
    let mut line = text
        .get(..cut)
        .unwrap_or_default()
        .replace(['\r', '\n'], " ");
    line.push('\n');
    line
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;
    use std::process::{Command, Stdio};
    use std::thread;
    use std::time::{Duration, Instant};

    use super::{LineSink, MAX_FILE, MAX_LINE, PANIC_WAIT, Writer};

    const CURRENT: &str = "elepe.log";
    const NEWER: &str = "elepe.1.log";
    const OLDEST: &str = "elepe.2.log";

    fn read(dir: &Path, name: &str) -> String {
        fs::read_to_string(dir.join(name)).unwrap_or_default()
    }

    fn size(dir: &Path, name: &str) -> u64 {
        fs::metadata(dir.join(name)).map_or(0, |file| file.len())
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    /// A file of exactly the most a file holds, made of `fill`.
    fn full(dir: &Path, name: &str, fill: char) {
        let mut text = fill
            .to_string()
            .repeat(usize::try_from(MAX_FILE).unwrap() - 1);
        text.push('\n');
        fs::write(dir.join(name), text).unwrap();
    }

    /// The sentence of the line the writer adds by itself, without its time.
    fn untimed(line: &str) -> &str {
        line.split_once(' ').map_or(line, |(_, rest)| rest)
    }

    #[test]
    fn a_missing_folder_is_created_when_the_log_opens() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("data").join("logs");

        let writer = Writer::open(dir.clone());
        assert_eq!(names(&dir), [CURRENT]);
        writer.line("first");

        assert_eq!(read(&dir, CURRENT), "first\n");
    }

    #[test]
    fn a_folder_removed_later_is_created_again() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("logs");
        fs::write(&dir, "in the way").unwrap();
        let writer = Writer::open(dir.clone());

        fs::remove_file(&dir).unwrap();
        writer.line("after");

        assert_eq!(
            untimed(read(&dir, CURRENT).lines().last().unwrap()),
            "after"
        );
    }

    #[test]
    fn a_restart_appends_and_counts_what_the_file_already_holds() {
        let dir = tempfile::tempdir().unwrap();
        Writer::open(dir.path().to_owned()).line("first run");
        Writer::open(dir.path().to_owned()).line("second run");

        assert_eq!(read(dir.path(), CURRENT), "first run\nsecond run\n");

        full(dir.path(), CURRENT, 'a');
        Writer::open(dir.path().to_owned()).line("third run");

        assert_eq!(read(dir.path(), CURRENT), "third run\n");
        assert_eq!(size(dir.path(), NEWER), MAX_FILE);
    }

    #[test]
    fn a_line_that_just_fits_stays_and_the_next_one_rotates() {
        let dir = tempfile::tempdir().unwrap();
        let held = usize::try_from(MAX_FILE).unwrap() - "fits\n".len();
        fs::write(dir.path().join(CURRENT), "a".repeat(held)).unwrap();
        let writer = Writer::open(dir.path().to_owned());

        writer.line("fits");
        assert_eq!(size(dir.path(), CURRENT), MAX_FILE);
        assert_eq!(names(dir.path()), [CURRENT]);

        writer.line("next");
        assert_eq!(read(dir.path(), CURRENT), "next\n");
        assert_eq!(size(dir.path(), NEWER), MAX_FILE);
    }

    #[test]
    fn rotation_keeps_three_files_with_the_newest_lines_in_the_current_one() {
        let dir = tempfile::tempdir().unwrap();
        let writer = Writer::open(dir.path().to_owned());
        let filler = "x".repeat(1_000);
        // Over four files' worth.
        let lines = 2_200;

        for number in 0..lines {
            writer.line(&format!("{number:05} {filler}"));
        }

        assert_eq!(
            names(dir.path()),
            [NEWER, OLDEST, CURRENT].map(String::from)
        );
        let kept: String = [OLDEST, NEWER, CURRENT]
            .map(|name| {
                assert!(size(dir.path(), name) <= MAX_FILE, "{name}");
                read(dir.path(), name)
            })
            .concat();
        let numbers: Vec<usize> = kept
            .lines()
            .map(|line| {
                let (number, rest) = line.split_once(' ').unwrap();
                assert_eq!(rest, filler, "no line is split");
                number.parse().unwrap()
            })
            .collect();
        assert!(numbers[0] > 0, "the oldest lines are gone");
        assert_eq!(numbers, (numbers[0]..lines).collect::<Vec<_>>());
    }

    #[test]
    fn one_line_stays_one_line() {
        let dir = tempfile::tempdir().unwrap();

        Writer::open(dir.path().to_owned()).line("one\r\ntwo\nthree\rfour");

        assert_eq!(read(dir.path(), CURRENT), "one  two three four\n");
    }

    #[test]
    fn a_long_line_is_cut_on_a_character_boundary() {
        let dir = tempfile::tempdir().unwrap();
        let writer = Writer::open(dir.path().to_owned());
        // The limit falls in the middle of the last two-byte letter.
        let start = "a".repeat(MAX_LINE - 1);

        writer.line(&format!("{start}\u{e9}tail"));
        writer.line(&"b".repeat(MAX_LINE + 500));
        writer.line(&"c".repeat(MAX_LINE));

        assert_eq!(
            read(dir.path(), CURRENT),
            format!(
                "{start}\n{}\n{}\n",
                "b".repeat(MAX_LINE),
                "c".repeat(MAX_LINE)
            )
        );
    }

    #[test]
    fn lines_of_several_threads_stay_whole() {
        let dir = tempfile::tempdir().unwrap();
        let writer = Writer::open(dir.path().to_owned());

        thread::scope(|scope| {
            for letter in ["a", "b", "c", "d"] {
                let writer = &writer;
                scope.spawn(move || {
                    for _ in 0..100 {
                        writer.line(&letter.repeat(200));
                    }
                });
            }
        });

        let text = read(dir.path(), CURRENT);
        assert_eq!(text.lines().count(), 400);
        for line in text.lines() {
            let first = line.chars().next().unwrap();
            assert_eq!(line, first.to_string().repeat(200));
        }
    }

    /// A folder that is not empty, named like the oldest file, cannot be
    /// replaced by a rename on any system.
    #[test]
    fn a_blocked_rename_loses_lines_grows_nothing_and_reports_the_count() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join(OLDEST)).unwrap();
        fs::write(dir.path().join(OLDEST).join("inside"), "x").unwrap();
        full(dir.path(), NEWER, 'n');
        full(dir.path(), CURRENT, 'c');
        let writer = Writer::open(dir.path().to_owned());

        for _ in 0..3 {
            writer.line("lost");
        }

        assert_eq!(
            names(dir.path()),
            [NEWER, OLDEST, CURRENT].map(String::from)
        );
        assert_eq!(size(dir.path(), CURRENT), MAX_FILE);
        assert!(
            read(dir.path(), NEWER).starts_with('n'),
            "nothing newer is lost"
        );

        fs::remove_dir_all(dir.path().join(OLDEST)).unwrap();
        writer.line("back");
        writer.line("and on");

        let text = read(dir.path(), CURRENT);
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.len(), 3, "{lines:?}");
        assert_eq!(untimed(lines[0]), "WARN log lines were lost count=3");
        assert_eq!(lines[0].split_once(' ').unwrap().0.len(), 24);
        assert_eq!(lines[1..], ["back", "and on"]);
        assert!(read(dir.path(), OLDEST).starts_with('n'));
        assert!(read(dir.path(), NEWER).starts_with('c'));
    }

    /// What a rotation that stopped half way leaves behind.
    #[test]
    fn a_rotation_with_no_newer_file_keeps_the_oldest_one() {
        let dir = tempfile::tempdir().unwrap();
        full(dir.path(), OLDEST, 'o');
        full(dir.path(), CURRENT, 'c');

        Writer::open(dir.path().to_owned()).line("next");

        assert!(read(dir.path(), OLDEST).starts_with('o'));
        assert!(read(dir.path(), NEWER).starts_with('c'));
        assert_eq!(read(dir.path(), CURRENT), "next\n");
    }

    /// Opens `path` as another program would, sharing only what `share` says.
    #[cfg(windows)]
    fn held(path: &Path, share: u32) -> fs::File {
        use std::os::windows::fs::OpenOptionsExt;

        fs::OpenOptions::new()
            .read(true)
            .share_mode(share)
            .open(path)
            .unwrap()
    }

    #[cfg(windows)]
    #[test]
    fn a_file_held_without_sharing_blocks_the_rotation_until_it_is_released() {
        let dir = tempfile::tempdir().unwrap();
        full(dir.path(), OLDEST, 'o');
        full(dir.path(), NEWER, 'n');
        full(dir.path(), CURRENT, 'c');
        let writer = Writer::open(dir.path().to_owned());
        let other = held(&dir.path().join(OLDEST), 0);

        writer.line("lost");
        assert_eq!(size(dir.path(), CURRENT), MAX_FILE);
        assert!(read(dir.path(), NEWER).starts_with('n'));

        drop(other);
        writer.line("back");

        let text = read(dir.path(), CURRENT);
        assert!(
            text.contains("log lines were lost count=1\nback\n"),
            "{text}"
        );
        assert_eq!(
            names(dir.path()),
            [NEWER, OLDEST, CURRENT].map(String::from)
        );
    }

    /// The current file is shared for reading and writing but not for a
    /// rename, so the first rename works and the second does not.
    #[cfg(windows)]
    #[test]
    fn when_only_the_first_rename_works_the_next_try_goes_on() {
        const READ_AND_WRITE: u32 = 0x1 | 0x2;

        let dir = tempfile::tempdir().unwrap();
        full(dir.path(), NEWER, 'n');
        full(dir.path(), CURRENT, 'c');
        let writer = Writer::open(dir.path().to_owned());
        let other = held(&dir.path().join(CURRENT), READ_AND_WRITE);

        writer.line("lost");
        writer.line("lost");
        assert_eq!(names(dir.path()), [OLDEST, CURRENT].map(String::from));
        assert!(read(dir.path(), OLDEST).starts_with('n'));
        assert_eq!(size(dir.path(), CURRENT), MAX_FILE);

        drop(other);
        writer.line("back");

        assert!(read(dir.path(), OLDEST).starts_with('n'));
        assert!(read(dir.path(), NEWER).starts_with('c'));
        assert!(read(dir.path(), CURRENT).ends_with("count=2\nback\n"));
    }

    /// The read-only mark of a folder stops nothing on Windows, so the file
    /// is marked instead.
    #[test]
    fn a_read_only_file_loses_lines_in_silence_until_it_can_be_written() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(CURRENT);
        fs::write(&path, "kept\n").unwrap();
        let writable = fs::metadata(&path).unwrap().permissions();
        let mut read_only = writable.clone();
        read_only.set_readonly(true);
        fs::set_permissions(&path, read_only).unwrap();

        let writer = Writer::open(dir.path().to_owned());
        writer.line("lost");
        assert_eq!(read(dir.path(), CURRENT), "kept\n");

        fs::set_permissions(&path, writable).unwrap();
        writer.line("back");

        let text = read(dir.path(), CURRENT);
        assert!(text.starts_with("kept\n"), "{text}");
        assert!(text.ends_with("count=1\nback\n"), "{text}");
    }

    #[test]
    fn a_file_where_the_folder_should_be_is_left_alone() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        fs::write(&data, "not a folder").unwrap();

        let writer = Writer::open(data.join("logs"));
        writer.line("lost");

        assert_eq!(fs::read_to_string(&data).unwrap(), "not a folder");
        assert_eq!(names(root.path()), ["data"]);
    }

    #[test]
    fn a_panic_line_is_written_when_the_lock_is_free_or_comes_free_in_time() {
        let dir = tempfile::tempdir().unwrap();
        let writer = Writer::open(dir.path().to_owned());

        writer.line_from_panic("at once");
        let held = writer.hold();
        thread::scope(|scope| {
            scope.spawn(|| writer.line_from_panic("after a wait"));
            thread::sleep(Duration::from_millis(10));
            drop(held);
        });

        assert_eq!(read(dir.path(), CURRENT), "at once\nafter a wait\n");
    }

    #[test]
    fn a_panic_line_gives_up_on_a_lock_that_stays_taken() {
        let dir = tempfile::tempdir().unwrap();
        let writer = Writer::open(dir.path().to_owned());

        let held = writer.hold();
        let started = Instant::now();
        // On this thread, as a panic in the middle of a line would be.
        writer.line_from_panic("lost");
        let waited = started.elapsed();
        drop(held);

        assert!(waited >= PANIC_WAIT, "{waited:?}");
        assert!(waited < Duration::from_secs(5), "{waited:?}");
        assert_eq!(read(dir.path(), CURRENT), "");
    }

    #[test]
    fn a_panic_line_is_written_after_a_thread_panicked_with_the_lock() {
        let dir = tempfile::tempdir().unwrap();
        let writer = Writer::open(dir.path().to_owned());

        thread::scope(|scope| {
            let poisoner = scope.spawn(|| {
                let _held = writer.hold();
                panic!("poisons the lock");
            });
            assert!(poisoner.join().is_err());
        });
        writer.line_from_panic("still written");

        assert_eq!(read(dir.path(), CURRENT), "still written\n");
    }

    const CHILD_FOLDER: &str = "ELEPE_LOG_TEST_CHILD";
    const CHILD_READY: &str = "ready";

    /// The other half of the next test: it does nothing unless that test
    /// started it, in a process of its own.
    #[test]
    fn a_child_process_that_writes_a_line_and_waits_to_be_killed() {
        let Some(dir) = std::env::var_os(CHILD_FOLDER).map(std::path::PathBuf::from) else {
            return;
        };
        let writer = Writer::open(dir.clone());
        writer.line("written before the kill");
        fs::write(dir.join(CHILD_READY), "").unwrap();
        // Long enough to be killed, short enough not to be left behind.
        thread::sleep(Duration::from_mins(1));
    }

    #[test]
    fn a_line_is_there_after_the_process_is_killed() {
        let dir = tempfile::tempdir().unwrap();
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "log::writer::tests::a_child_process_that_writes_a_line_and_waits_to_be_killed",
            ])
            .env(CHILD_FOLDER, dir.path())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let ready = dir.path().join(CHILD_READY);
        let deadline = Instant::now() + Duration::from_secs(30);
        while !ready.exists() && child.try_wait().unwrap().is_none() && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(10));
        }
        let was_ready = ready.exists();

        child.kill().unwrap();
        child.wait().unwrap();

        assert!(was_ready, "the child did not write");
        assert_eq!(read(dir.path(), CURRENT), "written before the kill\n");
    }
}
