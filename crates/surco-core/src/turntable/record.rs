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

/// An album pressed onto sides, with a note of how each side went.
#[derive(Debug, Clone)]
pub struct Record {
    album_id: String,
    sides: Vec<SideLayout>,
    outcomes: Vec<Option<Outcome>>,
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
            album_id: album.id.clone(),
            outcomes: vec![None; sides.len()],
            sides,
        })
    }

    pub fn album_id(&self) -> &str {
        &self.album_id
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

    pub fn finish(&mut self, side: usize, outcome: Outcome) {
        if let Some(slot) = self.outcomes.get_mut(side) {
            *slot = Some(outcome);
        }
    }

    /// Every playable side was played to completion with no skips.
    pub fn heard_in_full(&self) -> bool {
        self.sides
            .iter()
            .zip(&self.outcomes)
            .filter(|(side, _)| !side.is_blank())
            .all(|(_, outcome)| outcome.is_some_and(Outcome::is_heard_in_full))
    }
}
