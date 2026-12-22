use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::project::ensure_project;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BookGoal {
    #[serde(default)]
    pub target: u32,
    #[serde(default)]
    pub deadline: String,
    /// Weekdays the writer does not write on. 0 is Sunday.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub off: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct WritingHistory {
    #[serde(default)]
    pub books: BTreeMap<String, BookGoal>,
    #[serde(default)]
    pub days: BTreeMap<String, i64>,
}

pub fn load_history(root: &Path) -> AppResult<WritingHistory> {
    ensure_project(root)?;
    let path = root.join(".joy").join("history.json");
    Ok(normalize(crate::store::read_json_or_default(&path)?))
}

pub fn write_history(root: &Path, history: &WritingHistory) -> AppResult<WritingHistory> {
    ensure_project(root)?;
    let history = normalize(history.clone());
    let path = root.join(".joy").join("history.json");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let text = serde_json::to_string_pretty(&history)?;
    if text.len() > 512 * 1024 {
        return Err(AppError::new("The writing history is too large to store."));
    }
    crate::store::write_atomic(&path, text.as_bytes())?;
    Ok(history)
}

fn normalize(history: WritingHistory) -> WritingHistory {
    let mut books = BTreeMap::new();
    for (id, goal) in history.books {
        if id.trim().is_empty() {
            continue;
        }
        let deadline = goal.deadline.trim().to_string();
        if !deadline.is_empty() && !is_day(&deadline) {
            continue;
        }
        let mut off: Vec<u8> = goal.off.into_iter().filter(|day| *day <= 6).collect();
        off.sort_unstable();
        off.dedup();
        books.insert(
            id,
            BookGoal {
                target: goal.target.min(5_000_000),
                deadline,
                off,
            },
        );
    }
    let mut days = BTreeMap::new();
    for (day, words) in history.days {
        if is_day(&day) && words != 0 {
            days.insert(day, words);
        }
    }
    WritingHistory { books, days }
}

fn is_day(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes
            .iter()
            .enumerate()
            .all(|(index, byte)| index == 4 || index == 7 || byte.is_ascii_digit())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;
    use std::path::PathBuf;

    #[test]
    fn stores_a_book_goal_and_a_day_total() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Goals").unwrap();
        let root = PathBuf::from(&project.path);
        let mut history = WritingHistory::default();
        history.books.insert(
            "book-1".into(),
            BookGoal {
                target: 80000,
                deadline: "2027-06-01".into(),
                off: vec![6, 0, 9],
            },
        );
        history.days.insert("2026-12-12".into(), 400);
        history.days.insert("nope".into(), 10);
        write_history(&root, &history).unwrap();
        let loaded = load_history(&root).unwrap();
        assert_eq!(loaded.books.get("book-1").unwrap().target, 80000);
        assert_eq!(loaded.days.get("2026-12-12"), Some(&400));
        assert!(!loaded.days.contains_key("nope"));
    }
}
