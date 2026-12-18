//! The record on the platter: its sides and what has been heard of them.

use super::layout::{SideLayout, layouts};
use crate::error::DomainError;
use crate::model::{Album, SidePlan};

/// How a finished side ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Outcome {
    pub completed: bool,
    pub skipped: bool,
}

impl Outcome {
    fn is_heard_in_full(self) -> bool {
        self.completed && !self.skipped
    }
}

/// An album pressed onto sides, with a note of which sides were played
/// through. It lives for one placement on the platter, and keeps the album and
/// the plan it was pressed with: whatever the shelf learns meanwhile, these
/// are its sides.
#[derive(Debug, Clone)]
pub struct Record {
    album: Album,
    plan: SidePlan,
    sides: Vec<SideLayout>,
    /// Sides that ran from their first track to runout with no skip at least
    /// once. Never cleared: replaying a side badly does not undo it.
    played_through: Vec<bool>,
    /// The album was already reported as heard in full.
    album_logged: bool,
}

impl Record {
    /// Presses `album` according to `plan`.
    ///
    /// # Errors
    ///
    /// [`DomainError::PlanMismatch`] when the plan does not fit the album, and
    /// [`DomainError::EmptyAlbum`] when there is no side to play.
    pub fn new(album: &Album, plan: &SidePlan) -> Result<Self, DomainError> {
        let sides = layouts(album, plan)?;
        if sides.iter().all(SideLayout::is_blank) {
            return Err(DomainError::EmptyAlbum);
        }
        Ok(Self {
            album: album.clone(),
            plan: plan.clone(),
            played_through: vec![false; sides.len()],
            album_logged: false,
            sides,
        })
    }

    pub fn album_id(&self) -> &str {
        &self.album.id
    }

    /// The album as a context to play, for priming one of its tracks.
    pub fn album_uri(&self) -> &str {
        &self.album.uri
    }

    /// The album and the plan this record was pressed with.
    pub fn pressing(&self) -> (&Album, &SidePlan) {
        (&self.album, &self.plan)
    }

    /// The first side that can be played.
    pub fn first_playable(&self) -> Option<usize> {
        self.sides.iter().position(|side| !side.is_blank())
    }

    /// The side after `side` that can be played, if any.
    pub fn next_playable(&self, side: usize) -> Option<usize> {
        (side + 1..self.sides.len()).find(|&i| !self.sides[i].is_blank())
    }

    /// A side that exists, blank or not.
    pub fn side(&self, side: usize) -> Result<&SideLayout, DomainError> {
        self.sides.get(side).ok_or(DomainError::UnknownSide(side))
    }

    /// A side that can be played.
    pub fn playable(&self, side: usize) -> Result<&SideLayout, DomainError> {
        let layout = self.side(side)?;
        if layout.is_blank() {
            return Err(DomainError::BlankSide(layout.label()));
        }
        Ok(layout)
    }

    /// Notes how a run of `side` ended. A clean run counts for good.
    pub fn finish(&mut self, side: usize, outcome: Outcome) {
        if outcome.is_heard_in_full()
            && let Some(slot) = self.played_through.get_mut(side)
        {
            *slot = true;
        }
    }

    /// Every playable side was played through, in any order.
    pub fn heard_in_full(&self) -> bool {
        self.sides
            .iter()
            .zip(&self.played_through)
            .filter(|(side, _)| !side.is_blank())
            .all(|(_, &played)| played)
    }

    /// True the first time the album is heard in full, and never again for
    /// this placement.
    pub fn claim_heard_in_full(&mut self) -> bool {
        let claim = !self.album_logged && self.heard_in_full();
        self.album_logged |= claim;
        claim
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::packing::{PackingPolicy, pack};
    use crate::turntable::tests::{album, two_sides};

    fn press(album: &Album) -> Record {
        Record::new(album, &pack(&album.tracks, PackingPolicy::default())).unwrap()
    }

    #[test]
    fn the_record_knows_the_uri_of_its_album() {
        assert_eq!(press(&two_sides()).album_uri(), "spotify:album:1");

        let mut other = album(&[3]);
        other.uri = "spotify:album:other".into();
        assert_eq!(press(&other).album_uri(), "spotify:album:other");
    }
}
