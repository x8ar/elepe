# Delta for App Shell

## MODIFIED Requirements

### Requirement: Turntable motion reflects state

The turntable MUST show motion only for real playback state. The platter MUST turn only while a side is playing and slow to a stop at runout. The pixel-art record MUST NOT be rotated live; its turning MUST be shown by pre-drawn frames (strobe dots, sheen). The record itself MUST stay minimal: a plain dark disc, a subtle sheen and one ring per track boundary of the side on the platter (so the rings carry information), without dense groove texture. (G3 round 3, 2026-12-15, R3-1 and R3-2) Every record MUST have a see-through hole at its centre, cut through its centre label too, and the spindle MUST be a fixed part of the platter and never part of the record: it is drawn on the empty platter, seen through the hole of the seated record, and never moves, turns or flips with the record (see "The spindle belongs to the machine"). The record MUST carry the rings of its side wherever it is shown, in flight too (see "Record trips: load, eject and disc change"). The strobe dots MUST be 2 x 2 art pixels each. The centre label (see "Cover-derived centre label") MUST turn at 33 1/3 rpm while playing, in 15 degree steps (24 a turn) on the platter's own step clock, so that every change of the strobe falls on a label step and the label never moves between steps (G3 round 2, 2026-12-13, replacing "rotate smoothly"). The tonearm angle MUST follow side progress. The arm's shadow MUST be a contiguous shadow touching the arm in every state (playing, paused, lifted, runout), never with a gap between arm and shadow. (G3 round 2, 2026-12-13, R2-D12, replacing "the same contiguous shadow in every state ... the raised state MUST NOT be conveyed by the shadow") The shadow is the seated B2 frame, except in two cases: while a side plays it floats (R2-D6, below), and while the needle is up it shows the ground shadow of the lifted arm (R2-D12, below; G3 round 2, 2026-12-13, amended at the 5.68e art gate, replacing "the 1 px lifted frame"). (G3 round 2, 2026-12-13) The first change a shadow makes is a float while a side plays: no more often than once every two turns of the platter (about 3.6 s) the shadow lifts 1 px as if the arm rose a hair, for no less time than the approved prototype, stays contiguous with the arm, and settles; the arm itself never moves, and the float is absent with the needle up, cued, at runout, during any motion sequence and under reduced motion. With the needle lifted, the arm MUST be raised, shown by the cue lever and the target light being on. (G3 round 2, 2026-12-13, R2-D12, adding to the sentence above) The raised arm MUST also be seen: with the needle up at a groove pose (poses 0 to 32), the arm's headshell end rises 1 px toward the light (up and to the left, opposite to the shadow's step) with the pivot fixed, the shadow stays on the ground and is the seated arm's silhouette swept by offsets 0, 1 and 2 (toward (2, 2)) minus the lifted arm's pixels, contiguous with the lifted arm, so that near the pivot it equals the seated B2 shadow and at the headshell the only separation is the arm's own 1 px rise, and the stylus groove pose does not change (G3 round 2, 2026-12-13, amended at the 5.68e art gate: this replaces "the shadow shows the 1 px lifted frame"; the R2-D6 float is unchanged, a seated arm over the stretched shadow of offsets 1 to 3). No needle-up shadow pixel MAY lie beyond offset 2 of the seated silhouette, so the shadow is never thicker than that (G3 round 2, 2026-12-13, amended at the 5.68e art gate). The rise is shown during the platter's spin-down after Lift and the arm settles back to its seated frames on Drop, each step held for at least as long as in the approved prototype; under reduced motion each look appears at once, with no transition. By default the lifted look exists only in that state: in runout (needle down), cued at rest, and on the swing and rest poses the arm and its shadow are seated, and a lifted arm that swings back to rest settles to its seated frame first (default, vetoable at the live check). The float and the lift never stack. The trips of the record, which put it on the platter, take it back to its sleeve and change it for the other disc of a double album, are specified in "Record trips: load, eject and disc change" below (G3 round 2, 2026-12-13, R2-D2 and R2-D3).

#### Scenario: Playing
- GIVEN a side is playing
- WHEN the screen is observed
- THEN the strobe dots move, the centre label rotates and the arm angle advances with progress

#### Scenario: Paused
- GIVEN the needle is lifted
- WHEN the screen is observed
- THEN the platter is still, the arm is raised and the target light is on
- AND the raised state is conveyed by the cue lever and the target light (G3 round 2, 2026-12-13, R2-D12: and by the lifted arm and shadow of "The needle lift is seen on the arm and its shadow", with the needle up at a groove pose)

#### Scenario: Eject keeps the record whole (amended, G3 round 2, 2026-12-13, R2-D3; amended again, G3 round 3, 2026-12-15, R3-1 and R3-3)
- GIVEN a record is on the platter and the arm has swung to rest
- WHEN it is put back in its sleeve
- THEN the record keeps its centre label, the vector label, on every tick from the lift until it is in the sleeve, and the arm, its shadow and the arm base stay drawn on every tick of the eject, except where the returning shelf's cells cover them in the last 6 ticks
- AND its rings travel with it: it carries the rings of its side on every tick it is shown, from the lift, while it shrinks, travels and goes into the sleeve (G3 round 3: they no longer leave on the lift)
- AND the shelf panel, and with it the covering of the arm's area, come back only once the cover has reached its place in the crate, over the last 6 ticks and cell by cell, as in "The shelf dissolves and returns cell by cell"
- AND (history) it read "the record slides out with its centre label, its rings and its cover, and the arm, its shadow and the arm base stay drawn, until the slide is over; the shelf panel ... appear only then", then on 2026-12-13 "the rings leave on the lift" (from `59-load-eject.gif`); the maintainer decided on 2026-12-15 that the rings travel, and the rest of the scenario is unchanged in intent
- AND the order and the timing of the eject are those of "The eject is the load in reverse"

#### Scenario: Arm shadow is the same in every state (amended by R2-D12, G3 round 2, 2026-12-13)
- GIVEN the arm is shown playing, paused, lifted and at runout
- WHEN the arm shadow is compared across those states
- THEN it is a contiguous shadow, touching the arm, in each state, and the seated B2 frame except in two cases
- AND while a side plays it floats, as in "The arm's shadow floats while a side plays"
- AND while the needle is up at a groove pose it shows the ground shadow under the lifted arm, as in "The needle lift is seen on the arm and its shadow" (G3 round 2, 2026-12-13, amended at the 5.68e art gate; it was the 1 px lifted frame)
- AND no gap between arm and shadow marks any state
- AND (history) G3 P2 read "the same shadow in every state" and "the raised state MUST NOT be conveyed by the shadow"; both are replaced by this scenario

#### Scenario: The label turns in steps with the strobe (G3 round 2, 2026-12-13)
- GIVEN a side is playing at full speed
- WHEN the centre label is observed over one turn of the platter
- THEN its angle changes 24 times, each time by 15 degrees, and never between those instants
- AND every change of the strobe falls on one of those steps (one strobe change for every two label steps)
- AND the sheen changes on the same step clock and the rings never change
- AND the label is still the vector label, clipped by the label ring at every step
- AND under reduced motion the label is still

#### Scenario: The arm's shadow floats while a side plays (G3 round 2, 2026-12-13)
- GIVEN a side is playing and no motion sequence runs
- WHEN the arm is observed over two turns of the platter
- THEN the shadow lifts 1 px at most once, on the platter's step clock, for no less time than the approved prototype, and settles, while the arm stays exactly on its groove pose
- AND in the lifted frame no background pixel lies between the arm's outline and its shadow
- AND the lifted shadow stays inside the shadow's box, shade off the platter and ink on it
- AND with the needle up, cued, at runout, during a load, flip, disc change or swing, or under reduced motion, the shadow does not float (with the needle up it shows the steady needle-up ground shadow of "The needle lift is seen on the arm and its shadow", G3 round 2, 2026-12-13, R2-D12, amended at the 5.68e art gate)

#### Scenario: The needle lift is seen on the arm and its shadow (G3 round 2, 2026-12-13)
- GIVEN a side is playing at a groove pose from 0 to 32 and the platter spins down after Lift
- WHEN the needle is lifted
- THEN during the spin-down the headshell end rises 1 px toward the light (up and to the left) and no tube pixel moves by more than 1 px, with the pivot and base pixels unchanged
- AND the shadow is the ground shadow (G3 round 2, 2026-12-13, amended at the 5.68e art gate, replacing "the 1 px lifted frame"): the seated arm's silhouette swept by offsets 0, 1 and 2 minus the lifted arm's pixels, so it fills every pixel the lifted headshell vacates, holds none under the lifted arm, and no background pixel lies between the lifted arm's outline and its shadow
- AND no needle-up shadow pixel lies beyond offset 2 of the seated silhouette, and at the headshell the only separation between arm and shadow is the arm's own 1 px rise (G3 round 2, 2026-12-13, amended at the 5.68e art gate)
- AND the stylus groove pose is the same as when playing at that progress, the cue lever and the target light change as before, and the lifted arm and shadow stay inside the arm frame, the shadow's box and both shadow clips
- AND each step of the rise is held for at least as long as in the approved prototype `70-needle-arm.gif`

#### Scenario: Drop settles the arm (G3 round 2, 2026-12-13)
- GIVEN the needle is up at a groove pose and the arm shows its lifted look
- WHEN the needle is dropped
- THEN the arm and its shadow settle back to their seated frames, each step held for at least as long as in the approved prototype
- AND the stylus groove pose does not change and no step leaves a gap between arm and shadow

#### Scenario: The lifted look under reduced motion (G3 round 2, 2026-12-13)
- GIVEN reduced motion is requested
- WHEN the needle is lifted and then dropped
- THEN the lifted arm and shadow appear at once on Lift and the seated ones at once on Drop, with no transition frame

#### Scenario: No lifted look in runout, cued at rest or on the swing (G3 round 2, 2026-12-13)
- GIVEN the arm is in runout (pose 33, needle down), cued at rest (pose 34), or on a swing pose (35 to 37)
- WHEN the arm and its shadow are observed
- THEN they are the seated frames and the lifted look does not show (default, vetoable at the live check)
- AND a lifted arm whose side then swings to rest settles to its seated frame before the first swing pose

#### Scenario: The float and the lift never stack (G3 round 2, 2026-12-13)
- GIVEN a side is playing and its shadow floats, then the needle is lifted, and later dropped
- WHEN the state changes between playing and needle up, in either direction
- THEN with the needle up the arm is the lifted frame over the R2-D12 ground shadow (offsets 0 to 2), held steadily, and never a float cycle (the stretched shadow of offsets 1 to 3) on top of it
- AND while playing the arm is seated and only the shadow floats
- AND no needle-up shadow pixel lies beyond offset 2 of the seated silhouette (G3 round 2, 2026-12-13, amended at the 5.68e art gate)
#### Scenario: A same-disc side change flips the record in place (G3 round 2, 2026-12-13)
- GIVEN side A is playing or has run out and the listener asks for side B of the same disc
- WHEN the needle has returned to rest and the record changes
- THEN the record lifts 2 px with a shadow in 2 frames, squashes through 100 %, 70 % and 35 % of its width to an edge, widens through 35 % and 70 % to 100 % showing side B, and drops in 2 frames, in about 1.3 s or a little longer, with each squash step held for at least 2 ticks of the 12 fps clock (no step is shorter than in the approved prototype)
- AND the shadow is `ink` and stays still at the record's seat on every tick of the flip while only the record rises and drops, so that what shows of it below the record is the lift, plus, on the edge frame, the one row by which the edge's body ends above its shadow (2026-12-21, flip-shadow)
- AND the rings seen before the edge are those of side A and the rings seen after it are those built from side B's own track durations, never side A's rings mirrored
- AND the centre label stays the vector label at full resolution, squashed by a scale of its width and clipped by the squashed label ring's hole, and is hidden on the edge frame
- AND the record, its rings and its label ring are whole art pixels in the four tones on every frame
- AND the record's hole squashes with it, and the spindle behind it is drawn on every frame at the same place and in the same pixels, never squashed, moved or flipped (G3 round 3, 2026-12-15, R3-2)
- AND the arm's pose and lever do not change during the flip
- AND a change to another disc is never a flip: it is the disc change of "A disc change keeps the sleeve in the bay" (G3 round 2, 2026-12-13, R2-D3; it read "a change to another disc still slides the record to the bay and back")

#### Scenario: A same-disc side change under reduced motion (G3 round 2, 2026-12-13)
- GIVEN reduced motion is requested
- WHEN the listener changes to the other side of the same disc
- THEN the new side, with its own rings, is on the platter at once, with no lift, squash or drop

#### Scenario: Runout
- GIVEN a side ends
- WHEN the runout state shows
- THEN the platter slows to a stop and the arm rests in the runout groove

#### Scenario: Track rings
- GIVEN a side of four tracks is on the platter
- WHEN the record is observed
- THEN exactly three rings mark the boundaries between its tracks
- AND no other groove texture is drawn

#### Scenario: The spindle is on the empty platter and shows through the seated record (G3 round 3, 2026-12-15, R3-2)
- GIVEN the platter is empty, at any scale from 2x to 4x and in either face
- WHEN the platter is observed
- THEN the spindle cap is drawn at the platter's centre, in the four tones
- AND when a record is seated the same cap shows through its hole, 5 art px wide as it does today, in the same pixels as on the empty platter

#### Scenario: Every record has a see-through hole (G3 round 3, 2026-12-15, R3-2)
- GIVEN a record on any tick on which it is drawn: seated, coming out of the sleeve, growing, landing, lifting, shrinking, going into the sleeve, or squashed in a flip
- WHEN the pixels inside its central hole are read
- THEN each is the pixel that would be drawn at that place if the disc were absent (the spindle when the hole is over the platter, otherwise what really lies behind the disc), never a pixel of the disc, its rings or its label
- AND while a trip's dither is on screen, the hole of a disc in flight shows what lies behind it dithered like the rest, and the hole of the full-size record on its seat shows the spindle undithered, from the first tick it is there, the hole being part of the record's own pixels
- AND the vector label is cut by the hole and not painted over it
- AND in flight the hole is the same share of the disc's width as the seated hole is of the full disc, and never less than 3 art px wide, at every size used

#### Scenario: The spindle never moves (G3 round 3, 2026-12-15, R3-2)
- GIVEN a side is playing, the label turns in steps, the strobe changes, or the record is flipped or tripped
- WHEN the spindle's pixels are compared from tick to tick
- THEN its place, size and shape are identical on every tick, and its pixels are too except where a trip's dither covers the empty platter: the spindle does not turn, flip, squash or travel with the record
