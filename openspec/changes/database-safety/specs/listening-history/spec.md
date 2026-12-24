# Delta for Listening History

## MODIFIED Requirements

### Requirement: Persistence and migrations

History MUST survive restarts. Schema changes MUST be additive, applied by embedded migrations. A schema change on an existing database MUST be made only after a checked copy of it has been kept, and it MUST either complete or leave the history as it was (see the database safety specification).

#### Scenario: Restart
- GIVEN stored plays
- WHEN the app restarts
- THEN they are present

#### Scenario: A schema change keeps the history
- GIVEN an older database with plays and albums heard in full
- WHEN the app starts and changes the schema
- THEN every entry is present
- AND a copy with the old schema holds every entry too

#### Scenario: A schema change that cannot be made
- GIVEN an older database whose copy or schema change fails
- WHEN the app starts
- THEN the app closes after its box, and every entry is still in the database
