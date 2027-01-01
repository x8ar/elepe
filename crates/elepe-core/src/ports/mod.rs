//! Ports: the interfaces the domain needs from the outside world.
//!
//! Adapter crates (`elepe-spotify`, `elepe-store`) implement them; the
//! application shell injects them. Every port has an in-memory fake in
//! `elepe_core::testing` (feature `fakes`).
//!
//! Async ports use `async-trait` so they stay object-safe and `Send`.
//! Errors are [`PortError`]s: typed, and never carrying tokens or raw
//! provider responses.

mod clock;
mod error;
mod library;
mod listen_log;
mod listener_data;
mod play_log;
mod playback;
mod quota;
mod session;
mod shelf;

pub use clock::Clock;
pub use error::{PortError, PortErrorKind};
pub use library::{AlbumDetails, AlbumSummary, LibraryPort, Page, SavedAlbum};
pub use listen_log::{AlbumListenStatus, HeardAlbum, ListenId, ListenLog, SideListen};
pub use listener_data::ListenerData;
pub use play_log::{PlayLog, PlayRecord, PlaySource, RecentPlaysPort};
pub use playback::{DeviceVolume, PlaybackPort, PlaybackSnapshot};
pub use quota::{QuotaPause, QuotaPauseRepo, RequestKind};
pub use session::{SessionPort, SessionStatus};
pub use shelf::ShelfRepo;

/// Result alias for port operations.
pub type PortResult<T> = Result<T, PortError>;
