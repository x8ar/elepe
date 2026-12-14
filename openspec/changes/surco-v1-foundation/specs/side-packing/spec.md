# Side Packing Specification

## Purpose

Pure domain rule that splits an album's ordered tracks into lettered sides.

## Requirements

### Requirement: Side limit and ordering

The system MUST split an album into contiguous sides, each with total duration at most 22 minutes (nominal limit), except as defined in Oversized track and in Even side count for an album longer than four sides (G3 round 2, 2026-12-12). Track order MUST NOT be altered, and every track MUST appear in exactly one side.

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

A record has two faces, so the number of sides MUST always be even. A record MUST have at most two discs: at most four sides, lettered A to D, and never a side lettered E or later (G3 round 2, 2026-12-12). The system MUST use the smallest even number of sides, at least 2, for which a valid packing within the side limit exists, lettered consecutively; an album needing more than two sides is a double LP (A-D). When no packing of four sides within the side limit exists, the system MUST press the album on exactly four sides with the side limit lifted, choosing the cut points per Balanced split; no track is ever split or dropped (G3 round 2, 2026-12-12). Sides MUST NOT be empty, except as defined in Blank final side.

#### Scenario: Long album
- GIVEN an album totalling 70 minutes
- WHEN it is packed
- THEN sides A-D are produced, each at most 22 minutes

#### Scenario: Odd minimum rounds up
- GIVEN an album of 9 tracks totalling 50 minutes whose minimal valid packing needs 3 sides
- WHEN it is packed
- THEN sides A-D are produced
- AND no side is empty

#### Scenario: An album longer than four sides of 22 minutes is pressed on four longer sides (G3 round 2, 2026-12-12)
- GIVEN an album of 17 tracks totalling 93 minutes, which admits no packing of four sides of at most 22 minutes
- WHEN it is packed
- THEN exactly sides A-D are produced, none blank
- AND concatenating the sides yields the original track order
- AND the cut points minimise the sum of squared side durations among all four-side splits, ties going to the earliest cuts

#### Scenario: Five oversized tracks (G3 round 2, 2026-12-12)
- GIVEN an album of five tracks, each 30 minutes long
- WHEN it is packed
- THEN sides A, B and C each hold one track
- AND side D holds the last two tracks

#### Scenario: Never more than two discs (G3 round 2, 2026-12-12)
- GIVEN any generated album
- WHEN it is packed
- THEN at most four sides are produced, lettered A to D
- AND no side is lettered E or later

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

A single track longer than the side limit MUST occupy a side on its own and MUST NOT be split. Other sides MUST still respect the limit, unless the album is pressed on four sides with the limit lifted (see Even side count; G3 round 2, 2026-12-12).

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
- THEN no side exceeds 22 minutes unless it holds a single oversized track, or the album admits no packing of four sides within the limit (G3 round 2, 2026-12-12)
- AND the side count is even and at most four
- AND at most the final side is blank, and only when tracks are fewer than sides
