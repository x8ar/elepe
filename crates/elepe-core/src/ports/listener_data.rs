//! What Elepé keeps about the listener, as one thing that can be deleted.

use async_trait::async_trait;

use super::PortResult;

/// The shelf, the listening history and every copy of them.
#[async_trait]
pub trait ListenerData: Send + Sync {
    /// Deletes all of it for good. It can be called again after a failure,
    /// which may have deleted a part. The quota pauses stay: they say nothing
    /// about the listener, and without them Elepé would ask Spotify too soon.
    async fn erase(&self) -> PortResult<()>;
}
