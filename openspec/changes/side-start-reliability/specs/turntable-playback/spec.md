# Delta for Turntable Playback

Base spec in force: `openspec/changes/surco-v1-foundation/specs/turntable-playback/spec.md` (`openspec/specs/` is still empty). This delta narrows two rules ("Play a side", "Choose a track") and adds one requirement. "No autoplay", "Clock", "Runout", "Flip" and every other requirement of the base spec stay as they are. `listening-history` is not modified: its rule for "heard in full" (no forward jump) is unchanged, and this delta only says that a corrected landing is not a jump.

The timing values below are behaviour-level targets, written with "about". They are tunable and are confirmed by the maintainer-owned live gate, not by automated tests.

## MODIFIED Requirements

### Requirement: Play a side

Playing a side MUST send exactly that side's track URIs, in order. An album context MUST NOT be the side's queue: the side MUST always play from its own URIs, so that the player stops by itself after the last one. The only permitted use of an album context is one priming request, made only under "The needle lands where it was dropped", and never as the request that plays the side. A playback port MUST isolate the player from the domain.
(Previously: "MUST NOT use an album context" with no exception.)

#### Scenario: Start side B
- GIVEN an album packed into A and B
- WHEN the user drops the needle on side B
- THEN only side B's tracks are requested, in order

#### Scenario: A primed side still plays from its own URIs
- GIVEN the player started another track of the side than the one requested, and a priming request was made
- WHEN the side is sent again
- THEN that request carries exactly the side's track URIs, in order, and no album context
- AND the tracks of other sides are not requested

### Requirement: Choose a track

With the needle up, the user MAY choose any track of the side on the platter as the needle drop position. Choosing a track MUST NOT start playback. The drop MUST play only the chosen side's URIs, in order, starting at the chosen track, and an album context MUST NOT be the side's queue. The only permitted use of an album context is the one priming request described in "The needle lands where it was dropped". Lifting the needle from a playing side MUST keep the needle-lift confirmation friction unchanged.
(Previously: "MUST NOT use an album context" with no exception.)

#### Scenario: Drop mid-side
- GIVEN side C of a double LP on the platter with the needle up
- WHEN the user chooses its third track and drops the needle
- THEN only side C's URIs are requested, starting at the third track
- AND tracks of other sides are not requested

#### Scenario: Choice does not play
- GIVEN a side on the platter with the needle up
- WHEN the user chooses a side or track
- THEN no playback request is issued until the explicit needle drop

#### Scenario: Single-side album
- GIVEN an album packed into one side with the needle up
- WHEN the user chooses a track
- THEN the drop position is that track and the side choice is unchanged

#### Scenario: A primed drop starts on the chosen track
- GIVEN the user chose the third track of side C and dropped the needle
- AND the player started another track of side C
- WHEN the system corrects the landing
- THEN the priming request names the chosen track
- AND the side request that follows starts at the chosen track, with side C's URIs only

## ADDED Requirements

### Requirement: The needle lands where it was dropped

After every start of a side, the system MUST check which track the player started, and MUST correct a wrong start at most once. A start is a drop from a cued track, a resume from needle up, and the side request that follows a correction. The check MUST be quiet: while it finds the right track, or while it cannot tell, the system MUST NOT send any playback request beyond reading the player. The check MUST NOT start playback by itself: a correction exists only as the follow-up of a drop or a resume the listener asked for.

How a read is judged, by the track the player reports:

- **Right**: the player is playing the requested track. A track URI that appears more than once on the side is judged by URI, so any of its positions is right.
- **Wrong**: the player is playing another track of the same side. Only this reading counts as wrong.
- **Inconclusive**: the player reports a track that is not on the side (often the track that played before the drop, shown for up to about a second after the request), reports no track, is paused, or the read fails.

Timing, flagged tunable:

- The first read happens shortly after the side request has returned, within about 300 ms.
- While reads are inconclusive, the system reads again about every 250 ms.
- The system gives up about 2 s after the request returned. If no read was right or wrong by then, it sends nothing more, and the normal polling of the clock takes over.

Every bound counts from when a request returned, not from when it was sent. (Rationale, first live gate run, 2026-12-18: the side request took 1.2 to 1.7 s, so a bound counted from the send left only about 0.5 s of reads.)

A wrong start is corrected in two steps:

1. A priming request: the player is asked to play the requested track's album as a context, at the requested track and at the requested position. A drop primes at the start of the track; a resume primes at the position it resumes from. After it, shuffle and repeat MUST be turned off again, as they are for every start of a side, because the context can bring shuffle back.
2. The side request again: exactly the side's URIs, in order, from the same track. It continues the requested track where the latest read that showed it playing places it, so the listener does not hear it start over; if no read showed it, it starts at the same position as the priming request. (Rationale, first live gate run, 2026-12-18: the right track had played about 1 s when the side request restarted it from the start.) The system sends it when a read shows the requested track playing, no sooner than about 300 ms after the priming request returned and no later than about 1.5 s after it returned, even if no read has shown the requested track by then.

If the side request that follows a correction is again read as wrong, or the priming request is rejected, the system MUST accept it: the side plays on as the player started it, the system writes a warning to its log, it MUST NOT show the listener a fault, and it MUST NOT prime or send again for that start.

A listener's lift, an eject, or the choice of another side or track made before the check or the correction is complete MUST cancel it: nothing more is sent for that start. A corrected landing MUST NOT count as a skip by the listener: neither the wrong track briefly reported nor the side request of the correction, including the position it continues from, is a forward jump, and a run that began on the first track and was corrected keeps being "played through".

#### Scenario: Right landing sends nothing extra
- GIVEN side A is cued at its third track
- WHEN the user drops the needle and the player reports the third track playing
- THEN no playback request is sent beyond the drop's own side request and the reads of the player
- AND no priming request is made

#### Scenario: A wrong start on the side is corrected once
- GIVEN side A is cued at its sixth track
- WHEN the user drops the needle and the player reports the first track of side A playing
- THEN the system makes one priming request for the sixth track, using the album as context
- AND then sends the side request again, with side A's URIs in order, starting at the sixth track
- AND the sixth track is the one the player plays and the one the deck shows

#### Scenario: The side request continues where the primed track had got to
- GIVEN a priming request was made and a read then showed the requested track playing, about a second in
- WHEN the side request is sent again
- THEN it starts at the requested track at about that position, not at its start
- AND the next reading of the player does not make the run a skip

#### Scenario: Without a right read the side request keeps the start position
- GIVEN a priming request was made and no read showed the requested track before the latest time to send again
- WHEN the side request is sent again
- THEN it starts at the same position as the priming request

#### Scenario: A slow request still leaves the full time to read
- GIVEN the side request took about 1.5 s to return and every read reports an item that is not on the side
- WHEN the system reads the player
- THEN it reads about every 250 ms until about 2 s after the request returned
- AND only then gives up

#### Scenario: Shuffle and repeat are off again after a prime
- GIVEN a priming request was made and the player came back with shuffle on
- WHEN the correction is complete
- THEN shuffle and repeat are off
- AND they were turned off after the priming request, before the side request that follows it

#### Scenario: The side still stops by itself after a correction
- GIVEN a wrong start on side A was corrected
- WHEN the last track of side A ends
- THEN playback is paused and runout is signalled, as in "Runout"
- AND no track of another side is heard

#### Scenario: A corrected landing is not a skip
- GIVEN side A is cued at its first track and no skip has been recorded for the run
- WHEN the user drops the needle, the player starts another track of side A, and the system corrects it
- THEN the run is not recorded as skipped
- AND, if the first track plays through, it counts as "played through"

#### Scenario: A stale read of another item is inconclusive
- GIVEN the user dropped the needle and the player still reports the item that played before the drop, which is not on the side
- WHEN the system reads the player
- THEN the read is inconclusive and no priming request is made
- AND the system reads again about 250 ms later

#### Scenario: A stale read that then turns wrong is corrected
- GIVEN the player reports an item that is not on the side for the first reads after the drop
- WHEN a later read, before the give-up bound, shows another track of the side playing
- THEN the system corrects the landing once, as for any wrong start

#### Scenario: A paused read is inconclusive
- GIVEN the player reports a track of the side, but paused
- WHEN the system reads the player
- THEN the read is inconclusive and no priming request is made

#### Scenario: A read with no track is inconclusive
- GIVEN the player reports no track, or the read of the player fails
- WHEN the system reads the player
- THEN the read is inconclusive and no priming request is made
- AND no fault is shown for the failed read

#### Scenario: Giving up leaves the normal poll in charge
- GIVEN every read for about 2 s after the request returned was inconclusive
- WHEN the give-up bound is reached
- THEN the system makes no priming request and sends nothing more for that start
- AND the clock goes on being corrected by its normal polling

#### Scenario: A duplicate URI on the side counts as right
- GIVEN the requested track's URI appears twice on the side
- WHEN the player reports that URI playing
- THEN the landing is right and no priming request is made

#### Scenario: The correction also fails
- GIVEN a wrong start was corrected, with one priming request and one side request
- WHEN the player is read again and still plays another track of the side
- THEN the system accepts it and the side plays on
- AND a warning is written to the log
- AND no fault is shown to the listener
- AND no second priming request and no further side request is made for that start

#### Scenario: The priming request is rejected
- GIVEN a wrong start and a priming request that the player rejects
- WHEN the rejection is handled
- THEN the system does not retry the priming request
- AND a warning is written to the log and no fault is shown for the rejection
- AND the side plays on as the player started it

#### Scenario: A resume is corrected at the same position
- GIVEN the needle was lifted 50 s into the fourth track of side A and is dropped again to resume
- WHEN the player reports another track of side A playing
- THEN the priming request names the fourth track at that same position
- AND the side request that follows starts at the fourth track, continuing from where the read puts it, or at that same position when no read showed it

#### Scenario: A lift cancels the check
- GIVEN the user dropped the needle and the landing check has not finished
- WHEN the user lifts the needle
- THEN no priming request and no further side request is sent for that start

#### Scenario: A lift cancels the correction
- GIVEN a priming request was made and the side request has not yet been sent
- WHEN the user lifts the needle, or ejects the record, or chooses another side or track
- THEN the side request is not sent
- AND nothing plays that the listener did not ask for

#### Scenario: Nothing is checked without a start
- GIVEN the needle is up
- WHEN the app opens, the shelf loads, or a side or track is chosen
- THEN the player is not read for a landing and no priming request is made
