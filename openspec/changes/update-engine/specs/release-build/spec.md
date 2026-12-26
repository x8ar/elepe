# Delta for Release Build

## ADDED Requirements

### Requirement: Only a release build needs the signing key

The settings that make signed update files MUST apply only when a release build asks for them. Local builds, the development copy and the CI checks MUST work with no release signing key. The release signing key and its password MUST NOT be in the repository, and CI MUST NOT print a key or a password.

#### Scenario: A build with no key
- GIVEN a machine with no signing key
- WHEN the ordinary build and the test command run
- THEN both succeed

#### Scenario: The CI output
- GIVEN a CI run that signed with a throwaway key
- WHEN its output is read
- THEN it holds no private key and no password

### Requirement: CI proves that the signature carries the version

CI MUST build a signed update file with a throwaway key made on the runner for that run, and MUST fail unless the signature carries a version equal to the version of the root `Cargo.toml`. The throwaway key MUST NOT be kept, and the release key MUST NOT be used. It MUST run whenever the installer is built (see "The installer is built and checked in CI"). Nothing it makes MUST be uploaded or published.

#### Scenario: The version is in the signature
- GIVEN an installer build signed with a throwaway key
- WHEN the signature is read
- THEN it holds the version of the root `Cargo.toml`

#### Scenario: The version is missing or different
- GIVEN a build whose signature holds no version, or another one
- WHEN the check runs
- THEN it fails

#### Scenario: Nothing leaves the runner
- GIVEN a run that built signed files
- WHEN its artifacts and the releases of the repository are read
- THEN neither the files nor the signatures nor the key are there

### Requirement: One version over another is checked in CI

On a throwaway machine, CI MUST install a built installer, plant a marker file, settings and a made-up login, then run an installer of a higher version over it the way an update runs it, and MUST fail unless the installed program has the higher version and the marker file, the settings and the login are unchanged. The check MAY run only on `main` and on demand. It MUST NOT run as part of the ordinary test command, and CI MUST NOT upload or publish either installer.

#### Scenario: The listener's files survive
- GIVEN version A installed with a marker file, settings and a made-up login
- WHEN version B, higher than A, is run over it in passive update mode
- THEN the installed program reports B
- AND the marker file, the settings and the login are unchanged

#### Scenario: An update that loses a file
- GIVEN a change that removes or rewrites one of them during an update
- WHEN the check runs
- THEN it fails

#### Scenario: The program is not replaced
- GIVEN the second installer ends without replacing the program
- WHEN the check runs
- THEN it fails
