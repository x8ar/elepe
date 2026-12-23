# Delta for album-shelf

## MODIFIED Requirements

### Requirement: Rate-limit resilience

On HTTP 429 the system MUST honour `Retry-After` and MUST keep the cached shelf visible. The wait of a 429 on a request that is not a press of the listener MUST NOT hold back play, pause or volume (see "Presses while Spotify asks to slow down" in the turntable-playback spec). A refusal that states that the request quota is used up is additionally governed by "Quota pause".

#### Scenario: Throttled
- GIVEN a 429 with `Retry-After`
- WHEN refresh runs
- THEN no request other than a press of the listener is made before that delay elapses

#### Scenario: A throttled shelf does not block play, pause or volume
- GIVEN the list of saved albums was refused with a 429 that does not state a used up quota, with a `Retry-After` of 60 seconds
- WHEN the listener plays, pauses or changes the volume before 60 seconds pass
- THEN the request is sent
