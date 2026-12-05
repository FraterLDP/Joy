use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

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
    collect(&root_canon, &root_canon, &mut seen, &mut files)?;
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
}
