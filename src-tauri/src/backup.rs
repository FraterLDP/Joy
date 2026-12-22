use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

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
    // Walked from the real folder. The path Joy was given may pass through a shortcut, and on
    // Windows the real path is always spelled differently, so the two never match.
    collect(&root_canon, &root_canon, &mut seen, &mut files)?;
    // Written under another name first, so a backup cut short never looks like a whole one.
    let mut partial = dest.as_os_str().to_owned();
    partial.push(".partial");
    let partial = PathBuf::from(partial);
    let written = write_zip(&root_canon, &files, &partial)
        .and_then(|()| fs::rename(&partial, dest).map_err(AppError::from));
    if written.is_err() {
        let _ = fs::remove_file(&partial);
    }
    written
}

fn write_zip(root_canon: &Path, files: &[PathBuf], dest: &Path) -> AppResult<()> {
    let mut zip = ZipWriter::new(File::create(dest)?);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for path in files {
        let rel = path
            .strip_prefix(root_canon)
            .map_err(|_| AppError::new("A file in the backup resolved outside the project."))?;
        let name = rel.to_string_lossy().replace('\\', "/");
        if name.is_empty() {
            continue;
        }
        zip.start_file(name, options)?;
        let bytes = fs::read(path)?;
        zip.write_all(&bytes)?;
    }
    zip.finish()?.sync_all()?;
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
        // Which computers have the project open is no part of the book.
        if path == crate::presence::folder(root_canon) {
            continue;
        }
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
    /// `off`, `open`, `close`, or `both`.
    #[serde(default = "when_both")]
    pub when: String,
    /// Empty means the folder beside the project.
    #[serde(default)]
    pub folder: String,
    #[serde(default = "keep_ten")]
    pub keep: u32,
}

fn when_both() -> String {
    "both".into()
}

fn keep_ten() -> u32 {
    10
}

impl Default for AutoBackupSettings {
    fn default() -> Self {
        Self {
            when: when_both(),
            folder: String::new(),
            keep: keep_ten(),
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

pub fn write_auto_backup(
    root: &Path,
    settings: &AutoBackupSettings,
) -> AppResult<AutoBackupSettings> {
    let settings = normalize_settings(settings.clone());
    let path = settings_path(root);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    crate::store::write_json(&path, &settings)?;
    Ok(settings)
}

fn normalize_settings(mut settings: AutoBackupSettings) -> AutoBackupSettings {
    settings.when = match settings.when.as_str() {
        "off" | "open" | "close" => settings.when,
        _ => when_both(),
    };
    settings.folder = settings.folder.trim().to_string();
    settings.keep = settings.keep.clamp(1, 50);
    settings
}

fn backup_folder(root: &Path, settings: &AutoBackupSettings, name: &str) -> AppResult<PathBuf> {
    if settings.folder.is_empty() {
        default_backup_folder(root, name)
    } else {
        Ok(PathBuf::from(&settings.folder))
    }
}

/// Zips the project when `moment` matches the writer's choice, then clears out old zips.
/// A project that has not changed since its last backup is not zipped again.
pub fn run_auto_backup(root: &Path, moment: &str) -> AppResult<Option<String>> {
    let settings = read_auto_backup(root)?;
    if settings.when != moment && settings.when != "both" {
        return Ok(None);
    }
    let name = project_name(root)?;
    let folder = backup_folder(root, &settings, &name)?;
    fs::create_dir_all(&folder)?;
    let root_canon = root.canonicalize()?;
    let folder_canon = folder.canonicalize()?;
    if folder_canon.starts_with(&root_canon) {
        return Err(AppError::new("Save backups outside the project folder."));
    }
    let stamp = chrono::Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
    let dest = folder.join(format!("{}-{stamp}.zip", safe_name(&name)));
    let last = backups_in(&folder, &safe_name(&name))?.into_iter().next();
    backup_project(root, &dest)?;
    if let Some(last) = last.filter(|last| *last != dest) {
        if matches!((contents(&last), contents(&dest)), (Ok(old), Ok(new)) if old == new) {
            fs::remove_file(&dest)?;
            return Ok(Some(last.to_string_lossy().to_string()));
        }
    }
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
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == ' ' || ch == '-' {
                ch
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "Project".into()
    } else {
        trimmed.to_string()
    }
}

/// This project's zips in a folder, newest first. The name ends in the moment it was made.
fn backups_in(folder: &Path, prefix: &str) -> AppResult<Vec<PathBuf>> {
    let mut zips = Vec::new();
    if !folder.is_dir() {
        return Ok(zips);
    }
    for entry in fs::read_dir(folder)? {
        let path = entry?.path();
        if stamp_of(&path, prefix).is_some() {
            zips.push(path);
        }
    }
    zips.sort_by(|a, b| b.cmp(a));
    Ok(zips)
}

/// The `20261222T040000Z` in `Lantern-20261222T040000Z.zip`. Another project's zip has none.
fn stamp_of(path: &Path, prefix: &str) -> Option<String> {
    let stamp = path
        .file_name()?
        .to_str()?
        .strip_prefix(prefix)?
        .strip_prefix('-')?
        .strip_suffix(".zip")?;
    let shape = stamp.len() == 16
        && stamp.chars().enumerate().all(|(at, ch)| match at {
            8 => ch == 'T',
            15 => ch == 'Z',
            _ => ch.is_ascii_digit(),
        });
    shape.then(|| stamp.to_string())
}

/// What a zip holds, leaving out the files that change just by opening a project.
fn contents(path: &Path) -> AppResult<Vec<(String, u32, u64)>> {
    let mut archive = ZipArchive::new(File::open(path)?)?;
    let mut list = Vec::new();
    for index in 0..archive.len() {
        let entry = archive.by_index(index)?;
        let name = entry.name();
        let passing = name == "joy.project.json"
            || name == ".joy/ui.json"
            || name.starts_with(".joy/index")
            || name.starts_with(".joy/search")
            || name.contains(".sqlite")
            || name.contains(".db");
        if !passing {
            list.push((name.to_string(), entry.crc32(), entry.size()));
        }
    }
    list.sort();
    Ok(list)
}

/// How many days keep their last backup, however many were made since.
const DAYS: usize = 14;

/// Keeps the newest `keep` zips and the last one of each recent day, so a mistake that goes
/// unnoticed for a week can still be undone.
fn prune_backups(folder: &Path, prefix: &str, keep: u32) -> AppResult<()> {
    let mut days = HashSet::new();
    for (at, path) in backups_in(folder, prefix)?.into_iter().enumerate() {
        let day = stamp_of(&path, prefix).map(|stamp| stamp[..8].to_string());
        let last_of_day = day.is_some_and(|day| days.len() < DAYS && days.insert(day));
        if at >= keep as usize && !last_of_day {
            fs::remove_file(path)?;
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    pub path: String,
    /// When it was made, as an RFC 3339 time.
    pub saved: String,
    pub bytes: u64,
}

pub fn list_backups(root: &Path) -> AppResult<Vec<BackupFile>> {
    let name = project_name(root)?;
    let folder = backup_folder(root, &read_auto_backup(root)?, &name)?;
    let prefix = safe_name(&name);
    let mut found = Vec::new();
    for path in backups_in(&folder, &prefix)? {
        let Some(s) = stamp_of(&path, &prefix) else {
            continue;
        };
        found.push(BackupFile {
            saved: format!(
                "{}-{}-{}T{}:{}:{}Z",
                &s[..4],
                &s[4..6],
                &s[6..8],
                &s[9..11],
                &s[11..13],
                &s[13..15]
            ),
            bytes: fs::metadata(&path)?.len(),
            path: path.to_string_lossy().to_string(),
        });
    }
    Ok(found)
}

/// Unpacks a backup as a new project beside the others. The project that is there now is never
/// written over, so restoring can be tried without a risk.
pub fn restore_backup(zip: &Path, parent: &Path) -> AppResult<PathBuf> {
    let unreadable = || AppError::new("That file is not a Joy backup, or it is damaged.");
    if !parent.is_dir() {
        return Err(AppError::new("Choose a folder that exists."));
    }
    let mut archive = ZipArchive::new(File::open(zip)?).map_err(|_| unreadable())?;
    let mut manifest: serde_json::Value = {
        let entry = archive
            .by_name("joy.project.json")
            .map_err(|_| unreadable())?;
        serde_json::from_reader(entry).map_err(|_| unreadable())?
    };
    let old = manifest
        .get("name")
        .and_then(|name| name.as_str())
        .unwrap_or("Project");
    // Its own name keeps its later backups apart from the first project's.
    let base = old.split(" restored ").next().unwrap_or(old);
    let name = format!(
        "{base} restored {}",
        chrono::Local::now().format("%Y-%m-%d")
    );
    let mut dest = parent.join(safe_name(&name));
    let mut label = name.clone();
    for number in 2.. {
        if !dest.exists() {
            break;
        }
        label = format!("{name} {number}");
        dest = parent.join(safe_name(&label));
    }
    manifest["name"] = label.into();

    let staging = tempfile_beside(&dest);
    fs::create_dir(&staging)?;
    let unpacked = unpack(&mut archive, &staging)
        .and_then(|()| crate::store::write_json(&staging.join("joy.project.json"), &manifest))
        .and_then(|()| fs::rename(&staging, &dest).map_err(AppError::from));
    if let Err(error) = unpacked {
        let _ = fs::remove_dir_all(&staging);
        return Err(error);
    }
    Ok(dest)
}

fn tempfile_beside(dest: &Path) -> PathBuf {
    let mut name = dest.as_os_str().to_owned();
    name.push(format!(
        ".{}.partial",
        &uuid::Uuid::new_v4().to_string()[..8]
    ));
    PathBuf::from(name)
}

fn unpack(archive: &mut ZipArchive<File>, dest: &Path) -> AppResult<()> {
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index)?;
        // A name that climbs out of the folder is never unpacked.
        let Some(rel) = entry.enclosed_name() else {
            return Err(AppError::new(
                "That backup holds a file Joy will not unpack.",
            ));
        };
        let path = dest.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(path)?;
            continue;
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut file = File::create(path)?;
        std::io::copy(&mut entry, &mut file)
            .map_err(|_| AppError::new("That backup is damaged. Try an older one."))?;
        file.sync_all()?;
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
    crate::store::write_atomic(dest, bytes)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::create_project;
    use std::io::Read;
    use zip::ZipArchive;

    #[cfg(unix)]
    #[test]
    fn a_project_reached_through_a_shortcut_is_backed_up() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("real")).unwrap();
        let link = dir.path().join("link");
        std::os::unix::fs::symlink(dir.path().join("real"), &link).unwrap();
        let project = create_project(&link, "Linked").unwrap();
        let dest = dir.path().join("linked.zip");
        backup_project(Path::new(&project.path), &dest).unwrap();
        let mut archive = ZipArchive::new(File::open(dest).unwrap()).unwrap();
        assert!(archive.by_name("joy.project.json").is_ok());
    }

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
        let touch = |words: &str| fs::write(root.join("note.txt"), words).unwrap();
        assert!(run_auto_backup(&root, "close").unwrap().is_none());
        let first = run_auto_backup(&root, "open").unwrap().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1100));
        assert_eq!(run_auto_backup(&root, "open").unwrap().unwrap(), first);
        touch("one");
        run_auto_backup(&root, "open").unwrap().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1100));
        touch("two");
        run_auto_backup(&root, "open").unwrap().unwrap();
        let names: Vec<_> = fs::read_dir(&folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names.len(), 2);
        let oldest = Path::new(&first)
            .file_name()
            .unwrap()
            .to_string_lossy()
            .to_string();
        assert!(!names.iter().any(|name| name == &oldest));
        let file = File::open(folder.join(&names[0])).unwrap();
        let archive = ZipArchive::new(file).unwrap();
        assert!(archive.file_names().any(|name| name == "joy.project.json"));
    }

    #[test]
    fn a_new_project_is_backed_up_without_being_asked() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Quiet").unwrap();
        let root = Path::new(&project.path);
        run_auto_backup(root, "close").unwrap().unwrap();
        let list = list_backups(root).unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].path.contains("Quiet backups"));
        assert_eq!(list[0].saved.len(), 20);
    }

    #[test]
    fn old_days_are_kept_and_another_projects_zips_are_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let put = |name: &str| fs::write(dir.path().join(name), "zip").unwrap();
        for hour in 0..5 {
            put(&format!("Lantern-20261222T0{hour}0000Z.zip"));
        }
        put("Lantern-20261221T100000Z.zip");
        put("Lantern-20261221T090000Z.zip");
        put("Lantern-two-20200101T000000Z.zip");
        prune_backups(dir.path(), "Lantern", 2).unwrap();
        let mut left: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        assert_eq!(
            left,
            [
                "Lantern-20261221T100000Z.zip",
                "Lantern-20261222T030000Z.zip",
                "Lantern-20261222T040000Z.zip",
                "Lantern-two-20200101T000000Z.zip",
            ]
        );
    }

    #[test]
    fn a_backup_comes_back_as_a_second_project() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Lantern").unwrap();
        let root = PathBuf::from(&project.path);
        let scene = project
            .nodes
            .iter()
            .find(|node| node.kind == "scene")
            .unwrap();
        crate::project::write_scene(&root, &scene.id, "The good words.", 3, None, &[]).unwrap();
        let zip = PathBuf::from(run_auto_backup(&root, "open").unwrap().unwrap());
        crate::project::write_scene(&root, &scene.id, "Ruined.", 1, None, &[]).unwrap();

        let first = restore_backup(&zip, dir.path()).unwrap();
        let second = restore_backup(&zip, dir.path()).unwrap();
        assert_ne!(first, second);
        let back = crate::project::open_project(&first).unwrap();
        assert!(back.manifest.name.starts_with("Lantern restored "));
        let read = |at: &Path| crate::project::read_scene(at, &scene.id).unwrap().body;
        assert_eq!(read(&first), "The good words.");
        assert_eq!(read(&root), "Ruined.");
    }

    #[test]
    fn a_damaged_or_foreign_zip_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let project = create_project(dir.path(), "Lantern").unwrap();
        let zip = dir.path().join("whole.zip");
        backup_project(Path::new(&project.path), &zip).unwrap();
        let bytes = fs::read(&zip).unwrap();
        let place = dir.path().join("place");
        fs::create_dir(&place).unwrap();
        fs::write(&zip, &bytes[..bytes.len() / 2]).unwrap();
        assert!(restore_backup(&zip, &place).is_err());
        fs::write(&zip, "not a zip").unwrap();
        assert!(restore_backup(&zip, &place).is_err());

        let mut writer = ZipWriter::new(File::create(&zip).unwrap());
        let options = SimpleFileOptions::default();
        writer.start_file("joy.project.json", options).unwrap();
        writer.write_all(b"{\"name\":\"Bad\"}").unwrap();
        writer.start_file("../escaped.txt", options).unwrap();
        writer.write_all(b"out").unwrap();
        writer.finish().unwrap();
        assert!(restore_backup(&zip, &place).is_err());
        assert!(!dir.path().join("escaped.txt").exists());
        assert_eq!(fs::read_dir(&place).unwrap().count(), 0);
    }
}
