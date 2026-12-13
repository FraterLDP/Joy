use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::error::{AppError, AppResult};

pub fn backup_project(root: &Path, dest: &Path) -> AppResult<()> {
    if !root.join("joy.project.json").is_file() {
        return Err(AppError::new("That folder is not a Joy project."));
    }
    let root_canon = root.canonicalize()?;
    if let Some(parent) = dest.parent() {
        if !parent.is_dir() {
            return Err(AppError::new("Choose a folder for the backup."));
        }
    }
    if dest.exists() {
        let dest_canon = dest.canonicalize()?;
        if dest_canon.starts_with(&root_canon) {
            return Err(AppError::new("Save the backup outside the project folder."));
        }
    }
    let mut files = Vec::new();
    let mut seen = HashSet::new();
    collect(&root_canon, root, &mut seen, &mut files)?;
    let file = File::create(dest)?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for path in files {
        let rel = path
            .strip_prefix(&root_canon)
            .map_err(|_| AppError::new("A file in the backup resolved outside the project."))?;
        let name = rel.to_string_lossy().replace('\\', "/");
        if name.is_empty() {
            continue;
        }
        zip.start_file(name, options)?;
        let bytes = fs::read(&path)?;
        zip.write_all(&bytes)?;
    }
    zip.finish()?;
    Ok(())
}

fn collect(
    root_canon: &Path,
    dir: &Path,
    seen: &mut HashSet<PathBuf>,
    files: &mut Vec<PathBuf>,
) -> AppResult<()> {
    let canon = dir.canonicalize()?;
    if !canon.starts_with(root_canon) || !seen.insert(canon) {
        return Ok(());
    }
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)?;
        if meta.file_type().is_symlink() {
            let Ok(target) = fs::canonicalize(&path) else {
                continue;
            };
            if !target.starts_with(root_canon) {
                continue;
            }
            if target.is_dir() {
                collect(root_canon, &path, seen, files)?;
            } else if target.is_file() {
                files.push(path);
            }
            continue;
        }
        if meta.is_dir() {
            collect(root_canon, &path, seen, files)?;
        } else if meta.is_file() {
            files.push(path);
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AutoBackupSettings {
    /// `off`, `open`, or `close`.
    #[serde(default = "when_off")]
    pub when: String,
    /// Empty means the folder beside the project.
    #[serde(default)]
    pub folder: String,
    #[serde(default = "keep_five")]
    pub keep: u32,
}

fn when_off() -> String {
    "off".into()
}

fn keep_five() -> u32 {
    5
}

impl Default for AutoBackupSettings {
    fn default() -> Self {
        Self {
            when: when_off(),
            folder: String::new(),
            keep: keep_five(),
        }
    }
}

fn settings_path(root: &Path) -> PathBuf {
    root.join(".joy").join("backup.json")
}

pub fn read_auto_backup(root: &Path) -> AppResult<AutoBackupSettings> {
    let path = settings_path(root);
    if !path.is_file() {
        return Ok(AutoBackupSettings::default());
    }
    match serde_json::from_str(&fs::read_to_string(path)?) {
        Ok(settings) => Ok(normalize_settings(settings)),
        Err(_) => Ok(AutoBackupSettings::default()),
    }
}

pub fn write_auto_backup(root: &Path, settings: &AutoBackupSettings) -> AppResult<AutoBackupSettings> {
    let settings = normalize_settings(settings.clone());
    let path = settings_path(root);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serde_json::to_string_pretty(&settings)?)?;
    Ok(settings)
}

fn normalize_settings(mut settings: AutoBackupSettings) -> AutoBackupSettings {
    settings.when = match settings.when.as_str() {
        "open" | "close" => settings.when,
        _ => "off".into(),
    };
    settings.folder = settings.folder.trim().to_string();
    settings.keep = settings.keep.clamp(1, 50);
    settings
}

/// Zips the project when `moment` matches the writer's choice, then keeps the last N zips.
pub fn run_auto_backup(root: &Path, moment: &str) -> AppResult<Option<String>> {
    let settings = read_auto_backup(root)?;
    if settings.when != moment {
        return Ok(None);
    }
    let name = project_name(root)?;
    let folder = if settings.folder.is_empty() {
        default_backup_folder(root, &name)?
    } else {
        PathBuf::from(&settings.folder)
    };
    fs::create_dir_all(&folder)?;
    let root_canon = root.canonicalize()?;
    let folder_canon = folder.canonicalize()?;
    if folder_canon.starts_with(&root_canon) {
        return Err(AppError::new("Save backups outside the project folder."));
    }
    let stamp = chrono::Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
    let dest = folder.join(format!("{}-{stamp}.zip", safe_name(&name)));
    backup_project(root, &dest)?;
    prune_backups(&folder, &safe_name(&name), settings.keep)?;
    Ok(Some(dest.to_string_lossy().to_string()))
}

fn project_name(root: &Path) -> AppResult<String> {
    let text = fs::read_to_string(root.join("joy.project.json"))?;
    let value: serde_json::Value = serde_json::from_str(&text)?;
    Ok(value
        .get("name")
        .and_then(|item| item.as_str())
        .unwrap_or("Project")
        .to_string())
}

fn default_backup_folder(root: &Path, name: &str) -> AppResult<PathBuf> {
    let parent = root
        .parent()
        .ok_or_else(|| AppError::new("Joy could not find a folder beside the project."))?;
    Ok(parent.join(format!("{} backups", safe_name(name))))
}

fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() || ch == ' ' || ch == '-' { ch } else { '-' })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() { "Project".into() } else { trimmed.to_string() }
}

fn prune_backups(folder: &Path, prefix: &str, keep: u32) -> AppResult<()> {
    let mut zips = Vec::new();
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|item| item.to_str()) else {
            continue;
        };
        if path.extension().and_then(|ext| ext.to_str()) != Some("zip") {
            continue;
        }
        if !name.starts_with(&format!("{prefix}-")) {
            continue;
        }
        let modified = entry.metadata()?.modified().ok();
        zips.push((modified, path));
    }
    zips.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    for (_, path) in zips.into_iter().skip(keep as usize) {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn write_export_file(dest: &Path, bytes: &[u8]) -> AppResult<()> {
    let Some(parent) = dest.parent() else {
        return Err(AppError::new("Choose a file to save."));
    };
    if !parent.is_dir() {
        return Err(AppError::new("Choose a folder that exists."));
    }
    if dest.file_name().and_then(|name| name.to_str()) == Some("joy.project.json") {
        return Err(AppError::new("Refusing to overwrite a Joy project file."));
    }
    fs::write(dest, bytes)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;
    use std::io::Read;
    use zip::ZipArchive;

    #[test]
    fn zip_contains_the_project_file_and_a_scene() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Packed").unwrap();
        let dest = dir.path().join("packed.zip");
        backup_project(Path::new(&project.path), &dest).unwrap();
        let file = File::open(dest).unwrap();
        let mut archive = ZipArchive::new(file).unwrap();
        let mut names = Vec::new();
        for index in 0..archive.len() {
            let mut entry = archive.by_index(index).unwrap();
            names.push(entry.name().to_string());
            if entry.name() == "joy.project.json" {
                let mut text = String::new();
                entry.read_to_string(&mut text).unwrap();
                assert!(text.contains("Packed"));
            }
        }
        assert!(names.iter().any(|name| name == "joy.project.json"));
        assert!(
            names
                .iter()
                .any(|name| name.ends_with("/scenes/") || name.contains("/scenes/"))
        );
    }

    #[test]
    fn automatic_backup_keeps_the_last_n_zips_outside_the_project() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Lantern").unwrap();
        let root = PathBuf::from(&project.path);
        let folder = dir.path().join("kept");
        write_auto_backup(
            &root,
            &AutoBackupSettings {
                when: "open".into(),
                folder: folder.to_string_lossy().to_string(),
                keep: 2,
            },
        )
        .unwrap();
        assert!(run_auto_backup(&root, "close").unwrap().is_none());
        let first = run_auto_backup(&root, "open").unwrap().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1100));
        run_auto_backup(&root, "open").unwrap().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1100));
        run_auto_backup(&root, "open").unwrap().unwrap();
        let names: Vec<_> = fs::read_dir(&folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names.len(), 2);
        let oldest = Path::new(&first).file_name().unwrap().to_string_lossy().to_string();
        assert!(!names.iter().any(|name| name == &oldest));
        let file = File::open(folder.join(&names[0])).unwrap();
        let archive = ZipArchive::new(file).unwrap();
        assert!(archive.file_names().any(|name| name == "joy.project.json"));
    }
}
