use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::project::ensure_project;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RevisionPass {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub ask: String,
    #[serde(default)]
    pub chapters: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RevisionTodo {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub done: bool,
    #[serde(default)]
    pub scene_id: Option<String>,
}

/// The writer's passes over the book and their own list of things to fix.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct RevisionFile {
    #[serde(default)]
    pub passes: Vec<RevisionPass>,
    #[serde(default)]
    pub todos: Vec<RevisionTodo>,
}

pub fn load_revision(root: &Path) -> AppResult<RevisionFile> {
    ensure_project(root)?;
    let path = root.join(".joy").join("revision.json");
    Ok(normalize(crate::store::read_json_or_default(&path)?))
}

pub fn write_revision(root: &Path, file: &RevisionFile) -> AppResult<RevisionFile> {
    ensure_project(root)?;
    let file = normalize(file.clone());
    let path = root.join(".joy").join("revision.json");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let text = serde_json::to_string_pretty(&file)?;
    if text.len() > 2 * 1024 * 1024 {
        return Err(AppError::new("The revision list is too large to store."));
    }
    crate::store::write_atomic(&path, text.as_bytes())?;
    Ok(file)
}

fn clip(value: &str, limit: usize) -> String {
    value.trim().chars().take(limit).collect()
}

fn normalize(file: RevisionFile) -> RevisionFile {
    let passes = file
        .passes
        .into_iter()
        .map(|pass| {
            let mut seen = BTreeSet::new();
            RevisionPass {
                id: clip(&pass.id, 80),
                name: clip(&pass.name, 80),
                ask: clip(&pass.ask, 400),
                chapters: pass
                    .chapters
                    .into_iter()
                    .filter(|id| !id.is_empty() && seen.insert(id.clone()))
                    .collect(),
            }
        })
        .filter(|pass| !pass.id.is_empty() && !pass.name.is_empty())
        .collect();
    let todos = file
        .todos
        .into_iter()
        .map(|todo| RevisionTodo {
            id: clip(&todo.id, 80),
            text: clip(&todo.text, 1000),
            done: todo.done,
            scene_id: todo.scene_id.filter(|id| !id.trim().is_empty()),
        })
        .filter(|todo| !todo.id.is_empty() && !todo.text.is_empty())
        .collect();
    RevisionFile { passes, todos }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;
    use std::path::PathBuf;

    #[test]
    fn keeps_passes_and_todos() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Revise").unwrap();
        let root = PathBuf::from(&project.path);
        assert_eq!(load_revision(&root).unwrap(), RevisionFile::default());
        let file: RevisionFile = serde_json::from_str(
            r#"{"passes":[{"id":"p","name":" Story ","chapters":["a","a"]},{"id":"q","name":" "}],
                "todos":[{"id":"t","text":"Check the tide","sceneId":"s"}]}"#,
        )
        .unwrap();
        write_revision(&root, &file).unwrap();
        let loaded = load_revision(&root).unwrap();
        assert_eq!(loaded.passes.len(), 1);
        assert_eq!(loaded.passes[0].name, "Story");
        assert_eq!(loaded.passes[0].chapters, vec!["a"]);
        assert_eq!(loaded.todos[0].scene_id.as_deref(), Some("s"));
    }
}
