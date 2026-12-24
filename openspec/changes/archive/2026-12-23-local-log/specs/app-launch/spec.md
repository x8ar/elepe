# App Launch Specification

## Purpose

What happens when Elepé is started: one running copy of each identity, what a second launch does, and what the listener sees when the start fails.

## Requirements

### Requirement: One running copy per identity

Within one Windows session, at most one copy of each identity MUST run. The release copy and a development copy are different identities and MUST be able to run side by side, each with its own data folder and its own log.

#### Scenario: A second launch of the same identity
- GIVEN Elepé is running
- WHEN the same identity is launched again
- THEN no second window appears and the new process ends by itself

#### Scenario: Release and development side by side
- GIVEN the release copy is running
- WHEN a development copy is started
- THEN both run, each with its own window
- AND each writes only to the log in its own data folder

#### Scenario: After the first copy closes
- GIVEN Elepé was running and has been closed
- WHEN it is launched again
- THEN it starts normally

### Requirement: What a second launch does

A second launch MUST bring the window of the running copy forward and give it focus, restoring it when it is minimised. It MUST NOT play, pause or otherwise change playback, the record or the needle. The second process MUST end before it opens the log, the database, the preferences or the login, so that only the running copy writes the log. The running copy MUST record that a second launch happened. When the running copy does not answer, the second process MUST still end by itself and MUST NOT run as a second copy.

#### Scenario: The window is behind other windows
- GIVEN Elepé's window is covered by another window
- WHEN Elepé is launched again
- THEN the running window comes to the front and has focus

#### Scenario: The window is minimised
- GIVEN Elepé's window is minimised
- WHEN Elepé is launched again
- THEN the window is restored, comes to the front and has focus

#### Scenario: Nothing plays
- GIVEN a record is cued, or the needle is lifted, or the shelf is shown
- WHEN Elepé is launched again
- THEN nothing starts to play and the state on screen does not change

#### Scenario: One log writer
- GIVEN Elepé is running
- WHEN it is launched again
- THEN the second process writes no line, and no start line appears in the log
- AND the running copy writes a line about the second launch

#### Scenario: The running copy hangs
- GIVEN the running copy does not answer
- WHEN Elepé is launched again
- THEN the second process ends by itself and touches no log, database, preferences or login

### Requirement: A failed start is visible

When a failure stops Elepé from starting (the app cannot be built, the data folder cannot be determined, or the window cannot be created), the app MUST show a native message box and then end. This MUST work with no app window and no web runtime. A start MUST never end in silence for these failures. One failed start MUST show one box. After the window has been shown, a panic MUST NOT show this box, and a panic in a background task never shows it. Failures that today still let the app open, such as a database that cannot be opened or unusable Spotify settings, MUST NOT show the box. The failure MUST also be recorded in the log when the log can be written.

#### Scenario: The web runtime cannot start
- GIVEN the web runtime the window needs is missing or broken
- WHEN Elepé is launched
- THEN a native box says that Elepé could not start
- AND when it is closed the process ends

#### Scenario: The data folder cannot be determined
- GIVEN the system gives no location for the data folder
- WHEN Elepé is launched
- THEN the box is shown and the process ends

#### Scenario: A panic before the window shows
- GIVEN a panic on the main thread before the window has been shown
- WHEN it happens
- THEN the box is shown once and the panic is recorded when the log can be written

#### Scenario: A panic after the window shows
- GIVEN the window has been shown
- WHEN a panic happens
- THEN no box is shown

#### Scenario: A database that cannot be opened
- GIVEN the database cannot be opened
- WHEN Elepé is launched
- THEN the window opens as it does today, with no box

### Requirement: What the box says

The box MUST say that Elepé could not start, give a short reason in plain words, and show where the log folder of the running copy is. When the data folder cannot be determined there is no log, and the box MUST NOT name a folder. The folder MUST be shown in a form that does not hold the user name and that the listener can paste into the file manager. The box MUST NOT show internal text: no error message from the system or a library, no code location, no full user path, and none of the values the log never holds. It MUST NOT use "playlist". The maintainer approves the final wording; this specification does not fix it.

#### Scenario: Content of the box
- GIVEN a failed start whose underlying error holds a full path and a library message
- WHEN the box is shown
- THEN it holds that Elepé could not start, a short reason and the log folder
- AND it holds neither the Windows user name nor the underlying error's text

#### Scenario: The folder is usable
- GIVEN the box shows the log folder of a copy whose log was written
- WHEN the listener pastes it into the file manager
- THEN the log folder of that copy opens
