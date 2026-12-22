//! Reads a Scrivener project the writer picked. Joy never writes to it.

use std::fs;
use std::path::{Component, Path, PathBuf};

use base64::Engine;

use crate::error::{AppError, AppResult};

/// A project is a folder with a `.scrivx` file in it. Nothing else can be read this way.
fn ensure_scrivener(root: &Path) -> AppResult<()> {
    let found = fs::read_dir(root)?.flatten().any(|entry| {
        entry
            .path()
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("scrivx"))
    });
    if found {
        Ok(())
    } else {
        Err(AppError::new(
            "That is not a Scrivener project. Choose the folder whose name ends in .scriv.",
        ))
    }
}

/// Every file in the project, except its old snapshots and settings, with `/` between folders.
pub fn list(root: &Path) -> AppResult<Vec<String>> {
    ensure_scrivener(root)?;
    let mut found = Vec::new();
    let mut folders = vec![PathBuf::new()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(root.join(&folder))? {
            let entry = entry?;
            let kind = entry.file_type()?;
            let path = folder.join(entry.file_name());
            if kind.is_dir() {
                let name = entry.file_name().to_string_lossy().to_lowercase();
                if name != "snapshots" && name != "settings" {
                    folders.push(path);
                }
            } else if kind.is_file() {
                let parts: Vec<_> = path
                    .components()
                    .map(|part| part.as_os_str().to_string_lossy().into_owned())
                    .collect();
                found.push(parts.join("/"));
            }
        }
    }
    found.sort();
    Ok(found)
}

pub fn read(root: &Path, path: &str) -> AppResult<String> {
    ensure_scrivener(root)?;
    let inside = Path::new(path);
    if !inside
        .components()
        .all(|part| matches!(part, Component::Normal(_)))
    {
        return Err(AppError::new("That file is not in the project."));
    }
    let bytes = fs::read(root.join(inside))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_inside_a_scrivener_project() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Novel.scriv");
        fs::create_dir_all(root.join("Files/Data/A")).unwrap();
        fs::create_dir_all(root.join("Snapshots")).unwrap();
        assert!(list(&root).is_err());
        fs::write(root.join("Novel.scrivx"), "<x/>").unwrap();
        fs::write(root.join("Files/Data/A/content.rtf"), "hi").unwrap();
        fs::write(root.join("Snapshots/old.rtf"), "old").unwrap();
        fs::write(dir.path().join("secret.txt"), "no").unwrap();
        assert_eq!(
            list(&root).unwrap(),
            ["Files/Data/A/content.rtf", "Novel.scrivx"]
        );
        assert_eq!(read(&root, "Files/Data/A/content.rtf").unwrap(), "aGk=");
        assert!(read(&root, "../secret.txt").is_err());
        assert!(read(dir.path(), "secret.txt").is_err());
    }
}
