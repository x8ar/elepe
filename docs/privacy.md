# Privacy

What Elepé keeps, where, and who sees what. Last changed: 2027-01-01.

**In short:** everything stays on your computer. Elepé has no server, no accounts of its own, no ads and no usage statistics, and its maker never receives your data.

This page covers your use of Elepé. What Spotify, GitHub and Microsoft do with what they receive is in their own policies.

## What Elepé reads from Spotify

You allow this on Spotify's page when you connect. Elepé uses it only for what you see and do in the app.

| What | Why |
|---|---|
| Your saved albums, with their songs, artists and covers | To show your shelf and press the records |
| What is playing, on which device and at what volume | To move the needle and the volume fader |
| The songs you played recently | To show your history |
| The name of your account | To show in Settings who is connected. It is not stored |

Elepé also tells Spotify to play, pause and change the volume as you use the app, and sets shuffle and repeat so that a side plays in order. It does not change your library.

## What is kept on your computer

| What | Where |
|---|---|
| Your shelf and history, with copies made before an update changes the database | `%LOCALAPPDATA%\x8ar.elepe` |
| Covers, kept for a while so that they load faster | The same folder |
| Your settings, your Client ID and your choices about updates | The same folder |
| A small log of when Elepé ran and what failed, with no titles, no account name and no login | The same folder |
| Your Spotify login. Elepé never sees your password | Windows Credential Manager |
| The key that opens your shelf and history | Windows Credential Manager |

The history has no time limit: it stays until you delete it. The files of the shelf and history are encrypted, and only the key on your computer opens them: a copy of the files alone cannot be read. That does not protect them from someone who can open your Windows account, or from a program that runs in it. If the key is lost, for example with a new installation of Windows, nobody can open those files again, and that includes you. Covers, settings and the log are not encrypted by Elepé.

## Who else receives something

- **Spotify** gets the requests above and, when a cover loads, your IP address.
- **GitHub** gets your IP address when Elepé looks for a new version, about once a day, and when you download one. Nothing about you or your music goes with it.
- **Microsoft** makes WebView2, the part of Windows that draws Elepé's window. It follows Microsoft's own privacy policy.

Elepé sells and shares nothing. Nothing is sent to its maker: the log leaves your computer only if you send it yourself.

## Cookies

Elepé uses no cookies and lets nobody follow you with them. If Spotify's servers send one with a cover, it stays in Elepé's folder, and "Delete everything" removes it.

## Disconnecting and deleting

- **Settings, "Log out", "Delete everything"** deletes your shelf, your history, their copies, the covers and the login, at once. Your settings, your Client ID, the log and the key stay. Nothing of your shelf or history is left in the file it opens.
- **Settings, "Log out", "Keep my shelf"** deletes only the login. Your shelf and history stay on your computer because you chose so, and Elepé stops reading your account.
- **If the login ends at Spotify**, because six months passed or because you removed Elepé in [your Spotify account](https://www.spotify.com/account/apps/), Elepé cannot read your account any more, but it deletes nothing by itself. Connect again and choose "Delete everything", or uninstall as below.
- **Uninstalling** keeps your data unless you tick "Also delete my shelf, history, settings and Spotify login". That deletes the key too.

## Questions

Open an [issue on GitHub](https://github.com/x8ar/elepe/issues). Issues are public, so leave personal details out.

If this page changes, the date at the top changes too, and the [earlier versions](https://github.com/x8ar/elepe/commits/main/docs/privacy.md) stay on GitHub.
