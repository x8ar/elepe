# Delta for App Identity

"Development copy has its own identity" starts from the text of the change `release-build`, which is archived before this one.

## MODIFIED Requirements

### Requirement: One local folder for the listener's files

The app MUST keep the listener's database, preferences and Client ID file (`spotify.json`) in one folder, `%LOCALAPPDATA%\x8ar.elepe`. The app MUST NOT create or use any file of the listener's in the roaming folder `%APPDATA%`.

#### Scenario: Database and preferences share the folder
- GIVEN the release identity is active
- WHEN the app resolves where to open the database, the preferences and the Client ID file
- THEN all are inside `%LOCALAPPDATA%\x8ar.elepe`

#### Scenario: Nothing in the roaming folder
- GIVEN a release build that has run, saved a preference and a Client ID and recorded a play
- WHEN the roaming folder `%APPDATA%` is inspected
- THEN the app has created nothing in it

### Requirement: Development copy has its own identity

A development copy MUST use the identifier `x8ar.elepe.dev`, its own local folder `%LOCALAPPDATA%\x8ar.elepe.dev`, and its own login entry, `elepe-dev`. A development copy MUST NOT read or write the listener's database, preferences, Client ID file or login. Any copy that was not built for release MUST be a development copy, with no flag to remember. Tests MUST use temporary folders and never the folder of either identity. The one exception is the installer and uninstaller checks, in CI or by hand, which MAY place made-up files in the release folder on a throwaway machine or in a Windows account made for the test.

#### Scenario: Two identities differ
- GIVEN the release identity and the development identity
- WHEN each one answers for its identifier, folder and login entry
- THEN the identifiers, the folders and the login entries all differ
- AND the release login entry is still `elepe`

#### Scenario: Development run opens its own folder
- GIVEN the app started with `pnpm tauri dev`
- WHEN it opens its database, its preferences and its Client ID file
- THEN they are inside `%LOCALAPPDATA%\x8ar.elepe.dev`
- AND `%LOCALAPPDATA%\x8ar.elepe` is neither read nor written

#### Scenario: A release build made locally is a release copy
- GIVEN the app built with `pnpm tauri build`, with or without a bundle
- WHEN it starts
- THEN it uses the release identity, `x8ar.elepe`

#### Scenario: Development copy starts empty
- GIVEN the release copy has a shelf, a login and a Client ID file
- WHEN a development copy runs for the first time
- THEN its shelf and history are empty until it logs in
- AND it asks for its own login and does not use the release copy's Client ID
