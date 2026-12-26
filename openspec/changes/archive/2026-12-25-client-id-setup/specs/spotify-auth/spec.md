# Delta for Spotify Auth

## MODIFIED Requirements

### Requirement: PKCE login

The system MUST authenticate via Authorization Code with PKCE, using a loopback redirect on `http://127.0.0.1:<port>/callback` and the system browser. It MUST prefer port 8898, the port of the address registered with Spotify, and MAY use another one as the spotify-setup specification says. It MUST validate `state`, MUST exchange at most one code for one login and MUST NOT require a client secret. An answer whose `state` does not match MUST NOT end the login and MUST NOT store a token. The listener MUST be able to cancel a login, and a login with no answer MUST end after ten minutes. The page served to the browser MUST survive a reload, as the spotify-setup specification says.

#### Scenario: Successful login
- GIVEN no session
- WHEN the user starts login and approves in the browser
- THEN the code is exchanged and the app is authenticated

#### Scenario: State mismatch
- GIVEN a login in progress
- WHEN the redirect carries a different `state`
- THEN it is ignored, no token is stored and the login keeps waiting

#### Scenario: User denies
- GIVEN a login in progress
- WHEN the user denies consent
- THEN the app stays logged out and shows a recoverable error

#### Scenario: Cancelled login
- GIVEN a login in progress
- WHEN the listener cancels it
- THEN no token is stored, no error is shown and a new login can start

#### Scenario: No answer
- GIVEN a login in progress
- WHEN ten minutes pass with no answer
- THEN the login ends with no token stored and the listener is told

### Requirement: Configurable client ID

The Spotify client ID MUST be entered in the app, kept per copy and checked with Spotify before the browser opens, as the spotify-setup specification says. It MUST be read at each use, so that a change needs no restart. A release copy MUST NOT take it from the environment; a development copy MAY, only when it has none saved. With no client ID, a login MUST NOT begin, the stored login MUST NOT be read, used or cleared, and the app MUST offer the way to enter one.

#### Scenario: Missing client ID
- GIVEN no client ID is saved
- WHEN the app starts or a login is asked for
- THEN login does not begin and the guide is offered
- AND the stored login is unchanged

#### Scenario: A client ID entered while running
- GIVEN the app started with no client ID
- WHEN one is accepted
- THEN the login uses it without a restart

### Requirement: Refresh

The system MUST refresh the access token before or upon expiry, and MUST return to logged-out state if refresh is rejected.

When Spotify rejects a refresh token, the system MUST clear the stored token only if the store still holds that same token. If the store then holds a different token, the system MUST keep it and MUST try that one once, with no further attempt for the same request. If that token is rejected too, the same rule applies to it. Refreshes MUST NOT run at the same time within one running copy. A refresh that began before a login MUST NOT overwrite or clear the token that the login saved.

A network error, a timeout, a 429 answer or a 5xx answer MUST NOT clear the stored token or end the login.

A rejection is an `invalid_grant` answer. An `invalid_client` answer means that Spotify does not know the client ID: it MUST NOT clear the stored token, and the listener MUST be told on the session screen that the client ID is no longer known. With a record on the platter, the display says first what the app-shell specification asks for.

Whatever part of the app finds out that the login was rejected, the shelf, the turntable or a check in the background, every screen that shows the session MUST agree without any action of the listener and without a restart.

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

#### Scenario: An unknown client ID keeps the login
- GIVEN a stored refresh token
- WHEN a refresh is answered with `invalid_client`
- THEN the stored token is unchanged

#### Scenario: The background check finds the rejection
- GIVEN the listener is connected, the shelf is shown and Settings is open
- WHEN a background check finds that Spotify rejects the login
- THEN the shelf, the session screen, Settings and the volume fader all show that the listener is not connected

#### Scenario: Found twice
- GIVEN the shelf and the turntable both ask while the login has ended
- WHEN both learn of the rejection
- THEN the listener is told once and one connect screen results
