use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

#[derive(Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum ProjectLocation {
    Path { path: String },
    Local { path: String },
    Icloud { path: String },
    AndroidTree { path: String, tree: String },
}

pub fn placeholder(name: &str) -> bool {
    name.starts_with('.') && name.ends_with(".icloud")
}
pub fn ignored(name: &str) -> bool {
    placeholder(name)
        || matches!(
            name,
            ".joy-mirror"
                | "ui.json"
                | "index.sqlite"
                | "index.sqlite-wal"
                | "index.sqlite-shm"
                | "index.sqlite-journal"
        )
        || name.starts_with(".joy-tmp-")
}
#[derive(Debug, PartialEq)]
pub enum MirrorAction {
    Pull,
    Push,
    Compare,
    Skip,
}
pub fn mirror_action(
    local: Option<(u64, u128)>,
    remote: Option<(u64, u128)>,
    last: Option<((u64, u128), (u64, u128))>,
) -> MirrorAction {
    use MirrorAction::*;
    match (local, remote, last) {
        (Some(_), None, _) => Push,
        (None, Some(_), _) => Pull,
        (Some(l), Some(r), Some((a, b))) if l == a && r == b => Skip,
        (Some(l), Some(_), Some((a, _))) if l == a => Pull,
        (Some(_), Some(r), Some((_, b))) if r == b => Push,
        (Some(_), Some(_), _) => Compare,
        _ => Skip,
    }
}
pub fn stamp() -> String {
    format!(
        "{}-{}",
        chrono::Utc::now().format("%Y%m%dT%H%M%S"),
        uuid::Uuid::new_v4()
    )
}
fn safe(root: &Path, path: &Path) -> io::Result<PathBuf> {
    let relative = path.strip_prefix(root).map_err(io::Error::other)?;
    if relative
        .components()
        .any(|c| !matches!(c, std::path::Component::Normal(_)))
    {
        return Err(io::Error::other("Invalid relative path"));
    }
    let mut check = root.to_path_buf();
    for part in relative {
        check.push(part);
        if fs::symlink_metadata(&check).is_ok_and(|m| m.is_symlink()) {
            return Err(io::Error::other("Linked project file"));
        }
    }
    Ok(path.to_owned())
}
fn walk(root: &Path, dir: &Path, names: &mut Vec<String>, include_joy: bool) -> io::Result<()> {
    if !dir.exists() {
        return Ok(());
    }
    safe(root, dir)?;
    for item in fs::read_dir(dir)? {
        let item = item?;
        let ty = item.file_type()?;
        let path = item.path();
        let name = item.file_name();
        let name = name.to_string_lossy();
        if ignored(&name) || (!include_joy && name == ".joy") {
            continue;
        }
        if ty.is_dir() {
            walk(root, &path, names, include_joy)?
        } else if ty.is_file() {
            names.push(
                path.strip_prefix(root)
                    .unwrap()
                    .to_string_lossy()
                    .replace(std::path::MAIN_SEPARATOR, "/"),
            )
        }
    }
    Ok(())
}

/// Preserve a file that the writer explicitly moves or removes on the phone.
/// Android can distinguish that operation from a provider that merely lacks a file.
#[cfg(mobile)]
pub fn preserve_retired(root: &Path, item: &Path) -> io::Result<()> {
    let item = safe(root, item)?;
    let folder = safe(
        root,
        &root.join(".joy/conflicts").join(stamp()).join("retired"),
    )?;
    fn copy(root: &Path, from: &Path, folder: &Path) -> io::Result<()> {
        let meta = fs::symlink_metadata(from)?;
        if meta.file_type().is_symlink() {
            return Err(io::Error::other("Cannot move a linked project file"));
        }
        if meta.is_dir() {
            for entry in fs::read_dir(from)? {
                copy(root, &entry?.path(), folder)?
            }
        } else if meta.is_file() {
            let dest = folder.join(from.strip_prefix(root).map_err(io::Error::other)?);
            fs::create_dir_all(dest.parent().unwrap())?;
            fs::copy(from, dest)?;
        }
        Ok(())
    }
    copy(root, &item, &folder)
}

#[tauri::command]
pub fn sync_files(path: String) -> Result<Vec<String>, String> {
    let root = Path::new(&path);
    if !root.join("joy.project.json").is_file() {
        return Err("Choose a Joy project folder.".into());
    }
    let mut names = vec![];
    walk(root, root, &mut names, false).map_err(|e| e.to_string())?;
    walk(root, &root.join(".joy/conflicts"), &mut names, true).map_err(|e| e.to_string())?;
    Ok(names)
}

#[tauri::command]
pub fn archive_copy(path: String, copy: String, original: String) -> Result<String, String> {
    let root = Path::new(&path);
    let src = safe(root, &root.join(&copy)).map_err(|e| e.to_string())?;
    let main = safe(root, &root.join(&original)).map_err(|e| e.to_string())?;
    if src == main || src.parent() != main.parent() || !main.is_file() || copy.starts_with(".joy/")
    {
        return Err("Invalid conflict pair".into());
    }
    #[cfg(target_os = "android")]
    preserve_retired(root, &src).map_err(|e| e.to_string())?;
    let dest = Path::new(".joy/conflicts")
        .join(stamp())
        .join("pending")
        .join(&original);
    let target = safe(root, &root.join(&dest)).map_err(|e| e.to_string())?;
    fs::create_dir_all(target.parent().unwrap())
        .and_then(|_| fs::rename(src, target))
        .map_err(|e| e.to_string())?;
    Ok(dest
        .to_string_lossy()
        .replace(std::path::MAIN_SEPARATOR, "/"))
}

fn pair(root: &Path, archive: &str) -> io::Result<(PathBuf, PathBuf)> {
    let components: Vec<_> = archive.split('/').collect();
    if components.len() < 5
        || components[..2] != [".joy", "conflicts"]
        || components[3] != "pending"
        || components[4] == ".joy"
    {
        return Err(io::Error::other("Invalid conflict location"));
    }
    Ok((
        safe(root, &root.join(archive))?,
        safe(root, &root.join(components[4..].join("/")))?,
    ))
}
#[tauri::command]
pub fn conflict_contents(path: String, archive: String) -> Result<(String, String), String> {
    let (copy, main) = pair(Path::new(&path), &archive).map_err(|e| e.to_string())?;
    Ok((
        STANDARD.encode(fs::read(copy).map_err(|e| e.to_string())?),
        STANDARD.encode(fs::read(main).map_err(|e| e.to_string())?),
    ))
}
#[tauri::command]
pub fn resolve_conflict(
    path: String,
    archive: String,
    expected: String,
    replacement: Option<String>,
) -> Result<(), String> {
    let root = Path::new(&path);
    let (copy, main) = pair(root, &archive).map_err(|e| e.to_string())?;
    let current = fs::read(&main).map_err(|e| e.to_string())?;
    if STANDARD.encode(&current) != expected {
        return Err("The file changed. Compare the versions again.".into());
    }
    if let Some(encoded) = replacement {
        let bytes = STANDARD.decode(encoded).map_err(|e| e.to_string())?;
        let backup = safe(
            root,
            &root
                .join(".joy/conflicts")
                .join(stamp())
                .join("previous")
                .join(main.strip_prefix(root).unwrap()),
        )
        .map_err(|e| e.to_string())?;
        fs::create_dir_all(backup.parent().unwrap())
            .and_then(|_| fs::write(backup, current))
            .map_err(|e| e.to_string())?;
        crate::project::write_bytes_atomic(&main, &bytes).map_err(|e| e.to_string())?;
    }
    let done = safe(
        root,
        &root.join(archive.replacen("/pending/", "/resolved/", 1)),
    )
    .map_err(|e| e.to_string())?;
    fs::create_dir_all(done.parent().unwrap())
        .and_then(|_| fs::rename(copy, done))
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn skips_icloud_stubs() {
        assert!(placeholder(".scene.md.icloud"));
        assert!(!placeholder("scene.md"));
    }
    #[test]
    fn missing_files_are_copied() {
        let entry = Some((12, 23));
        assert_eq!(mirror_action(entry, None, None), MirrorAction::Push);
        assert_eq!(mirror_action(None, entry, None), MirrorAction::Pull);
    }
}
