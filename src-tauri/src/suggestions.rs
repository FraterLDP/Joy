use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::project::ensure_project;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    #[serde(default = "open_status")]
    pub status: String,
}

fn open_status() -> String {
    "open".into()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SuggestionFile {
    #[serde(default)]
    pub items: Vec<Suggestion>,
}

pub fn load_suggestions(root: &Path) -> AppResult<SuggestionFile> {
    ensure_project(root)?;
    let path = root.join(".joy/suggestions.json");
    if !path.is_file() {
        return Ok(SuggestionFile::default());
    }
    let text = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&text)?)
}

pub fn write_suggestions(root: &Path, file: &SuggestionFile) -> AppResult<()> {
    ensure_project(root)?;
    for item in &file.items {
        if item.kind != "canon" && item.kind != "note" {
            return Err(AppError::new("A suggestion is a canon entry or a margin note."));
        }
        if item.status != "open" && item.status != "accepted" && item.status != "rejected" {
            return Err(AppError::new("A suggestion is open, accepted, or rejected."));
        }
    }
    let path = root.join(".joy/suggestions.json");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut temporary = path.as_os_str().to_owned();
    temporary.push(".partial");
    let temporary = std::path::PathBuf::from(temporary);
    fs::write(&temporary, serde_json::to_string_pretty(file)?)?;
    fs::rename(temporary, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{create_project, read_scene, write_scene};
    use std::path::PathBuf;

    #[test]
    fn a_rejected_suggestion_does_not_change_the_scene() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Suggestions").unwrap();
        let root = PathBuf::from(&project.path);
        let scene = project
            .nodes
            .iter()
            .find(|node| node.kind == "scene")
            .unwrap()
            .id
            .clone();
        write_scene(&root, &scene, "The lamp stayed lit.", 4, None, &[]).unwrap();
        let mut file = SuggestionFile {
            items: vec![Suggestion {
                id: "1".into(),
                kind: "note".into(),
                title: "lamp".into(),
                body: "Which lamp?".into(),
                status: "open".into(),
            }],
        };
        write_suggestions(&root, &file).unwrap();
        file.items[0].status = "rejected".into();
        write_suggestions(&root, &file).unwrap();
        let loaded = load_suggestions(&root).unwrap();
        assert_eq!(loaded.items[0].status, "rejected");
        assert_eq!(read_scene(&root, &scene).unwrap().body, "The lamp stayed lit.");
    }
}
