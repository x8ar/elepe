# Delta for Spotify Auth

## MODIFIED Requirements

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
