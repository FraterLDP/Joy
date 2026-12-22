use std::{
    fs,
    path::{Path, PathBuf},
};

use serde_json::Value;
use uuid::Uuid;

use crate::{
    error::{AppError, AppResult},
    project::{read_manifest, write_bytes_atomic},
};

fn folder(root: &Path, summaries: bool) -> AppResult<PathBuf> {
    let ai = read_manifest(root)?.ai;
    if ai.sanctuary || !matches!(ai.privacy.as_str(), "vault" | "connected") {
        return Err(AppError::new("Chat is unavailable for this project."));
    }
    if !summaries && ai.dont_save_chat_history {
        return Err(AppError::new("Chat history is memory only."));
    }
    let directory = root.join(if summaries {
        ".joy/chapter-summaries"
    } else {
        ".joy/chats"
    });
    for path in [root.join(".joy"), directory.clone()] {
        if fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_symlink()) {
            return Err(AppError::new("Chat storage cannot be a symbolic link."));
        }
    }
    Ok(directory)
}

fn file(directory: &Path, id: &str) -> AppResult<PathBuf> {
    let id = Uuid::parse_str(id).map_err(|_| AppError::new("Invalid chat file ID."))?;
    Ok(directory.join(format!("{id}.json")))
}

fn read(path: &Path) -> AppResult<Option<Value>> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_file() => Ok(Some(serde_json::from_str(&fs::read_to_string(path)?)?)),
        Ok(_) => Ok(None),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

#[tauri::command]
pub fn list_chats(path: String) -> Result<Vec<Value>, String> {
    (|| -> AppResult<Vec<Value>> {
        let directory = folder(Path::new(&path), false)?;
        let entries = match fs::read_dir(directory) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
            Err(error) => return Err(error.into()),
        };
        let mut chats = Vec::new();
        for entry in entries {
            let path = entry?.path();
            let Some(id) = path.file_stem().and_then(|stem| stem.to_str()) else {
                continue;
            };
            if path.extension().is_some_and(|ext| ext == "json") && Uuid::parse_str(id).is_ok() {
                if let Some(chat) = read(&path)? {
                    if chat.get("id").and_then(Value::as_str) == Some(id) {
                        chats.push(chat);
                    }
                }
            }
        }
        Ok(chats)
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn chat_file(
    path: String,
    id: String,
    summaries: bool,
    value: Option<Value>,
    remove: bool,
) -> Result<Option<Value>, String> {
    (|| -> AppResult<Option<Value>> {
        let directory = folder(Path::new(&path), summaries)?;
        let path = file(&directory, &id)?;
        if remove {
            match fs::remove_file(path) {
                Ok(()) => (),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
                Err(error) => return Err(error.into()),
            }
            return Ok(None);
        }
        if let Some(value) = value {
            fs::create_dir_all(directory)?;
            write_bytes_atomic(&path, serde_json::to_string_pretty(&value)?.as_bytes())?;
            return Ok(None);
        }
        read(&path)
    })()
    .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        model::{ProjectAi, ProjectUpdate},
        project::{create_project, update_project},
    };
    use serde_json::json;

    #[test]
    fn chats_are_project_files_with_private_mode_and_sanctuary_gates() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Chat test").unwrap();
        let path = project.path;
        let root = Path::new(&path);
        let mut ai = ProjectAi {
            privacy: "vault".into(),
            ..Default::default()
        };
        let save = |ai| {
            update_project(
                root,
                ProjectUpdate {
                    ai: Some(ai),
                    name: None,
                    features: None,
                    session_goal_words: None,
                    last_scene_id: None,
                    dictionary: None,
                    spelling: None,
                },
            )
            .unwrap()
        };
        assert!(list_chats(path.clone()).is_err());
        save(ai.clone());
        let id = Uuid::new_v4().to_string();
        let chat = json!({"id": id, "title": "Lamp"});
        chat_file(path.clone(), id.clone(), false, Some(chat.clone()), false).unwrap();
        assert_eq!(list_chats(path.clone()).unwrap(), vec![chat]);
        assert!(chat_file(path.clone(), "../outside".into(), false, None, true).is_err());
        ai.dont_save_chat_history = true;
        save(ai.clone());
        assert!(list_chats(path.clone()).is_err());
        assert!(chat_file(path.clone(), id.clone(), false, Some(json!({})), false).is_err());
        chat_file(
            path.clone(),
            id.clone(),
            true,
            Some(json!({"text":"Summary"})),
            false,
        )
        .unwrap();
        ai.sanctuary = true;
        save(ai.clone());
        assert!(chat_file(path.clone(), id.clone(), true, None, false).is_err());
        ai.sanctuary = false;
        ai.dont_save_chat_history = false;
        save(ai);
        chat_file(path.clone(), id, false, None, true).unwrap();
        assert!(list_chats(path).unwrap().is_empty());
    }
}
