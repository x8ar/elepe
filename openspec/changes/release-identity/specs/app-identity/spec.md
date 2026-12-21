# Delta for App Identity

Who Elepé is on a machine: its identifier, where its files live, how a development copy stays apart, its version, and how it is installed.

## ADDED Requirements

### Requirement: Application identifier

The released app MUST use the identifier `x8ar.elepe`. The identifier MUST NOT change after the first installer is published, because it names the listener's folder on every installed machine.

#### Scenario: The release identity
- GIVEN a build made for release
- WHEN the app reports its identifier
- THEN it is `x8ar.elepe`

#### Scenario: A change is caught
- GIVEN the identifier in the app's settings is anything other than `x8ar.elepe`
- WHEN the tests run
- THEN a test fails

### Requirement: One local folder for the listener's files

The app MUST keep the listener's database and preferences in one folder, `%LOCALAPPDATA%\x8ar.elepe`. The app MUST NOT create or use any file of the listener's in the roaming folder `%APPDATA%`.

#### Scenario: Database and preferences share the folder
- GIVEN the release identity is active
- WHEN the app resolves where to open the database and the preferences
- THEN both are inside `%LOCALAPPDATA%\x8ar.elepe`

#### Scenario: Nothing in the roaming folder
- GIVEN a release build that has run, saved a preference and recorded a play
- WHEN the roaming folder `%APPDATA%` is inspected
- THEN the app has created nothing in it

### Requirement: Old folder is left alone

The app MUST NOT read, move, copy or delete the old folder `%APPDATA%\dev.elepe.app`. On a machine that has data only in that folder, the app MUST start with an empty shelf and an empty history.

#### Scenario: Data only in the old folder
- GIVEN the old folder holds a database and preferences, and `%LOCALAPPDATA%\x8ar.elepe` does not exist
- WHEN the release build starts
- THEN the shelf and the history are empty
- AND the preferences are the defaults
- AND every file in the old folder is unchanged

### Requirement: Development copy has its own identity

A development copy MUST use the identifier `x8ar.elepe.dev`, its own local folder `%LOCALAPPDATA%\x8ar.elepe.dev`, and its own login entry, `elepe-dev`. A development copy MUST NOT read or write the listener's database, preferences or login. Any copy that was not built for release MUST be a development copy, with no flag to remember. Tests MUST use temporary folders and never the folder of either identity.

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
- THEN its shelf and history are empty
- AND it asks for its own login

### Requirement: One version number

The version MUST be written by hand in exactly one place, the root `Cargo.toml`. The app, the program file `elepe.exe` and the installer MUST all report that number. Files that a tool writes from it, such as `Cargo.lock`, are not a second source.

#### Scenario: No second source
- GIVEN the repository
- WHEN every Tauri config, every `package.json` and every crate manifest is read
- THEN none of them holds a version number of its own
- AND every crate inherits the version of the root `Cargo.toml`

#### Scenario: The app reports the number
- GIVEN the version in the root `Cargo.toml`
- WHEN the app reports its own version
- THEN it is that number

#### Scenario: The installer reports the number
- GIVEN a local installer built from the repository
- WHEN its file name, the version details of `elepe.exe` and the entry in Windows' list of apps are read
- THEN all three show the version in the root `Cargo.toml`

### Requirement: Installer type and scope

The only installer MUST be NSIS. It MUST install for the current user, and MUST NOT ask for administrator rights.

#### Scenario: Only NSIS, per user
- GIVEN the bundle settings
- WHEN the tests run
- THEN the only target is NSIS
- AND the install mode is per user

#### Scenario: Install without administrator rights
- GIVEN a standard Windows account
- WHEN the installer runs
- THEN it installs the program without an administrator prompt
- AND the program is in a folder of its own inside `%LOCALAPPDATA%`, not in the data folder

#### Scenario: Install again, then uninstall
- GIVEN Elepé is installed
- WHEN the same installer runs again
- THEN it finds the same install folder
- AND uninstalling afterwards removes the program

### Requirement: Product name and publisher

The publisher MUST be `x8ar`. The installed name, which names the install folder, the Start menu shortcut and the entry in Windows' list of apps, MUST be `Elepé`. If the local installer test shows that the accent breaks the install, the installed name MUST be `Elepe` and the app window MUST still be titled `Elepé`. The program file MUST stay `elepe.exe`. Neither the publisher nor the installed name MUST change after the first installer is published.

#### Scenario: Name and publisher in the settings
- GIVEN the bundle settings
- WHEN the tests run
- THEN the product name is `Elepé`, with the accent as one character, and the publisher is `x8ar`
- AND the window title is `Elepé`

#### Scenario: The accent passes the local test
- GIVEN the local installer is built with the name `Elepé`
- WHEN it is installed
- THEN the install folder, the Start menu shortcut and the entry in Windows' list of apps say `Elepé`
- AND the publisher shown is `x8ar`
- AND the app opens

#### Scenario: The accent fails the local test
- GIVEN the local installer test with `Elepé` has broken the shortcut, the folder or a reinstall
- WHEN the installed name is changed to `Elepe`
- THEN the install folder, the Start menu shortcut and the entry in Windows' list of apps say `Elepe`
- AND the window title still says `Elepé`

### Requirement: Product details

The bundle settings MUST carry these details: copyright `Copyright (c) 2026 x8ar`, short description `A retro desktop record player for Spotify`, long description `Whole albums from your Spotify library, one side at a time.`, home page `https://github.com/x8ar/elepe`, and category `Music`.

#### Scenario: Details in the settings
- GIVEN the bundle settings
- WHEN the tests run
- THEN the copyright, both descriptions, the home page and the category are exactly the texts above
