use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::project::ensure_project;

const NAME_LIMIT: usize = 80;
const SEARCH_LIMIT: usize = 200;
const LIST_LIMIT: usize = 2_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SceneCollection {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub scene_ids: Vec<String>,
    #[serde(default)]
    pub search: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct CollectionFile {
    #[serde(default)]
    pub collections: Vec<SceneCollection>,
}

pub fn load_collections(root: &Path) -> AppResult<CollectionFile> {
    ensure_project(root)?;
    let path = root.join(".joy").join("collections.json");
    if !path.is_file() {
        return Ok(CollectionFile::default());
    }
    match serde_json::from_str(&fs::read_to_string(path)?) {
        Ok(file) => Ok(normalize(file)),
        Err(_) => Ok(CollectionFile::default()),
    }
}

pub fn write_collections(root: &Path, file: &CollectionFile) -> AppResult<CollectionFile> {
    ensure_project(root)?;
    let file = normalize(file.clone());
    let path = root.join(".joy").join("collections.json");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let text = serde_json::to_string_pretty(&file)?;
    if text.len() > 512 * 1024 {
        return Err(AppError::new("The collections are too large to store."));
    }
    fs::write(path, text)?;
    Ok(file)
}

fn clip(value: &str, limit: usize) -> String {
    value.trim().chars().take(limit).collect()
}

fn normalize(file: CollectionFile) -> CollectionFile {
    let mut collections = Vec::new();
    let mut seen = std::collections::BTreeSet::new();
    for collection in file.collections {
        let id = collection.id.trim().to_string();
        let name = clip(&collection.name, NAME_LIMIT);
        if id.is_empty() || name.is_empty() || !seen.insert(id.clone()) {
            continue;
        }
        let mut scene_ids = Vec::new();
        let mut scenes = std::collections::BTreeSet::new();
        for scene_id in collection.scene_ids {
            let scene_id = scene_id.trim().to_string();
            if scene_id.is_empty() || !scenes.insert(scene_id.clone()) {
                continue;
            }
            scene_ids.push(scene_id);
            if scene_ids.len() >= LIST_LIMIT {
                break;
            }
        }
        collections.push(SceneCollection {
            id,
            name,
            scene_ids,
            search: clip(&collection.search, SEARCH_LIMIT),
        });
    }
    CollectionFile { collections }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;
    use std::path::PathBuf;

    #[test]
    fn stores_a_named_list_of_scenes() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Collections").unwrap();
        let root = PathBuf::from(&project.path);
        assert!(load_collections(&root).unwrap().collections.is_empty());
        write_collections(&root, &CollectionFile {
            collections: vec![SceneCollection {
                id: "c1".into(),
                name: " Night ".into(),
                scene_ids: vec!["a".into(), "a".into(), "b".into()],
                search: " lamp ".into(),
            }],
        })
        .unwrap();
        let loaded = load_collections(&root).unwrap();
        assert_eq!(loaded.collections.len(), 1);
        assert_eq!(loaded.collections[0].name, "Night");
        assert_eq!(loaded.collections[0].scene_ids, vec!["a", "b"]);
        assert_eq!(loaded.collections[0].search, "lamp");
    }
}
