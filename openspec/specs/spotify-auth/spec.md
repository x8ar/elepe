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

#### Scenario: Restart
- GIVEN a prior login
- WHEN the app restarts
- THEN a new access token is obtained from the stored refresh token without user interaction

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
