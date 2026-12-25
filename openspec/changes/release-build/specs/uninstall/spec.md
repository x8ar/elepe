# Uninstall Specification

## Purpose

What Elepé keeps and what it removes when it is uninstalled or replaced by hand: what is kept, what the box removes, when it can never remove anything, and what is asked first.

Scenarios marked "(by hand)" can only be proven by a person at the screen.

In this specification, "the listener's data" is the folder `%LOCALAPPDATA%\x8ar.elepe` with all it holds (shelf, listening history, settings, `backups`, `logs` and webview data), and "the login" is the released app's entry in the credential store (see the Spotify auth specification).

## Requirements

### Requirement: Data and login are kept by default

The box that deletes MUST start unticked. With the box unticked, uninstalling MUST remove the program and MUST keep the listener's data and the login.

#### Scenario: Uninstall with the box unticked (by hand)
- GIVEN Elepé is installed, has data and is logged in
- WHEN the listener uninstalls it and leaves the box as it is
- THEN no second question is asked and the program is removed
- AND the database, preferences, backups, logs, webview data and login are still there

#### Scenario: Install again after keeping
- GIVEN Elepé was uninstalled with the box unticked
- WHEN it is installed again and opened
- THEN it shows the same shelf, history and settings, and is still logged in

### Requirement: The box names what it deletes

The box on the uninstaller's page MUST read, in full and on one line:

> Also delete my shelf, history, settings and Spotify login

#### Scenario: The words and the fit (by hand)
- GIVEN the uninstaller's page is open
- WHEN the box is read
- THEN it shows exactly the text above, not cut off

### Requirement: A second question before deleting

When the box is ticked, the uninstaller MUST ask before anything is touched, with No as the default:

> Delete your shelf, listening history, settings and Spotify login from this computer?
>
> This cannot be undone. Your library in Spotify does not change.
>
> Choose No to uninstall Elepé and keep them.

Yes MUST go on to delete. No MUST uninstall the program and keep the listener's data and the login.

#### Scenario: Ticked and Yes (by hand)
- GIVEN the box is ticked
- WHEN the listener chooses Yes
- THEN the program, the listener's data and the login are removed

#### Scenario: Ticked and No (by hand)
- GIVEN the box is ticked
- WHEN the listener chooses No
- THEN the program is removed
- AND the listener's data and the login are still there

#### Scenario: Enter keeps everything (by hand)
- GIVEN the second question is shown
- WHEN the listener presses Enter without moving the focus
- THEN the answer is No

### Requirement: What a confirmed deletion removes

After Yes, the uninstaller MUST remove the listener's data, the folder `%APPDATA%\x8ar.elepe` if there is one, Elepé's own record of where it was installed, and the login. A login that is not there MUST NOT stop the uninstall or show an error.

#### Scenario: Backups go too (by hand)
- GIVEN `backups` holds copies of the database
- WHEN the listener ticks the box and chooses Yes
- THEN the data folder and every copy in it are gone

#### Scenario: Only the right login is removed
- GIVEN a made-up value in the released app's login entry and in the development entry, on a throwaway machine
- WHEN the deletion step runs as a confirmed, non-update uninstall
- THEN the released app's entry is gone
- AND the development entry is unchanged

#### Scenario: No login to remove
- GIVEN no login entry exists
- WHEN a confirmed deletion runs
- THEN the uninstall ends as usual, with no error

### Requirement: The listener is told when the login stays

If the credential store refuses to remove a login that is there, the uninstall MUST go on to its end, and MUST tell the listener that the login is still there and how to remove it:

> Elepé was uninstalled, but Windows did not let it delete your Spotify login.
>
> To delete it yourself, open Credential Manager in Windows and remove spotify-refresh-token.elepe.

#### Scenario: Windows refuses (checked by reading the code)
- GIVEN a confirmed deletion and a login that the store refuses to remove
- WHEN the deletion step runs
- THEN the uninstall ends and the text above is shown

### Requirement: The login goes even when some files stay

If some files of the listener's data could not be deleted, the uninstaller MUST still remove the login. It MAY tell the listener which folder is left.

#### Scenario: A file is still in use (by hand)
- GIVEN a file in the data folder is held by another program
- WHEN a confirmed deletion runs
- THEN the login is removed
- AND the uninstall ends, even though that file stays

### Requirement: A stopped uninstall deletes nothing

When the listener cancels the uninstall, or Elepé is running and cannot be closed, the listener's data and the login MUST NOT be changed.

#### Scenario: Cancel on the uninstaller's page (by hand)
- GIVEN the box is ticked
- WHEN the listener cancels
- THEN no second question is asked and nothing is removed

#### Scenario: Elepé is running and the close is refused (by hand)
- GIVEN Elepé is running, the box is ticked and the listener chose Yes
- WHEN the uninstaller asks to close Elepé and the listener refuses, or Elepé cannot be closed
- THEN the uninstall stops
- AND the program, the listener's data and the login are still there

### Requirement: Runs that never delete

A silent uninstall, a passive uninstall and an uninstall in update mode MUST NOT delete the listener's data or the login, and MUST NOT show the second question.

#### Scenario: Silent uninstall
- GIVEN Elepé is installed, with a marker file in the data folder and a made-up login, on a throwaway machine
- WHEN it is uninstalled silently
- THEN the program is removed
- AND the marker file and the login are still there

#### Scenario: Passive uninstall
- GIVEN Elepé has data and a login
- WHEN it is uninstalled in passive mode
- THEN no question is shown, and the data and the login are still there

#### Scenario: Update mode
- GIVEN an uninstall in update mode
- WHEN it runs, whether or not the box is ticked
- THEN no second question is shown
- AND the listener's data and the login are still there

#### Scenario: The deletion step in every combination
- GIVEN a made-up login on a throwaway machine
- WHEN the deletion step runs with the box ticked or not, and in update mode or not
- THEN the login is removed only when the box is ticked and it is not an update

### Requirement: Calm advice on the upgrade page

When the installer is run by hand over an older or unknown version, its page MUST read as follows, where the second word is "older" or "unknown":

> An older version of Elepé is installed. You do not need to uninstall it first. Either way, your shelf and history are kept unless you ask to delete them.

When it is run over a newer version, the page MUST read:

> A newer version of Elepé is installed. This older one may not be able to open your shelf. You do not need to uninstall first. Either way, your shelf and history are kept unless you ask to delete them.

#### Scenario: Newer installer run by hand (by hand)
- GIVEN an older Elepé is installed
- WHEN a newer installer is run by hand
- THEN the page shows the first text and does not recommend uninstalling first

#### Scenario: Older installer run by hand (by hand)
- GIVEN a newer Elepé is installed
- WHEN an older installer that has these texts is run by hand
- THEN the page shows the second text and does not recommend uninstalling first

### Requirement: Replacing Elepé by hand keeps everything unless asked

Installing over an existing Elepé, whether the version is newer, older or the same, MUST keep the listener's data and the login, unless the listener ticks the box of the old uninstaller and answers Yes. A silent or passive install over an existing Elepé MUST keep both.

#### Scenario: Manual upgrade with the box unticked (by hand)
- GIVEN an older Elepé with a shelf, history and login
- WHEN a newer installer is run, "Uninstall before installing" is kept and the box is left unticked
- THEN after the install the new version has the same shelf, history and login

#### Scenario: Manual upgrade, ticked and No (by hand)
- GIVEN the old uninstaller is open during a manual upgrade and the box is ticked
- WHEN the listener chooses No
- THEN the install goes on and the new version has the same shelf, history and login

#### Scenario: Going back to an older version (by hand)
- GIVEN a newer Elepé with a shelf, history and login
- WHEN an older installer is run by hand and the box is not ticked
- THEN the data and the login are still there
- AND if the older program cannot read the database, it says so and changes nothing (see the database safety specification)

#### Scenario: Same version (by hand)
- GIVEN Elepé is installed
- WHEN the same installer is run and the default choice is kept
- THEN no uninstaller page is shown and the data and the login are unchanged

#### Scenario: Silent or passive install over an existing copy
- GIVEN Elepé is installed with data and a login
- WHEN an installer runs over it silently or in passive mode
- THEN no uninstall question is shown, and the data and the login are still there

### Requirement: What is never touched

No uninstall or install MUST remove or change the development copy's folder or login, the old folder `%APPDATA%\dev.elepe.app`, an environment variable that the listener set (such as `ELEPE_SPOTIFY_CLIENT_ID`), or anything in the listener's Spotify account and library.

#### Scenario: A confirmed deletion stays inside Elepé (by hand)
- GIVEN a development copy with data and a login, the old folder, and the Client ID variable set by the listener
- WHEN the released Elepé is uninstalled with the box ticked and Yes
- THEN all of those are unchanged
- AND the library in Spotify is unchanged
