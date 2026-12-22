use std::fs;
use std::path::Path;

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::project::ensure_project;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StoredIssue {
    pub key: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ContinuityState {
    #[serde(default = "warning_mode")]
    pub mode: String,
    #[serde(default)]
    pub issues: Vec<StoredIssue>,
    #[serde(default)]
    pub dismissed: Vec<String>,
}

fn warning_mode() -> String {
    "warning".into()
}

impl Default for ContinuityState {
    fn default() -> Self {
        Self {
            mode: warning_mode(),
            issues: Vec::new(),
            dismissed: Vec::new(),
        }
    }
}

pub fn load_continuity(root: &Path) -> AppResult<ContinuityState> {
    ensure_project(root)?;
    let path = root.join("continuity/state.json");
    if !path.is_file() {
        return Ok(ContinuityState::default());
    }
    let text = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&text)?)
}

pub fn write_continuity(root: &Path, state: &ContinuityState) -> AppResult<()> {
    ensure_project(root)?;
    if state.mode != "warning" && state.mode != "proactive" {
        return Err(AppError::new("Continuity is either warning or proactive."));
    }
    let path = root.join("continuity/state.json");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    crate::store::write_json(&path, state)
}

pub fn write_asset(root: &Path, file_name: &str, bytes_base64: &str) -> AppResult<String> {
    ensure_project(root)?;
    let ext = Path::new(file_name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("bin")
        .to_ascii_lowercase();
    if !matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "txt" | "md"
    ) {
        return Err(AppError::new(
            "That file type cannot be stored with the project.",
        ));
    }
    let bytes = STANDARD
        .decode(bytes_base64.trim())
        .map_err(|_| AppError::new("The file could not be read."))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err(AppError::new("That file is larger than 20 MB."));
    }
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("file")
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' })
        .collect::<String>();
    let stored = format!("{stem}-{}.{ext}", &uuid_tail());
    let path = root.join("assets").join(&stored);
    fs::create_dir_all(root.join("assets"))?;
    crate::store::write_atomic(&path, &bytes)?;
    Ok(stored)
}

/// A stored picture as base64. None when it is not in the project.
pub fn read_asset(root: &Path, name: &str) -> AppResult<Option<String>> {
    ensure_project(root)?;
    let plain = !name.starts_with('.')
        && name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'));
    let path = root.join("assets").join(name);
    if !plain || !path.is_file() || fs::metadata(&path)?.len() > 20 * 1024 * 1024 {
        return Ok(None);
    }
    Ok(Some(STANDARD.encode(fs::read(path)?)))
}

fn uuid_tail() -> String {
    uuid::Uuid::new_v4().simple().to_string()[..8].to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;
    use std::path::PathBuf;

    #[test]
    fn stores_continuity_choices_and_an_image() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Canon").unwrap();
        let root = PathBuf::from(&project.path);
        write_continuity(
            &root,
            &ContinuityState {
                mode: "proactive".into(),
                issues: vec![StoredIssue {
                    key: "spelling:1".into(),
                    status: "ignored".into(),
                }],
                dismissed: vec!["Bo".into()],
            },
        )
        .unwrap();
        let loaded = load_continuity(&root).unwrap();
        assert_eq!(loaded.mode, "proactive");
        assert_eq!(loaded.dismissed, vec!["Bo".to_string()]);
        let name = write_asset(&root, "map.png", &STANDARD.encode(b"image")).unwrap();
        let kept = read_asset(&root, &name).unwrap();
        assert_eq!(kept, Some(STANDARD.encode(b"image")));
        assert_eq!(read_asset(&root, "../joy.json").unwrap(), None);
        assert_eq!(read_asset(&root, "gone.png").unwrap(), None);
        assert!(root.join("assets").join(name).is_file());
    }
}
