# Side Packing Specification

## Purpose

Pure domain rule that splits an album's ordered tracks into lettered sides.

## Requirements

### Requirement: Side limit and ordering

The system MUST split an album into contiguous sides, each with total duration at most 22 minutes (nominal limit). Track order MUST NOT be altered, and every track MUST appear in exactly one side.

#### Scenario: Album fits in two sides
- GIVEN an album of 10 tracks totalling 40 minutes
- WHEN it is packed
- THEN sides A and B are produced, each at most 22 minutes
- AND concatenating the sides yields the original track order

#### Scenario: Short album still has two sides
- GIVEN an album of 6 tracks totalling 18 minutes
- WHEN it is packed
- THEN sides A and B are produced, balanced per the Balanced split requirement

### Requirement: Even side count (physical records)

A record has two faces, so the number of sides MUST always be even (2, 4, 6, ...). The system MUST use the smallest even number of sides, at least 2, for which a valid packing exists, lettered consecutively (A, B, C, D, ...). An album needing more than two sides is a multi-LP release (A-D is a double LP). Sides MUST NOT be empty, except as defined in Blank final side.

#### Scenario: Long album
- GIVEN an album totalling 70 minutes
- WHEN it is packed
- THEN sides A-D are produced, each at most 22 minutes

#### Scenario: Odd minimum rounds up
- GIVEN an album of 9 tracks totalling 50 minutes whose minimal valid packing needs 3 sides
- WHEN it is packed
- THEN sides A-D are produced
- AND no side is empty

### Requirement: Blank final side

When the album has fewer tracks than the required even side count (for example, a single-track album, or three oversized tracks), the system MUST place the tracks on the leading sides and leave exactly the final side blank. A blank side MUST be marked as blank (it has no tracks and cannot be played), mirroring records with an unrecorded or etched B-side.

#### Scenario: Single-track album
- GIVEN an album with exactly one track
- WHEN it is packed
- THEN side A holds the track
- AND side B is produced and marked blank

#### Scenario: Three oversized tracks
- GIVEN an album of three tracks, each longer than 22 minutes
- WHEN it is packed
- THEN sides A, B and C each hold one track
- AND side D is produced and marked blank

### Requirement: Balanced split

Among valid packings with the required even side count, the system MUST choose the cut points that minimise the sum of squared side durations (equivalently, the variance of side durations, since the total is fixed), so that every side is as even as possible, not only the longest one. Ties MUST be resolved deterministically by choosing the lexicographically smallest cut-index vector (same input, same output).

#### Scenario: Balanced cut
- GIVEN tracks of 10, 10, 10, 10 minutes
- WHEN they are packed
- THEN A holds the first two tracks and B the last two

### Requirement: Oversized track

A single track longer than the side limit MUST occupy a side on its own and MUST NOT be split. Other sides MUST still respect the limit.

#### Scenario: 30-minute track
- GIVEN an album with one 30-minute track among shorter tracks
- WHEN it is packed
- THEN that track is alone on its side
- AND all other sides are at most 22 minutes

### Requirement: Edge inputs

The system MUST handle an empty track list by producing no sides, and MUST NOT fail on zero-duration tracks.

#### Scenario: Property
- GIVEN any generated album
- WHEN packed
- THEN no side exceeds 22 minutes unless it holds a single oversized track
- AND the side count is even
- AND at most the final side is blank, and only when tracks are fewer than sides
