//! A dated list of the help Joy gave with a book: one JSON object on each line, added at the end.
//! It holds no text from the book.

use std::fs;
use std::path::Path;

use crate::error::{AppError, AppResult};
use crate::project::ensure_project;

pub const RECORD: &str = ".joy/record.jsonl";

pub fn read_record(root: &Path) -> AppResult<String> {
    ensure_project(root)?;
    let path = root.join(RECORD);
    if !path.is_file() {
        return Ok(String::new());
    }
    Ok(String::from_utf8_lossy(&fs::read(path)?).into_owned())
}

pub fn add_to_record(root: &Path, line: &str) -> AppResult<()> {
    let line = line.trim();
    let row: serde_json::Value = serde_json::from_str(line)?;
    if !row.is_object() || line.contains('\n') || line.len() > 4096 {
        return Err(AppError::new("That is not a line for the record."));
    }
    let mut text = read_record(root)?;
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str(line);
    text.push('\n');
    crate::store::write_atomic(&root.join(RECORD), text.as_bytes())
}

/// Every line either device has. Lines are only ever added, so none can disagree.
pub fn join_records(mine: &[u8], theirs: &[u8]) -> Vec<u8> {
    let mine = String::from_utf8_lossy(mine);
    let theirs = String::from_utf8_lossy(theirs);
    let mut lines: Vec<&str> = Vec::new();
    for line in mine.lines().chain(theirs.lines()) {
        if !line.trim().is_empty() && !lines.contains(&line) {
            lines.push(line);
        }
    }
    lines
        .iter()
        .flat_map(|line| [line, "\n"])
        .collect::<String>()
        .into_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;
    use std::path::PathBuf;

    #[test]
    fn adds_lines_and_keeps_the_ones_before() {
        let dir = tempfile::tempdir().unwrap();
        let root = PathBuf::from(create_project(dir.path(), "Record").unwrap().path);
        assert_eq!(read_record(&root).unwrap(), "");
        add_to_record(&root, r#"{"id":"1"}"#).unwrap();
        add_to_record(&root, r#"{"id":"2"}"#).unwrap();
        assert_eq!(
            read_record(&root).unwrap(),
            "{\"id\":\"1\"}\n{\"id\":\"2\"}\n"
        );
        assert!(add_to_record(&root, "[1]").is_err());
        assert!(add_to_record(&root, "{\"id\":\n\"3\"}").is_err());
        assert!(add_to_record(&root, "words").is_err());
        assert_eq!(read_record(&root).unwrap().lines().count(), 2);
    }

    #[test]
    fn joins_two_devices_without_losing_or_doubling_a_line() {
        let joined = join_records(
            b"{\"id\":\"1\"}\n{\"id\":\"2\"}",
            b"{\"id\":\"1\"}\n{\"id\":\"3\"}\n",
        );
        assert_eq!(
            String::from_utf8(joined).unwrap(),
            "{\"id\":\"1\"}\n{\"id\":\"2\"}\n{\"id\":\"3\"}\n"
        );
    }
}
