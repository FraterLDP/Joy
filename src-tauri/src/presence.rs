//! Says when a project is open somewhere else. Each open window keeps its own small file, so a
//! folder synced by Dropbox, OneDrive, or iCloud never has two computers writing the same one.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::project::ensure_project;

/// A window that has not been heard from for this long has closed, or its computer is asleep.
const FRESH_MINUTES: i64 = 10;
const FORGET_MINUTES: i64 = 60 * 24;

#[derive(Debug, Serialize, Deserialize)]
struct Mark {
    computer: String,
    /// Unix seconds.
    at: i64,
}

pub fn folder(root: &Path) -> PathBuf {
    root.join(".joy").join("open")
}

fn computer() -> String {
    std::env::var("COMPUTERNAME")
        .ok()
        .or_else(|| {
            let out = std::process::Command::new("hostname").output().ok()?;
            String::from_utf8(out.stdout).ok()
        })
        .map(|name| name.trim().trim_end_matches(".local").to_string())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "another computer".into())
}

fn mark_path(root: &Path, session: &str) -> AppResult<PathBuf> {
    if session.is_empty()
        || !session
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err(AppError::new("That window has no usable name."));
    }
    Ok(folder(root).join(format!("{session}.json")))
}

/// Marks this window as open, and gives back the computers that have the project open too.
pub fn mark_open(root: &Path, session: &str) -> AppResult<Vec<String>> {
    mark(root, session, &computer(), chrono::Utc::now().timestamp())
}

fn mark(root: &Path, session: &str, computer: &str, now: i64) -> AppResult<Vec<String>> {
    ensure_project(root)?;
    let own = mark_path(root, session)?;
    fs::create_dir_all(folder(root))?;
    let text = serde_json::to_string(&Mark {
        computer: computer.into(),
        at: now,
    })?;
    crate::store::write_atomic(&own, text.as_bytes())?;
    let mut others = Vec::new();
    for entry in fs::read_dir(folder(root))? {
        let path = entry?.path();
        if path == own || path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        let Some(mark) = fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str::<Mark>(&text).ok())
        else {
            continue;
        };
        let minutes = (now - mark.at) / 60;
        if minutes > FORGET_MINUTES {
            let _ = fs::remove_file(&path);
        } else if minutes <= FRESH_MINUTES && !others.contains(&mark.computer) {
            others.push(mark.computer);
        }
    }
    Ok(others)
}

pub fn mark_closed(root: &Path, session: &str) -> AppResult<()> {
    let path = mark_path(root, session)?;
    if path.is_file() {
        fs::remove_file(path)?;
    }
    Ok(())
}

#[tauri::command]
pub fn mark_project_open(path: String, session: String) -> Result<Vec<String>, String> {
    mark_open(Path::new(&path), &session).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn mark_project_closed(path: String, session: String) -> Result<(), String> {
    mark_closed(Path::new(&path), &session).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;

    #[test]
    fn names_a_computer_that_has_the_project_open_until_it_closes() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Shared").unwrap();
        let root = PathBuf::from(&project.path);
        assert!(mark(&root, "a", "Desk", 1_000_000).unwrap().is_empty());
        assert_eq!(mark(&root, "b", "Laptop", 1_000_060).unwrap(), ["Desk"]);
        mark_closed(&root, "a").unwrap();
        assert!(mark(&root, "b", "Laptop", 1_000_120).unwrap().is_empty());
        // A computer that went to sleep is not reported, and is forgotten after a day.
        mark(&root, "a", "Desk", 1_000_000).unwrap();
        assert!(mark(&root, "b", "Laptop", 1_001_000).unwrap().is_empty());
        mark(&root, "b", "Laptop", 1_100_000).unwrap();
        assert!(!folder(&root).join("a.json").exists());
        assert!(mark(&root, "../c", "Laptop", 1).is_err());
    }
}
