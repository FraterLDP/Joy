//! How Joy puts a file on disk. Every project file goes through here, so a crash, a power cut,
//! or a sync program can leave the old file or the new one, and never half of either.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

use serde::Serialize;
use serde::de::DeserializeOwned;
use uuid::Uuid;

use crate::error::AppResult;

/// Writes beside the file, waits for the disk, then swaps the new file in.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> AppResult<()> {
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty());
    if let Some(parent) = parent {
        fs::create_dir_all(parent)?;
    }
    let temporary = beside(
        path,
        &format!("{}.partial", &Uuid::new_v4().to_string()[..8]),
    );
    let written = File::create(&temporary)
        .and_then(|mut file| {
            file.write_all(bytes)?;
            file.sync_all()
        })
        .and_then(|()| swap_in(&temporary, path));
    if let Err(error) = written {
        let _ = fs::remove_file(&temporary);
        return Err(error.into());
    }
    #[cfg(unix)]
    if let Some(parent) = parent {
        let _ = File::open(parent).and_then(|dir| dir.sync_all());
    }
    Ok(())
}

pub fn write_json<T: Serialize + ?Sized>(path: &Path, value: &T) -> AppResult<()> {
    write_atomic(path, serde_json::to_string_pretty(value)?.as_bytes())
}

/// Reads a side file whose loss would not stop the writer. One that cannot be read is copied
/// aside before the empty default can be saved over it.
pub fn read_json_or_default<T: DeserializeOwned + Default>(path: &Path) -> AppResult<T> {
    if !path.is_file() {
        return Ok(T::default());
    }
    let bytes = fs::read(path)?;
    match serde_json::from_slice(&bytes) {
        Ok(value) => Ok(value),
        Err(_) => {
            let kept = beside(path, "unreadable");
            if !kept.exists() {
                fs::copy(path, kept)?;
            }
            Ok(T::default())
        }
    }
}

fn beside(path: &Path, ending: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".");
    name.push(ending);
    PathBuf::from(name)
}

/// A virus scanner or a sync program can hold a file open for a moment. Wait it out.
fn swap_in(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut wait = 20;
    loop {
        match fs::rename(from, to) {
            Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied && wait <= 640 => {
                thread::sleep(Duration::from_millis(wait));
                wait *= 2;
            }
            done => return done,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_save_replaces_the_whole_file_and_leaves_nothing_beside_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("plot/board.json");
        write_atomic(&path, b"first, and longer").unwrap();
        write_atomic(&path, b"second").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"second");
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
    }

    #[test]
    fn a_failed_save_keeps_the_old_file() {
        let dir = tempfile::tempdir().unwrap();
        // A folder with something in it cannot be replaced by a file.
        let path = dir.path().join("taken");
        fs::create_dir(&path).unwrap();
        fs::write(path.join("inside"), "kept").unwrap();
        assert!(write_atomic(&path, b"new").is_err());
        assert_eq!(fs::read_to_string(path.join("inside")).unwrap(), "kept");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn a_torn_side_file_is_kept_before_the_default_takes_its_place() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("history.json");
        fs::write(&path, "{\"days\": {\"2026-").unwrap();
        let read: Vec<String> = read_json_or_default(&path).unwrap();
        assert!(read.is_empty());
        write_json(&path, &read).unwrap();
        let kept = dir.path().join("history.json.unreadable");
        assert!(fs::read_to_string(kept).unwrap().contains("2026-"));
    }
}
