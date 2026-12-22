use std::fs;
use std::path::Path;

use serde_json::Value;

use crate::error::{AppError, AppResult};
use crate::project::ensure_project;

/// Unaccepted Fill from book cards and plot drafts live in the project folder.
/// The names are fixed so a caller cannot point the write at another file.
fn review_file(kind: &str) -> AppResult<&'static str> {
    match kind {
        "canon" => Ok("canon-review.json"),
        "plot" => Ok("plot-drafts.json"),
        _ => Err(AppError::new(
            "That review list is not part of the project.",
        )),
    }
}

fn review_path(root: &Path, kind: &str) -> AppResult<std::path::PathBuf> {
    Ok(root.join(".joy").join(review_file(kind)?))
}

pub fn load_review(root: &Path, kind: &str) -> AppResult<Value> {
    ensure_project(root)?;
    let path = review_path(root, kind)?;
    if !path.is_file() {
        return Ok(serde_json::json!({ "proposals": [] }));
    }
    match crate::store::read_json_or_default::<Value>(&path)? {
        Value::Null => Ok(serde_json::json!({ "proposals": [] })),
        value => Ok(value),
    }
}

pub fn write_review(root: &Path, kind: &str, value: &Value) -> AppResult<()> {
    ensure_project(root)?;
    let path = review_path(root, kind)?;
    let text = serde_json::to_string_pretty(value)?;
    if text.len() > 2_000_000 {
        return Err(AppError::new("That review list is too large to store."));
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    crate::store::write_atomic(&path, text.as_bytes())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;
    use std::path::PathBuf;

    #[test]
    fn keeps_unaccepted_cards_in_the_project_folder() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Reviews").unwrap();
        let root = PathBuf::from(&project.path);
        let cards = serde_json::json!({
            "proposals": [{ "name": "Ada", "count": 2 }]
        });
        write_review(&root, "canon", &cards).unwrap();
        let loaded = load_review(&root, "canon").unwrap();
        assert_eq!(loaded["proposals"][0]["name"], "Ada");
        assert!(
            load_review(&root, "plot").unwrap()["proposals"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        assert!(write_review(&root, "../joy.project.json", &cards).is_err());
    }
}
