# App Update Specification

## Purpose

How an installed Elepé finds, checks and installs a newer version: when it looks, what it offers and remembers, what it accepts, when it installs, what happens on failure, and that a development copy never looks.

Updates come from GitHub Releases alone, and nothing updates on its own: Elepé tells, the listener chooses.

Outside this specification:

- The notice, its keys, the progress, the installed version in Settings, "what changed", their art and their words. They belong to the step that shows the update on the screen (step 7 of version 1.1). Until then the screen shows nothing about updates.
- The release workflow, the content and publishing of `latest.json`, the beta channel and the rehearsals with real downloads. They belong to the publishing step (step 8 of version 1.1).

In this specification, "the release address" is `https://github.com/x8ar/elepe/releases/latest/download/latest.json`, "the answer" is what that address gives, and "an offer" is a newer version that Elepé has found and can tell the listener about.

Tests MUST use a local stand-in for the release address and throwaway keys made for tests. They MUST NOT contact the release address and MUST NOT use the release key.

## Requirements

### Requirement: A development copy never looks

A development copy MUST NOT look for an update, download one or install one, at start, later or on request. It MUST NOT send any request to the release address.

#### Scenario: A development copy runs for a long time
- GIVEN a development copy
- WHEN it starts and stays open for more than 24 hours
- THEN no request goes to the release address

#### Scenario: A request to check in a development copy
- GIVEN a development copy
- WHEN a check, a download or an install is asked for
- THEN nothing is sent, downloaded or run

### Requirement: When Elepé looks

A release copy MUST look for an update shortly after its window is shown, at every start. While it stays open, it MUST look again once 24 hours of wall clock time have passed since the last look, also when the computer slept in between. It MUST also look when asked to by a command.

An automatic look MUST NOT delay the start or the window, MUST NOT play, pause or otherwise change playback, and MUST NOT tell the listener anything when it fails. A look that failed counts as a look: it MUST NOT be repeated in a tight loop. A recorded time of the last look that is later than the present time MUST NOT postpone the next look.

A look asked for by a command MUST give its result to the caller: an offer, no newer version, or a failure with a fixed code.

#### Scenario: A start
- GIVEN a release copy
- WHEN its window has been shown
- THEN one look is made shortly after, and none before

#### Scenario: No internet
- GIVEN no internet connection
- WHEN Elepé starts
- THEN the window appears as fast as without the update engine
- AND nothing is said about updates

#### Scenario: A day later
- GIVEN Elepé has stayed open and its last look was 24 hours of wall clock time ago, part of it asleep
- WHEN that moment is reached, or the computer wakes after it
- THEN one look is made

#### Scenario: The clock is set back
- GIVEN the recorded last look is in the future because the clock was set back
- WHEN Elepé decides whether to look
- THEN it looks, and records the present time

#### Scenario: A failed look on request
- GIVEN the release address cannot be reached
- WHEN a look is asked for by a command
- THEN the caller receives a failure with a fixed code, and no error text

### Requirement: Looks and downloads end

Every look and every download MUST have a finite time limit, each fixed by the design and held by a test. The limit of a download MUST cover the whole transfer. The limit of a look SHOULD be about 15 seconds and the limit of a download about 10 minutes. When a limit is reached, the look or the download MUST end as a failure, and a later one MUST be possible.

#### Scenario: An answer that never comes
- GIVEN the release address accepts the connection and never answers
- WHEN the limit of a look passes
- THEN the look ends as failed and Elepé works as before

#### Scenario: An endless download
- GIVEN a server that keeps sending the file very slowly or never ends it
- WHEN the limit of the download passes
- THEN the download ends as failed, nothing is run and a new attempt can be made

### Requirement: What a look sends

A look and a download MUST send nothing about the listener or the copy. What GitHub necessarily receives is the listener's IP address, the date and time, and a user agent that names the updater library. The requests MUST NOT carry Elepé's version, an identifier of the machine, copy or listener, the account, the Client ID, a token or any other part of the login, the shelf, the history, the settings or the log, whether in the address, the headers or a body.

#### Scenario: The requests are observed
- GIVEN a connected listener with a shelf and a history
- WHEN a look and a download are made against a stand-in server
- THEN each request is a plain request for the file
- AND none holds Elepé's version, an identifier, a token, the Client ID or anything of the listener's

### Requirement: Only a higher version is offered

Elepé MUST make an offer only when the answer is complete and well formed and names a version higher than the running one, compared as version numbers and not as text. An equal or lower version MUST NOT be offered, and Elepé MUST NOT install one.

An answer that is missing, cannot be read, is not in the expected form, lacks a signature or lacks a file for this kind of system MUST make the look fail, with no offer. A release copy MUST NOT accept an answer or a file that does not come over HTTPS.

#### Scenario: A higher version
- GIVEN the running version is `1.1.0` and the answer names `1.10.0` with all its parts
- WHEN a look is made
- THEN `1.10.0` is offered

#### Scenario: The same or a lower version
- GIVEN the answer names the running version, or a lower one
- WHEN a look is made
- THEN there is no offer and nothing is downloaded

#### Scenario: A missing or wrong `latest.json`
- GIVEN the release address answers "not found", gives text that is not JSON, or gives JSON without a version, a file address or a signature
- WHEN a look is made
- THEN there is no offer and the look counts as failed
- AND nothing is downloaded

#### Scenario: A file address without HTTPS
- GIVEN a release copy and an answer whose file address is not HTTPS
- WHEN the look and the download run
- THEN nothing from that address is run

### Requirement: Not now and skip this version

An offer MUST give three choices: update, not now, and skip this version.

"Not now" MUST drop that version's offer for the rest of the run, so automatic looks MUST NOT offer it again. A look asked for by a command MUST still report it. "Not now" MUST NOT be remembered after Elepé closes, so the next start offers it again.

"Skip this version" MUST be remembered across starts, for that version number only. Automatic looks MUST NOT offer a skipped version. A look asked for by a command MUST still report it. A version higher than the skipped one MUST be offered.

#### Scenario: Not now
- GIVEN an offer of `1.2.0` and the choice "not now"
- WHEN a day passes while Elepé stays open
- THEN `1.2.0` is not offered again in this run by an automatic look
- AND it is offered after the next start

#### Scenario: A skipped version stays skipped
- GIVEN `1.2.0` was skipped
- WHEN Elepé starts again and the answer names `1.2.0`
- THEN there is no offer

#### Scenario: A higher version after a skip
- GIVEN `1.2.0` was skipped
- WHEN the answer names `1.3.0`
- THEN `1.3.0` is offered

#### Scenario: Asking by hand after a skip
- GIVEN `1.2.0` was skipped
- WHEN a look is asked for by a command and the answer names `1.2.0`
- THEN the caller is told that `1.2.0` is available

### Requirement: What is remembered

Elepé MUST remember only the time of the last look and the skipped version, in `update.json` in the data folder of the running copy. It MUST NOT use the database for this.

A missing file means nothing is remembered. A file that is not understood or cannot be read MUST NOT stop Elepé or its looks, and MUST be treated as nothing remembered. A file that exists and cannot be read MUST NOT be replaced. A file that is not JSON MUST be kept aside before a new one is written. In a file that is JSON, a value that is not understood MUST count as absent, and the other value MUST still hold. Keys that Elepé does not know MUST be kept. A failed save, also for lack of disk space, MUST NOT stop Elepé, and the choice MUST hold for the run.

#### Scenario: A first start
- GIVEN no `update.json`
- WHEN Elepé looks
- THEN it works as with nothing skipped, and the file then holds the time of the look

#### Scenario: A broken file
- GIVEN an `update.json` that is not JSON, or holds a value that is not understood
- WHEN Elepé starts
- THEN it starts and looks as usual

#### Scenario: One value that is not understood
- GIVEN an `update.json` that skips `1.2.0` and whose time of the last look is not a number
- WHEN Elepé starts and the answer names `1.2.0`
- THEN there is no offer

#### Scenario: A file from a later version
- GIVEN an `update.json` with a key that Elepé does not know
- WHEN a version is skipped
- THEN the file holds the skipped version and still holds the unknown key

#### Scenario: The save fails
- GIVEN the file cannot be written
- WHEN the listener skips a version
- THEN that version is not offered again in this run and nothing else changes

### Requirement: Nothing is installed without a yes

Elepé MUST NOT download or install a version until the listener chooses to update to it. After that choice it MUST download, check and install that version and no other, and MUST NOT ask a second question. A download or an install that failed or was refused MUST NOT be resumed or repeated on Elepé's own initiative, neither later in the run nor at the next start.

#### Scenario: An offer is left alone
- GIVEN an offer that the listener does not answer
- WHEN Elepé stays open and is later closed
- THEN nothing was downloaded or run

#### Scenario: A failure is not repeated by itself
- GIVEN an update that failed
- WHEN time passes, or Elepé is started again
- THEN no download or install starts without a new choice to update

### Requirement: Only a correctly signed file is run

Elepé MUST run a downloaded file only when the whole file passes the signature check against the public key built into the running copy, and the signature carries a version equal to the offered one. A missing or wrong signature, a signature without a version, a different signed version, and a file that is cut short or changed MUST end the update as failed, with nothing run. No setting, file or command MUST turn any of these checks off.

#### Scenario: A wrong signature
- GIVEN an offered file signed with another key
- WHEN it has been downloaded
- THEN it is not run and the update ends as failed

#### Scenario: A signature without a version
- GIVEN a file signed with the right key whose signature carries no version
- WHEN it has been downloaded
- THEN it is not run

#### Scenario: A signed version that differs
- GIVEN the answer names `1.3.0` and the signature of the file carries `1.0.0`
- WHEN it has been downloaded
- THEN it is not run

#### Scenario: A file cut short
- GIVEN the connection drops before the whole file has arrived
- WHEN the download ends
- THEN nothing is run and a new attempt can be made

### Requirement: What every installed copy trusts is fixed

Three values MUST NOT change once version 1.1.0 is published, because installed copies cannot be changed from outside:

| Value | Rule |
|---|---|
| Public key | The public half of the release signing key, built into the app. The private half and its password MUST NOT be in the repository, a log or CI output |
| Release address | `https://github.com/x8ar/elepe/releases/latest/download/latest.json` |
| Strict signed versions | On: a signature without a version is refused |

A test MUST fail when the public key is missing or differs from the committed release key, when the release address differs from the one above, when strict signed versions is off, or when a setting is present that relaxes the transport or the signature check or allows a lower version. Strict signed versions MUST NOT be turned off except by a recorded decision of the maintainer that changes this requirement and its test together.

#### Scenario: The address is edited
- GIVEN the release address in the settings is changed
- WHEN the tests run
- THEN a test fails

#### Scenario: The key is edited or removed
- GIVEN the public key in the settings is changed or emptied
- WHEN the tests run
- THEN a test fails

#### Scenario: Strict signed versions is turned off
- GIVEN the setting is off or absent
- WHEN the tests run
- THEN a test fails

#### Scenario: A relaxing setting is added
- GIVEN a setting that accepts an insecure transport or a lower version
- WHEN the tests run
- THEN a test fails

### Requirement: One update at a time

While a download or an install is under way, a further request to update MUST be refused and MUST NOT start a second download or a second installer. A look made meanwhile MUST NOT change what is being downloaded or installed.

#### Scenario: Two presses
- GIVEN the listener has just chosen to update
- WHEN the same choice arrives again
- THEN there is one download and at most one installer
- AND the second request is answered as already under way

#### Scenario: A daily look during a download
- GIVEN a download is under way
- WHEN a look becomes due
- THEN the download goes on unchanged

### Requirement: Never while a side plays

Elepé MUST NOT start the installer while a side plays. A look and a download MUST NOT change playback, the record or the needle.

The test for a playing side MUST be made at the moment of the install, together with putting the record back, so that no needle drop can come between the two. When a side plays at that moment, the install MUST be refused, the side MUST go on unchanged and Elepé MUST report the refusal to the caller. From the put-back until the installer has been started or has failed to start, no side MUST start to play.

#### Scenario: A side plays at the yes
- GIVEN a side is playing
- WHEN the listener chooses to update
- THEN no installer is started and the music goes on

#### Scenario: A side starts during the download
- GIVEN the listener chose to update with nothing playing
- WHEN they drop the needle before the download ends
- THEN the install is refused, the side goes on and no installer is started
- AND nothing is installed by itself when the side ends

#### Scenario: A needle drop during the install step
- GIVEN the record has been put back for an install
- WHEN a needle drop or a record load arrives before the installer has started
- THEN no side starts to play

### Requirement: The record is put back and the history written first

Before the installer is started, Elepé MUST put back a record that is on the platter, as on a normal close, whether it is cued, has the needle up or is at the runout, and MUST have written the listening history it still holds. It MUST do all that a normal close does for the listener's player and files.

When the history cannot be written, the installer MUST NOT be started and Elepé MUST stay open and usable, with the history still waiting to be written. No step before the installer MUST wait without limit, also when Spotify does not answer. When a step before the installer reaches its limit, or a pause of the music is still waiting to be sent, Elepé MUST stop the update and stay usable, because the music may still sound. When Spotify answers with an error, the record is put back and the update MUST go on, as a normal close does.

#### Scenario: Needle up
- GIVEN a record on the platter with the needle up and a play not yet written to the history
- WHEN the install runs
- THEN the record is put back and the history is written before the installer starts

#### Scenario: Nothing on the platter
- GIVEN no record on the platter
- WHEN the install runs
- THEN pending history is written and the installer starts

#### Scenario: The history cannot be written
- GIVEN listening history that cannot be written
- WHEN the install runs
- THEN no installer is started and Elepé stays open and usable

#### Scenario: Spotify does not answer
- GIVEN Spotify gives no answer while the record is put back
- WHEN the limit passes
- THEN no installer is started, the update ends as failed with a fixed code and Elepé stays open and usable

#### Scenario: Spotify answers with an error
- GIVEN Spotify refuses the requests of the put-back, for example because the login has ended
- WHEN the install runs
- THEN the record is put back, the history is written and the installer starts

### Requirement: The install is passive and keeps the listener's files

The installer MUST be run so that it shows its progress and asks no question. After it, Elepé MUST open again, and nothing MUST play. The shelf, the history, the backups, the settings, the Client ID file, the log and the login MUST be kept.

#### Scenario: From one version to the next
- GIVEN an installed copy with a shelf, history, settings and login
- WHEN an update to a higher version has finished
- THEN Elepé opens at the new version with the same shelf, history, settings and login
- AND no question was asked and nothing plays

### Requirement: A failed update leaves Elepé usable

Every failure of a download or an install, including a full disk, a file that cannot be written and an installer that does not launch, MUST leave Elepé open and working, with a failure that the caller can read as a fixed code. A record that was put back for the install stays put back, and a side MUST be playable again. The listener MUST be able to try again.

#### Scenario: The installer does not launch
- GIVEN the system refuses to start the installer
- WHEN the install runs
- THEN Elepé stays open, reports a failed install, and a record can be loaded and played

#### Scenario: A full disk
- GIVEN there is no space to save the installer
- WHEN the install runs
- THEN no installer runs and Elepé stays usable

#### Scenario: The internet drops during a download
- GIVEN a download is under way
- WHEN the connection is lost
- THEN the update ends as failed and Elepé works as before

### Requirement: Closing Elepé during an update

Closing Elepé during a look or a download MUST work as it does without one: it MUST NOT wait for the transfer, and no installer MUST run. The next start MUST NOT resume the download or run anything left by it.

#### Scenario: Closed during a download
- GIVEN a download is under way
- WHEN the listener closes Elepé
- THEN it closes as usual and nothing is installed
- AND at the next start the version is offered as new

### Requirement: What the screen can ask and learn

This change MUST give the screen what it needs to show updates and MUST show nothing about them itself. The screen MUST be able to ask for a look, to choose update, not now or skip this version, and to learn: that there is no newer version, that one is offered and its number, that a download is under way and its progress where the size is known, that an install is under way, that an install was refused because a side plays, and that a look, download or install failed, as a fixed code.

The present state MUST be readable at any time, so that an offer found before the screen was ready is not lost. The screen MUST NOT be able to set the release address, the key or the file to run, and MUST have no other way to the updater than these requests.

#### Scenario: The screen is ready after the offer
- GIVEN an offer was found before the screen was ready
- WHEN the screen asks for the state
- THEN it learns of the offer

#### Scenario: Nothing visible in this change
- GIVEN a release copy with an offer
- WHEN the screen is looked at
- THEN it is the same as with no offer

#### Scenario: The screen's permissions
- GIVEN the permissions granted to the screen
- WHEN the tests run
- THEN none lets the screen call the updater directly
