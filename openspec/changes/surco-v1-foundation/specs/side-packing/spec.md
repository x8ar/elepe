# Side Packing Specification

## Purpose

Pure domain rule that splits an album's ordered tracks into lettered sides.

## Requirements

### Requirement: Side limit and ordering

The system MUST split an album into contiguous sides, each with total duration at most 22 minutes (nominal limit), except as defined in Oversized track and in Even side count for an album that admits no packing of four sides within the limit (G3 round 2, 2026-12-12; G3 round 4, 2026-12-16: this includes an album whose release discs, see Release discs, keep it from fitting; it read "for an album longer than four sides"). Track order MUST NOT be altered, and every track MUST appear in exactly one side.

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

A record has two faces, so the number of sides MUST always be even. A record MUST have at most two discs: at most four sides, lettered A to D, and never a side lettered E or later (G3 round 2, 2026-12-12). (G3 round 4, 2026-12-16: "disc" here means a physical disc of two sides; it is not a release disc, see Release discs.) The system MUST use the smallest even number of sides, at least 2, for which a valid packing within the side limit exists, lettered consecutively; an album needing more than two sides is a double LP (A-D). A packing is valid only if no side holds tracks of two release discs, when the album counts as 2 to 4 release discs (G3 round 4, 2026-12-16; see Release discs). When no valid packing of four sides within the side limit exists, the system MUST press the album on exactly four sides with the side limit lifted, choosing the cut points per Balanced split; no track is ever split or dropped (G3 round 2, 2026-12-12). Lifting the side limit MUST NOT lift the rule that no side holds two release discs (G3 round 4, 2026-12-16). Sides MUST NOT be empty, except as defined in Blank final side. Unless a scenario says otherwise, the scenarios of this requirement are about an album that counts as one release disc (G3 round 4, 2026-12-16).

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

When the album has fewer tracks than the required even side count (for example, a single-track album, three oversized tracks, or three release discs of one track each), the system MUST place the tracks on the leading sides and leave exactly the final side blank. (G3 round 4, 2026-12-16, R4-6) A short single MUST also leave side B blank: an album that counts as one release disc, has at most 3 tracks and totals at most 22 minutes (the side limit; exactly 22 minutes fits) is held whole on side A, with side B blank, even though it has enough tracks to fill two sides. An album of one release disc of at most 3 tracks that totals more than the limit, an album of 4 or more tracks, and an album that counts as 2 to 4 release discs are not short singles and are packed by the other requirements (when the album counts as 2 to 4 release discs, "no side holds two release discs" comes first). A blank side MUST be marked as blank (it has no tracks and cannot be played), mirroring records with an unrecorded or etched B-side.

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

#### Scenario: A short single of three tracks stays whole on side A (G3 round 4, 2026-12-16, R4-6)
- GIVEN an album of one release disc with 3 tracks of 5 minutes each (15 minutes in all)
- WHEN it is packed
- THEN side A holds all three tracks, in order
- AND side B is produced and marked blank
- AND no track is on side B (it read: split over A and B, with neither side blank)

#### Scenario: A short single of two tracks stays whole on side A (G3 round 4, 2026-12-16, R4-6)
- GIVEN an album of 2 tracks of 4 minutes each
- WHEN it is packed
- THEN side A holds both tracks and side B is blank

#### Scenario: Exactly 22 minutes still fits (G3 round 4, 2026-12-16, R4-6)
- GIVEN an album of one release disc with 3 tracks totalling exactly 22 minutes
- WHEN it is packed
- THEN side A holds all three tracks and side B is blank

#### Scenario: Three tracks over the limit are packed as before (G3 round 4, 2026-12-16, R4-6)
- GIVEN an album of one release disc with 3 tracks of 8 minutes and 20 seconds each (25 minutes in all, more than 22)
- WHEN it is packed
- THEN sides A and B are produced, both holding tracks, balanced per the Balanced split requirement
- AND A holds the first track and B the last two (the two cuts tie and the earliest wins), so side B is not blank

#### Scenario: Four tracks are not a short single (G3 round 4, 2026-12-16, R4-6)
- GIVEN an album of one release disc with 4 tracks of 1 minute each
- WHEN it is packed
- THEN A holds the first two tracks and B the last two, neither blank

#### Scenario: Release discs come before the short single (G3 round 4, 2026-12-16, Q1)
- GIVEN an album of two release discs with one track of 3 minutes on each, which would fit side A whole
- WHEN it is packed
- THEN side A holds the track of disc 1 and side B the track of disc 2, neither blank
- AND no side holds tracks of two release discs

### Requirement: Balanced split

Among valid packings with the required even side count (valid also meaning that no side holds two release discs when the album counts as 2 to 4 release discs, see Release discs; G3 round 4, 2026-12-16), the system MUST choose the cut points that minimise the sum of squared side durations (equivalently, the variance of side durations, since the total is fixed), so that every side is as even as possible, not only the longest one. Ties MUST be resolved deterministically by choosing the lexicographically smallest cut-index vector (same input, same output). When release discs force some cuts, the other cuts are chosen by the same rule: the sides left over after each disc has one are given to the discs where they lower the sum most, with no rule of their own.

#### Scenario: Balanced cut
- GIVEN tracks of 10, 10, 10, 10 minutes
- WHEN they are packed
- THEN A holds the first two tracks and B the last two

#### Scenario: Ties go to the earliest cuts (G3 round 4, 2026-12-16)
- GIVEN an album of one release disc with 5 tracks of 1 minute each (three tracks alone would now stay whole on A, so this album has five)
- WHEN it is packed
- THEN A holds the first two tracks and B the last three (squared sums 4 + 9 and 9 + 4 tie, and the earliest cut wins)

#### Scenario: Release discs force cuts and balance does the rest (G3 round 4, 2026-12-16)
- GIVEN an album of two release discs, the first of 40 minutes in 4 tracks of 10 minutes and the second of 10 minutes in one track
- WHEN it is packed
- THEN four sides are produced (the discs need three, and the count is even), none blank
- AND disc 2 is alone on side D, and disc 1 is spread over A, B and C because that gives the smallest sum of squared side durations
- AND among the three ways to spread disc 1 (10, 10, 20; 10, 20, 10; 20, 10, 10 minutes) the sums tie, so the earliest cuts win: A holds the first track, B the second, C the third and fourth, and D the fifth

### Requirement: Oversized track

A single track longer than the side limit MUST occupy a side on its own and MUST NOT be split. Other sides MUST still respect the limit, unless the album is pressed on four sides with the limit lifted (see Even side count; G3 round 2, 2026-12-12).

#### Scenario: 30-minute track
- GIVEN an album with one 30-minute track among shorter tracks
- WHEN it is packed
- THEN that track is alone on its side
- AND all other sides are at most 22 minutes

### Requirement: Release discs (G3 round 4, 2026-12-16, R4-5)

A release disc is a disc of the release as the music provider numbers it (a track's disc number). It is not a physical disc of the record, which is two sides: two release discs can be the two faces of one physical disc, and a physical disc change is unrelated to a release disc change. The two MUST NOT be compared or confused.

The release discs of an album count only when every track has a disc number, the numbers never go down in play order, and there are 2 to 4 different numbers. Only changes of the number matter: discs numbered 1 and 3 are two release discs. Otherwise the album counts as one release disc, and it is packed as if no number were known. A missing number MUST NOT be treated as 1, and tracks MUST NOT be reordered or dropped to make the numbers fit.

When the album counts as 2 to 4 release discs, each release disc MUST start on a new side and no side MUST hold tracks of two release discs, so there is never a side that holds the end of one disc and the start of the next. The packing follows the rest of this spec: the smallest even number of sides, at least 2 and at most 4, for which a valid packing within the side limit exists; when none exists, exactly four sides with the side limit lifted, which never lifts this rule; the sides left over after each disc has one go where they lower the sum of squared side durations most, ties to the earliest cuts (see Balanced split). A disc that is one overlong track sits alone on its side, as in Oversized track. Fewer tracks than sides leave the final side blank, as in Blank final side.

#### Scenario: Three release discs of 14, 9 and 6 tracks (G3 round 4, 2026-12-16, JHAYCO)
- GIVEN an album of three release discs of 14, 9 and 6 tracks, lasting about 54, 32 and 23 minutes
- WHEN it is packed
- THEN exactly sides A to D are produced, none blank, with the side limit lifted (the discs need at least 7 sides within the limit)
- AND disc 1 is on sides A and B, disc 2 alone on C and disc 3 alone on D
- AND sides A and B form the first physical disc of the record and C and D the second
- AND no side holds tracks of two release discs, and concatenating the sides yields the original track order

#### Scenario: Two short release discs get a side each (G3 round 4, 2026-12-16)
- GIVEN an album of two release discs of 12 and 20 minutes, in 3 and 5 tracks of 4 minutes
- WHEN it is packed
- THEN exactly sides A and B are produced, A holding disc 1 and B holding disc 2
- AND not four sides: the smallest even count that fits is kept, and the cut falls at the end of disc 1, not at a balanced point

#### Scenario: A long disc and a short one (G3 round 4, 2026-12-16)
- GIVEN an album of two release discs of 60 and 10 minutes, the first of twelve tracks of 5 minutes and the second of two tracks of 5 minutes
- WHEN it is packed
- THEN sides A, B and C hold disc 1 (four tracks each) and side D holds disc 2
- AND every side is at most 22 minutes (the limit is not lifted, because four sides within it exist)

#### Scenario: Three short discs fill four sides (G3 round 4, 2026-12-16)
- GIVEN an album of three release discs of 15 minutes each, with three tracks of 5 minutes on each
- WHEN it is packed
- THEN four sides are produced, because the discs need three and the count is even
- AND disc 1 is split over A and B, with the earliest cut winning the tie: sides A to D hold 1, 2, 3 and 3 tracks
- AND side D is not blank

#### Scenario: Three discs of one track leave D blank (G3 round 4, 2026-12-16)
- GIVEN an album of three release discs with one track of 10 minutes on each
- WHEN it is packed
- THEN sides A, B and C each hold one track
- AND side D is produced and marked blank (fewer tracks than sides)

#### Scenario: Four release discs get a side each (G3 round 4, 2026-12-16)
- GIVEN an album of four release discs, each of two tracks of 10 minutes, except disc 3 which has three tracks of 10 minutes (30 minutes)
- WHEN it is packed
- THEN sides A to D each hold exactly one release disc, in order
- AND side C is the 30-minute disc and exceeds 22 minutes, because the side limit is lifted when a disc cannot fit it and the rule that no side holds two discs is kept

#### Scenario: A release disc that is one overlong track (G3 round 4, 2026-12-16)
- GIVEN an album of two release discs, the first one track of 30 minutes and the second two tracks of 10 minutes
- WHEN it is packed
- THEN side A holds the 30-minute track alone and side B holds the second disc

#### Scenario: Discs numbered 1 and 3 are two discs (G3 round 4, 2026-12-16)
- GIVEN an album whose tracks are numbered disc 1 and disc 3, with no disc 2
- WHEN it is packed
- THEN it counts as two release discs, each starting on a new side

#### Scenario: Numbers that do not count give today's packing (G3 round 4, 2026-12-16)
- GIVEN an album with five different disc numbers, or with disc numbers that go down in play order (1, 2, 1), or with a disc number missing on some tracks, or with every track on the same disc
- WHEN it is packed
- THEN it is packed exactly as an album with no disc numbers, one release disc, by the other requirements
- AND a missing number is never taken as disc 1

#### Scenario: An album of one disc packs as before (G3 round 4, 2026-12-16)
- GIVEN an album of 4 or more tracks that counts as one release disc
- WHEN it is packed
- THEN its sides are exactly those it would have had without any disc numbers

#### Scenario: Never two release discs on a side (G3 round 4, 2026-12-16)
- GIVEN any generated album that counts as 2 to 4 release discs
- WHEN it is packed
- THEN no side holds tracks of two release discs
- AND at most four sides are produced, every track is on exactly one side in play order, and at most the final side is blank, only when tracks are fewer than sides

### Requirement: Edge inputs

The system MUST handle an empty track list by producing no sides, and MUST NOT fail on zero-duration tracks.

#### Scenario: Property
- GIVEN any generated album
- WHEN packed
- THEN no side exceeds 22 minutes unless it holds a single oversized track, or the album admits no valid packing of four sides within the limit, where a valid packing also keeps release discs apart (G3 round 2, 2026-12-12; G3 round 4, 2026-12-16)
- AND the side count is even and at most four
- AND at most the final side is blank, and only when tracks are fewer than sides or when the album is a short single (an album of one release disc with at most 3 tracks totalling at most 22 minutes, whole on side A; G3 round 4, 2026-12-16, R4-6)
- AND when the album counts as 2 to 4 release discs, no side holds tracks of two release discs (G3 round 4, 2026-12-16)
