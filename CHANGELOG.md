# Changelog

What each version of Elepé brings, written for the people who listen with it.

Version numbers follow the [roadmap](docs/roadmap.md): `X.Y.0` starts one of its versions, and the last number goes up with every release after that.

## 1.1.0 (not released yet)

### If you are coming from 1.0.0

- Elepé now keeps your files in a new folder, and it does not move them there for you. Until you copy them, your history looks empty.
- To keep it, copy your files before you open the new version for the first time. With Elepé closed, copy `elepe.db` and `preferences.json` from `%APPDATA%\dev.elepe.app` to `%LOCALAPPDATA%\x8ar.elepe`. If you see `elepe.db-wal` or `elepe.db-shm`, copy them too. The old folder stays as it is.
- If you run Elepé from source, make your copy with `pnpm tauri build`. `pnpm tauri dev` now opens a separate copy for development, with its own files and login.

### The request limit

Every time you opened it, 1.0.0 asked Spotify for the songs of every album you had saved. This could use up your request limit, which is how many questions Spotify lets an app ask for a while.

You may have seen "Elepé has used up its Spotify request quota", even every time you opened Elepé, and albums you had just saved did not appear. Your shelf and your history were safe.

### What changed

- Opening Elepé now takes one request for up to 50 albums, not one for each album. A new album with more than 50 songs takes a few more.
- A record is checked when you open its sleeve or put it on. A song you hid in Spotify now leaves the record without restarting Elepé.
- A record is checked at most once every 10 minutes, and the record already on the turntable keeps its songs. If Spotify does not answer quickly, you get the songs Elepé already had.
- When Spotify asks Elepé to wait, it waits that long, up to a week, even if you close it in between. Play, pause and volume are not held back by this wait.
- During the wait, your shelf says "Saved shelf, not refreshed." and you can still use it. Elepé no longer guesses how long the wait is.
- If Spotify stops a refresh halfway, the albums already loaded stay on your shelf, and none is removed.
- Albums you save or remove in Spotify still show after you restart Elepé.

### Also fixed

- The corners of the window are clear, so your desktop shows through them.
- When you turn the record over, the shadow under it stays still and looks lighter.
- Opening Elepé a second time brings back the window you already have.
- Logging in or out could be undone if Elepé was renewing your login at that moment. That no longer happens.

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
