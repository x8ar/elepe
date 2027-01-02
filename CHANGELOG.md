# Changelog

What each version of Elepé brings, written for the people who listen with it.

Version numbers follow the [roadmap](docs/roadmap.md): `X.Y.0` starts one of its versions, and the last number goes up with every release after that.

## 1.1.0 (not released yet)

### Set up Spotify inside Elepé

- The first time you open it, Elepé shows you how to get your Client ID from Spotify and takes it in a box. You no longer set a variable in Windows.
- A Client ID that Spotify does not know is told before your browser opens, and you can cancel a connection instead of waiting for it.
- Spotify ends your login every six months. Elepé now tells you, and one key connects you again. Your shelf stays.
- To change your Client ID, log out and press "Spotify Client ID" in Settings.

### The request limit, fixed

Every time you opened it, 1.0.0 asked Spotify for the songs of every album on your shelf, one request for each album. Spotify limits how many requests an app can make, and this could use them all up.

If you saw "Elepé has used up its Spotify request quota", or albums you had just saved did not appear, this was a likely cause. Your shelf and your history were safe.

- Elepé now asks for your shelf with one request for every 50 albums. A new album with more than 50 songs takes a few more, once.
- When the limit is used up, your shelf and your history wait as long as Spotify asks, up to a week, even if you close Elepé in between. Play, pause and volume are not held back by this wait.
- During the wait your shelf says "Saved shelf, not refreshed." and you can still use it.
- If Spotify stops a refresh halfway, the albums that already arrived stay on your shelf, and none is removed.

### Fewer questions to Spotify

- While a side plays, Elepé asks Spotify what is happening every 30 seconds instead of every 10. If you pause or skip in Spotify, Elepé can take up to 30 seconds to show it, or a moment when you come back to Elepé from another window.
- When a side ends, Elepé keeps the runout quiet for 5 minutes. After that, music you put on in Spotify is left alone.
- If Spotify asks Elepé to slow down while it reads your shelf, your history or the player, your play, pause and volume are still sent. If it is one of those that Spotify turns away, Elepé says so at once and does not send it later.
- If a pause does not reach Spotify, the display tells you. Elepé tries again when it can, and says so when you have to pause it in Spotify yourself.
- A side you paused in Spotify and did not finish no longer counts as heard.

### Songs you hide in Spotify

- A record is checked when you open its sleeve or put it on, so a song you hid leaves it without restarting Elepé. It is checked at most once every 10 minutes, and never while it is on the turntable.
- If Spotify takes more than 2 seconds to answer, you get the songs Elepé already had.

### A copy before your files change

When a new version has to change how your shelf and history are saved, Elepé first puts a checked copy of them in a `backups` folder beside them. It keeps every copy.

### New versions, from Elepé itself

- When a new version is ready, a key with an arrow shows at the top. Press it to update now, leave it for later or skip that version. Nothing is downloaded without your yes.
- Elepé does not update while a side is playing: lift the needle first. It closes, updates and opens again by itself, and your shelf and history are kept.
- After an update, a key with an "i" shows what is new, and "Full notes on GitHub" opens the whole list in your browser.
- "Updates" in Settings shows your version and looks for a new one when you ask. By itself, Elepé asks GitHub when you open it and once a day.

### Your data

- Before the setup, Elepé shows you its [terms of use](docs/terms-of-use.md) and its [privacy page](docs/privacy.md), and asks you to agree.
- Your shelf and history are now encrypted on your computer. The key is in Windows Credential Manager, so the files open only there.
- "Log out" now asks what to do with your shelf and history: keep them on this computer, or delete everything. It asks once more before it deletes.

### Uninstalling

- Uninstalling Elepé keeps your shelf, history, settings and Spotify login, so installing it again brings everything back.
- To delete them, tick "Also delete my shelf, history, settings and Spotify login" in the uninstaller. It asks once more, and nothing is deleted unless you answer Yes. Your library in Spotify does not change.
- Installing a newer or older version over Elepé keeps them too, and you do not need to uninstall first.

### Also fixed

- When something fails, its text blinks twice, so you can tell it from any other message. With reduced motion it does not blink.
- Settings is in three groups: the display, your Spotify account and Elepé, with "Updates" and "Open log folder" together.
- If Elepé cannot open your shelf and history, for example because a newer version saved them or another program is using the file, a message now says why and where your files are, and Elepé closes. Its links open the folder and, when you need a newer version, the download page. Before, its window opened and only said that your shelf could not be read or written.
- If Elepé cannot start, its message now shows where to download the newest version.
- If the screen of Elepé stays blank, a message now shows where to download the newest version.
- The corners of the window are clear, so your desktop shows through them.
- When you turn the record over, its shadow stays still and is as light as everywhere else.
- Opening Elepé a second time brings back the window you already have.
- One choice that Elepé could not read in your preferences file set all your display choices back to their defaults, and your next change saved over them. Now only that choice shows its default, and a save writes only what you changed.
- Logging in or out could be undone if Elepé was renewing your login at that moment. That no longer happens.
- While the back of a sleeve is open, thin lines cross the player behind it, so it no longer looks ready to use.
- Settings now opens at the same size with or without a record, down to the bottom of the player.
- With Settings open, one press of Escape closes only Settings, and a held key closes only one thing.
- The key under the login text no longer touches it.
- With the accessible font, a date in your history no longer runs past the end of its line.
- When your history cannot be read, the "Try again" key is only as wide as its words.
- Until you connect to Spotify, the display says to connect first instead of asking for a record.
- When a song ends and the next one starts, the display shows the new title right away. It could take up to 10 seconds.
- If Elepé cannot save what you heard to your history, it now keeps it and tries again while it stays open. Before, it was lost.

### If you are coming from 1.0.0

Elepé now keeps your files in a new folder and does not bring the old ones by itself, so your history starts empty. To keep it, do this before you open the new version for the first time:

1. Close Elepé.
2. Copy `elepe.db` and `preferences.json` from `%APPDATA%\dev.elepe.app` to `%LOCALAPPDATA%\x8ar.elepe`. Create that folder if it is not there. If you see `elepe.db-wal` or `elepe.db-shm`, copy them too. If you already opened the new version, first move every file whose name starts with `elepe.db` out of the new folder.

Then, the first time you open the new version, give it your Client ID once: press **I have a Client ID**, paste the one you already use and press **Connect**. Elepé no longer reads `ELEPE_SPOTIFY_CLIENT_ID`. If your login still works, no browser opens.

Elepé encrypts the file you copied the first time it opens. The old folder stays as it is, with no encryption, so delete it once you have seen your history. If you run Elepé from source, make your copy with `pnpm tauri build`: `pnpm tauri dev` now opens a separate copy for development, with its own files and login.

## 1.0.0 (2026-12-21)

The turntable. Whole albums from your Spotify library, one side at a time.

### The shelf

- Your saved albums stand in a crate, and you flip through them one large cover at a time.
- The shelf is kept on your computer.
- Songs you hid in Spotify, and songs that cannot be played, stay off the record.

### The record

- Every album is cut into sides of about 22 minutes, at the most balanced point, and never out of order. Long albums become two records.
- The centre label takes its colours from the cover.
- The back of the sleeve lists the tracks of each side.

### Playing

- Nothing plays when you open Elepé. You put a record on and drop the needle, at the start of the side or on any of its tracks.
- When the side ends, the needle rests in the runout groove and the music stops until you turn the record over.
- Lifting the needle is always possible, and always on purpose.
- The fader on the deck moves the volume of your Spotify device.
- When the record goes back in its sleeve, Spotify gets back the shuffle and repeat you had.

### Your listening

- A history of what you played, and of every album you heard in full. It stays on your computer.

### The device

- A small pixel-art window at 2x, 3x or 4x, sharp at any Windows scaling. It can stay on top of the others.
- Full keyboard control, an accessible font, reduced motion, and a CRT effect you can turn off.

### Good to know

- This version has no installer. It runs from source, as the [README](README.md#getting-started) explains.
- It needs Windows 11, Spotify Premium, the official Spotify app open, and your own Spotify client ID.
- Changes you make in Spotify, such as hiding a song, show after you restart Elepé.
- With Spotify's crossfade on, the last song of a side can sometimes be missing from the history.
