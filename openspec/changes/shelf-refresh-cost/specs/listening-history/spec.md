# Delta for listening-history

## MODIFIED Requirements

### Requirement: Recently-played polling

The system MUST poll recently-played periodically and at startup, resuming from a persisted cursor, and persist each play once. While the quota pause for the recently played tracks is running (see "Quota pause" in the album-shelf spec), the system MUST NOT poll, at startup or periodically, and MUST leave the cursor as it is.

#### Scenario: Resume
- GIVEN a stored cursor
- WHEN the app starts
- THEN only plays after the cursor are fetched

#### Scenario: Duplicate
- GIVEN a play already stored
- WHEN it is returned again
- THEN no second record is created

#### Scenario: The poll at startup is skipped during its pause
- GIVEN a kept quota pause for the recently played tracks with time left
- WHEN the app starts
- THEN no request for recently played tracks is made
- AND the stored history is shown and the cursor is unchanged

#### Scenario: Polling resumes after the pause
- GIVEN the quota pause for the recently played tracks has ended
- WHEN the next poll is due
- THEN the plays after the stored cursor are fetched

#### Scenario: Another kind of pause does not stop the poll
- GIVEN a quota pause for the list of saved albums only
- WHEN the app starts
- THEN recently played tracks are requested
