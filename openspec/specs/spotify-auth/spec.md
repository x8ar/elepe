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

The listener's refresh token MUST be stored under the entry that has the service name `elepe` and the account name `spotify-refresh-token`. That entry MUST NOT change its name. A development copy MUST store its refresh token in a separate entry, with the service name `elepe-dev` and the same account name. Rejecting or clearing the token in one copy MUST leave the other copy's entry untouched. A program other than the released app MUST NOT read, write or remove the listener's entry, with two exceptions: the released app's uninstaller MAY remove it, only as the uninstall specification says, and the checks of the installer and the uninstaller, in CI or by hand, MAY write, read and remove a made-up value in it on a throwaway machine or in a Windows account made for the test. Every caller MUST say which entry it wants, and the examples and tools that run from the repository MUST use the development entry.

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

#### Scenario: The uninstaller removes the listener's entry only when asked
- GIVEN the released app and a development copy are both logged in
- WHEN the released app is uninstalled with a confirmed deletion
- THEN the entry `elepe` is removed
- AND the entry `elepe-dev` is unchanged

### Requirement: Refresh

The system MUST refresh the access token before or upon expiry, and MUST return to logged-out state if refresh is rejected.

When Spotify rejects a refresh token, the system MUST clear the stored token only if the store still holds that same token. If the store then holds a different token, the system MUST keep it and MUST try that one once, with no further attempt for the same request. If that token is rejected too, the same rule applies to it. Refreshes MUST NOT run at the same time within one running copy. A refresh that began before a login MUST NOT overwrite or clear the token that the login saved.

A network error, a timeout, a 429 answer or a 5xx answer MUST NOT clear the stored token or end the login.

#### Scenario: Revoked
- GIVEN a stored refresh token that Spotify rejects
- WHEN refresh is attempted
- THEN the stored token is cleared and login is required

#### Scenario: A newer token is stored
- GIVEN a refresh is sent with token A and the store now holds token B
- WHEN Spotify rejects token A
- THEN token B is not cleared and is tried once
- AND when Spotify accepts it, the listener stays logged in

#### Scenario: The newer token is rejected too
- GIVEN token A was rejected, the store holds token B, and token B is still stored when Spotify rejects it
- WHEN the one attempt with token B ends
- THEN the stored token is cleared and login is required
- AND no third attempt is made

#### Scenario: The newer token meets a network error
- GIVEN token A was rejected and the store holds token B
- WHEN the attempt with token B fails with a network error
- THEN token B stays stored and the request reports that failure

#### Scenario: A temporary failure keeps the login
- GIVEN a stored refresh token
- WHEN a refresh meets a network error, a timeout, a 429 answer or a 5xx answer
- THEN the stored token is unchanged
- AND the listener is not logged out, and a later refresh can succeed with it

#### Scenario: An old refresh and a new login, rejected
- GIVEN a refresh with an old token is in flight
- WHEN a login completes and Spotify then rejects the old token
- THEN after both end the store holds the login's token and the listener is logged in

#### Scenario: An old refresh and a new login, accepted
- GIVEN a refresh with an old token is in flight
- WHEN a login completes and the old refresh then succeeds with a replacement token
- THEN after both end the store holds the login's token, and requests use the new login

### Requirement: Configurable client ID

The Spotify client ID MUST be configurable. The app MUST report a clear error when none is set.

#### Scenario: Missing client ID
- GIVEN no client ID configured
- WHEN login is started
- THEN login does not begin and the error names the missing setting

### Requirement: Logout

Logging out MUST delete the stored refresh token and in-memory tokens.

Logout MUST wait for a refresh in flight before it deletes the stored token, and MUST NOT report success before that. No token MUST come back after logout has ended: neither the stored refresh token nor an access token in memory, whatever the refresh in flight returned. The access token held in memory when logout is asked for MUST be dropped at once, without waiting. While logout waits, the screen MUST NOT say that the listener is logged out, and nothing new is shown for the wait.

#### Scenario: Logout
- GIVEN a session
- WHEN the user logs out
- THEN the credential entry is removed

#### Scenario: Logout during a refresh
- GIVEN a refresh is in flight
- WHEN the user logs out and the refresh then returns a replacement token
- THEN after logout ends the store holds no token and no access token is in memory
- AND the next status is logged out

#### Scenario: A slow refresh
- GIVEN a refresh is in flight and has not answered
- WHEN the user logs out
- THEN the earlier access token is already gone from memory
- AND the screen does not say that the listener is logged out until the refresh has ended and the token is deleted

#### Scenario: Logout during a refresh that fails
- GIVEN a refresh is in flight
- WHEN the user logs out and the refresh then fails with a network error or a timeout
- THEN logout still deletes the stored token and ends logged out
