# Delta for App Identity

## MODIFIED Requirements

### Requirement: Development copy has its own identity

A development copy MUST use the identifier `x8ar.elepe.dev`, its own local folder `%LOCALAPPDATA%\x8ar.elepe.dev`, and its own login entry, `elepe-dev`. A development copy MUST NOT read or write the listener's database, preferences or login. Any copy that was not built for release MUST be a development copy, with no flag to remember. Tests MUST use temporary folders and never the folder of either identity. The one exception is the installer and uninstaller checks, in CI or by hand, which MAY place made-up files in the release folder on a throwaway machine or in a Windows account made for the test.

#### Scenario: Two identities differ
- GIVEN the release identity and the development identity
- WHEN each one answers for its identifier, folder and login entry
- THEN the identifiers, the folders and the login entries all differ
- AND the release login entry is still `elepe`

#### Scenario: Development run opens its own folder
- GIVEN the app started with `pnpm tauri dev`
- WHEN it opens its database and its preferences
- THEN they are inside `%LOCALAPPDATA%\x8ar.elepe.dev`
- AND `%LOCALAPPDATA%\x8ar.elepe` is neither read nor written

#### Scenario: A release build made locally is a release copy
- GIVEN the app built with `pnpm tauri build`, with or without a bundle
- WHEN it starts
- THEN it uses the release identity, `x8ar.elepe`

#### Scenario: Development copy starts empty
- GIVEN the release copy has a shelf and a login
- WHEN a development copy runs for the first time
- THEN its shelf and history are empty until it logs in
- AND it asks for its own login
