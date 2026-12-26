# Setup guide, round 2: every text

Made from `ui/proto/texts.ts` on the branch `proto/client-id-setup`. The labels of Spotify in quotes have a no-break space.

## The five steps

### step-1

- Heading: **Open Spotify** (at the right: 1 of 5)
- Text: Log in and press "Create app".
- Second paragraph: Accept Spotify's terms if it asks.
- Keys: [Open the page] [Back] [Next]

### step-2

- Heading: **Name it** (at the right: 2 of 5)
- Text: Name it Elepe. Any description will do.
- Note: **Elepe has no accent here on purpose. Do not correct it.** The listener types this name, and a US keyboard cannot type the accent. Everywhere else the name is Elepé.
- Keys: [Back] [Next]

### step-3

- Heading: **Add this address** (at the right: 3 of 5)
- Text: Paste it in "Redirect URI" and press "Add".
- Text to copy, one line on the clipboard: `http://127.0.0.1:8898/callback` (shown as `http://127.0.0.1:8898` / `/callback`)
- Keys: [Copy] [Back] [Next]

### step-4

- Heading: **Save** (at the right: 4 of 5)
- Text: Tick the box and press "Save".
- Keys: [Back] [Next]

### step-5

- Heading: **Paste your Client ID** (at the right: 5 of 5)
- Text: Copy "Client ID" from Spotify and paste it here.
- Keys: [Back] [Connect]

Words in the drawings: 1 "Create app"; 2 "App name" and "App description"; 3 "Redirect URI, then Add"; 4 "Tick the box, then Save"; 5 and every page with the box: "Client ID" and, dimmed, "Client secret".

## The other pages

### start

- Heading: **Welcome to Elepé**
- Text: Spotify asks each listener to register once. It takes a few minutes and needs Spotify Premium.
- Keys: [Start] [I have a Client ID]

### no-browser

- Heading: **Open Spotify** (at the right: 1 of 5)
- Text (failure): Your browser did not open. Paste this address in it.
- Text to copy, one line on the clipboard: `https://developer.spotify.com/dashboard` (shown as `https://developer.spotify.` / `com/dashboard`)
- Keys: [Copy] [Try again] [Back] [Next]

### no-browser-copied

- Heading: **Open Spotify** (at the right: 1 of 5)
- Text (failure): Your browser did not open. Paste this address in it.
- Text to copy, one line on the clipboard: `https://developer.spotify.com/dashboard` (shown as `https://developer.spotify.` / `com/dashboard`)
- Result: Copied
- Keys: [Copy] [Try again] [Back] [Next]

### no-browser-not-copied

- Heading: **Open Spotify** (at the right: 1 of 5)
- Text (failure): Your browser did not open. Paste this address in it.
- Text to copy, one line on the clipboard: `https://developer.spotify.com/dashboard` (shown as `https://developer.spotify.` / `com/dashboard`)
- Result, in place of the text: Not copied. Select it and press Ctrl and C.
- Keys: [Copy] [Try again] [Back] [Next]

### box-from-settings

- Heading: **Change your Client ID**
- Text: Paste the new one here. Your shelf stays.
- Keys: [Back] [Connect]

### box-fail-empty

- Heading: **Paste your Client ID** (at the right: 5 of 5)
- Text (failure): Paste your Client ID here first.
- Keys: [Back] [Connect]

### box-fail-shape

- Heading: **Paste your Client ID** (at the right: 5 of 5)
- Text (failure): That is not a Client ID. Copy it again from Spotify.
- Keys: [Back] [Connect]

### box-fail-unknown

- Heading: **Paste your Client ID** (at the right: 5 of 5)
- Text (failure): Spotify does not know this code. Copy "Client ID", not "Client secret".
- Keys: [Back] [Connect]

### box-fail-offline

- Heading: **Paste your Client ID** (at the right: 5 of 5)
- Text (failure): No connection to Spotify. Check your internet and try again.
- Keys: [Back] [Connect]

### box-fail-not-saved

- Heading: **Paste your Client ID** (at the right: 5 of 5)
- Text (failure): Elepé could not save it. Try again.
- Keys: [Back] [Connect]

### checking

- Heading: **Checking with Spotify**
- Text: One moment…
- Keys: [Cancel]

### waiting

- Heading: **Waiting for you**
- Text: Approve Elepé in your browser, then come back.
- Keys: [Spotify shows an error] [Cancel]

### help-1

- Heading: **Check the address** (at the right: 1 of 2)
- Text: Open your app there and press "Edit". Add this address and save.
- Text to copy, one line on the clipboard: `http://127.0.0.1:8898/callback` (shown as `http://127.0.0.1:8898` / `/callback`)
- Keys: [Copy] [Open the page] [Back] [Try again] [Next]

### help-1-copied

- Heading: **Check the address** (at the right: 1 of 2)
- Text: Open your app there and press "Edit". Add this address and save.
- Text to copy, one line on the clipboard: `http://127.0.0.1:8898/callback` (shown as `http://127.0.0.1:8898` / `/callback`)
- Result: Copied
- Keys: [Copy] [Open the page] [Back] [Try again] [Next]

### help-1-not-copied

- Heading: **Check the address** (at the right: 1 of 2)
- Text: Open your app there and press "Edit". Add this address and save.
- Text to copy, one line on the clipboard: `http://127.0.0.1:8898/callback` (shown as `http://127.0.0.1:8898` / `/callback`)
- Result, in place of the text: Not copied. Select it and press Ctrl and C.
- Keys: [Copy] [Open the page] [Back] [Try again] [Next]

### help-2

- Heading: **Check your account** (at the right: 2 of 2)
- Text: Use the Spotify account that made the app. It needs Premium.
- Keys: [Back] [Try again]

### connect

- Heading: **Connect to Spotify**
- Text: Connect your account to see your shelf.
- Keys: [Connect to Spotify]

### connect-again

- Heading: **Connect again**
- Text: Spotify ends your login every six months. Your shelf is safe.
- Keys: [Connect to Spotify]

### set-up-again

- Heading: **Set up again**
- Text: Spotify no longer knows your Client ID. Your shelf is safe.
- Keys: [Set up again]

### fail-anything-else

- Heading: **Something went wrong**
- Text: Elepé could not connect. Try again.
- Keys: [Try again]

### fail-offline

- Heading: **No answer from Spotify**
- Text: Check your internet and try again.
- Keys: [Try again]

### fail-no-browser

- Heading: **Your browser did not open**
- Text: Open your browser, then try again.
- Keys: [Try again]

### fail-not-ready

- Heading: **Elepé is not ready**
- Text: Restart your computer and try again.
- Keys: [Try again]

### fail-refused

- Heading: **Not connected**
- Text: You did not approve Elepé. Try again when you like.
- Keys: [Try again]

### fail-ten-minutes

- Heading: **Spotify did not answer**
- Text: Ten minutes passed. Try again when you are ready.
- Keys: [Try again]

### fail-not-kept

- Heading: **Your login was not kept**
- Text: Windows did not keep your login. Restart your computer and try again.
- Keys: [Try again]

"Checking" also serves the try of a stored login and the end of the login.

## Settings and the display

- Row: **Spotify Client ID**
- Its line, connected: Log out first to change it.
- Its line, with a record on and not connected: Put the record back first.
- Display: Your login ended. / Put the record back.
- Display: You are logged out. / Put the record back.
- Display: Set up Spotify again. / Put the record back.

## The page in the browser (no picture)

You can close this page and go back to Elepé.

## Added after the approval: waiting for the maintainer

**Not approved yet. It blocks the merge, not the code.** No picture: it is the layout of the other failure pages.

### fail-logout

- Heading: **Still logged in**
- Text: Elepé could not log you out. Try again.
- Keys: [Try again]
