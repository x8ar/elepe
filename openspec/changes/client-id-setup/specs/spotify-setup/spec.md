# Spotify Setup Specification

## Purpose

How a listener who does not program gets their own Spotify Client ID into Elepé and connects: the guide, the box for the Client ID, the keys that copy and open, the check with Spotify, where the Client ID is kept and how it is changed.

The words that the listener reads are those the maintainer approved on 2026-12-25, in `approved-texts.md` of the change `client-id-setup`. This specification states what each text MUST say. Words in double quotes are written as they are on screen: Spotify's own labels, read in the maintainer's screenshots, and the names of Elepé's keys.

In this specification, an **accepted shape** is exactly 32 hexadecimal characters once the spaces and line breaks around the text are removed. A **connection** is what starts when the listener presses a key that connects and ends on the shelf, on a failure or on Cancel. It has up to four moments: checking with Spotify, trying a stored login, waiting for the browser, and finishing the login after the browser answered. The **registered address** is `http://127.0.0.1:8898/callback`.

## Requirements

### Requirement: The guide

When the running copy has no Client ID, the app MUST show a guide in place of the shelf. The guide MUST hold a start page, five numbered steps in the order below and the pages of the connection. The app MUST NOT require the listener to read a README, set a variable or open a terminal.

| Page | The text MUST say | Keys |
|---|---|---|
| Start | Spotify asks each listener to register once, it takes a few minutes and it needs Spotify Premium | Start, I have a Client ID |
| 1 | To log in and press "Create app", and to accept Spotify's terms if it asks | Open the page, Back, Next |
| 2 | To name it Elepe, and that any description will do | Back, Next |
| 3 | To paste the address shown on the page in "Redirect URI" and to press "Add" | Copy, Back, Next |
| 4 | To tick the box and press "Save" | Back, Next |
| 5 | To copy "Client ID" from Spotify and paste it in the box on the page | Connect, Back |

The listener types the name and the description. The name to type MUST be `Elepe`, with no accent, because a US keyboard cannot type it. Every other text of the setup, the connection and the failures MUST write Elepé. The name MUST NOT contain "Spotify".

"I have a Client ID" MUST open step 5. The guide MUST NOT ask the listener to choose an API, and MUST NOT ask for the client secret anywhere. Leaving the window for the browser, or opening and closing Settings, MUST leave the guide on the same page. A text that names a label or a key of a Spotify page that no screenshot shows MUST NOT guess its words.

#### Scenario: A first start
- GIVEN a release copy with no Client ID
- WHEN the app starts
- THEN the start page shows in place of the shelf
- AND nothing plays and no browser opens

#### Scenario: Through the steps
- GIVEN the start page
- WHEN the listener presses Start and then the forward key of each step
- THEN steps 1 to 5 show in order, and Back returns one page at each step

#### Scenario: The name to type
- GIVEN every setup, connection and failure text
- WHEN they are searched for the name of the app
- THEN step 2 writes `Elepe` and no other text does
- AND every other text that names the app writes `Elepé`

#### Scenario: A listener who has a Client ID
- GIVEN the start page
- WHEN the listener presses "I have a Client ID"
- THEN step 5 shows with an empty box
- AND Back returns to the start page

#### Scenario: Going to the browser and back
- GIVEN the guide is on step 4
- WHEN the listener switches to the browser and returns to the window
- THEN the guide is still on step 4

### Requirement: One action on each page

Each page of the guide and of the connection MUST ask for one thing to do. Its text MUST hold at most two short sentences. It MUST hold at most one key that acts, such as Open the page, Copy, Connect or Try again, plus keys that move between pages or leave. Two pages are the exception, because the listener may need another way to do the same thing: the browser failure of step 1 MAY hold Copy and Try again, and the first help page MAY hold Copy, Open the page and Try again.

#### Scenario: One key that acts
- GIVEN each page of the guide, the box, the waiting page, the help pages and each failure
- WHEN its keys are read
- THEN at most one acts and every other moves between pages or leaves
- AND only the browser failure of step 1 and the first help page have more, and only the keys named above

#### Scenario: Short texts
- GIVEN every setup, connection and failure text
- WHEN its sentences are counted, without the heading
- THEN no page has more than two

### Requirement: The drawing on each step

Each numbered step MUST show a small drawing of Spotify's page with the place to act lit and named. Steps 2, 3 and 4 MUST show the same form, each with its own part lit. The page with the box MUST show it too when it is opened from Settings. The drawing MUST be decorative: hidden from a screen reader, with no key in it, and the text of the page alone MUST be enough to do the step. It MUST stay on the page when the box shows a failure and when step 3 says that the address was not copied. The browser failure of step 1 has no drawing.

#### Scenario: The place to act
- GIVEN each numbered step
- WHEN it is shown
- THEN its drawing lights and names: "Create app" in step 1, "App name" and "App description" in step 2, "Redirect URI" and "Add" in step 3, the box to tick and "Save" in step 4, and "Client ID" in step 5, where "Client secret" is dimmed

#### Scenario: Hidden from a screen reader
- GIVEN a step with its drawing
- WHEN a screen reader reads the page
- THEN it reads the heading, the text and the keys, and nothing of the drawing

#### Scenario: The drawing stays with a failure
- GIVEN the box with each of its failures, and step 3 after a copy that failed
- WHEN the page is shown
- THEN the same drawing is still in its place

### Requirement: Plain words

A text of the guide, the connection or a failure MUST NOT use a technical word, except the labels of Spotify's pages that the listener has to find. In a release copy, no listener text MUST hold "PKCE", "token", "port", "loopback" or "environment variable", nor the name of an environment variable. No listener text MUST use "playlist".

#### Scenario: The words are audited
- GIVEN every setup, connection and failure text a release copy can show
- WHEN they are searched for the words above, each as a whole word
- THEN none is found

### Requirement: Copy keys

The registered address MUST be copied by a key, because it must match exactly. The address of Spotify's page MUST be copied by a key when the browser does not open. Each copy key MUST put exactly the text its page shows on the clipboard, as one line, also when the page shows it on two rows. A copy that worked MUST be said on the page. A copy that failed MUST NOT be said to have worked: in place of the page's text, the page MUST say that it was not copied and how to copy the shown text by hand, and the shown text MUST be selectable. The Client ID MUST NOT be copied by any key.

#### Scenario: The address is copied
- GIVEN the step that shows the address
- WHEN the listener presses Copy
- THEN the clipboard holds `http://127.0.0.1:8898/callback` and nothing more
- AND the page says it was copied

#### Scenario: The clipboard refuses
- GIVEN the clipboard cannot be written
- WHEN the listener presses Copy
- THEN, in place of its text, the page says it was not copied and to select it and press Ctrl and C
- AND the shown text can be selected and every other key of the page still works

#### Scenario: Another copy runs on another port
- GIVEN the connection is using a port other than 8898
- WHEN the listener copies the address from the first help page
- THEN the clipboard holds the registered address, with 8898

### Requirement: Keys that open Spotify's page

"Open the page", in step 1 and on the first help page, MUST open `https://developer.spotify.com/dashboard` in the system browser. The user interface MUST NOT choose or pass the address. When the browser does not open, the page MUST say so in place of its text and MUST show that address with Copy and Try again. That Try again MUST ask the browser to open the page again. On the first help page, the address of Spotify's page then takes the place of the registered address, and the only Try again is the one that opens the page. Leaving the page, or a page that opens, MUST clear the failure.

#### Scenario: Step 1 opens Spotify's page
- GIVEN step 1
- WHEN the listener presses "Open the page"
- THEN the browser is asked to open `https://developer.spotify.com/dashboard`
- AND the guide stays on step 1

#### Scenario: The browser does not open in step 1
- GIVEN the browser cannot be opened
- WHEN the listener presses "Open the page"
- THEN the page says so and shows the address of Spotify's page, with Copy and Try again
- AND Try again asks the browser to open it again

#### Scenario: The browser does not open from the help page
- GIVEN the first help page and a browser that cannot be opened
- WHEN the listener presses "Open the page"
- THEN the page says so and shows the address of Spotify's page, with Copy and one Try again, which asks the browser to open it again
- AND the registered address shows again once the page opens, or when the listener leaves the page and returns

### Requirement: The box for the Client ID

The page with the box MUST be step 5, and the same page MUST serve a change of Client ID from Settings, with its own heading and text and no step number. The box MUST start empty and MUST NOT be filled with a saved Client ID. It MUST accept text pasted with the keyboard, and the key that connects MUST be reachable and usable by keyboard. A whole 32 character Client ID MUST be visible in the box, on two rows, with no scrolling. A longer text MUST NOT be silently cut to a text of the accepted shape. When the listener connects, the app MUST judge the text before any request: an empty box and a text without the accepted shape MUST send nothing to Spotify.

A text that is refused, for its shape or because Spotify does not know it, MUST be removed from the box. A text that was not judged, because Spotify could not be reached or the Client ID could not be saved, MUST stay in the box.

#### Scenario: An empty box
- GIVEN the box is empty
- WHEN the listener connects
- THEN the page says to paste the Client ID in the box first
- AND no request is sent and nothing is saved

#### Scenario: Not the accepted shape
- GIVEN the box holds 31 or 33 characters, a letter that is not hexadecimal, or a space inside the text
- WHEN the listener connects
- THEN the page says it is not a Client ID and to copy it again from Spotify
- AND the box is empty, no request is sent and nothing is saved

#### Scenario: Spaces around the text
- GIVEN the box holds a Client ID of the accepted shape with spaces and a line break around it
- WHEN the listener connects
- THEN the Client ID without them is checked

#### Scenario: A long paste is not cut
- GIVEN the listener pastes 40 hexadecimal characters
- WHEN they connect
- THEN the text is refused for its shape, and its first 32 characters are not checked

#### Scenario: A whole Client ID on two rows
- GIVEN a made-up Client ID of 32 characters in the box, at 2x, 3x and 4x and in either face
- WHEN the box is measured
- THEN all 32 characters are inside it on two rows and nothing scrolls

### Requirement: The client secret

Elepé MUST NOT ask for, need or keep a client secret. A refused text MUST NOT be saved, logged or repeated in any message. It MUST NOT be sent anywhere except to Spotify in the check. The message for a code that Spotify does not know MUST say to copy "Client ID" and not "Client secret".

#### Scenario: The secret is pasted by mistake
- GIVEN the box holds a text of the accepted shape that is the client secret
- WHEN Spotify answers that it does not know it
- THEN the page says to copy "Client ID", not "Client secret"
- AND the box is empty, the text is in no file, no message and no log line
- AND the saved Client ID and the stored login are unchanged

### Requirement: The check with Spotify

Each time the listener presses a key that connects, and the Client ID has the accepted shape, the app MUST check it with Spotify before the browser opens and before anything is saved. It MUST send one check for that press, MUST NOT check while the listener types or on a timer, and MUST NOT send the stored login in the check. The check MUST end within a bounded time.

| Spotify's answer | The app MUST |
|---|---|
| It does not know the Client ID (`invalid_client`) | Say so, save nothing, open nothing, keep the stored login |
| It refuses the made-up code (`invalid_grant`) | Save the Client ID if it was entered in the box, and go on |
| No answer: not connected, or out of time | Say it could not reach Spotify and stop. Save nothing, open nothing |
| Any other answer | Save the Client ID if it was entered in the box, and go on |

While the check runs, the page MUST say that Elepé is checking with Spotify and MUST offer Cancel. The same page MUST show while a stored login is tried and while a login is finishing. The check does not test the address in the listener's Spotify app.

#### Scenario: An unknown Client ID
- GIVEN a Client ID that Spotify answers with `invalid_client`
- WHEN the listener connects
- THEN the page says Spotify does not know the code
- AND no browser opens, nothing is saved and the box is empty

#### Scenario: A known Client ID
- GIVEN Spotify answers the check with `invalid_grant`
- WHEN the listener connects with no stored login
- THEN the Client ID is saved and the browser opens

#### Scenario: Offline
- GIVEN Spotify cannot be reached
- WHEN the listener connects from the box
- THEN the page says it could not reach Spotify and to check the internet connection
- AND the text stays in the box, nothing is saved and no browser opens

#### Scenario: An answer nobody expects
- GIVEN Spotify answers the check with a 500, a 429 or a reply that cannot be read
- WHEN the listener connects
- THEN the Client ID is saved and the connection goes on

#### Scenario: No answer in time
- GIVEN the check is never answered
- WHEN the bounded time has passed
- THEN the connection ends as when offline

#### Scenario: One check for one press
- GIVEN the box
- WHEN the listener types or pastes and does not connect
- THEN no request is sent
- AND one press that connects sends one check

### Requirement: A stored login is tried first

After the Client ID is accepted, when a login is stored and was not forgotten (see "Changing the Client ID"), the app MUST try it, and MUST open the browser only when there is none or Spotify rejects it. A rejected one MUST be cleared under the rules of "Refresh" in the spotify-auth specification. When Spotify cannot be reached for that try, or answers that it is busy or failing (429 or 5xx), the app MUST keep the login, MUST NOT open the browser and MUST say that it could not reach Spotify.

#### Scenario: The stored login works
- GIVEN no Client ID is saved and a login is stored
- WHEN the listener pastes the Client ID of that login and connects
- THEN the Client ID is saved and the shelf shows, with no browser and nothing playing

#### Scenario: The stored login belongs to another app
- GIVEN no Client ID is saved and the stored login belongs to another Client ID
- WHEN Spotify rejects the login
- THEN it is cleared and the browser opens
- AND the shelf and history are unchanged

#### Scenario: The network drops after the check
- GIVEN the check answered and the try of the stored login cannot reach Spotify
- THEN the login is still stored, no browser opens and a key connects again

### Requirement: Waiting for the browser

While the browser is open for a login, the app MUST show a waiting page that says to approve Elepé in the browser and then come back. The page MUST change by itself when the answer arrives. It MUST offer Cancel and "Spotify shows an error". The wait MUST end after ten minutes. Only one connection MUST be under way at a time.

#### Scenario: Approval
- GIVEN the waiting page
- WHEN the listener approves in the browser
- THEN the shelf shows without any action in the app, and nothing plays

#### Scenario: Just under ten minutes
- GIVEN the browser answers after 9 minutes and 59 seconds
- THEN the login completes

#### Scenario: Ten minutes pass
- GIVEN no answer for ten minutes
- THEN the page says Spotify did not answer and offers to try again
- AND no token is stored and a new connection can start at once

#### Scenario: A second press
- GIVEN a connection is under way
- WHEN another press asks for a connection
- THEN no second check, listener or browser page starts, and no error replaces the page

#### Scenario: The app is closed while waiting
- GIVEN the Client ID was saved and the app waits for the browser
- WHEN the app is closed and opened again
- THEN no login is stored and the app offers to connect, not the guide

### Requirement: Cancel

Cancel MUST be offered at every moment of a connection and MUST end it at once, with no error shown. After a cancel the app MUST hold no listener for the browser and a new connection MUST be able to start at once. Nothing that arrives afterwards for the cancelled connection MUST save a Client ID, store a login, open a browser or change the screen, also when a new connection is already under way. The one exception keeps a login that was stored before: a replacement that Spotify sends for it MUST be stored.

A cancel while checking MUST return to the page it was pressed from, with the box as it was and nothing saved. A cancel at a later moment MUST keep the saved Client ID and MUST leave the app on a page with a key that connects.

#### Scenario: Cancel while checking
- GIVEN the check is in progress
- WHEN the listener presses Cancel and Spotify then answers `invalid_grant`
- THEN nothing is saved, no browser opens and the box page is unchanged

#### Scenario: Cancel while the stored login is tried
- GIVEN the Client ID is saved and the stored login is being tried
- WHEN the listener presses Cancel and Spotify then sends a replacement token
- THEN the replacement is stored, no browser opens and no login is lost
- AND the app stays not connected until the listener connects again or restarts it

#### Scenario: Cancel while waiting
- GIVEN the waiting page
- WHEN the listener presses Cancel
- THEN a page with a key that connects shows, with no error
- AND the port is free and no token is stored

#### Scenario: Cancel while the login is finishing
- GIVEN the browser answered and Spotify has not yet answered the exchange of the code
- WHEN the listener presses Cancel and Spotify then returns tokens
- THEN no token is stored or held and the app is not connected

#### Scenario: A late answer meets a new connection
- GIVEN a connection was cancelled and a second one is waiting
- WHEN an answer of the first one arrives
- THEN the second one is unaffected

#### Scenario: Connect right after Cancel
- GIVEN a wait was just cancelled
- WHEN the listener connects again at once
- THEN a new wait starts

### Requirement: Answers in the browser

While it waits, the app MUST answer only for the login it started. A request that does not carry that login's `state` MUST NOT end the wait and MUST NOT store a token. After the answer of the login arrives, the page in the browser MUST stay available for at least 60 seconds, unless a new connection starts or is cancelled or the listener logs out, so that a reload shows it again. The page MUST say only that the listener can close it and go back to Elepé. It MUST NOT say that the login worked or failed.

#### Scenario: A tab left from an earlier try
- GIVEN a wait is under way
- WHEN an old browser tab sends an answer with another `state`, or with none
- THEN the wait goes on and no token is stored
- AND the answer of the current login then completes it

#### Scenario: Reload of the browser page
- GIVEN the browser answered and the page is shown
- WHEN the listener reloads it within 60 seconds
- THEN the same page shows again
- AND the code is not exchanged a second time

#### Scenario: A new connection right after
- GIVEN the browser page of an earlier login is still being served
- WHEN a new connection starts
- THEN it can use the same port

### Requirement: A busy port

The app MUST try port 8898 first, or in a development copy the port its variable names. When it cannot use it, the app MUST use another free port on `127.0.0.1` for that login, with the same path `/callback`, without asking the listener. Only when no port can be opened MUST the connection fail.

#### Scenario: Port 8898 is held by another program
- GIVEN another program holds port 8898
- WHEN the listener connects and approves
- THEN the login completes on another port

#### Scenario: Two copies connect at once
- GIVEN the release copy and a development copy are both waiting for the browser
- WHEN each browser answer arrives
- THEN each copy completes its own login and stores it in its own entry

#### Scenario: No port can be opened
- GIVEN no port can be opened
- WHEN the listener connects
- THEN the page says Elepé is not ready and to restart the computer, with a key to try again

### Requirement: Help when Spotify shows an error

"Spotify shows an error" MUST cancel the wait and open help in two pages, numbered 1 of 2 and 2 of 2. The first MUST show the registered address, and MUST say that the listener's app at Spotify needs it and to add it there and save. It MUST offer Copy, Open the page, Try again, Back and Next. The second MUST say to use the Spotify account that made the app and that it needs Premium. It MUST offer Try again and Back. Next MUST open the second page and its Back MUST return to the first. Back on the first page MUST lead to a page with a key that connects. Try again MUST start a new connection.

#### Scenario: A wrong address
- GIVEN the waiting page
- WHEN the listener presses "Spotify shows an error"
- THEN the wait ends and the first help page shows with the registered address
- AND Try again starts a new connection

#### Scenario: Between the help pages
- GIVEN the first help page
- WHEN the listener presses Next and then Back twice
- THEN the second page shows, then the first, then a page with a key that connects
- AND no connection has started

### Requirement: Every failure says what to do

Every failure MUST say what happened and what to do next, in its heading and its text together, and MUST offer at least one key that works. A failure on a page that stays, which is the box, step 1 or the first help page, MUST take the place of that page's text. A key named "Try again" MUST do again what failed with a single press; on a help page it connects, except as "Keys that open Spotify's page" says. No error of a connection or of the session screen MUST be without a text and a key.

| What happened | The page MUST say | Key |
|---|---|---|
| The box is empty | To paste the Client ID in the box first | Connect, Back |
| Not the accepted shape | It is not a Client ID, to copy it again from Spotify | Connect, Back |
| Spotify does not know it | So, to copy "Client ID" and not "Client secret" | Connect, Back |
| Spotify cannot be reached, at any moment of a connection | So, to check the internet and try again | Connect and Back in the box, or Try again |
| The Client ID could not be saved | So, to try again | Connect, Back |
| The browser did not open Spotify's page | So, to paste the shown address in it | Copy, Try again, Back, Next |
| The browser did not open to connect | So, to open the browser and try again | Try again |
| No port could be opened | Elepé is not ready, to restart the computer and try again | Try again |
| The listener refused access | They did not approve Elepé and can try again when they like | Try again |
| Ten minutes passed | Spotify did not answer, to try again when they are ready | Try again |
| Windows did not keep or read the login | So, to restart the computer and try again | Try again |
| The log out failed, for any reason but no Client ID or an unknown one | The listener is still logged in and Elepé could not log them out, to try again | Try again, which logs out |
| Spotify no longer knows the saved Client ID | So, that the shelf is safe, to set up again | Set up again |
| Anything else | Elepé could not connect, to try again | Try again |

"Set up again" MUST open the start page, from which both the guide and the box can be reached. A general error of the shelf MUST also say what to do.

#### Scenario: Every error has a next step
- GIVEN every error code the app can answer to the screen about connecting
- WHEN each is shown
- THEN each has a text that says what happened and what to do, and a key that works

#### Scenario: Try again tries
- GIVEN a connection ended by ten minutes, a browser that did not open, or no connection to Spotify
- WHEN the listener presses the try again key once
- THEN a new connection starts

#### Scenario: Access refused
- GIVEN the waiting page
- WHEN the listener refuses in the browser
- THEN the page says they did not approve Elepé, no token is stored and Try again starts a new connection

#### Scenario: The login cannot be kept
- GIVEN the credential store refuses to save the login
- THEN the app is not shown as connected and the page says to restart the computer and try again

#### Scenario: A log out that fails
- GIVEN the listener is connected and the credential store refuses to delete the login
- WHEN they log out
- THEN the page says they are still logged in and Elepé could not log them out
- AND one press of Try again logs out again, and once that works the page to connect shows

#### Scenario: The saved Client ID is no longer known
- GIVEN a saved Client ID and a stored login, and Spotify answers the refresh with `invalid_client`
- WHEN the app finds out
- THEN the page says Spotify no longer knows the Client ID and offers to set up again
- AND the stored login and the saved Client ID are unchanged

### Requirement: No dead end

Every state of the guide, the connection and the session screen MUST have at least one key that works. Every state that waits MUST have Cancel. Every page that the listener opens from another MUST have a key that leaves it without changing anything. A page that shows by itself, such as a failure, needs only the key that does what comes next.

There are two exceptions. The start page, also when "Set up again" opens it, has no key back: its two keys only move between pages and change nothing, as approved in the pictures. The first read of the session, "Checking your Spotify session…", is a moment with no key: nothing can be cancelled, the limits of its requests end it, and the top bar with Settings and Close still works.

#### Scenario: Every state has a key
- GIVEN each state of the guide, the connection and the session screen, each failure included, except the first read of the session
- WHEN it is shown
- THEN at least one of its keys is enabled and changes the state or performs its action

### Requirement: Fits without scrolling

Every page of the guide, every state of the box, the waiting and help pages and every failure MUST be readable at 2x, 3x and 4x in both faces, with no scrolling and nothing cut off.

#### Scenario: Bounds of every page and failure
- GIVEN each of those pages and states, with a made-up Client ID and the longest texts
- WHEN it is measured at 2x, 3x and 4x in both faces
- THEN no content is taller or wider than the box that holds it

### Requirement: Keyboard and screen reader

Every page MUST be usable by keyboard alone. On a change of page, focus MUST go to the new heading. A numbered page MUST show its number and the total beside the heading, as "3 of 5", and a screen reader MUST hear them with the heading, as "Step 3 of 5" in the guide. A failure and a copy result MUST be announced. The box MUST have an accessible name.

#### Scenario: Focus and step number
- GIVEN the guide is on step 2
- WHEN the listener moves to step 3 by keyboard
- THEN focus is on the heading of step 3 and a screen reader reads "Step 3 of 5" once

#### Scenario: Announcements
- GIVEN a screen reader is in use
- WHEN a copy works or fails, or a failure appears
- THEN it is announced once

#### Scenario: The whole path by keyboard
- GIVEN a first start
- WHEN only the keyboard is used
- THEN the listener can reach the box, paste, connect and cancel

### Requirement: Where the Client ID is kept

The Client ID MUST be kept in a file `spotify.json` in the data folder of the running copy, as a JSON object whose key `clientId` holds it. A key that the app does not know MUST be kept by a save, and the key MUST NOT change its meaning. A `clientId` that is missing or does not have the accepted shape MUST count as no Client ID. The app MUST NOT write any other place with it, and a saved Client ID MUST be in force at the next start.

A save MUST NOT leave a half written file. A file that is not understood at all MUST be kept aside, unchanged, as `spotify.unreadable.json` before a new one replaces it. A file that exists and cannot be read MUST NOT be replaced blindly: the save MUST read it again and MUST fail when it still cannot. When another program holds the file, the app MUST try again, for at most 250 ms in a read and at most about half a second in a save, which first reads the file to see whether it already holds the ID and then writes it. No state of this file MUST stop the start. A failed save MUST stop the connection: no browser opens, the stored login is unchanged and the text stays in the box.

#### Scenario: Saved and read back
- GIVEN a Client ID was accepted
- WHEN the app is closed and opened again
- THEN that Client ID is in use and the box was never shown

#### Scenario: An unknown key is kept
- GIVEN a file with a `clientId` and a key the app does not know
- WHEN another Client ID is saved
- THEN the unknown key is still there with its value

#### Scenario: No file
- GIVEN there is no `spotify.json`
- WHEN the app starts
- THEN it has no Client ID and no problem is reported

#### Scenario: A broken file
- GIVEN a `spotify.json` that is not JSON, is cut short or is not an object
- WHEN the app starts and the listener then connects with a good Client ID
- THEN the start showed the guide, the old content is in `spotify.unreadable.json` and the new file holds the Client ID

#### Scenario: A file held for a moment
- GIVEN another program holds the file and lets it go within 250 ms
- WHEN the app reads or saves it
- THEN the read or save works
- AND a read waits at most 250 ms and a save at most about half a second

#### Scenario: A file that cannot be read
- GIVEN the file cannot be read, at the start and at the save
- WHEN the listener connects with a good Client ID
- THEN the file is unchanged and the page says it could not be saved, with a key to try again

#### Scenario: A file that is not writable
- GIVEN the file or its folder cannot be written
- WHEN Spotify accepts a different Client ID from the saved one
- THEN the old file and the stored login are unchanged and no browser opens

### Requirement: The environment variables

A release copy MUST NOT read `ELEPE_SPOTIFY_CLIENT_ID` or `ELEPE_SPOTIFY_REDIRECT_PORT`: it MUST behave the same with them set, unset or wrong. A development copy MUST use `ELEPE_SPOTIFY_CLIENT_ID` only when its file has no Client ID, and MUST NOT write that value to the file unless the listener enters it. A development copy MUST try the port in `ELEPE_SPOTIFY_REDIRECT_PORT` first when it holds a usable port number. A blank value, or one that is not a port number, MUST count as unset and MUST NOT make any command fail.

#### Scenario: A release copy ignores both variables
- GIVEN a release copy with no `spotify.json` and both variables set
- WHEN it starts
- THEN the start page shows
- AND a later login tries port 8898

#### Scenario: A development copy with only the variable
- GIVEN a development copy whose file has no Client ID and the variable is set
- WHEN it starts
- THEN that Client ID is used and the guide is not shown
- AND no `spotify.json` is written

#### Scenario: The file wins over the variable
- GIVEN a development copy with a Client ID in its file and another in the variable
- WHEN it connects
- THEN the one in the file is used

#### Scenario: A bad port variable
- GIVEN a development copy with `ELEPE_SPOTIFY_REDIRECT_PORT` set to a text
- WHEN it starts and connects
- THEN it uses port 8898 and works

### Requirement: Changing the Client ID

A saved Client ID MUST be changeable only while the app is not connected, and the change MUST work without a restart: the check, the login, every later refresh and the saved request pauses MUST use the new one. When a Client ID that differs from a saved one is saved, the app MUST forget the stored login, in the credential store and in memory, before it goes on, and MUST open the browser. Saving the same Client ID again MUST keep the login. The first save, when none was saved, MUST keep it. A change MUST keep the shelf, the history and the preferences. A request pause MUST follow the Client ID: a pause of one MUST NOT apply to another. A login or refresh that began under the old Client ID MUST NOT store a token after the change. Logging out MUST keep the Client ID.

#### Scenario: A different Client ID
- GIVEN a saved Client ID and a stored login, and the app is not connected
- WHEN another Client ID is accepted and saved
- THEN the stored login is gone and the browser opens
- AND the shelf, history and preferences are unchanged

#### Scenario: The same Client ID again
- GIVEN a saved Client ID and a stored login
- WHEN the same Client ID is pasted and accepted
- THEN the stored login is kept and tried

#### Scenario: A refused Client ID changes nothing
- GIVEN a saved Client ID and a stored login
- WHEN another text is refused, or Spotify cannot be reached
- THEN the saved Client ID and the login are unchanged

#### Scenario: Pauses follow the Client ID
- GIVEN a request pause is running under one Client ID
- WHEN another is saved, with no restart
- THEN requests of that kind are made

#### Scenario: A pause stays with the same Client ID
- GIVEN a request pause is running
- WHEN the same Client ID is saved again
- THEN the pause still holds

#### Scenario: Log out keeps the Client ID
- GIVEN the listener is connected
- WHEN they log out
- THEN a page with a key that connects shows, not the guide, and the file still holds the Client ID

### Requirement: An existing listener

A copy with a stored login and no Client ID MUST NOT read or use that login, MUST NOT clear it unless the listener logs out, and MUST NOT change the shelf, history or preferences. It MUST show the start page.

#### Scenario: The first start after the update
- GIVEN a release copy that was connected through the variable and has no `spotify.json`
- WHEN the new version starts
- THEN the start page shows and the stored login, database and preferences are unchanged

#### Scenario: Back on the shelf with one paste
- GIVEN that copy
- WHEN the listener presses "I have a Client ID", pastes the same one and connects
- THEN the shelf shows with its history, with no browser
- AND a request pause already in force still holds

### Requirement: Privacy of the setup

No screen outside the box MUST show the Client ID. Prototypes, tests and fixtures MUST use made-up Client IDs.

#### Scenario: The Client ID is not on show
- GIVEN a saved Client ID
- WHEN the session screens and the settings panel are read in every state
- THEN the Client ID appears in none of them
