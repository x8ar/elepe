# Delta for Local Log

## MODIFIED Requirements

### Requirement: Events that are recorded

Once the log is open, it MUST record:

- one start line, with the app version, release or development copy and the Windows version
- one exit line on a normal close, so that a missing exit line shows a crash or a forced close
- each login and each logout
- that no stored login was found
- each clear of the stored token, and each rejected refresh, also when the token is kept
- each refresh that fails for another reason, with a safe code
- each failure to save or clear the stored token
- a request that Spotify refused as not authorised, the refresh that follows, and a second refusal
- a stored session that cannot be read by the background check, as a warning
- each command the screen asks for that fails, by its code
- each failure at start that the app survives (the Spotify setup, the preferences)
- each failure of the database that stops the start, as a fixed sentence and one word for its case, a different word for each case of the database safety specification
- each copy of the database made before a schema change
- each schema change made to an existing database
- listening history that could not be written before the app closed
- a second launch of the app

The lines about the database MUST NOT hold a path, a file name, a user name or anything read from the database.

Errors that happen only inside the user interface's scripts are not required to be recorded.

#### Scenario: Start and exit
- GIVEN the app is started and then closed normally
- WHEN the log is read
- THEN it holds one start line with the version, the copy and the Windows version, and later one exit line

#### Scenario: Login, logout and lost login
- GIVEN the listener logs in, logs out, and on another run a stored token is rejected
- WHEN the log is read
- THEN there is a line for the login, for the logout, for the rejected refresh and for the clear of the token

#### Scenario: A failed command
- GIVEN a command from the screen fails, for example a shelf sync with no network
- WHEN the log is read
- THEN there is a warning with the error's code and none of its text

#### Scenario: A token that cannot be saved
- GIVEN the credential store refuses to save a new token
- WHEN the log is read
- THEN there is an error line for the failed save, with no token

#### Scenario: A database failure names its case
- GIVEN a start stopped by a newer database, and another by a damaged one
- WHEN the log is read
- THEN each holds an error line with a fixed sentence and the word of its own case
- AND neither line holds a path, a file name or the text of an error

#### Scenario: A schema change is recorded
- GIVEN an older database that is copied and updated
- WHEN the log is read
- THEN there is a line for the copy and a later line for the schema change
- AND neither holds a path or a file name
