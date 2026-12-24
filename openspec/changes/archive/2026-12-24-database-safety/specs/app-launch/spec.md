# Delta for App Launch

## MODIFIED Requirements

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

The box MUST say that Elepé could not start and give a short reason in plain words. The box MUST NOT show internal text: no error message from the system or a library, no code location, no full user path, and none of the values the log never holds. It MUST NOT use "playlist". The maintainer approves the final wording; this specification does not fix it. A folder MUST be shown in a form that does not hold the user name and that the listener can paste into the file manager.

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

For every other failure the box MUST show where the log folder of the running copy is, and the texts approved for those failures MUST NOT change. When the data folder cannot be determined there is no log, and the box MUST NOT name a folder.

#### Scenario: Content of the box
- GIVEN a failed start whose underlying error holds a full path and a library message
- WHEN the box is shown
- THEN it holds that Elepé could not start, a short reason and a folder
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
- THEN it holds the address of the releases page

#### Scenario: The other texts are unchanged
- GIVEN a failure that is not of the database
- WHEN the box is shown
- THEN its words are the ones approved before this change

## ADDED Requirements

### Requirement: The box opens what it names

The address and the folder in the box MUST be links that the listener can use with the mouse or the keyboard. The address MUST open the releases page in the browser, and the folder MUST open in the file manager. Using a link MUST NOT close the box, and one that cannot be opened MUST NOT cause another failure. When the system cannot show links, the box MUST still be shown with the same words.

#### Scenario: The releases page
- GIVEN the box for a newer database
- WHEN the listener uses the address
- THEN the releases page opens in the browser and the box is still there

#### Scenario: The folder
- GIVEN a box that names a folder
- WHEN the listener uses it
- THEN that folder of the running copy opens in the file manager

#### Scenario: Links cannot be shown
- GIVEN a system that cannot show a box with links
- WHEN a start fails
- THEN a plain box is shown with the same words
