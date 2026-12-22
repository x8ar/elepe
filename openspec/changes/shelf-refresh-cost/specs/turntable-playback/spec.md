# Delta for turntable-playback

## MODIFIED Requirements

### Requirement: The record keeps the sides it was pressed with (G3 round 4, 2026-12-16, R4-5)

While an album is on the platter, its sides MUST be the ones it was pressed with at the load, wherever the app shows or offers them: the side letters, the rings, the track list of each side, the side keys on the back of the sleeve, the side counter and the sides that the Flip key and the side choice move between. A change to the stored tracks of the album that changes how it would be packed (for example, because a check at use or a refresh brings the release discs of an album stored without them, see "Local cache" in the album-shelf spec) MUST NOT change them. Playback is unaffected: a side plays the track URIs it was pressed with. After the record leaves the platter (an eject), the album MUST have its new sides everywhere. The platter is not saved: closing the app puts the record back, so nothing is carried over a restart.

#### Scenario: A refresh does not change the sides of the record on the platter
- GIVEN an album stored without disc numbers is on the platter, pressed on sides A and B as one release disc
- WHEN a refresh runs and the listener opens the album's sleeve, while the provider would report disc numbers that pack the album on sides A to D
- THEN the platter still shows sides A and B, with their letters, rings and track lists, and the side keys on the back of the sleeve are still A and B
- AND the side that plays, and the one Flip offers at runout, are those of the pressing, and no track of another packing is requested

#### Scenario: After the eject the new sides are served
- GIVEN the album above, last checked more than 10 minutes ago
- WHEN the record is put back in its sleeve, the album is opened or loaded again and its check succeeds
- THEN its sides are A to D, as packed from the disc numbers
- AND history rows written earlier under the old side letters are left as they are

#### Scenario: Sides read before the record is pressed are replaced by the pressed ones
- GIVEN a load has started and the sides of the album were read before the record was pressed, and the stored tracks change in between
- WHEN the load has finished and the record is on the platter
- THEN what the app shows and offers is the sides the record was pressed with, not the earlier read
- AND an equal answer changes nothing on screen
