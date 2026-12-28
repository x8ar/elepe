# Local Log Specification

## Purpose

A small log on the listener's own machine that says what went wrong, and that the listener can read and send without giving away anything personal.

## Requirements

### Requirement: Place, size and rotation

The log MUST be kept in a `logs` folder inside the data folder of the running copy. The current file MUST be `elepe.log`, and there MUST be at most two older files beside it. No file MUST be larger than 512 KB (524,288 bytes), so the log never holds more than three files of that size. When the current file has no room for the next line, the log MUST rotate: the current file becomes the newest older file and the oldest one is dropped. A restart MUST keep the earlier lines. Each line MUST be handed to the operating system before the app goes on, so that the last lines survive a crash or a forced close of the app.

#### Scenario: The first line
- GIVEN the data folder of the running copy has no `logs` folder
- WHEN the app starts
- THEN `logs\elepe.log` exists inside it and holds the start line

#### Scenario: Rotation by size
- GIVEN the current file and two older files are full
- WHEN more lines are written
- THEN there are still three files, none larger than 524,288 bytes
- AND the newest lines are in `elepe.log` and the oldest file's lines are gone

#### Scenario: A restart appends
- GIVEN a log with lines from an earlier run that is not full
- WHEN the app starts again
- THEN the earlier lines are still there, before the new start line

#### Scenario: A killed process keeps its lines
- GIVEN the app has written a line
- WHEN the process is ended at once, with no normal exit
- THEN the line is in the file

### Requirement: A log failure never stops the app

No failure to create, write or rename the log MUST stop the app, delay its start, or show the listener an error on its own. A line that cannot be written within the size limit MAY be lost. The limit of three files of 512 KB MUST hold also when rotation fails.

#### Scenario: The folder cannot be written
- GIVEN the `logs` folder cannot be created or written
- WHEN the app starts and is used
- THEN the app starts and works as it does with a log

#### Scenario: Rotation fails
- GIVEN another program holds an older file so that it cannot be renamed
- WHEN the current file is full and more lines are written
- THEN the app carries on
- AND no file grows past 524,288 bytes and no fourth file appears

### Requirement: What the log may hold

A line MUST hold only: the time in UTC, a level, a fixed sentence, and fields. Field values MAY be the app version, release or development copy, the Windows version, error kinds and codes, HTTP status, waits and retries, counts, side letters and track positions. A field's value MUST be written only when the field's name is on a short, fixed list of allowed names; a field with any other name MUST be written without its value. The level written MUST be fixed at information and above, and no setting or environment variable MUST change it in a release copy.

#### Scenario: An allowed field
- GIVEN a line with a field whose name is on the list, such as a count
- WHEN it is written
- THEN the file holds the sentence, the field name and its value, with a UTC time and a level

#### Scenario: An unknown field
- GIVEN a line with a field whose name is not on the list
- WHEN it is written
- THEN the file holds the sentence and the field name
- AND the field's value is nowhere in the file

#### Scenario: No override
- GIVEN a release copy
- WHEN it is started with an environment variable that asks for more detailed logging
- THEN no line below the information level is written

### Requirement: What the log never holds

The log MUST NOT hold tokens, authorization codes, the login `state`, the Client ID, a client secret, any text entered in the box for the Client ID, the account name, user paths, the Windows user name, album or track IDs, titles or artist names. An error's own text MUST NOT be written, also when it looks harmless: only its kind or code is written. No request to Spotify's accounts service and no address opened for a login MUST be written. No address used to look for or download an update, no signature, no key and nothing read from the answer to a look MUST be written.

#### Scenario: A database that cannot be opened
- GIVEN the database cannot be opened and the error's text holds the full path of the file
- WHEN the failure is recorded
- THEN the line says that the database could not be opened, with a kind or code
- AND neither the path nor the Windows user name is in the file

#### Scenario: A reply that cannot be read
- GIVEN Spotify answers with a reply that cannot be decoded and that holds a title and an artist name
- WHEN the failure is recorded
- THEN only the kind of error is written, with nothing quoted from the reply

#### Scenario: A request that names an album
- GIVEN a request to Spotify whose path holds an album ID fails
- WHEN the failure is recorded
- THEN neither the path nor the album ID is written

#### Scenario: A failed login
- GIVEN a login that fails, for example because the browser cannot be opened or the `state` does not match
- WHEN the failure is recorded
- THEN no address, `state`, authorization code or Client ID is written

#### Scenario: A refused text
- GIVEN a made-up marker is entered in the box and refused, once for its shape and once by Spotify
- WHEN the log is read
- THEN the marker is not in it

#### Scenario: A failed update
- GIVEN a look, a download and an install that fail, with a marker in the answer, in the file address and in the error's text
- WHEN the log is read
- THEN each has a line with a fixed code
- AND the marker, the addresses and the error's text are not in the file

### Requirement: Only Elepé writes to the log

Only Elepé's own code MUST write to the log. Messages from third-party libraries MUST NOT reach the file, at any level.

#### Scenario: A library reports an error
- GIVEN a library the app uses emits a message at error level
- WHEN the log is read
- THEN the message is not there

### Requirement: Privacy is checked by a test

An automated test MUST plant a known token, Client ID, refused text, authorization code, account name, user path, album ID, title and artist name in every error type and in the login, shelf and playback flows. The login flows MUST include the read and the save of the Client ID file, the check with its four answers, a cancel and a change of Client ID. The test MUST also plant a known marker in the update answer, the file address and the update errors, and run the update flows. It MUST then read the log back and MUST fail when any planted value is in it.

#### Scenario: Clean log
- GIVEN the planted values
- WHEN the test runs every error type and the flows and reads the log
- THEN none of the planted values is found

#### Scenario: A leak is caught
- GIVEN a change that writes the full path again when the database cannot be opened
- WHEN the tests run
- THEN the privacy test fails

### Requirement: Events that are recorded

Once the log is open, it MUST record:

- one start line, with the app version, release or development copy and the Windows version
- one exit line on a normal close, so that a log with neither an exit line nor the line about starting the installer shows a crash or a forced close
- each login and each logout
- each check of a Client ID with Spotify, with a fixed word for which of the four answers it was
- each connection that the listener cancelled
- that no stored login was found
- each clear of the stored token, and each rejected refresh, also when the token is kept
- each refresh that fails for another reason, with a safe code
- each failure to save or clear the stored token
- a request that Spotify refused as not authorised, the refresh that follows, and a second refusal
- a stored session that cannot be read by the background check, as a warning
- each command the screen asks for that fails, by its code
- each failure at start that the app survives (the Spotify setup, the preferences, the Client ID file)
- each failure of the database that stops the start, as a fixed sentence and one word for its case, a different word for each case of the database safety specification
- each copy of the database made before a schema change
- each schema change made to an existing database
- listening history that could not be written before the app closed
- a second launch of the app
- a display preferences file that could not be read or is not understood at all, as a warning with the kind of failure; the kind is `InUse` when another program held the file
- each saved display choice that was not understood when the app started, as a warning that names which of the four choices it is, with a fixed word of the app
- each display preferences file that was kept aside, as a warning
- each failure to save the display preferences, as a warning with the kind of failure
- a Client ID file that could not be read or is not understood at all, a Client ID file kept aside and each failure to save it, each as a warning with the kind of failure
- each look for an update, with a fixed code for its result
- the end of each download, with a fixed code for its result
- the start of the installer, written before the app ends for it
- each install that was refused or failed, with a fixed code
- an update file that could not be read or is not understood, an update file kept aside and each failure to save it, each as a warning with the kind of failure
- a screen that was not ready in time and a screen that reported a failure, each as a fixed sentence

The lines about the database MUST NOT hold a path, a file name, a user name or anything read from the database.

The lines about the display preferences MUST NOT hold a value, a path, a user name or a key name taken from the preferences file. The lines about the Client ID file MUST NOT hold a value, a path, a user name or a key name taken from that file. The lines about updates and about the screen MUST hold only fixed sentences and fixed codes, and MUST NOT hold an address, a path, a version taken from the answer, an error's text or anything sent by the screen.

A missing preferences file, a missing key, an unknown key and a window size that is a whole number outside 2x to 4x are normal and MUST NOT be recorded. A missing Client ID file and a missing update file are normal and MUST NOT be recorded.

Errors that happen only inside the user interface's scripts are not required to be recorded, apart from the failure of the screen above.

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

#### Scenario: A check and a cancel
- GIVEN a connection whose check is answered and which the listener then cancels
- WHEN the log is read
- THEN there is a line for the check with the word of its answer and a line for the cancel
- AND neither holds the Client ID

#### Scenario: A Client ID file that fails
- GIVEN a broken Client ID file, and on another run a save that fails
- WHEN the log is read
- THEN there is a warning with the kind of failure for each
- AND neither line holds a path or anything from the file

#### Scenario: An update that is installed
- GIVEN an offer that is downloaded and installed
- WHEN the log of that run is read
- THEN there are lines for the look, the download and the start of the installer, in that order
- AND none holds an address or a path

#### Scenario: A screen that does not appear
- GIVEN the screen is not ready within the wait
- WHEN the log is read
- THEN there is a line with a fixed sentence for it

### Requirement: Panics leave a line

A panic in any task, at any time after the log is open, MUST leave a line in the log that names the place of the panic. The panic's message MUST be written only when it is a fixed string. For a panic inside a dependency, the place MUST be cut to the dependency's name and the part of the path inside its `src` folder. No absolute path MUST be written. Recording a panic MUST NOT cause another panic.

#### Scenario: A panic in a background task
- GIVEN the app is running
- WHEN a background task panics
- THEN the log holds a line with the place of the panic

#### Scenario: A message that quotes data
- GIVEN a panic whose message is built from data, such as a title
- WHEN it is recorded
- THEN the place is written and the message is not

#### Scenario: A panic in a dependency
- GIVEN a panic inside a dependency built under a user folder
- WHEN it is recorded
- THEN the line holds the dependency's name and its `src` path
- AND it holds no user name and no folder above the dependency

### Requirement: Opening the log folder

The app MUST let the listener open the log folder of the running copy in the system's file manager (see "Settings panel" in the app shell specification). The user interface MUST NOT choose or pass the path, and MUST NOT gain access to files for this. When the folder cannot be opened, the app MUST report the failure to the user interface.

#### Scenario: The right folder
- GIVEN a release copy and a development copy
- WHEN the listener opens the log folder from one of them
- THEN the folder shown is the `logs` folder of that copy

#### Scenario: The folder cannot be opened
- GIVEN the system cannot open the folder
- WHEN the listener asks for it
- THEN the failure is reported and recorded, and nothing else changes

### Requirement: Nothing is sent

The log MUST stay on the listener's machine. The app MUST NOT send the log, any line of it, or anything derived from it anywhere.

#### Scenario: No traffic for the log
- GIVEN the app is running and writing lines, errors included
- WHEN its network requests are observed
- THEN none carries the log or any part of it
