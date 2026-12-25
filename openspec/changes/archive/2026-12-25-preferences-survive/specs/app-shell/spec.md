# Delta for App Shell

## MODIFIED Requirements

### Requirement: Display preferences persist

The always-on-top, accessible-font and CRT choices, and the window size choice (G3 round 2, 2026-12-12), MUST survive an app restart.

A choice MUST change only when the listener changes it.

The preferences file is a JSON object, and the app MUST read each of the four choices on its own:

- A missing key MUST give the default of that choice.
- A value that the app does not understand MUST give the default of that choice. It MUST NOT change what is read for the other three.
- A window size that is a whole number outside 2x to 4x, negative or too large for a window, MUST be read as no choice. A number that JSON readers cannot hold at all (such as `1e400`) makes the file one that is not understood.
- A window size that is neither a whole number nor empty (`null`) is a value that the app does not understand.
- A key that the app does not know MUST NOT be used.

A missing file MUST give the defaults and MUST NOT be treated as a problem.

Later versions depend on this rule: the preferences file stays a JSON object, and a key never changes its meaning. A new meaning gets a new key.

#### Scenario: Restart
- GIVEN the user enabled the accessible font
- WHEN the app is closed and opened again
- THEN the accessible font is still active

#### Scenario: Window size restart (G3 round 2, 2026-12-12)
- GIVEN the user chose 2x on a display that fits 3x
- WHEN the app is closed and opened again
- THEN the window opens at 2x
- AND a preferences file saved before this choice existed opens at the largest that fits and keeps its other choices
- AND a stored size outside 2x to 4x is read as no choice

#### Scenario: Always on top is not understood
- GIVEN a file with a text in `alwaysOnTop`, the accessible font on, the CRT effect off and a window size of 2x
- WHEN the app starts
- THEN always on top is off
- AND the accessible font is on, the CRT effect is off and the window size is 2x

#### Scenario: The accessible font is not understood
- GIVEN a file with a number in `accessibleFont`, always on top on, the CRT effect off and a window size of 2x
- WHEN the app starts
- THEN the accessible font is off
- AND always on top is on, the CRT effect is off and the window size is 2x

#### Scenario: The CRT choice is not understood
- GIVEN a file with `"crt": "soft"`, always on top on, the accessible font on and a window size of 2x
- WHEN the app starts
- THEN the CRT effect is on
- AND always on top is on, the accessible font is on and the window size is 2x

#### Scenario: The window size is not understood
- GIVEN a file with a text or a number with a fraction in `windowScale`, always on top on, the accessible font on and the CRT effect off
- WHEN the app starts
- THEN no window size is chosen
- AND always on top is on, the accessible font is on and the CRT effect is off

#### Scenario: A whole number that is no window size
- GIVEN a file with a window size of 1, 7, -1 or a number too large to be any size, and the CRT effect off
- WHEN the app starts
- THEN no window size is chosen and the CRT effect is off

#### Scenario: A key is missing
- GIVEN a file that holds only the accessible font, on
- WHEN the app starts
- THEN the accessible font is on
- AND always on top is off, the CRT effect is on and no window size is chosen

#### Scenario: A first launch
- GIVEN there is no preferences file
- WHEN the app starts
- THEN the defaults are in force and no problem is reported

## ADDED Requirements

### Requirement: A save keeps what the listener did not change

A save MUST start from what the file holds at that moment. It MUST write:

- each choice that the listener changed since the last save that worked, or since the start when none has worked
- each of the four keys that the file lacks, with the choice in force

Every other key and value in the file MUST keep its meaning, including keys that the app does not know and values that it does not understand. A value that the app does not understand MUST be replaced only when the listener changes that very choice. The spacing, the order of keys and the way a number is written MAY change.

When there is no file at the save, the app MUST write a new one with the four choices in force.

A save that fails MUST NOT undo the choice for the session, and the change MUST go out with the next save that works.

The app MUST NOT replace the file with a half written one. A crash of the app during a save MUST leave the old content or the new content. The one exception is a file that is not understood at all: a crash, or a last step that fails, may leave it only under the name it was kept aside with, and the next start then gives the defaults, as that file would. The app MUST ask the system to write the new content to the disk before it puts it in the place of the old file. This specification does not promise what a disk keeps after a power cut.

#### Scenario: An unknown key is kept
- GIVEN a file with the four choices and a key that the app does not know
- WHEN the listener turns always on top on
- THEN the file holds always on top on
- AND it still holds the unknown key with the same value

#### Scenario: A value not understood is kept when another choice changes
- GIVEN a file with `"crt": "soft"`
- WHEN the listener turns always on top on
- THEN the file still holds `"crt": "soft"`
- AND it holds always on top on

#### Scenario: A value not understood is replaced when that choice changes
- GIVEN a file with `"crt": "soft"`, so the CRT effect is on
- WHEN the listener turns the CRT effect off
- THEN the file holds the CRT effect off

#### Scenario: A window size out of range is kept when another choice changes
- GIVEN a file with a window size of 7
- WHEN the listener turns the accessible font on
- THEN the file still holds a window size of 7

#### Scenario: A window size out of range is replaced when the size changes
- GIVEN a file with a window size of 7
- WHEN the listener chooses 2x
- THEN the file holds a window size of 2x

#### Scenario: A missing key is added
- GIVEN a file that lacks the CRT key
- WHEN the listener turns always on top on
- THEN the file holds always on top on and the CRT effect on

#### Scenario: The file is gone at the save
- GIVEN the file was read at start and then removed
- WHEN the listener changes a choice
- THEN a new file holds the four choices in force

#### Scenario: A failed save goes out with the next one
- GIVEN the save of the accessible font, turned on, failed
- AND the accessible font stayed on for the session
- WHEN the listener turns always on top on and that save works
- THEN the file holds the accessible font on and always on top on

#### Scenario: A failed write leaves the old file
- GIVEN a good preferences file
- AND the new content cannot be written
- WHEN the listener changes a choice
- THEN the file is unchanged
- AND the save is reported as failed

#### Scenario: A save replaces the whole file
- GIVEN a good preferences file
- WHEN a save works
- THEN the file is a complete JSON object with the new choice
- AND no temporary file is left next to it

### Requirement: A preferences file that is broken or cannot be read

A broken or unreadable preferences file MUST NOT stop the app.

**Not understood at all.** A file that is not JSON, is cut short or is not a JSON object MUST give the defaults. Before a save writes a new file over it, the app MUST keep it aside, unchanged, as `preferences.unreadable.json` in the same folder. The new file MUST hold the four choices in force. When it cannot be kept aside, the save MUST fail and the file MUST stay as it was. Only one is kept: a later one replaces it.

**Cannot be read.** A file that exists and cannot be read MUST give the defaults for the session, and the app MUST NOT replace it. A save MUST read it again. If it can be read then, the save MUST follow "A save keeps what the listener did not change", and the choices the listener did not change MUST take force at the next start, not during the session. If it still cannot be read, nothing MUST be written, the save MUST be reported as failed and the choice MUST hold for the session.

**Held for a moment.** When another program holds the file, the app MUST try again for a short time, at most 250 ms in all, before it gives up, both to read the file and to put the new file in its place. It MUST NOT wait to read a file that it has no permission to read.

#### Scenario: A broken file gives the defaults
- GIVEN a preferences file that is not JSON, is cut short, or holds a list, a number or a text in place of an object
- WHEN the app starts
- THEN the app opens with the defaults
- AND the file is unchanged

#### Scenario: A broken file is kept aside
- GIVEN a preferences file that is not JSON, is cut short or is not an object
- WHEN the listener turns the accessible font on
- THEN `preferences.unreadable.json` holds the old content, unchanged
- AND the preferences file holds the four choices in force, with the accessible font on

#### Scenario: Keeping aside fails
- GIVEN a broken preferences file
- AND it cannot be kept aside
- WHEN the listener changes a choice
- THEN the preferences file is unchanged
- AND the choice holds for the session and the save is reported as failed

#### Scenario: A second broken file
- GIVEN `preferences.unreadable.json` holds an earlier broken file
- AND the preferences file is broken again
- WHEN the listener changes a choice
- THEN `preferences.unreadable.json` holds the second broken content

#### Scenario: A good file that could not be read at start
- GIVEN a file with the accessible font on and the CRT effect off could not be read at start
- AND it can be read now
- WHEN the listener turns always on top on
- THEN the file holds always on top on, the accessible font on and the CRT effect off
- AND the accessible font and the CRT effect in force do not change until the next start

#### Scenario: A later save after a failed start read
- GIVEN the same session, after that save
- WHEN the listener chooses a window size of 2x
- THEN the file still holds the accessible font on and the CRT effect off

#### Scenario: Still unreadable at the save
- GIVEN the file could not be read at start and still cannot be read
- WHEN the listener turns always on top on
- THEN nothing is written and the file is unchanged
- AND always on top holds for the session and the save is reported as failed

#### Scenario: A file held for a moment at start
- GIVEN another program holds the file and lets it go within the wait
- WHEN the app starts
- THEN the saved choices are in force

#### Scenario: A file held for a moment at a save
- GIVEN another program holds the file and lets it go within the wait
- WHEN the listener changes a choice
- THEN the choice is saved

#### Scenario: A file held longer than the wait
- GIVEN another program holds the file for longer than the wait
- WHEN the app starts
- THEN the app opens with the defaults and the file is unchanged

#### Scenario: No permission to read
- GIVEN the app has no permission to read the file
- WHEN the app starts
- THEN the app opens with the defaults without waiting
