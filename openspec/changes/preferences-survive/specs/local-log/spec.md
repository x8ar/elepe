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
- a display preferences file that could not be read or is not understood at all, as a warning with the kind of failure; the kind is `InUse` when another program held the file
- each saved display choice that was not understood when the app started, as a warning that names which of the four choices it is, with a fixed word of the app
- each display preferences file that was kept aside, as a warning
- each failure to save the display preferences, as a warning with the kind of failure

The lines about the database MUST NOT hold a path, a file name, a user name or anything read from the database.

The lines about the display preferences MUST NOT hold a value, a path, a user name or a key name taken from the preferences file.

A missing preferences file, a missing key, an unknown key and a window size that is a whole number outside 2x to 4x are normal and MUST NOT be recorded.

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

#### Scenario: Preferences that are not read
- GIVEN a preferences file that is not JSON, and on another run one held longer than the wait
- WHEN each start is recorded
- THEN each log holds a warning with the kind of failure, `InUse` for the held file
- AND neither line holds a path or anything from the file

#### Scenario: A saved choice that is not understood
- GIVEN a preferences file with a text in `crt` and a text in `windowScale`
- WHEN the app starts and the log is read
- THEN there is one warning that names the CRT choice and one that names the window size
- AND neither holds the text from the file

#### Scenario: A broken file kept aside
- GIVEN a broken preferences file
- WHEN a save keeps it aside and writes a new one
- THEN the log holds a warning that the preferences were not understood and were kept aside
- AND the line holds no path, no file name and nothing from the file

#### Scenario: Preferences that are not saved
- GIVEN a save of the preferences fails
- WHEN the log is read
- THEN there is a warning with the kind of failure and no path

#### Scenario: Nothing from the file reaches the log
- GIVEN a preferences file with a made up marker as an unknown key name and as a value not understood
- WHEN the app starts, a choice is saved and the log is read
- THEN the log does not hold the marker, the path of the file or a user name

#### Scenario: Normal differences between versions
- GIVEN a preferences file that lacks a key, has an unknown key and has a window size of 7
- WHEN the app starts and a choice is saved
- THEN the log holds no line about the preferences file
