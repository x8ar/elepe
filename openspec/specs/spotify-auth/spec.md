# Spotify Auth Specification

## Purpose

Authenticate the user with Spotify and keep the session across restarts.

## Requirements

### Requirement: PKCE login

The system MUST authenticate via Authorization Code with PKCE, using a one-shot loopback redirect on `http://127.0.0.1:<port>` and the system browser. It MUST validate `state` and MUST NOT require a client secret.

#### Scenario: Successful login
- GIVEN no session
- WHEN the user starts login and approves in the browser
- THEN the code is exchanged and the app is authenticated

#### Scenario: State mismatch
- GIVEN a login in progress
- WHEN the redirect carries a different `state`
- THEN the login is rejected and no token is stored

#### Scenario: User denies
- GIVEN a login in progress
- WHEN the user denies consent
- THEN the app stays logged out and shows a recoverable error

### Requirement: Secure token storage

The refresh token MUST be stored in the OS credential store. The access token MUST be held in memory only. No token MUST be exposed to the webview.

The listener's refresh token MUST be stored under the entry that has the service name `elepe` and the account name `spotify-refresh-token`. That entry MUST NOT change its name. A development copy MUST store its refresh token in a separate entry, with the service name `elepe-dev` and the same account name. Rejecting or clearing the token in one copy MUST leave the other copy's entry untouched. A program other than the released app MUST NOT read, write or remove the listener's entry. Every caller MUST say which entry it wants, and the examples and tools that run from the repository MUST use the development entry.

#### Scenario: Restart
- GIVEN a prior login
- WHEN the app restarts
- THEN a new access token is obtained from the stored refresh token without user interaction

#### Scenario: The listener's entry keeps its name
- GIVEN the released app
- WHEN it stores a refresh token
- THEN the entry has the service name `elepe` and the account name `spotify-refresh-token`

#### Scenario: A development copy has its own entry
- GIVEN a development copy
- WHEN it stores a refresh token
- THEN the entry has the service name `elepe-dev`
- AND the entry `elepe` is not read or written

#### Scenario: A rejected token in one copy leaves the other logged in
- GIVEN the released app and a development copy are both logged in
- WHEN Spotify rejects the refresh token of the development copy
- THEN only the entry `elepe-dev` is cleared
- AND the entry `elepe` still holds its token, and the released app stays logged in

#### Scenario: Logging out in one copy leaves the other logged in
- GIVEN the released app and a development copy are both logged in
- WHEN the listener logs out in the development copy, or in the other way round
- THEN only that copy's entry is removed
- AND the other copy stays logged in

#### Scenario: Repository tools use the development login
- GIVEN the released app is logged in
- WHEN the `login` example runs, and then runs with `--logout`
- THEN it logs in and out of the development entry only
- AND the released app stays logged in

### Requirement: Refresh

The system MUST refresh the access token before or upon expiry, and MUST return to logged-out state if refresh is rejected.

#### Scenario: Revoked
- GIVEN a stored refresh token that Spotify rejects
- WHEN refresh is attempted
- THEN the stored token is cleared and login is required

### Requirement: Configurable client ID

The Spotify client ID MUST be configurable. The app MUST report a clear error when none is set.

#### Scenario: Missing client ID
- GIVEN no client ID configured
- WHEN login is started
- THEN login does not begin and the error names the missing setting

### Requirement: Logout

Logging out MUST delete the stored refresh token and in-memory tokens.

#### Scenario: Logout
- GIVEN a session
- WHEN the user logs out
- THEN the credential entry is removed
