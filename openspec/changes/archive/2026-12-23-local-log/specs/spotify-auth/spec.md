# Delta for Spotify Auth

## MODIFIED Requirements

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
