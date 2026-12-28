# App Launch Specification

## Purpose

What happens when Elepé is started: one running copy of each identity, what a second launch does, what the listener sees when the start fails, and the box that shows when a screen did not appear or stopped working.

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

The one exception: while the box for a screen that did not appear or stopped working is open, a second launch MUST bring that box forward and give it focus, and MUST NOT bring the window forward or give it focus, because the window is transparent and would cover the box unseen. A launch between the moment the box is due and the moment it can be seen counts as one while it is open. When the system refuses the focus, the window MUST NOT be brought forward instead. Where the box cannot be brought forward, leaving the window where it is is enough.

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

#### Scenario: The screen box is open
- GIVEN the box for a screen that did not appear is open
- WHEN Elepé is launched again
- THEN the box comes to the front and has focus
- AND the window of the running copy is not brought forward
- AND the running copy writes a line about the second launch, and nothing that plays changes

### Requirement: A failed start is visible

When a failure stops Elepé from starting (the app cannot be built, the data folder cannot be determined, the window cannot be created, or the database cannot be opened or brought up to date), the app MUST show a native message box and then end. This MUST work with no app window and no web runtime. A start MUST never end in silence for these failures. One failed start MUST show one box. When the database stops the start, no window MUST be shown, also not by a second launch while the box is open. After the window has been shown, a panic or a database error MUST NOT show this box, and a panic in a background task never shows it. Failures that today still let the app open, such as unusable Spotify settings, MUST NOT show the box. The failure MUST also be recorded in the log when the log can be written.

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
- THEN one box is shown and no window
- AND when the box is closed the process ends

#### Scenario: A second launch while the box is open
- GIVEN the box for a database failure is open
- WHEN Elepé is launched again
- THEN no window appears and no second box is shown

### Requirement: What the box says

The box MUST say that Elepé could not start and give a short reason in plain words. The box MUST NOT show internal text: no error message from the system or a library, no code location, no full user path, and none of the values the log never holds. It MUST NOT use "playlist". The maintainer approves the final wording; this specification does not fix it, apart from the download lines below. A folder MUST be shown in a form that does not hold the user name and that the listener can paste into the file manager.

Every box of a failed start MUST hold the address of the releases page. After the reason and before the folder, or after the reason when no folder is named, it MUST read:

> You can download the newest version here:
> https://github.com/x8ar/elepe/releases

The one exception is the box for a newer database, whose approved text already holds the address: it MUST NOT change and MUST NOT get these lines too.

For a failure of the database the box MUST name the data folder of the running copy, written with `%LOCALAPPDATA%`, and MUST say that Elepé did not delete anything and that the listener's files are in that folder. Its reason MUST convey the following.

| Case | What the text must convey |
|---|---|
| Newer | A newer version of Elepé saved the shelf and history; install the newest version, from `https://github.com/x8ar/elepe/releases` |
| Locked, or held by another program | Another program is using the file; close it and open Elepé again, or restart the computer if it keeps happening |
| Damaged | The file is damaged and cannot be read; copy the folder before trying to fix anything |
| No permission | Windows does not let Elepé read or change the file |
| Full disk | There is no space left; free some and open Elepé again |
| Copy failed | This version needs to update the file, it could not make a copy first, and the update was not made |
| Update failed | The file could not be updated for this version and is as it was before |
| Anything else | The file could not be opened |

For every other failure the box MUST show where the log folder of the running copy is, and the texts approved for those failures MUST NOT change, apart from the download lines above. When the data folder cannot be determined there is no log, and the box MUST NOT name a folder.

#### Scenario: Content of the box
- GIVEN a failed start whose underlying error holds a full path and a library message
- WHEN the box is shown
- THEN it holds that Elepé could not start, a short reason, the download lines and a folder
- AND it holds neither the Windows user name nor the underlying error's text

#### Scenario: The folder is usable
- GIVEN the box shows the log folder of a copy whose log was written
- WHEN the listener pastes it into the file manager
- THEN the log folder of that copy opens

#### Scenario: A database failure names the data folder
- GIVEN a database failure in a release copy
- WHEN the box is shown
- THEN it names `%LOCALAPPDATA%\x8ar.elepe` and says that Elepé did not delete anything

#### Scenario: A development copy names its own folder
- GIVEN a database failure in a development copy
- WHEN the box is shown
- THEN it names `%LOCALAPPDATA%\x8ar.elepe.dev`

#### Scenario: A newer database says where to get the program
- GIVEN a database newer than the program
- WHEN the box is shown
- THEN it holds the address of the releases page once, in its approved text

#### Scenario: Every other failed start has the download lines
- GIVEN each other case of a failed start, with a folder and without one
- WHEN the box is shown
- THEN it holds the two download lines, word for word, after the reason and before any folder

#### Scenario: The rest of the texts is unchanged
- GIVEN a failure that is not of the database
- WHEN the box is shown
- THEN apart from the download lines its words are the ones approved before

### Requirement: The box opens what it names

The address and the folder in a box of this specification MUST be links that the listener can use with the mouse or the keyboard. The address MUST open the releases page in the browser, and the folder MUST open in the file manager. Using a link MUST NOT close the box, and one that cannot be opened MUST NOT cause another failure. When the system cannot show links, the box MUST still be shown with the same words.

#### Scenario: The releases page
- GIVEN any box of a failed start, or the box for a screen that did not appear
- WHEN the listener uses the address
- THEN the releases page opens in the browser and the box is still there

#### Scenario: The folder
- GIVEN a box that names a folder
- WHEN the listener uses it
- THEN that folder of the running copy opens in the file manager

#### Scenario: Links cannot be shown
- GIVEN a system that cannot show a box with links
- WHEN a start fails or the screen does not appear
- THEN a plain box is shown with the same words

### Requirement: A screen that does not appear or stops working

The screen MUST tell the app when it has first been drawn, and MUST tell it when drawing fails after that or before it. The app MUST show one native box when the screen has not reported that it is ready within the wait, counted from the showing of the window, or when the screen reports that it failed. The wait MUST be about 20 seconds, MUST NOT be shorter than 20 seconds, and MUST be held by a test. The box MUST work with no internet connection and without the screen. At most one such box MUST be shown per run, and none for a start that already failed. A development copy MUST NOT show it, because a stop in a debugger or a slow build server would look the same.

When the box is closed, Elepé MUST close too, with everything a normal close does, so that the next launch is a fresh one. The one exception: when the box was shown because the wait passed and the screen has become ready in the meantime, with no failure reported, Elepé MUST stay open.

The window MUST NOT cover the box, also when the listener chose "always on top": the window is transparent, so over a blank screen it would cover the box unseen. When the box is opened the window MUST NOT be always on top. When the box is closed and Elepé stays open, the window MUST follow the choice as it is at that moment. The saved choice MUST NOT be written for this.

The box MUST hold these words, and no folder and no internal text:

> Elepé could not show its screen.
>
> Download the newest version and install it over this one. Your shelf and history are kept.
> https://github.com/x8ar/elepe/releases

The first line is its heading. The address MUST work as "The box opens what it names" says.

#### Scenario: The screen appears
- GIVEN the screen reports that it is ready within the wait
- WHEN the wait passes
- THEN no box is shown

#### Scenario: The screen never appears
- GIVEN the window was shown and the screen reports nothing
- WHEN the wait passes
- THEN one box with the words above is shown
- AND when it is closed Elepé ends, with an exit line in the log

#### Scenario: A slow computer
- GIVEN the box is shown because the wait passed
- WHEN the screen becomes ready and the listener then closes the box
- THEN Elepé stays open

#### Scenario: Always on top
- GIVEN the listener chose "always on top" and the screen does not appear
- WHEN the box is shown
- THEN the box is not covered by the window
- AND the saved choice is unchanged

#### Scenario: Always on top after a slow computer
- GIVEN the box is shown because the wait passed and the screen has become ready
- WHEN the listener closes the box
- THEN the window follows the choice as it is at that moment

#### Scenario: The screen fails later
- GIVEN the screen was ready and a side is playing
- WHEN the screen reports that it failed and the box is closed
- THEN Elepé closes as on a normal close, and the listening history is written

#### Scenario: Several failures
- GIVEN the box is open or has been shown in this run
- WHEN another failure of the screen is reported
- THEN no second box appears

#### Scenario: No internet
- GIVEN no internet connection
- WHEN the screen does not appear
- THEN the box is shown with the same words

#### Scenario: A development copy
- GIVEN a development copy whose screen reports nothing
- WHEN the wait passes
- THEN no box is shown

#### Scenario: Closed before the wait ends
- GIVEN the screen has not yet reported
- WHEN Elepé is closed
- THEN it closes and no box is shown

