# Release Build Specification

## Purpose

What makes a Windows build fit for other people: what is checked on Windows, the pinned compiler, the installer built in CI, and the licence texts that ship with the program.

Scenarios marked "(by hand)" can only be proven by a person.

## Requirements

### Requirement: Program changes are checked on Windows

CI MUST run the linter, with warnings as errors, and all tests of the whole workspace on a fixed Windows version, not a moving "latest" one. It MUST run for every pull request and every push to `main` that changes the program: the shell, the crates, the UI, the Cargo and package manifests and lockfiles, the compiler version file or the CI workflow. For other changes it MAY be reported as skipped. The checks that ran on Linux before MUST keep running.

#### Scenario: A change that breaks Windows only
- GIVEN a pull request with a Windows test that fails
- WHEN CI runs
- THEN the Windows check fails

#### Scenario: A change to the compiler version
- GIVEN a pull request that changes only the compiler version file
- WHEN CI runs
- THEN the Windows check runs

#### Scenario: A change to documents only
- GIVEN a pull request that changes only documents
- WHEN CI runs
- THEN the Windows check is reported as skipped

### Requirement: One exact compiler version

`rust-toolchain.toml` MUST name one exact Rust version, not a channel such as `stable`. Every CI job and every local build MUST use that version, and no workflow MUST ask for another. It changes only by a change to the repository.

#### Scenario: CI and a local build agree
- GIVEN the version in `rust-toolchain.toml`
- WHEN a CI job and a local build report their compiler
- THEN both report that version

#### Scenario: A new Rust release
- GIVEN a new stable Rust is published
- WHEN CI runs on an unchanged repository
- THEN it uses the same version as before

### Requirement: The installer is built and checked in CI

CI MUST build the installer on `main`, on demand, and in pull requests that change packaging (the bundle settings, the installer's own files, the shipped text files, the CI workflow or the lockfiles). The check MUST fail unless the build gives exactly one installer, with the version of the root `Cargo.toml`. The installer of a higher version that "One version over another is checked in CI" needs is built apart, after that check, and only for that test. CI MUST NOT upload or publish the installer.

#### Scenario: A broken packaging change
- GIVEN a pull request that breaks the installer's own files or the packaging settings
- WHEN CI runs
- THEN a check fails before merge

#### Scenario: The wrong number of installers or version
- GIVEN the build gives no installer, more than one, or one with another version
- WHEN the check runs
- THEN it fails

#### Scenario: Nothing leaves the runner
- GIVEN a run that built the installer
- WHEN its artifacts and the releases of the repository are read
- THEN the installer is in neither

### Requirement: Install and uninstall are checked in CI

On a throwaway machine, CI MUST install the built installer silently, check that `THIRD-PARTY-NOTICES.txt` and `LICENSE.txt` are beside the program, then uninstall silently and check that the program and both files are gone and that a planted marker file and a planted made-up login are still there. CI MUST also run the uninstaller's deletion step against a made-up login in all four cases of box ticked or not and update or not. These checks MUST NOT run as part of the ordinary test command.

#### Scenario: Silent install and uninstall keep everything
- GIVEN a marker file and a made-up login on the runner
- WHEN the installer is installed and then uninstalled, both silently
- THEN the marker file and the login are still there
- AND the two text files were present after the install and are gone after the uninstall

#### Scenario: The deletion step is wrong
- GIVEN a change that removes the login when the box is unticked or during an update, or keeps it on a ticked, non-update run
- WHEN CI runs
- THEN a check fails

#### Scenario: A local test run
- GIVEN a developer runs the workspace tests
- WHEN they finish
- THEN nothing was installed or uninstalled and no release login was read, written or removed

### Requirement: The installer's own texts and conditions stay in step

A check MUST fail when the installer no longer deletes the login under exactly the same two conditions as the data (box ticked, and not an update), or when the set of installer text names differs from the set the packaging tool's installer uses.

#### Scenario: The packaging tool changes its names
- GIVEN an upgrade of the packaging tool that renames those conditions or adds or removes an installer text
- WHEN CI builds the installer
- THEN a check fails

### Requirement: Third-party notices are complete

`THIRD-PARTY-NOTICES.txt` MUST hold, for every third-party part that ships, its copyright line and licence text where the licence asks for them:

| Part | Note |
|---|---|
| Rust crates in the Windows release build | When it is unclear whether a crate ships, it is listed |
| The Rust standard library | |
| The WebView2 loader | |
| npm packages in the UI | |
| Third-party fonts | With the OFL notice |
| What the installer and the uninstaller carry of others | NSIS and the plugins of it they use, the packaging tool's own plugin and its installer script |

The texts of the last row are copies, so the check MUST stop when the version of the packaging tool changes, until someone has looked at them again.

For MPL-2.0 parts the file MUST say where the source can be got. Elepé's own crates, fonts and art MUST NOT be listed.

#### Scenario: Each kind is there
- GIVEN the committed file
- WHEN it is read
- THEN it holds entries for crates, the standard library, the WebView2 loader, the npm packages, the fonts, NSIS, the packaging tool's plugin and its installer script
- AND none for an Elepé crate

#### Scenario: A new version of the packaging tool
- GIVEN the lockfile names another version of the packaging tool than the texts were read for
- WHEN the check or the tests run
- THEN they fail and say to look at what the installer carries

#### Scenario: The first file is read (by hand)
- GIVEN the first generated file
- WHEN the maintainer reads it in full
- THEN every entry has a plausible licence text and copyright line

### Requirement: The notices file is committed and checked

The file MUST be committed. CI MUST fail when it does not match what the current dependencies give. The result of the check MUST depend only on the repository and the locked packages, so it MUST NOT change by itself. A change of Elepé's own version number MUST NOT make the file stale.

#### Scenario: A dependency without a refresh
- GIVEN a new or updated dependency that ships, and the file not refreshed
- WHEN the check runs
- THEN it fails

#### Scenario: Only the version changes
- GIVEN only the version in the root `Cargo.toml` and the files written from it change
- WHEN the check runs
- THEN it passes

### Requirement: New licences and packages are not accepted in silence

The check MUST fail when a shipped crate has a licence that is not on the accepted list. A test MUST fail when the UI gains a runtime dependency that is not on the notices list.

#### Scenario: An unknown licence
- GIVEN a crate that ships under a licence not on the accepted list
- WHEN the check runs
- THEN it fails

#### Scenario: An unlisted npm dependency
- GIVEN `ui/package.json` gains a runtime dependency that is not on the list
- WHEN the tests run
- THEN a test fails

### Requirement: Licence files are installed beside the program

The installer MUST place `THIRD-PARTY-NOTICES.txt` and `LICENSE.txt`, a copy of the repository's `LICENSE`, in the install folder beside `elepe.exe`. Uninstalling MUST remove both, whatever the box says.

#### Scenario: Installed and removed
- GIVEN Elepé is installed
- WHEN the install folder is read, and then Elepé is uninstalled
- THEN both files were there, `LICENSE.txt` with the same text as `LICENSE`
- AND both are gone after the uninstall

### Requirement: Supported Windows is stated

The documents MUST say that Windows 11 is supported and that Windows 10 is untested. The installer MUST NOT block any Windows version.

#### Scenario: The statement
- GIVEN the repository documents
- WHEN the requirements to run Elepé are read
- THEN Windows 11 is named as supported and Windows 10 as untested

#### Scenario: No version gate
- GIVEN the installer's settings
- WHEN they are read
- THEN they set no rule that refuses a Windows version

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
