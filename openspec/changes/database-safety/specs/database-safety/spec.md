# Database Safety Specification

## Purpose

The listener's shelf and history are never lost in silence: why a database cannot be used is told apart, a failure changes and removes nothing, a schema change is preceded by a checked copy, and released schemas stay readable.

Preferences, restoring a copy from inside the app, starting again with an empty database and the updater are outside this specification.

## Requirements

### Requirement: Failures are told apart

When the database cannot be opened or brought up to date at start, the app MUST tell these cases apart, show the box of that case (see "What the box says" in the app launch specification), write its case word to the log (see "Events that are recorded" in the local log specification) and close. No window MUST be shown. A failure to create the data folder is a failure of the database and follows the same cases.

| Case | When it applies |
|---|---|
| Newer | The database has a schema number above the newest one this program knows |
| Locked | Another program's lock still stops the open after a wait of 5 seconds |
| Held by another program | Another program has the file open and, after a wait of 5 seconds, still does not let the app write to it, whether or not it lets others read it |
| Damaged | The file is not a database, its header or schema is broken, its schema number is below zero, or a `-wal` with content lies beside a missing or empty database |
| No permission | Windows refuses to let the app read or change the folder or the file, or the database can only be read |
| Full disk | The system reports that there is no space left, in the open or while the copy before a schema change is made |
| Copy failed | The copy before a schema change could not be made or did not pass its check |
| Update failed | The schema change itself failed |
| Anything else | Every other failure, including one whose cause the system does not say |

Every case MUST apply to the whole of the open, not only to its first step. Any failure of the copy MUST be the case "copy failed", except three: damage found in the database MUST be "damaged", no space left MUST be "full disk" when the system reports it, and a lock that stops the copy from starting MUST be "locked". Any failure of the schema change MUST be the case "update failed". A database that is newer MUST be reported as newer, also when it can only be read. A healthy database MUST NOT be reported as damaged.

#### Scenario: A newer database
- GIVEN a database whose schema number is above the newest one of the program
- WHEN Elepé is launched
- THEN the case is "newer", no window is shown and Elepé closes after the box
- AND the schema number and every row are as before, and no copy is made

#### Scenario: A lock that is not released
- GIVEN another program holds a lock that stops the open for longer than 5 seconds
- WHEN Elepé is launched
- THEN the case is "locked"

#### Scenario: A lock that is released in time
- GIVEN another program holds a lock and releases it within the wait
- WHEN Elepé is launched
- THEN Elepé opens normally, with no box

#### Scenario: A file held without sharing
- GIVEN another program has the database file open on Windows and shares it with no one
- WHEN Elepé is launched
- THEN the case is "held by another program", not "no permission" and not "damaged"

#### Scenario: A file held that others may read
- GIVEN another program has the database file open on Windows, lets others read it and does not let them write
- WHEN Elepé is launched
- THEN the case is "held by another program", not "no permission"

#### Scenario: A file held for a moment
- GIVEN another program holds the database file and lets it go within the wait
- WHEN Elepé is launched
- THEN Elepé opens normally, with no box

#### Scenario: A file that is not a database
- GIVEN `elepe.db` holds content that is not a database
- WHEN Elepé is launched
- THEN the case is "damaged"
- AND the file is byte for byte as before

#### Scenario: A schema number below zero
- GIVEN a database whose schema number is below zero
- WHEN Elepé is launched
- THEN the case is "damaged"

#### Scenario: A database that can only be read
- GIVEN a database, not newer than the program, that Windows allows to be read and not written
- WHEN Elepé is launched
- THEN the case is "no permission" and no window is shown

#### Scenario: A full disk
- GIVEN the open needs to write and the system reports that the disk is full
- WHEN Elepé is launched
- THEN the case is "full disk"

#### Scenario: An unknown failure
- GIVEN the open fails for a reason that none of the other cases covers
- WHEN Elepé is launched
- THEN the case is "anything else" and Elepé closes after the box

### Requirement: A leftover write log is never thrown away

The database may keep recent rows only in the file `elepe.db-wal`. When `elepe.db` is missing or empty and `elepe.db-wal` has content, the app MUST stop as damaged, and the `-wal` file MUST still be there, unchanged, after the start.

A first start that was cut short, at any moment, MUST open normally on the next start. When there is no database, or an empty one, and no `-wal` with content, the app MUST treat it as new and MUST NOT report any failure for it.

#### Scenario: A missing database with a leftover write log
- GIVEN no `elepe.db` and an `elepe.db-wal` with content
- WHEN Elepé is launched
- THEN the case is "damaged"
- AND the `-wal` file is byte for byte as before

#### Scenario: An empty database with a leftover write log
- GIVEN an `elepe.db` of zero bytes and an `elepe.db-wal` with content
- WHEN Elepé is launched
- THEN the case is "damaged" and both files are as before

#### Scenario: A first start
- GIVEN a data folder with no database files
- WHEN Elepé is launched
- THEN it opens normally with an empty shelf and history, with no box

#### Scenario: A first start cut short
- GIVEN an empty `elepe.db` with no `-wal`, or with a `-wal` of zero bytes
- WHEN Elepé is launched
- THEN it opens normally, with no box

### Requirement: A failure changes and removes nothing

After any failure of this specification, every row and the schema number MUST read as before the start, including rows that were only in the `-wal` file. The app MUST NOT delete, rename, replace or empty the database, a finished copy or the preferences, and MUST NOT start a new database in place of the old one. SQLite's own working files MAY be folded into the database only when no row is lost by it, and never in the leftover write log case above. The one file the app MAY remove is an unfinished copy of its own.

#### Scenario: Rows after a failure
- GIVEN a database with rows, some of them only in the `-wal` file, that then fails to open for any case
- WHEN the cause is removed and the database is read
- THEN every row and the schema number are as before the failed start

#### Scenario: Files after a failure
- GIVEN a data folder with a database, a finished copy and preferences
- WHEN a start fails for any case
- THEN all of them are still there

#### Scenario: A start after the cause is gone
- GIVEN a start failed because another program locked the database
- WHEN that program closes and Elepé is launched again
- THEN it opens with the same shelf and history

### Requirement: Damage that a start does not see

A start with no schema change pending MUST NOT check the whole database for damage. It is therefore accepted that the start does not report damage in a part of the database that the start does not read, an empty database with no `-wal`, or a value that is wrong but well formed. Such damage MUST behave as before this change: the window opens, and a later read or write that fails is reported on screen. It MUST NOT show the start box.

#### Scenario: A damaged page found later
- GIVEN a current database with a damaged page in a table that the start does not read
- WHEN Elepé is launched and the listener later needs that table
- THEN the window opened with no box, and the screen says that the local shelf could not be read or written
- AND no file is removed

### Requirement: A checked copy before a schema change

Before a schema change on an existing database, the app MUST make a copy of it. The copy MUST hold every row, including rows that are only in the `-wal` file, and MUST keep the old schema number. It MUST be kept in a `backups` folder inside the data folder, under a name that says the schema it holds and the time in UTC.

A file MUST NOT carry the name of a finished copy before it has been read back, checked whole for damage, matched against the old schema number and saved to disk. The schema change MUST NOT start before that.

The app MUST NOT make a copy for a new database or for one that is already current.

#### Scenario: A pending schema change
- GIVEN an existing database with an older schema and rows, some only in the `-wal` file
- WHEN Elepé is launched
- THEN `backups` holds one copy with the old schema number and every row
- AND the database has the newest schema with every row, and Elepé opens

#### Scenario: A current database
- GIVEN a database at the newest schema
- WHEN Elepé is launched
- THEN no copy is made

#### Scenario: A new database
- GIVEN no database
- WHEN Elepé is launched
- THEN no copy is made

#### Scenario: Damage found before a schema change
- GIVEN an older database with damage that the check before a schema change finds
- WHEN Elepé is launched
- THEN the case is "damaged", the schema number is unchanged and no finished copy is made

### Requirement: Copies are never overwritten or thrown away

The app MUST NOT overwrite an existing copy and MUST keep every finished copy. A new copy MAY be left out, or removed, only when it is identical to one already kept. An unfinished file MUST NOT be taken for a copy, MUST NOT stop a later copy, and MAY be removed by the app. The app MUST NOT remove any other file from `backups`.

#### Scenario: A name already taken
- GIVEN `backups` holds a file with the name the new copy would get
- WHEN the copy is made
- THEN the existing file is unchanged and the new copy does not replace it

#### Scenario: Older copies are kept
- GIVEN `backups` holds copies from earlier schema changes
- WHEN a later schema change is made
- THEN every earlier copy is still there, unchanged

#### Scenario: Repeated failed updates
- GIVEN a schema change that fails on every start, with the same database
- WHEN Elepé is launched several times
- THEN at least one finished copy with every row is there, and none that was kept is changed

### Requirement: A copy that fails stops the update

When the copy cannot be made or does not pass its check, the app MUST NOT change the database, MUST close after the box, and MUST NOT go on without a copy.

#### Scenario: No space for the copy
- GIVEN an older database and no space to write its copy
- WHEN Elepé is launched
- THEN the case is "full disk", the schema number and every row are unchanged

#### Scenario: The copy cannot be written
- GIVEN an older database and a `backups` folder that cannot be created or written
- WHEN Elepé is launched
- THEN the case is "copy failed" and no schema change is made

#### Scenario: The schema change fails
- GIVEN an older database whose schema change fails part way
- WHEN Elepé is launched
- THEN the case is "update failed"
- AND the database has the old schema number and every row, and the finished copy is kept

### Requirement: An interrupted update leaves a usable database

If the process ends at any moment of the copy or of the schema change, the database MUST be either as it was before or fully updated, and the next start MUST be able to finish the update.

#### Scenario: Ended while copying
- GIVEN the process ends while the copy is being written
- WHEN Elepé is launched again
- THEN the database was untouched, a new copy is made and checked, and the update is made

#### Scenario: Ended between the copy and the schema change
- GIVEN the process ends after the copy is finished and before the schema changes
- WHEN Elepé is launched again
- THEN the update is made, and the finished copy is still there

#### Scenario: Ended during the schema change
- GIVEN the process ends while the schema is being changed
- WHEN Elepé is launched again
- THEN the database reads with the old schema and every row, and the update is made

#### Scenario: Ended after the schema change
- GIVEN the process ends after the schema change is complete
- WHEN Elepé is launched again
- THEN it opens normally and makes no new copy

### Requirement: Released schemas stay readable

A database of any released schema, from schema 3 on, MUST open at the newest schema with every row, and MUST end with the same schema as a new database. A released schema script MUST NOT be edited, and every schema change MUST raise the schema number.

The tests MUST keep a frozen example of each released schema from 3 up to the one before the newest, with invented rows only, and MUST fail when one is missing or when a released script has been edited.

#### Scenario: A schema 3 database
- GIVEN the frozen example of schema 3, with rows in every table
- WHEN it is opened by the current program
- THEN it is at the newest schema, with every row
- AND its schema is the same as that of a new database

#### Scenario: An edited released script
- GIVEN a change to a released schema script, whether or not it changes the schema
- WHEN the tests run
- THEN a test fails

#### Scenario: A released schema with no example
- GIVEN a new schema change with no frozen example of the schema before it
- WHEN the tests run
- THEN a test fails
