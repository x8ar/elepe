//! Whether two databases hold the same.

use rusqlite::{Connection, Row, Rows};

/// Whether both have the same schema number, the same schema and the same rows
/// in the same order. Their files are never equal: the encryption writes the
/// same page with other bytes each time.
pub(crate) fn same(one: &Connection, other: &Connection) -> rusqlite::Result<bool> {
    let number = |conn: &Connection| {
        conn.pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
    };
    let schema = "SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name";
    if number(one)? != number(other)? || !same_rows(one, other, schema)? {
        return Ok(false);
    }
    let tables = one
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND rootpage > 0")?
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for table in tables {
        let rows = format!("SELECT * FROM \"{}\"", table.replace('"', "\"\""));
        if !same_rows(one, other, &rows)? {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Whether `query` gives the same in both, read one row at a time.
fn same_rows(one: &Connection, other: &Connection, query: &str) -> rusqlite::Result<bool> {
    let (mut one, mut other) = (one.prepare(query)?, other.prepare(query)?);
    let columns = one.column_count();
    if other.column_count() != columns {
        return Ok(false);
    }
    let (mut one, mut other): (Rows<'_>, Rows<'_>) = (one.query([])?, other.query([])?);
    loop {
        match (one.next()?, other.next()?) {
            (None, None) => return Ok(true),
            (Some(one), Some(other)) if equal(one, other, columns)? => {}
            _ => return Ok(false),
        }
    }
}

fn equal(one: &Row<'_>, other: &Row<'_>, columns: usize) -> rusqlite::Result<bool> {
    for column in 0..columns {
        if one.get_ref(column)? != other.get_ref(column)? {
            return Ok(false);
        }
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE: &str = "CREATE TABLE \"a \"\"b\" (x, y); CREATE INDEX i ON \"a \"\"b\" (x);
        INSERT INTO \"a \"\"b\" VALUES (1, 'one'), (2, NULL); PRAGMA user_version = 3;";

    fn with(more: &str) -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(BASE).unwrap();
        conn.execute_batch(more).unwrap();
        conn
    }

    #[test]
    fn only_the_same_number_schema_and_rows_are_the_same() {
        assert!(same(&with(""), &with("")).unwrap());

        for other in [
            "PRAGMA user_version = 4",
            "CREATE TABLE more (x)",
            "DROP INDEX i",
            "INSERT INTO \"a \"\"b\" VALUES (3, 'three')",
            "DELETE FROM \"a \"\"b\" WHERE x = 2",
            "UPDATE \"a \"\"b\" SET y = 'two' WHERE x = 2",
            // The same to SQL's `=`, and another value.
            "UPDATE \"a \"\"b\" SET x = 1.0 WHERE x = 1",
        ] {
            assert!(!same(&with(""), &with(other)).unwrap(), "{other}");
            assert!(!same(&with(other), &with("")).unwrap(), "{other}");
        }
    }
}
