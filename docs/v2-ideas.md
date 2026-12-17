# Ideas for version 2

These ideas are parked until version 1 ships. They are not commitments. Each one
needs its own exploration and design before anyone builds it.

## Translation (i18n)

- All user-facing text lives in the React UI (`ui/`). The Rust crates and
  `src-tauri` have no user-facing strings today, so a Rust i18n crate
  (`rust-i18n`, for example) would translate the wrong layer.
- Do translation on the UI side.
- Translated text changes width. The text-metrics and plate-font checks
  (`pnpm -C ui metrics:check`, `font:check`) assume known strings, so each
  language needs a layout pass. Treat translation as design work as well as
  engineering work.

## Turntable sounds

- Add very quiet, subtle sounds like the ones a real turntable makes: buttons,
  raising and lowering the tonearm lever, knobs, and similar controls.
- Open questions: a global on/off switch and its own volume, independent of the
  music volume. Do not play the sounds over music. Respect the OS's
  reduced-motion and reduced-sound preferences where they exist.
- Every sound should match an animation that already exists, so sound and motion
  stay in sync.

## Spotify Developer setup inside Settings

- When Elepé becomes distributable, each user registers their own Spotify app.
  Reference: Spotifast (MIT).
- The flow to copy: the user creates an app in the Spotify Developer Dashboard
  with the Web API enabled and the redirect URI the app expects, then pastes
  the Client ID into Settings and signs in.
- Settings should guide this step by step: a link to the dashboard, the exact
  redirect URI with a copy button, a Client ID field, and a clear error when the
  ID is wrong.
- Constraint: the account that registers the app needs Premium. Check Spotify's
  current development-mode user limits before promising anything.

## Playback without the official Spotify app running

- Today Elepé plays through the Web API on a Spotify Connect device, so an
  official Spotify client must be running somewhere (desktop, phone, etc.).
- Spotifast embeds its own player with librespot (an open-source Spotify Connect
  and playback library in Rust), so the official app is not needed. Playback
  still requires Premium.
- Open questions before choosing this path: how librespot fits Spotify's
  Developer Terms, its maintenance status, and the extra binary size. Keep the
  current Spotify Connect path as a fallback.
